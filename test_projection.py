import unittest

from projection import project


class ProjectionTests(unittest.TestCase):
    def setUp(self):
        self.model = dict(variables=[[s, 'C', 0, 1] for s in 'xyzw'],
                          constraints=[[[1, 1, 0, -1], '<=', 0], [{'2':1, '3':1}, '<=', 1]])

    def run_case(self, axes, **kw):
        return project(dict(model=self.model, axes=axes, **kw))

    def test_tetrahedron_and_triangle(self):
        for axes, measure in [([1,0], .5), ([2,0,1], 1/6)]:
            out = self.run_case(axes)
            self.assertTrue(out['verified'])
            self.assertAlmostEqual(out['measure'], measure)
            self.assertEqual(len(out['points']), len(axes)+1)
            for p, w in zip(out['points'], out['witnesses']):
                x, y, z, h = (dict(zip(axes+out['hidden'], p+w))[i] for i in range(4))
                self.assertLessEqual(x+y, h+1e-7)
                self.assertLessEqual(z+h, 1+1e-7)

    def test_hidden_branch_and_cut(self):
        out = self.run_case([0,1], path=[[3, '<=', .5]], cuts=[{'a':[0,0,0,1],'rhs':.25}])
        self.assertAlmostEqual(out['measure'], .25**2/2)
        self.assertEqual(self.run_case([0,1],path=[[3,'<=',0]])['rank'], 0)
        self.assertEqual(self.run_case([0,1],path=[[3,'>=',2]])['status'], 'empty')

    def test_affine_hull_and_free_variable(self):
        self.model['constraints'] = [[[1,-1,0,0], '=', 0]]
        self.model['variables'][3] = ['w','C',None,None]
        self.assertEqual(self.run_case([0,1])['rank'], 1)
        self.assertEqual(self.run_case([0,1,2])['rank'], 2)
        self.assertEqual(self.run_case([2,3])['status'], 'unbounded')
        with self.assertRaises(ValueError):
            self.run_case([1,1])

    def test_binary_relaxation_and_budget(self):
        self.model['variables'][0] = ['x','B',None,None]
        self.model['constraints'] = [[[0,0,0,1], '<=', .7]]
        self.assertAlmostEqual(self.run_case([0,1,2])['measure'], 1)
        out = project(dict(model=self.model,axes=[0,1,2]), max_calls=6)
        self.assertFalse(out['verified'])
        self.assertEqual(out['calls'], 6)

    def test_high_dimensional_convex_combinations(self):
        # Known projection: x = sum(t_i * p_i), t >= 0, sum(t_i) = 1.
        import numpy as np
        from scipy.spatial import ConvexHull
        rng = np.random.default_rng(2026)
        for dim in (2, 3):
            points = rng.normal(size=(18, dim))
            variables = [['v'+str(i),'C',None,None] for i in range(dim)]
            variables += [['t'+str(i),'C',0,1] for i in range(len(points))]
            rows = [[[0]*dim + [1]*len(points), '=', 1]]
            for j, axis in enumerate(np.eye(dim)):
                rows.append([axis.tolist() + (-points[:,j]).tolist(), '=', 0])
            self.model = dict(variables=variables, constraints=rows)
            out = self.run_case(list(reversed(range(dim))))
            hull = ConvexHull(points)
            self.assertTrue(out['verified'])
            self.assertEqual(len(out['points']), len(hull.vertices))
            self.assertAlmostEqual(out['measure'], hull.volume, places=7)
