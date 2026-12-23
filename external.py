"""Local, explicit executable profiles. Models never supply a program or its arguments."""
import json
import math
import os
from contextlib import contextmanager
from pathlib import Path
import re
import subprocess
import sys
import tempfile
from time import perf_counter

from limits import milliseconds
from progress import EventLog

PRESETS = {
    'copt': ('COPT', 'copt_cmd.exe', ['-c', 'read model.lp; set timelimit {seconds}; optimize; write result.sol; exit']),
    'highs': ('HiGHS', 'highs.exe', ['model.lp', '--time_limit', '{seconds}', '--solution_file', 'result.sol']),
    'gurobi': ('Gurobi', 'gurobi_cl.exe', ['TimeLimit={seconds}', 'ResultFile=result.sol', 'model.lp']),
    'cbc': ('CBC', 'cbc.exe', ['model.lp', '-seconds', '{seconds}', '-solve', '-solution', 'result.sol', '-quit']),
}
SDKS = {
    'sdk_highs': ('HiGHS · SciPy','scipy',['linear']),
    'sdk_copt': ('COPT','coptpy',['linear']),
    'sdk_ortools': ('OR-Tools','ortools',['assignment','jobshop','binpack','knapsack','queens','maxflow','mincost','routing']),
}


def number(x):
    if type(x) not in (int, float) or not math.isfinite(x):
        raise ValueError('系数和求解结果必须是有限数值')
    return x


def terms(row, n):
    if isinstance(row,list) and len(row)==n:
        return [(j,number(v)) for j,v in enumerate(row) if number(v)]
    if isinstance(row,dict):
        items=[(int(j),number(v)) for j,v in row.items()]
        if all(0<=j<n for j,v in items) and len({j for j,v in items})==len(items):
            return items
    raise ValueError('请核对模型系数与变量数')


def lp_text(d):
    """Only generated identifiers and validated numeric values enter the LP."""
    variables=d['variables']
    n=len(variables)
    if not n or n>100000 or d['sense'] not in ('min','max'):
        raise ValueError('请检查目标方向和变量数量')
    def expr(row):
        return ' '.join(('+ ' if v>=0 else '- ')+repr(abs(v))+' x'+str(j) for j,v in terms(row,n)) or '0 x0'
    lines=['Maximize' if d['sense']=='max' else 'Minimize',' obj: '+expr(d['objective']),'Subject To']
    for i,(row,op,h) in enumerate(d['constraints']):
        if op not in ('<=','>=','='):
            raise ValueError('未知约束符号')
        lines.append(f' c{i}: {expr(row)} {op} {number(h)}')
    lines.append('Bounds')
    integer=[]
    for j,(_,t,lo,hi) in enumerate(variables):
        if t not in ('B','I','C'):
            raise ValueError('未知变量类型')
        if t=='B':
            lo=max(0,number(lo)) if lo is not None else 0
            hi=min(1,number(hi)) if hi is not None else 1
        if t!='C':
            integer.append(f'x{j}')
        if lo is None and hi is None:
            lines.append(f' x{j} free')
        else:
            left='-inf' if lo is None else str(number(lo))
            right='' if hi is None else ' <= '+str(number(hi))
            lines.append(f' {left} <= x{j}'+right)
    if integer:
        lines.extend(['Generals',' '+' '.join(integer)])
    return '\n'.join(lines+['End',''])


def validate_linear(d,x):
    n=len(d['variables'])
    if len(x)!=n:
        raise ValueError('返回的变量个数与模型不一致')
    for value,(_,t,lo,hi) in zip(x,d['variables']):
        if ((lo is not None and value<lo-1e-5) or (hi is not None and value>hi+1e-5)
                or (t!='C' and abs(value-round(value))>1e-5) or (t=='B' and round(value) not in (0,1))):
            raise ValueError('返回解未通过变量界或整数性检查')
    def dot(row):
        return math.fsum(x[j]*v for j,v in terms(row,n))
    for i,(row,op,h) in enumerate(d['constraints']):
        delta=dot(row)-number(h)
        if not {'<=':delta<=1e-5,'>=':delta>=-1e-5,'=':abs(delta)<=1e-5}.get(op,False):
            raise ValueError(f'返回解未通过第 {i+1} 条约束')
    return number(dot(d['objective'])+number(d.get('offset',0)))


