import itertools
import json
import unittest

from app import ROOT, solve

examples=list(json.loads((ROOT/'examples.json').read_text('utf8')).values())


def dot(a,b):
    return sum(x*y for x,y in zip(a,b,strict=True))


class ResearchModels(unittest.TestCase):
    def test_cuts(self):
        for k in (0,1,14,15):
            d=examples[k]
            r=solve(dict(model=d,mode='cuts'))
            if k in (14,15):
                self.assertGreaterEqual(len(r['cuts']),3)
            self.assertEqual(r['status'],'最优')
            feasible=[]
            for point in itertools.product(*[range((v[3] or 8)+1) for v in d['variables']]):
                if all(dot(a,point)<=b for a,op,b in d['constraints']):
                    feasible.append(point)
            for c in r['cuts']:
                self.assertGreater(dot(c['a'],c['before_x']),c['rhs']+1e-6)
                self.assertTrue(all(dot(c['a'],point)<=c['rhs'] for point in feasible))
                self.assertLessEqual(c['after'],c['before']+1e-6)
            self.assertAlmostEqual(max(dot(d['objective'],x) for x in feasible),r['events'][-1]['v'])
        d=json.loads((ROOT/'import-samples/cuts-8.json').read_text('utf8'))
        r=solve(dict(model=d,mode='cuts'))
        self.assertIn('slice_model',r)
        self.assertAlmostEqual(r['events'][-1]['v'],solve(dict(model=d))['events'][-1]['v'])

    def test_cut_status(self):
        r=solve(dict(model=examples[14],mode='cuts',cut_limit=1))
        self.assertEqual(len(r['cuts']),1)
        self.assertEqual(r['events'][-1]['v'],10)
        with self.assertRaises(ValueError):
            solve(dict(model=examples[2],mode='cuts'))
        d=dict(type='linear',sense='min',variables=[['x','I',0,8],['y','C',0,0.2]],
               objective=[1,1],constraints=[[[2,1],'>=',3.5]])
        r=solve(dict(model=d,mode='cuts'))
        self.assertAlmostEqual(r['events'][-1]['v'],2)
        self.assertTrue(all(c['a'][1]==0 for c in r['cuts']))

    def test_benders(self):
        d=examples[16]
        r=solve(dict(model=d))
        baseline=solve(dict(model=d,engine='highs'))
        self.assertEqual(r['status'],'最优')
        self.assertAlmostEqual(r['events'][-1]['v'],baseline['events'][-1]['v'])
        self.assertAlmostEqual(r['events'][-1]['v'],146)
        plans=[y for y in itertools.product([0,1],repeat=len(d['fixed'])) if any(y)]
        def shipping(y):
            return sum(q*min(row[j] for row,flag in zip(d['cost'],y) if flag) for j,q in enumerate(d['demand']))
        lb,ub=-float('inf'),float('inf')
        for e in r['events']:
            self.assertGreaterEqual(e['b']+1e-7,lb)
            self.assertLessEqual(e['v'],ub+1e-7)
            lb,ub=e['b'],e['v']
            self.assertLessEqual(lb,146+1e-7)
            self.assertGreaterEqual(ub,146-1e-7)
            self.assertAlmostEqual(shipping(e['x']),e['sub_cost'])
            for q,col in zip(d['demand'],zip(*e['ship'])):
                self.assertAlmostEqual(sum(col),q)
                self.assertAlmostEqual(dot(col,e['x']),q)
            if e.get('dual_cut'):
                c=e['dual_cut']
                self.assertAlmostEqual(c['constant']+dot(c['a'],e['x']),e['sub_cost'])
                for plan in plans:
                    self.assertLessEqual(c['constant']+dot(c['a'],plan),shipping(plan)+1e-6)
        early=solve(dict(model=dict(d,iterations=1)))
        self.assertEqual(early['status'],'迭代限制')
        self.assertGreater(early['events'][-1]['v'],early['events'][-1]['b'])

    def test_pricing(self):
        d=examples[17]
        r=solve(dict(model=d))
        width=d['width']
        sizes=d['sizes']
        patterns=[q for q in itertools.product(*(range(width//s+1) for s in sizes)) if dot(q,sizes)<=width]
        for e in r['events'][:-1]:
            self.assertAlmostEqual(1-e['reduced_cost'],max(dot(q,e['price']) for q in patterns))
            self.assertIn(tuple(e['pattern']),patterns)
            self.assertLessEqual(e['b'],47)
        self.assertAlmostEqual(r['events'][-2]['lp'],46.25)
        self.assertEqual(r['events'][-1]['v'],47)
        self.assertEqual(r['status'],'最优')
        truncated=solve(dict(model=dict(d,iterations=1)))
        self.assertEqual(truncated['status'],'可行')
        self.assertGreater(truncated['events'][-1]['v'],47)

    def test_highs_templates(self):
        for k in (4,6,7,8,9,10):
            with self.subTest(k=k):
                d=examples[k]
                a=solve(dict(model=d))
                b=solve(dict(model=d,engine='highs'))
                self.assertIn(b['status'],('最优','可行'))
                x=b['events'][-1]['x']
                if k==8:
                    for direction in (-1,0,1):
                        self.assertEqual(len(set(v+direction*i for i,v in enumerate(x))),d['n'])
                else:
                    self.assertAlmostEqual(a['events'][-1]['v'],b['events'][-1]['v'])
                if k==7:
                    for i,m,t,_ in b['meta']['tasks']:
                        self.assertLessEqual(x[i]+t,x[-1])
                        for j,other,p,_ in b['meta']['tasks']:
                            if j>i and m==other:
                                self.assertTrue(x[i]+t<=x[j] or x[j]+p<=x[i])

    def test_routes(self):
        import math
        for k in (11,12,13):
            d=examples[k]
            r=solve(dict(model=d,engine='highs',budget_ms=3000))
            last=r['events'][-1]
            self.assertTrue(last['x'])
            for e in r['events']:
                if not e['x']:
                    continue
                total=0
                self.assertEqual(sorted(j for p in e['routes'] for j in p[1:-1]),list(range(1,len(d['points']))))
                for v,path in enumerate(e['routes']):
                    clock=0
                    self.assertEqual(path[0],path[-1])
                    if 'demands' in d:
                        self.assertLessEqual(sum(d['demands'][i] for i in path),d['capacities'][v])
                    for u,j in zip(path,path[1:]):
                        travel=round(math.dist(d['points'][u],d['points'][j]))
                        total+=travel
                        if 'windows' in d:
                            lo,hi=d['windows'][j]
                            clock=max(clock+travel,lo)
                            self.assertLessEqual(clock,hi)
                self.assertAlmostEqual(total,e['v'])


if __name__=='__main__':
    unittest.main()
