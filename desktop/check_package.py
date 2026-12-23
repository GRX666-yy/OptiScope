"""Run the shipped backend with an isolated search path and no global Python."""
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile
import json
import base64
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
    assert info['portable'] and not info['copt'], info
    assert all(Path(s).is_relative_to(home) for s in sys.path), sys.path
    cases = json.loads((home/'app'/'examples.json').read_text('utf8'))
    checked = 0
    for name,d in cases.items():
        if d.get('mode')=='cuts' or d['type'] in ('stock','facility'):
            continue
        body = dict(model=d, engine='highs' if d['type']=='linear' else 'auto')
        r = app.solve(body)
        assert r['events'] and r['status'] in ('最优','可行'), (name,r['status'])
        if d['type']=='linear':
            tree=app.solve(dict(body,mode='teach',strategy='best_bound'))
            assert tree['teaching']['solver']=='HiGHS'
            assert abs(tree['events'][-1]['v']-r['events'][-1]['v'])<1e-6
        checked += 1
    assert checked==14
    model=json.loads((ROOT/'import-samples'/'projection-4.json').read_text('utf8'))
    for axes,expected in [([0,1], .5), ([0,1,2], 1/6)]:
        out=json.loads(app.execute({'_project':{'model':model,'axes':axes}}))
        assert out.get('verified') and abs(out['measure']-expected)<1e-8, out
    print('Verified triangle and tetrahedron in standalone runtime')
    for name,fmt in [('copt.mps','mps'),('same.math.pb','math'),('same.mp.pb','mp'),('same.cp.pbtxt','cp')]:
        data = (ROOT/'import-samples'/name).read_bytes()
        req = dict(file=base64.b64encode(data).decode('ascii'),format=fmt,text=fmt=='cp',
                   engine='auto' if fmt=='cp' else 'highs')
        r=json.loads(app.execute(req))
        assert r.get('status')=='最优',r
        print(name,r['events'][-1]['v'])
    print('Portable checks OK',info)


if __name__=='__main__':
    if len(sys.argv)>1:
        check(Path(sys.argv[1]))
    else:
        with TemporaryDirectory(dir=ROOT/'.run',prefix='便携测试 ') as folder:
            with ZipFile(ROOT/'release'/'OptiScope-Windows-x64.zip') as archive:
                for filename in archive.namelist():
                    if filename=='OptiScope/runtime/packages/scipy/stats/_sobol_direction_numbers.npz':
                        continue  # SciPy's bundled Sobol sequence coefficients
                    assert not filename.endswith(('workspace.txt','.lic','.env','.npz','python-path.txt','self-test.txt'))
                archive.extractall(folder)
            binary=Path(folder)/'OptiScope'/'runtime'/'python.exe'
            env=dict(os.environ,PATH=str(Path(os.environ['SystemRoot'])/'System32'))
            subprocess.run([binary,'-B',Path(__file__).resolve(),folder],cwd=folder,env=env,check=True)
