"""Use real HiGHS/OR-Tools backends, never write into the user's profile."""
import base64
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import app
import external
import registry
import solver_hub as hub


class HubTests(unittest.TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder=Path(tmp.name)
        env=patch.dict(os.environ,OPTISCOPE_DESKTOP='1',LOCALAPPDATA=tmp.name)
        env.start()
        self.addCleanup(env.stop)
        cfg=patch.object(hub,'CFG',self.folder/'OptiScope'/'solvers-v1.json')
        cfg.start()
        self.addCleanup(cfg.stop)
        self.model=list(json.loads((app.ROOT/'examples.json').read_text('utf8')).values())[0]
        self.p=dict(name='试算 HiGHS',kind='adapter',path=str(app.ROOT/'highs_adapter.py'),types=['linear'])

    def test_registration_and_worker(self):
        key=hub.manage(dict(action='save',profile=self.p))['key']
        self.assertNotIn('path',registry.catalog()[key])
        res=json.loads(app.execute(dict(engine=key,model=self.model)))
        self.assertEqual(res['events'][-1]['v'],20)
        self.assertEqual(res['engine'],self.p['name'])
        with patch.dict(os.environ,OPTISCOPE_DESKTOP=''):
            self.assertNotIn(key,registry.catalog())
        hub.manage(dict(action='toggle',key=key))
        self.assertNotIn(key,registry.catalog())
        self.assertRaises(ValueError,hub.invoke,key,self.model)
        self.p['name']='重命名'
        hub.manage(dict(action='save',profile=self.p,key=key))
        self.assertEqual(registry.catalog()[key]['name'],'重命名')
        hub.manage(dict(action='remove',key=key))
        self.assertEqual(hub.read(),{})

    def test_sdk(self):
        p=hub.profile(dict(name='OR-Tools',kind='sdk_ortools',path=sys.executable))
        self.assertEqual(hub.probe(p)['objective'],265)
        self.assertRaises(ValueError,external.run,p,self.model)

    def test_retired_profiles(self):
        for kind in ('copt','sdk_copt','gurobi'):
            entry=dict(self.p,kind=kind,enabled=True)
            self.assertRaises(ValueError,hub.profile,entry)
            hub.write({'local_old':entry})
            self.assertNotIn('local_old',hub.menu())
            self.assertRaises(ValueError,hub.invoke,'local_old',self.model)
            self.assertRaises(ValueError,external.run,entry,self.model)
            self.assertRaises(ValueError,app.solve,dict(engine=kind,model=self.model))

    def test_io_mapping(self):
        # Use the existing SciPy adapter and exercise both transports.
        fn=self.folder/'现有 后端.py'
        fn.write_text("""import json,sys
from pathlib import Path
sys.path.insert(0,sys.argv[1])
import highs_adapter
files=len(sys.argv)>2
data=json.loads(Path(sys.argv[2]).read_text('utf8') if files else sys.stdin.buffer.read())
out={}
out['state']=highs_adapter.solve(data,lambda tag,**kw:out.update(solution=kw))
text=json.dumps(out)
if files:
    Path(sys.argv[3]).write_text(text)
else:
    print(text)
""",encoding='utf8')
        for kind in ('files','stdio'):
            p=hub.profile(dict(self.p,kind=kind,path=str(fn),
                fields=dict(x='solution.x',v='solution.v',b='solution.b',status='state'),
                args=[str(app.ROOT)]+(['{input}','{output}'] if kind=='files' else [])))
            self.assertEqual(hub.probe(p)['objective'],20)

    def test_bad_data(self):
        self.assertRaises(ValueError,hub.profile,dict(self.p,path='bad.exe'))
        self.assertRaises(ValueError,hub.profile,dict(self.p,types=[]))
        self.assertRaises(ValueError,hub.profile,dict(self.p,kind='shell'))
        for invalid in [dict(x=[2]),dict(x=[8,8]),dict(x=[4,0],v=99),dict(x=[0,float('nan')])]:
            self.assertRaises(ValueError,external.result,self.p,self.model,invalid,.5)
        self.assertRaises(ValueError,external.lp_text,dict(self.model,objective=['stop',1]))

    def test_private_pipe(self):
        p=subprocess.Popen([sys.executable,'-B','app.py','--desktop'],cwd=app.ROOT,
                           stdin=subprocess.PIPE,stdout=subprocess.PIPE)
        try:
            self.assertTrue(p.stdout.readline().startswith(b'http://127.0.0.1:'))
            for i,action in enumerate(['scan','test','save','scan']):
                packet=dict(action=action,id=i,profile=self.p)
                p.stdin.write(base64.b64encode(json.dumps(packet).encode())+b'\n')
                p.stdin.flush()
                result=json.loads(p.stdout.readline())
                self.assertEqual(result['id'],i)
                self.assertNotIn('error',result)
                if i==1:
                    self.assertEqual(result['data']['objective'],20)
                if i==3:
                    self.assertEqual(len(result['data']['saved']),1)
        finally:
            p.kill()
            p.communicate()