def parse_sol(text,log,d,kind):
    values={}
    if kind=='highs':
        text=text.split('# Rows')[0].split('# Dual')[0]
    for line in text.splitlines():
        match=re.match(r'^\s*(?:\d+\s+)?x(\d+)\s+(\S+)',line)
        if match:
            values[int(match[1])]=number(float(match[2]))
    if not values or max(values)>=len(d['variables']):
        raise ValueError('解文件没有有效变量，请检查可行性、限时或输出格式')
    x=[values.get(j,0) for j in range(len(d['variables']))]
    optimal=bool(re.search(r'(?im)^\s*(?:solution status\s*:\s*(?:integer )?optimal|optimal solution found|optimal\b|model status\s*:\s*optimal)',log+'\n'+text[:200]))
    return dict(x=x,status='最优' if optimal else '可行')


def extract(obj,key):
    for part in key.split('.'):
        if not isinstance(obj,dict) or part not in obj:
            return None
        obj=obj[part]
    return obj


def result(profile,d,raw,elapsed):
    if not isinstance(raw,dict) or raw.get('error'):
        raise ValueError(str(raw.get('error','求解器输出不是结果对象'))[:300] if isinstance(raw,dict) else '请返回 JSON 对象')
    linear=d['type']=='linear'
    names=[str(v[0] or f'x{i}') for i,v in enumerate(d['variables'])] if linear else raw.get('names',[])
    mapped=profile.get('fields',{})
    frames=raw.get('events',[raw])
    if not isinstance(frames,list) or not 1<=len(frames)<=5000:
        raise ValueError('请返回 1 到 5000 条事件')
    events=EventLog()
    last=0
    for frame in frames:
        def field(k):
            return extract(frame,mapped.get(k,k))
        x=field('x')
        val=field('v')
        if not isinstance(x,list) or len(x)>100000:
            raise ValueError('无法读取变量数组，请在接入设置中检查变量字段')
        x=[number(a) for a in x]
        if linear and x:
            correct=validate_linear(d,x)
            if val is not None and not math.isclose(number(val),correct,rel_tol=1e-6,abs_tol=1e-5):
                raise ValueError('返回目标值与变量复算结果不一致，请检查变量顺序或常数项')
            val=correct
        b=field('b')
        t=number(frame.get('t',elapsed))
        if t<last:
            raise ValueError('事件时间应为非负递增秒数')
        last=t
        if val is not None:
            number(val)
        if b is not None:
            number(b)
        status=str(field('status') or raw.get('status') or '已返回')[:90]
        events.append(dict(x=x,v=val,b=b,t=t,tag=str(frame.get('tag') or status)[:100]))
    size=max(len(e['x']) for e in events)
    if not size and all(e['v'] is None for e in events):
        raise ValueError('没有可供核对的解，请检查模型、结果字段和限时')
    if not names:
        names=[f'x{i}' for i in range(size)]
    if not isinstance(names,list) or not all(isinstance(s,str) for s in names) or len(names)<size:
        raise ValueError('返回的变量名称与解向量不匹配')
    out=dict(kind='linear' if linear else 'generic',engine=profile['name'],status=status,events=events,names=names)
    if linear:
        out.update(sense=d['sense'],rows=len(d['constraints']))
        from progress import linear_view
        linear_view(out,d)
    if profile['kind']=='sdk_ortools':
        for key in ('kind','meta','rows','branches'):
            if key in raw:
                out[key]=raw[key]
        for dst,src in zip(events,frames):
            if 'routes' in src:
                dst['routes']=src['routes']
    return out


