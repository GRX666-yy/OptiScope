"""Run the shipped backend with an isolated search path and no global Python."""
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import json
import base64
import hashlib
import subprocess
import os
import sys

ROOT = Path(__file__).resolve().parents[1]


def check(folder):
    home = folder/'OptiScope'
    p = home/'runtime'/'python.exe'
    assert sys.executable == str(p)
    import app
    info = app.runtime_info()
    assert info['portable'] and info['highs'] and info['ortools'], info
    assert all(Path(s).is_relative_to(home) for s in sys.path), sys.path
    cases = json.loads((home/'app'/'examples.json').read_text('utf8'))
    checked = 0
    for name,d in cases.items():
        body = dict(model=d, mode=d.get('mode','native'))
        r = app.solve(body)
        assert r['events'] and r['status'] in ('最优','可行'), (name,r['status'])
        if d['type']=='linear':
            tree=app.solve(dict(body,mode='teach',strategy='best_bound'))
            assert tree['teaching']['solver']=='HiGHS'
            assert abs(tree['events'][-1]['v']-r['events'][-1]['v'])<1e-6
        checked += 1
    assert checked==18 and info['alp']
    lesson=dict(n=2,sense='max',objective='3x+5y',rows=['x<=4','y<=6','3x+2y<=18'])
    trace=json.loads(app.execute(dict(_simplex=lesson)))
    assert [e['z'] for e in trace['frames']]==[0,30,36] and trace['frames'][-1]['x']==[2,6]
    print('Simplex pivots verified')
    from alp_adapter import demos
    assert len(demos())==2
    for name,d in demos().items():
        result=json.loads(app.execute(dict(engine='alp',model=d)))
        assert result['engine']=='ALP-AWB3' and result['status']=='可行', result.keys()
        last=result['events'][-1]
        assert sum(v*x for v,x in zip(d['values'],last['x']))==last['v']
        print(name,'OK',len(result['events']),last['v'])
    model=json.loads((ROOT/'import-samples'/'projection-4.json').read_text('utf8'))
    for axes,expected in [([0,1], .5), ([0,1,2], 1/6)]:
        out=json.loads(app.execute({'_project':{'model':model,'axes':axes}}))
        assert out.get('verified') and abs(out['measure']-expected)<1e-8, out
    print('Verified triangle and tetrahedron in standalone runtime')
    for name,fmt in [('same.lp','lp'),('same.mps','mps'),('same.math.pb','math'),('same.mp.pb','mp'),('same.cp.pbtxt','cp')]:
        data = (ROOT/'import-samples'/name).read_bytes()
        req = dict(file=base64.b64encode(data).decode('ascii'),format=fmt,text=fmt=='cp',
                   engine='auto' if fmt=='cp' else 'highs')
        r=json.loads(app.execute(req))
        assert r.get('status')=='最优' and abs(r['events'][-1]['v']-13)<1e-6,r
        print(name,r['events'][-1]['v'])
    print('Portable checks OK',info)


if __name__=='__main__':
    if len(sys.argv)>1:
        check(Path(sys.argv[1]))
    else:
        with TemporaryDirectory(dir=ROOT/'.run',prefix='便携测试 ') as folder:
            with ZipFile(ROOT/'release'/'OptiScope-Windows-x64.zip') as archive:
                assert archive.testzip() is None
                paths=archive.namelist()
                for suffix in ('notices/SOURCES.md', 'app/SOLVER_POLICY.md',
                               'highspy-1.15.1.dist-info/licenses/LICENSE.txt',
                               'highspy-1.15.1.dist-info/licenses/THIRD_PARTY_NOTICES.md',
                               'ortools-9.15.6755.dist-info/licenses/LICENSE'):
                    assert any(p.endswith('/'+suffix) for p in paths), suffix
                # MathOpt imports these protobuf parameter schemas. They contain no solver.
                schemas = {
                    'gurobi_pb2.py': 'bGmaAxGdRJGgEFFM0JtKqFss9SFYCqJ-y06n1Sud1lo',
                    'gurobi_pb2.pyi': 'TSe6JlZDvfzeBRwxNZYNWCFAev1rJH2gb1Rd1ZSRky8',
                    'xpress_pb2.py': 'bhtkRLwpR828z3W81-vwHBSNk751b5lCe3hOs4f7rkM',
                    'xpress_pb2.pyi': 'wno44F4oLt7O8F_9gL4z2I3JqE4__XbM3N2nxEMJiao',
                }
                prefix='OptiScope/runtime/packages/ortools/math_opt/solvers/'
                for filename in paths:
                    if filename.removeprefix(prefix) in schemas and filename.startswith(prefix):
                        digest=hashlib.sha256(archive.read(filename)).digest()
                        assert base64.urlsafe_b64encode(digest).decode().rstrip('=') == schemas[Path(filename).name]
                        continue
                    assert not any(k in filename.lower() for k in ('copt','gurobi','/xpress','cplex','mosek','private_runtime','paper.py')), filename
                    if filename=='OptiScope/runtime/packages/scipy/stats/_sobol_direction_numbers.npz':
                        continue  # SciPy's bundled Sobol sequence coefficients
                    assert not filename.endswith(('workspace.txt','.lic','.env','.npz','python-path.txt','self-test.txt'))
                archive.extractall(folder)
            binary=Path(folder)/'OptiScope'/'runtime'/'python.exe'
            env=dict(os.environ,PATH=str(Path(os.environ['SystemRoot'])/'System32'))
            subprocess.run([binary,'-B',Path(__file__).resolve(),folder],cwd=folder,env=env,check=True)
