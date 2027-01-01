"""Local-only replay server. Small classroom LPs stay warm. Other jobs use isolated workers."""
import base64
import json
import subprocess
import sys
import tempfile
import contextlib
import importlib.util
import importlib.metadata
import os
import platform
import threading
import queue
import time
if __name__=='__main__':
    # A configured embedded Python may otherwise search the previous app first.
    sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from progress import streaming
import registry
from limits import request_budget, watchdog
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT=Path(__file__).resolve().parent
PORT=int(sys.argv[sys.argv.index('--port')+1]) if '--port' in sys.argv else 8765
slots=threading.BoundedSemaphore(2)


def runtime_info():
    from alp_adapter import available
    from updates import VERSION
    def version(package):
        try:
            return importlib.metadata.version(package)
        except importlib.metadata.PackageNotFoundError:
            return None
    return dict(desktop='--desktop' in sys.argv,portable=Path(sys.executable).parent==ROOT.parent/'runtime',
                python=platform.python_version(),cpu=os.cpu_count(),
                restoring=os.getenv("OPTISCOPE_RESTORING")=="1",alp=available(),version=VERSION,highs=version('highspy'),
                scipy=version('scipy'),ortools=version('ortools'))


def read_events(p, relay, timeout):
    """Read newline-framed updates without blocking the solver on the HTTP client."""
    replies=queue.Queue()
    def reader():
        while True:
            line=p.stdout.readline()
            if not line:
                replies.put(None)
                return
            if line.startswith(b'@@event '):
                replies.put(('event',line[8:].strip()))
    threading.Thread(target=reader,daemon=True).start()
    deadline=time.monotonic()+timeout
    try:
        while True:
            left=deadline-time.monotonic()
            if left<=0:
                raise TimeoutError('求解进程超时')
            try:
                packet=replies.get(timeout=min(.5,left))
            except queue.Empty:
                if relay:
                    relay(b'{"heartbeat":true}')
                continue
            if packet is None:
                return
            _,body=packet
            if relay:
                relay(b'{"event":'+body+b'}')
    except Exception:
        if p.poll() is None:
            p.kill()
        p.wait()
        raise


def execute(req,relay=None):
    budget=request_budget(req)
    observe=req.get('observe',True)
    with slots,tempfile.TemporaryDirectory() as tmp:
        dst=Path(tmp)/'result.json'
        cmd=[sys.executable,'-B',str(ROOT/'app.py'),'worker',str(dst)]
        if relay and observe:
            cmd.append('--live')
        with subprocess.Popen(cmd,cwd=tmp,stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL) as worker:
            worker.stdin.write(json.dumps(req).encode())
            worker.stdin.close()
            read_events(worker,relay,watchdog(budget))
            if worker.wait() or not dst.exists():
                raise ValueError('求解进程退出，请检查模型格式和许可证。')
        return dst.read_bytes()


def solve(req):
    """In-process API. Keep each LP read in a stable, private working directory."""
    if 'file' in req and req.get('format')=='lp':
        # The native reader can retain its first working directory across calls.
        # Use the same isolation as HTTP, including on non-ASCII Windows paths.
        result=json.loads(execute(req))
        if 'error' in result:
            raise ValueError(result['error'])
        return result
    return _solve(req)


