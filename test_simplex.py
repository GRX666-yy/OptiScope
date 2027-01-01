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

    def test_manual(self):
        base=dict(n=2,sense='max',objective='3x+5y',rows=['x<=4','y<=6','3x+2y<=18'])
        for method in ['primal','dual']:
            result=app.solve(dict(_simplex=dict(base,method=method)))
            for i,f in enumerate(result['frames']):
                for row,col in f['choices']:
                    alt=app.solve(dict(_simplex=dict(base,method=method,pivots=[[i,row,col]])))
                    self.assertTrue(alt['frames'][i]['manual'])
                    self.assertEqual(alt['frames'][i+1]['basis'][row],col)
                    self.assertAlmostEqual(alt['frames'][-1]['z'],36)
            for wrong in [[[0,2,0]],[[88,0,1]],[[0,-1,1]],[[0,1,1],[0,1,1]]]:
                with self.assertRaises(ValueError):
                    app.solve(dict(_simplex=dict(base,method=method,pivots=wrong)))

    def test_prices(self):
        for method in ['primal','dual']:
            def lp(k):
                return app.solve(dict(_simplex=dict(n=2,method=method,sense='max',objective='3x+5y+4',
                                 rows=['x<=4','y<='+str(k),'3x+2y<=18'])))
            res=lp(6)['sensitivity']
            self.assertEqual(res['rhs'][1]['limits'],[3,9])
            self.assertEqual(res['objective'][0]['limits'],[0,7.5])
            self.assertEqual(res['objective'][1]['limits'],[2,None])
            for k in [3,5,6.5,7,9]:
                self.assertAlmostEqual(lp(k)['frames'][-1]['z'],40+res['rhs'][1]['price']*(k-6))
            self.assertNotAlmostEqual(lp(10)['frames'][-1]['z'],52)
            json.dumps(res,allow_nan=False)
        self.assertIsNone(run(['x=2','2x=4'],'x')['sensitivity']['rhs'])

    def test_dual(self):
        def dual(rows,c='2x+3y'):
            return app.solve(dict(_simplex=dict(n=2,sense='min',method='dual',objective=c,rows=rows)))
        for rows in [['x+y>=3','2x+y>=4'],['-x-y<=-3','2x+y>=4'],['x+y=3','2x+y>=4']]:
            r=dual(rows)
            self.assertEqual(r['frames'][-1]['z'],6)
            self.assertEqual(r['sensitivity']['rhs'][0]['price'],-2 if rows[0].startswith('-') else 2)
            for f in r['frames'][:-1]:
                self.assertTrue(f['dual'])
                self.assertLessEqual(max(f['reduced']),1e-8)
                self.assertLess(f['pivot'],0)
                self.assertLess(f['table'][f['row']][-1],0)
                self.assertEqual(f['ratios'][f['col']],min(x for x in f['ratios'] if x is not None))
        self.assertEqual(dual(['x>=4','x<=2'])['status'],'不可行')
        self.assertEqual(dual(['x>=2'],'-x')['status'],'无界')
        self.assertEqual(dual(['x>=2'],'-x')['frames'][-1]['dual'],False)
