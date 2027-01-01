import unittest
import json
import numpy as np
import app


def run(rows, objective='3x1+5x2', sense='max', n=2):
    return app.solve(dict(_simplex=dict(rows=rows, objective=objective, sense=sense, n=n)))


class SimplexTest(unittest.TestCase):
    def test_basic(self):
        result=run(['x <= 4','y≤6','3x+2y <= 18'])
        self.assertEqual(result['status'],'最优')
        self.assertEqual([f['x'] for f in result['frames']],[[0,0],[0,6],[2,6]])
        self.assertEqual([f['z'] for f in result['frames']],[0,30,36])
        json.dumps(result,allow_nan=False)
        for f,nxt in zip(result['frames'],result['frames'][1:]):
            i,j=f['row'],f['col']
            self.assertEqual(nxt['basis'][i],j)
            self.assertGreater(f['reduced'][j],0)
            self.assertEqual(f['ratios'][i],min(x for x in f['ratios'] if x is not None))
            a=np.array(f['table'])
            a[i]/=f['pivot']
            for k in range(len(a)):
                if k!=i:a[k]-=a[k,j]*a[i]
            np.testing.assert_allclose(a,nxt['table'])

    def test_phase_and_min(self):
        r=run(['-x - y <= -3','2x+y >= 4'],'2x + 3y + 7','min')
        self.assertEqual(r['frames'][0]['phase'],1)
        self.assertEqual(r['frames'][-1]['phase'],2)
        self.assertEqual(r['frames'][-1]['z'],13)
        self.assertEqual(r['frames'][-1]['x'],[3,0])
        self.assertTrue(all(not k.startswith('a') for k in r['frames'][-1]['names']))

    def test_redundancy(self):
        r=run(['x+y=3','2x+2y=6'],'x')
        self.assertIn('redundant',[f['action'] for f in r['frames']])
        self.assertEqual(r['frames'][-1]['z'],3)

    def test_status(self):
        r=run(['x >= 3','x <= 2'])
        self.assertEqual(r['status'],'不可行')
        self.assertGreater(r['frames'][-1]['aux'],0)
        for rows in [['x-y<=1'],['0=0']]:
            r=run(rows)
            self.assertEqual(r['status'],'无界')
            self.assertTrue(max(r['frames'][-1]['ray'])>0)
        self.assertEqual(run(['x+y<=4'],'0')['status'],'最优')

    def test_affine(self):
        r=run(['2(x+y) ≤ 6','x=1','x2>=1/2'],'0.5x + 1/2 y + 3')
        self.assertAlmostEqual(r['frames'][-1]['z'],4.5)
        r=run(['2x1+x2+x3<=4','x3<=2'],'3x3+x1',n=3)
        self.assertAlmostEqual(r['frames'][-1]['z'],7)
        self.assertEqual(run(['x+y<=1']*40)['status'],'最优')

    def test_invalid(self):
        for obj in ('x*y','x/y','x**2','x3','x;1','1/0','foo(1)','', 'x.__class__'):
            with self.assertRaises(ValueError):run(['x<=2'],obj)
        for rows in ([], ['x<2'], ['2x=1=2'], ['x+2y<=1']*41):
            with self.assertRaises(ValueError):run(rows)

    def test_worker(self):
        result=json.loads(app.execute({'_simplex':dict(n=2,sense='max',objective='x+y',rows=['x+y<=5'])}))
        self.assertEqual(result['frames'][-1]['z'],5)