def _solve(req):
    if '_project' in req:
        from projection import project
        return project(req['_project'])
    budget=request_budget(req)
    if '_simplex' in req:
        from simplex import solve as classroom
        return classroom(req['_simplex'],budget)
    mode=req.get('mode','native')
    options={k:req[k] for k in ('node_limit','strategy','cut_limit') if k in req}
    axis=int(req.get('axis',-1))
    key=req.get('engine','auto')
    if key=='alp':
        if 'file' in req or req.get('model',{}).get('type')!='knapsack':
            raise ValueError('ALP-AWB3 仅支持 0-1 多维背包')
        from alp_adapter import solve as solve_alp
        return solve_alp(req['model'],budget)
    if key not in ('auto','highs','sat') and key not in registry.catalog():
        raise ValueError('未启用该求解器')
    def plugin(model):
        if key=='highs' and mode=='cuts':
            from linear import solve_linear
            return solve_linear(model,mode,axis,options)
        if key=='highs' and mode=='teach' and model['type']=='linear':
            from highs_adapter import teach
            return teach(model,axis,options)
        return registry.run(key,model)
    if 'file' in req:
        fmt=req['format']
        raw=base64.b64decode(req['file'],validate=True)
        if fmt=='mps':
            from ortools.linear_solver.python import model_builder
            from adapters import import_proto
            m=model_builder.Model()
            if not m.import_from_mps_string(raw.decode('utf-8-sig')):
                raise ValueError('MPS 格式不受支持')
            with tempfile.TemporaryDirectory() as tmp,contextlib.chdir(tmp):
                m.helper.write_model_to_proto_file('converted.pb')
                d=import_proto(Path('converted.pb').read_bytes(),'mp',False)
            d['budget_ms']=budget
            if key!='auto':
                return plugin(d)
            from linear import solve_linear
            return solve_linear(d,mode,axis,options=options)
        if fmt=='lp':
            from linear import read_lp,solve_linear
            with tempfile.TemporaryDirectory() as tmp,contextlib.chdir(tmp):
                path=Path('input.lp')
                path.write_bytes(raw)
                d=dict(read_lp(path),budget_ms=budget)
            return plugin(d) if key!='auto' else solve_linear(d,mode,axis,options)
        from adapters import import_proto,solve_cp
        d=import_proto(raw,fmt,req['text'])
        if fmt=='cp':
            if key!='auto':
                raise ValueError('CP-SAT 原生文件请选择自动求解器')
            return solve_cp(d,budget_ms=budget)
    else:
        d=req['model']
    d=dict(d,budget_ms=budget)
    if d['type']=='stock' and key=='auto':
        from methods import cutting_stock
        return cutting_stock(d)
    if d['type']=='facility' and key in ('auto','highs'):
        from methods import facility
        return facility(d,integrated=key=='highs')
    if key=='highs' and d['type'] in ('routing','jobshop','assignment','binpack','queens','maxflow','mincost'):
        from highs_templates import solve as solve_template
        return solve_template(d)
    if d['type']=='knapsack' and key in ('sat','highs'):
        from knapsack import solve as solve_knapsack
        return solve_knapsack(d,key)
    if key!='auto':
        return plugin(d)
    if d['type']=='linear':
        from linear import solve_linear
        return solve_linear(d,mode,axis,options=options)
    from adapters import routing,flow,discrete
    if d['type']=='routing':
        return routing(d)
    if d['type'] in ('maxflow','mincost'):
        return flow(d)
    return discrete(d)


