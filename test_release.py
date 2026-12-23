import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import alp_adapter
import app
import updates


class ReleaseChecks(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        context = patch.multiple(updates, VERSION='1.5.0', PREFS=Path(tmp.name)/'prefs.json', last_attempt=None,
                                 latest=None, failed=False)
        context.start()
        self.addCleanup(context.stop)

    def test_versions(self):
        self.assertGreater(updates.version('v1.10.0'),updates.version('1.9.9'))
        for tag in ('v2.0.0-rc1','1.6','v1.9.0/extra',None,'<script>'):
            with self.assertRaises(ValueError):
                updates.version(tag)

    def test_updates(self):
        with patch('updates.fetch',side_effect=['1.6.0','1.7.0']) as fetch:
            self.assertTrue(updates.handle(dict(action='auto'))['notify'])
            updates.handle(dict(action='dismiss',version='1.6.0'))
            self.assertFalse(updates.handle(dict(action='auto'))['notify'])
            self.assertEqual(fetch.call_count,1)
            updates.last_attempt=None
            self.assertTrue(updates.handle(dict(action='auto'))['notify'])
            updates.handle(dict(action='configure',auto=False))
            updates.last_attempt=None
            self.assertFalse(updates.handle(dict(action='auto'))['notify'])
            self.assertEqual(fetch.call_count,2)
        with patch('updates.fetch',side_effect=TimeoutError):
            self.assertTrue(updates.handle(dict(action='manual'))['failed'])
        self.assertFalse(updates.preferences()['auto'])

    def test_old_version(self):
        with patch('updates.fetch',return_value='1.4.0'):
            self.assertFalse(updates.handle(dict(action='manual'))['newer'])

    def test_release_metadata(self):
        with patch('urllib.request.urlopen') as get:
            response=get.return_value.__enter__.return_value
            response.geturl.return_value=updates.URL
            for draft,preview in [(True,False),(False,True),(False,False)]:
                response.read.return_value=json.dumps(dict(tag_name='v2.0.0',draft=draft,
                                                          prerelease=preview)).encode()
                if draft or preview:
                    self.assertRaises(ValueError,updates.fetch)
                else:
                    self.assertEqual(updates.fetch(),'2.0.0')
            self.assertEqual(get.call_args.args[0].full_url,updates.URL)
            self.assertIsNone(get.call_args.args[0].data)


class Backpacks(unittest.TestCase):
    def test_missing_solver(self):
        with patch('alp_adapter.available',return_value=False):
            self.assertEqual(alp_adapter.demos(),{})
            self.assertRaises(ValueError,app.solve,dict(engine='alp',model=dict(type='knapsack')))
        self.assertRaises(ValueError,app.solve,dict(engine='alp',model=dict(type='linear')))

    @unittest.skipUnless(alp_adapter.available(),'Windows release module required')
    def test_custom(self):
        d=dict(type='knapsack',values=[10,7,3,2],weights=[[2,3,2,1],[1,2,4,2]],capacities=[4,5])
        for ms in [1,50,200]:
            r=app.solve(dict(model=d,engine='alp',budget_ms=ms))
            self.assertEqual(r['status'],'可行')
            for item in r['events']:
                self.assertEqual(sum(a*b for a,b in zip(item['x'],d['values'])),item['v'])
                for row,c in zip(d['weights'],d['capacities']):
                    self.assertLessEqual(sum(a*b for a,b in zip(item['x'],row)),c)
        for invalid in [dict(capacities=[0,1]),dict(weights=[[1]]),dict(seed=-1)]:
            self.assertRaises(ValueError,app.solve,dict(model={**d,**invalid},engine='alp'))
