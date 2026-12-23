import unittest
import tempfile
from pathlib import Path
import json
import base64

from adapters import export_model
from app import solve, ROOT


def imported(path,fmt):
    return solve(dict(file=base64.b64encode(path.read_bytes()).decode(),format=fmt,text=path.suffix=='.pbtxt'))


class Verify(unittest.TestCase):
    def test_limits(self):
        from limits import request_budget, watchdog, milliseconds, MAX_MS
        for bad in [True, False, None, 0, -1, 1.5, '10', MAX_MS + 1, float('inf')]:
            with self.subTest(value=bad), self.assertRaises(ValueError):
                milliseconds(bad)
        for ms in [1, 1050, 36000, MAX_MS]:
            self.assertEqual(milliseconds(ms), ms)
            self.assertGreater(watchdog(ms), ms/1000)
        self.assertEqual(request_budget(dict(model=dict(type='routing'))), 5000)
        self.assertEqual(request_budget(dict(model=dict(type='knapsack',budget_ms=2000))), 2000)
        self.assertEqual(request_budget(dict(model=dict(type='linear',budget_ms=15),budget_ms=20000)), 20000)

    def test_import_limits(self):
        from unittest.mock import patch
        files = ROOT/'import-samples'
        for name,fmt in [('copt.lp','lp'),('copt.mps','mps'),('same.mp.pb','mp'),('same.math.pb','math')]:
            for engine in ('auto','highs'):
                with self.subTest(name=name,engine=engine):
                    req=dict(format=fmt,file=base64.b64encode((files/name).read_bytes()).decode(),
                             budget_ms=45250,engine=engine,text=False)
                    self.assertEqual(solve(req)['geom']['budget_ms'],45250)
        with patch('adapters.solve_cp') as cp:
            solve(dict(format='cp',text=True,budget_ms=45250,
                       file=base64.b64encode((files/'same.cp.pbtxt').read_bytes()).decode()))
            self.assertEqual(cp.call_args.kwargs['budget_ms'],45250)

    def test_examples(self):
        for name,d in json.loads((ROOT/'examples.json').read_text('utf8')).items():
            with self.subTest(name=name):
                r=solve(dict(model=d))
                self.assertIn(r['status'],['最优','可行'])
                json.dumps(r,allow_nan=False)
                if d['type']=='linear':
                    for extra in (dict(mode='teach'),dict(engine='highs')):
                        q=solve(dict(model=d,**extra))
                        self.assertAlmostEqual(q['events'][-1]['v'],r['events'][-1]['v'])
                if d['type']=='routing':
                    stops=[i for path in r['events'][-1]['routes'] for i in path[1:-1]]
                    self.assertEqual(sorted(stops),list(range(1,len(d['points']))))

    def test_mp_formats(self):
        from ortools.linear_solver import pywraplp
        s=pywraplp.Solver.CreateSolver('SCIP')
        x=s.IntVar(0,10,'x')
        y=s.NumVar(0,9,'y')
        s.Add(x+y<=4.5)
        s.Maximize(2*x+y+3)
        s.Solve()
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/'example'
            for fmt,body in [('lp',s.ExportModelAsLpFormat(False)),('mps',s.ExportModelAsMpsFormat(False,False)),('mp',None)]:
                with self.subTest(fmt=fmt):
                    if body:
                        path=p.with_suffix('.'+fmt)
                        path.write_text(body,encoding='utf8')
                    else:
                        path=export_model(s,p)
                    r=imported(path,fmt)
                    self.assertAlmostEqual(r['events'][-1]['v'],s.Objective().Value())

    def test_math(self):
        from ortools.math_opt.python import mathopt as math
        s=math.Model()
        x=s.add_binary_variable(name='x')
        y=s.add_variable(lb=0,ub=6,name='y')
        s.add_linear_constraint(3*x+y>=4)
        s.minimize(2*x+y+1)
        with tempfile.TemporaryDirectory() as tmp:
            r=imported(export_model(s,Path(tmp)/'example'),'math')
            self.assertAlmostEqual(r['events'][-1]['v'],4)

    def test_cp(self):
        from ortools.sat.python import cp_model
        s=cp_model.CpModel()
        x=[s.new_int_var(0,6,'q'+str(i)) for i in range(4)]
        s.add_all_different(x)
        b=s.new_bool_var('b')
        s.add(x[0]>=4).only_enforce_if(b)
        s.add(b==1)
        s.minimize(sum(x))
        import contextlib
        with tempfile.TemporaryDirectory() as tmp,contextlib.chdir(tmp):
            for ext in ['.pbtxt','.pb']:
                path=Path('test'+ext)
                self.assertTrue(s.export_to_file(str(path)))
                r=imported(path,'cp')
                self.assertEqual(r['events'][-1]['v'],7)
                self.assertEqual(r['status'],'最优')

    def test_teaching_order_and_bound(self):
        base=list(json.loads((ROOT/'examples.json').read_text('utf8')).values())[0]
        orders=set()
        for strategy in ['bfs','dfs','best_bound']:
            for sense,sign in [('max',1),('min',-1)]:
                model=dict(base,sense=sense,objective=[sign*v for v in base['objective']])
                r=solve(dict(mode='teach',model=model,strategy=strategy,node_limit=5000))
                self.assertEqual(r['status'],'最优')
                self.assertEqual(r['teaching']['open_nodes'],0)
                self.assertAlmostEqual(r['events'][-1]['v'],20*sign)
                seen=set()
                for event in r['events'][:-1]:
                    self.assertTrue(event['parent'] is None or event['parent'] in seen)
                    seen.add(event['id'])
                    self.assertGreaterEqual(event['b']*sign+1e-7,20)
                orders.add(tuple(e['id'] for e in r['events'][:-1]))
        self.assertGreaterEqual(len(orders),3)

    def test_node_limits(self):
        d=json.loads((ROOT/'import-samples/tree-16.json').read_text('utf8'))
        for cap in (1,245):
            r=solve(dict(model=d,mode='teach',node_limit=cap))
            self.assertEqual(r['nodes'],cap)
            self.assertEqual(r['status'],'节点限制')
            self.assertGreater(r['teaching']['open_nodes'],0)
            self.assertAlmostEqual(r['events'][-1]['b'],7.5)
        for bad in [0,5001,True,3.5]:
            with self.assertRaises(ValueError):
                solve(dict(model=d,mode='teach',node_limit=bad))
        with self.assertRaises(ValueError):
            solve(dict(model=d,mode='teach',strategy='unknown'))

    def test_no_solution(self):
        d=dict(type='linear',sense='max',variables=[['x','C',0,None]],objective=[1],constraints=[])
        for state,rows in [('无界',[]),('不可行',[[[1],'<=',-1]])]:
            d['constraints']=rows
            for key in ['auto','highs']:
                self.assertEqual(solve(dict(engine=key,model=d))['status'],state)


if __name__=='__main__':
    unittest.main()