class Server(BaseHTTPRequestHandler):
    def log_message(self,format,*args):
        if '--desktop' not in sys.argv:
            super().log_message(format,*args)

    def send(self,content,kind='application/json',code=200):
        self.send_response(code)
        self.send_header('Content-Type',kind+'; charset=utf-8')
        self.send_header('Content-Length',str(len(content)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; object-src 'none'")
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self):
        if self.path=='/examples.json':
            from alp_adapter import demos
            cases=json.loads((ROOT/'examples.json').read_text('utf8'))
            if registry.ORIGINAL:
                extra=registry.ORIGINAL/'examples.json'
                if extra.is_file():
                    older=json.loads(extra.read_text('utf-8-sig'))
                    cases.update({k:v for k,v in older.items() if k not in cases})
            return self.send(json.dumps({**cases,**demos()}).encode())
        if self.path=='/runtime':
            return self.send(json.dumps(runtime_info()).encode())
        if self.path=='/solvers':
            return self.send(json.dumps(registry.catalog()).encode())
        if self.path in ('/simplex.css','/simplex.js','/updates.js','/hub.js','/hub.css','/model_views.js','/projection.js'):
            return self.send((ROOT/self.path[1:]).read_bytes(),'text/javascript' if self.path.endswith('js') else 'text/css')
        pages={'/insights.js':('insights.js','text/javascript'),'/insights.css':('insights.css','text/css'),
               '/research.js':('research.js','text/javascript'),'/research.css':('research.css','text/css'),
               '/studio.js':('studio.js','text/javascript'),'/studio.css':('studio.css','text/css'),'/':('index.html','text/html'),'/ui.css':('ui.css','text/css'),
               '/ui.js':('ui.js','text/javascript'),'/draw.js':('draw.js','text/javascript'),
               '/examples.json':('examples.json','application/json')}
        if self.path not in pages:
            return self.send(b'{}',code=404)
        name,kind=pages[self.path]
        self.send((ROOT/name).read_bytes(),kind)

    def do_POST(self):
        host=f'127.0.0.1:{self.server.server_port}'
        if (self.path not in ('/simplex','/solve','/stream','/project','/updates') or self.headers.get('Host')!=host or
            self.headers.get('Origin','http://'+host)!='http://'+host or
            self.headers.get_content_type()!='application/json'):
            return self.send(b'{}',code=403)
        size=int(self.headers.get('Content-Length',0))
        if not 0<size<=24*1024**2:
            return self.send(b'{"error":"24 MB limit"}',code=413)
        if self.path=='/simplex' and size>256*1024:
            return self.send(b'{"error":"256 KB limit"}',code=413)
        payload=self.rfile.read(size)
        stream=self.path=='/stream'
        def relay(line):
            self.wfile.write(line+b'\n')
            self.wfile.flush()
        if stream:
            self.send_response(200)
            self.send_header('Content-Type','application/x-ndjson; charset=utf-8')
            self.send_header('Cache-Control','no-store')
            self.send_header('X-Content-Type-Options','nosniff')
            self.send_header('Connection','close')
            self.end_headers()
            relay(b'{"start":true}')
        try:
            request=json.loads(payload)
            if self.path=='/simplex':
                from simplex import solve as classroom
                with slots:
                    result=classroom(request['_simplex'],request.get('budget_ms',15000))
                return self.send(json.dumps(result,allow_nan=False).encode())
            if self.path=='/updates':
                from updates import handle
                return self.send(json.dumps(handle(request)).encode())
            if self.path=='/project':
                request={'_project':request,'budget_ms':7000}
            response=execute(request,relay if stream else None)
        except (BrokenPipeError,ConnectionResetError,ConnectionAbortedError):
            return
        except Exception as exc:
            response=json.dumps(dict(error=str(exc)[:500])).encode()
        if stream:
            relay(b'{"result":'+response.strip()+b'}')
        else:
            self.send(response)


if __name__=='__main__':
    if 'worker' in sys.argv:
        try:
            with streaming('--live' in sys.argv):
                result=_solve(json.loads(sys.stdin.buffer.read()))
            body=json.dumps(result,ensure_ascii=False,allow_nan=False)
        except Exception as exc:
            body=json.dumps({'error':type(exc).__name__+' · '+str(exc)[:600]})
        Path(sys.argv[2]).write_text(body,encoding='utf8')
    elif '--desktop' in sys.argv:
        os.environ["OPTISCOPE_DESKTOP"]="1"
        import solver_hub
        # Load native numerical libraries before the desktop stdin reader starts.
        try:
            import simplex
        except ImportError:
            pass
        with ThreadingHTTPServer(('127.0.0.1',0),Server) as server:
            print('http://127.0.0.1:'+str(server.server_port)+'/',flush=True)
            threading.Thread(target=solver_hub.control,daemon=True).start()
            server.serve_forever()
    else:
        import webbrowser
        url=f'http://127.0.0.1:{PORT}/'
        try:
            server=ThreadingHTTPServer(('127.0.0.1',PORT),Server)
        except OSError:
            import urllib.request
            if b'OptiScope' in urllib.request.urlopen(url,timeout=2).read(2048):
                webbrowser.open(url)
                sys.exit()
            raise
        print('OptiScope',url,flush=True)
        if '--open' in sys.argv:
            webbrowser.open(url)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            server.server_close()
