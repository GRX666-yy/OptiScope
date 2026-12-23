"""Exercise the actual HTTP boundary and isolated solver subprocesses."""
from contextlib import contextmanager
import json
import os
import secrets
import socket
import threading
import time
import unittest
from unittest.mock import patch
import urllib.request
from urllib.error import HTTPError

import uvicorn
from online import create_app
from mobile_models import catalog, build_request, Invalid


@contextmanager
def running():
    keys = [secrets.token_urlsafe(24) for _ in range(2)]
    with patch.dict(os.environ, OPTISCOPE_TOKENS=",".join(keys), OPTISCOPE_ENABLE_COPT="1"):
        app = create_app()
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        server = uvicorn.Server(uvicorn.Config(app, log_level="error"))
        t = threading.Thread(target=server.run, kwargs=dict(sockets=[sock]), daemon=True)
        t.start()
        try:
            for _ in range(200):
                if server.started:
                    break
                time.sleep(.02)
            assert server.started
            yield "http://127.0.0.1:%d/v1" % sock.getsockname()[1], keys
        finally:
            server.should_exit = True
            t.join(5)


class Online(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        service = running()
        cls.base, cls.keys = service.__enter__()
        cls.addClassCleanup(service.__exit__, None, None, None)

    def call(self, path, body=None, owner=0, method=None, expected=200):
        headers = {} if owner is None else {"Authorization": "Bearer " + self.keys[owner]}
        headers["Content-Type"] = "application/json"
        req = urllib.request.Request(self.base+path, json.dumps(body).encode() if body is not None else None,
                                     headers, method=method)
        try:
            res = urllib.request.build_opener(urllib.request.ProxyHandler({})).open(req, timeout=5)
        except HTTPError as e:
            res = e
        with res:
            data = json.load(res)
            self.assertEqual(res.status, expected, data)
            return data

    def wait(self, path):
        for _ in range(300):
            j = self.call(path)
            if j["state"] not in ("queued", "running", "cancelling"):
                return j
            time.sleep(.06)
        self.fail("job timeout")

    def test_all_examples(self):
        for item in self.call("/catalog")["models"]:
            with self.subTest(item=item["id"]):
                payload = dict(id=item["id"], engine=item["engines"][0]["id"], budget_ms=2000)
                if item["hint"]:
                    payload["data"] = item["data"]
                j = self.call("/jobs", payload, expected=202)
                path = "/jobs/"+j["id"]
                self.call(path, owner=1, expected=404)
                self.call(path, owner=1, method="DELETE", expected=404)
                result = self.wait(path)
                self.assertEqual(result["state"], "done", result)
                self.assertTrue(result["events"])
                value = result["events"][-1].get("v")
                for model, answer in dict(ip2=20, assign=265, flow=21, cost=145, jobs=12).items():
                    if item["id"] == model:
                        self.assertAlmostEqual(value, answer)
                self.assertEqual(self.call("/jobs")["id"], j["id"])
                print(item["id"], result["status"], value, flush=True)
                if item["id"] == "jobs":
                    self.keys.reverse()  # split the suite over two independent quotas

    def test_access(self):
        self.call("/catalog", owner=None, expected=401)
        cat = self.call("/catalog")["models"]
        self.assertEqual(len(cat), 18)
        self.assertNotIn("unsupported_template", str(cat))
        self.assertNotIn("COPT", str(cat))
        self.call("/jobs", {"file": "x"}, expected=400)
        self.call("/jobs", {"model": "x"*32768}, expected=413)
        for change in (dict(id="unsupported_template"), dict(engine="copt"), dict(engine="gurobi"), dict(engine="local_untrusted"), dict(budget_ms=True), dict(budget_ms=60001),
                       dict(data={"n": 21}), dict(data={"n": 8, "file": "x"})):
            self.call("/jobs", dict(dict(id="queens", engine="auto", budget_ms=500), **change), expected=400)

    def test_cancel(self):
        payload = dict(id="assign", engine="auto", budget_ms=2000)
        path = "/jobs/"+self.call("/jobs", payload, expected=202)["id"]
        self.call("/jobs", payload, expected=409)
        self.call(path, method="DELETE")
        self.assertEqual(self.wait(path)["state"], "cancelled")

    def test_custom(self):
        data = dict(values=[9, 12, 10], weights=[[1, 2, 3]], capacities=[4])
        payload = dict(id="pack", engine="highs", data=data, budget_ms=3000)
        j = self.call("/jobs", payload, expected=202)
        self.assertEqual(self.wait("/jobs/"+j["id"])["events"][-1]["v"], 21)
        data["weights"] = [[3, 2]]
        self.call("/jobs", payload, expected=400)

    def test_config(self):
        with patch.dict(os.environ, OPTISCOPE_TOKENS=""):
            self.assertRaises(RuntimeError, create_app)
        self.assertEqual(len(catalog()), 18)
        for item in catalog():
            self.assertTrue({e['id'] for e in item['engines']} <= {'auto','highs'})
            for key in ('copt','gurobi','sdk_copt','alp','local_other'):
                with self.assertRaises(Invalid):
                    build_request(dict(id=item['id'],engine=key,budget_ms=100),catalog())
        for model in catalog():
            for engine in model["engines"]:
                build_request(dict(id=model["id"], engine=engine["id"], budget_ms=100), catalog())
        with self.assertRaises(Invalid):
            build_request(dict(id="ip2", engine="auto", budget_ms=1), catalog())