@contextmanager
def owned_process(child):
    """A cancelled worker must not leave a compute process running."""
    if os.name!='nt':
        yield
        return
    import ctypes as c
    from ctypes import wintypes as w
    api=c.WinDLL('kernel32',use_last_error=True)
    api.CreateJobObjectW.restype=w.HANDLE
    api.SetInformationJobObject.argtypes=[w.HANDLE,c.c_int,c.c_void_p,w.DWORD]
    api.AssignProcessToJobObject.argtypes=[w.HANDLE,w.HANDLE]
    api.CloseHandle.argtypes=[w.HANDLE]
    handle=api.CreateJobObjectW(None,None)
    try:
        # Windows x64 JOBOBJECT_EXTENDED_LIMIT_INFORMATION, KILL_ON_JOB_CLOSE.
        info=c.create_string_buffer(144)
        w.DWORD.from_buffer(info,16).value=0x2000
        if (not handle or not api.SetInformationJobObject(handle,9,info,144)
                or not api.AssignProcessToJobObject(handle,int(child._handle))):
            if child.poll() is None:
                child.kill()
                raise c.WinError(c.get_last_error())
        yield
    finally:
        if handle:
            api.CloseHandle(handle)


def run(profile,d):
    if d['type'] not in profile['types']:
        raise ValueError('求解器与此问题类型不匹配')
    ms=milliseconds(d.get('budget_ms',15000))
    kind=profile['kind']
    cmd=[profile['path']]
    if profile['path'].lower().endswith('.py'):
        cmd=[profile.get('python') or sys.executable,'-B',profile['path']]
    start=perf_counter()
    with tempfile.TemporaryDirectory() as tmp:
        folder=Path(tmp)
        if kind in SDKS or kind=='adapter':
            python=cmd[0]
            cmd=[python,'-B',str(Path(__file__).with_name('adapter_host.py')),kind,profile['path']]
            args=[]
        elif kind in PRESETS:
            (folder/'model.lp').write_text(lp_text(d),'ascii')
            args=PRESETS[kind][2]
        else:
            args=profile['args']
        data=json.dumps(d,ensure_ascii=False,allow_nan=False).encode('utf8')
        (folder/'input.json').write_bytes(data)
        for a in args:
            cmd.append(a.replace('{input}','input.json').replace('{output}','output.json')
                       .replace('{ms}',str(ms)).replace('{seconds}',str(ms/1000)))
        log=folder/'console.log'
        with log.open('wb') as stream, subprocess.Popen(cmd,stdin=subprocess.PIPE,cwd=tmp,stdout=stream,
                stderr=subprocess.STDOUT,shell=False,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)) as p, owned_process(p):
            try:
                p.communicate(data if kind=='stdio' else b'',timeout=ms/1000+8)
            except subprocess.TimeoutExpired:
                p.kill()
                raise ValueError('外部求解器超过限时和启动宽限，请检查它是否在等待输入') from None
        if log.stat().st_size>16*1024**2:
            raise ValueError('控制台输出超过 16 MB，请降低日志级别')
        console=log.read_text('utf8',errors='replace').strip()
        if p.returncode:
            raise ValueError(f'程序返回 {p.returncode} · '+console[-300:])
        path=folder/('result.sol' if kind in PRESETS else 'output.json')
        if path.is_file() and path.stat().st_size>16*1024**2:
            raise ValueError('解文件超过 16 MB')
        if kind!='stdio' and not path.is_file():
            raise ValueError('未写出 '+path.name+'，请检查程序参数、可行性和许可。'+console[-180:])
        if kind in PRESETS:
            raw=parse_sol(path.read_text('utf8',errors='replace'),console,d,kind)
        else:
            content=console if kind=='stdio' else path.read_text('utf-8-sig')
            try:
                raw=json.loads(content)
            except ValueError:
                try:
                    raw=json.loads(content.splitlines()[-1])
                except (IndexError,ValueError):
                    raise ValueError('请输出 UTF-8 JSON 对象或将 JSON 放在最后一行') from None
        return result(profile,d,raw,perf_counter()-start)
