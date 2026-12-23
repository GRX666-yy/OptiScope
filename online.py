"""Single-process, private lab job API. Run behind an HTTPS proxy."""
import asyncio
import hmac
import json
import os
import secrets
import threading
import time
from collections import deque
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager, suppress

from starlette.applications import Starlette
from starlette.responses import JSONResponse
from starlette.routing import Route

from app import execute
from mobile_models import Invalid, build_request, catalog

KEEP_SECONDS = 900
BODY_LIMIT = 32768
ACTIVE = {"queued", "running", "cancelling"}


def compact(event):
    return {k: event[k] for k in ("t", "tag", "x", "v", "b", "lp", "routes", "iteration") if k in event}


class Job:
    def __init__(self, owner, payload, lock):
        self.lock = lock
        self.id = secrets.token_urlsafe(18)
        self.owner = owner
        self.stop = threading.Event()
        self.created = time.monotonic()
        self.finished = None
        self.output = dict(id=self.id, state="queued", model=payload["id"],
                           engineId=payload["engine"], budget_ms=payload["budget_ms"], events=[])

    def snapshot(self):
        return dict(self.output, elapsed_ms=round(((self.finished or time.monotonic()) - self.created)*1000))

    def solve(self, req):
        def report(packet):
            if self.stop.is_set():
                raise InterruptedError()
            e = json.loads(packet).get("event")
            if e:
                with self.lock:
                    self.output["events"] = [compact(e)]

        result = {}
        try:
            with self.lock:
                if self.stop.is_set():
                    return
                self.output["state"] = "running"
            data = json.loads(execute(req, report))
            if "error" in data:
                raise ValueError()
            events = data["events"]
            # Always retain the first and last solution, even with many callbacks.
            indices = range(len(events)) if len(events) <= 80 else [round(i*(len(events)-1)/79) for i in range(80)]
            result = dict(state="done", engine=data["engine"], status=data["status"],
                          names=data.get("names", []), events=[compact(events[i]) for i in indices],
                          count=len(events), points=req["model"].get("points"),
                          tasks=data.get("meta", {}).get("tasks"))
        except Exception:
            result = dict(state="failed", message="求解失败，请检查参数及服务端求解器环境")
        finally:
            with self.lock:
                self.finished = time.monotonic()
                if self.stop.is_set():
                    result = dict(state="cancelled", events=[])
                self.output.update(result)


def create_app():
    keys = [s.strip() for s in os.getenv("OPTISCOPE_TOKENS", "").split(",") if s.strip()]
    if not keys or any(len(k) < 24 or not k.isascii() or not k.isprintable() for k in keys):
        raise RuntimeError("请为 OPTISCOPE_TOKENS 设置至少 24 位的随机访问码")
    models = catalog(os.getenv("OPTISCOPE_ENABLE_COPT") == "1")
    jobs = {}
    lock = threading.RLock()
    recent = [deque() for _ in keys]
    pool = ThreadPoolExecutor(max_workers=2)

    async def reap():
        while True:
            await asyncio.sleep(30)
            with lock:
                for key, job in list(jobs.items()):
                    if job.finished and time.monotonic() - job.finished >= KEEP_SECONDS:
                        del jobs[key]

    @asynccontextmanager
    async def lifespan(app):
        cleanup = asyncio.create_task(reap())
        try:
            yield
        finally:
            cleanup.cancel()
            with suppress(asyncio.CancelledError):
                await cleanup
            for job in jobs.values():
                job.stop.set()
            pool.shutdown(wait=True, cancel_futures=True)

    def reply(body, code=200):
        return JSONResponse(body, code, headers={"Cache-Control": "no-store"})

    def error(message, code):
        return reply(dict(message=message), code)

    async def api(request):
        auth = request.headers.get("authorization", "").encode("latin1")
        owner = next((i for i, k in enumerate(keys)
                      if hmac.compare_digest(auth, ("Bearer "+k).encode("ascii"))), None)
        if owner is None:
            return error("访问码无效，请重新连接", 401)
        if request.url.path == "/v1/catalog":
            return reply(dict(models=models))
        if request.method == "POST":
            raw = bytearray()
            async for part in request.stream():
                if len(raw) + len(part) > BODY_LIMIT:
                    return error("数据超过 32 KB", 413)
                raw.extend(part)
            try:
                body = json.loads(raw.decode("utf8"))
                req = build_request(body, models)
            except Invalid as exc:
                return error(str(exc), 400)
            except (ValueError, RecursionError):
                return error("请输入有效 JSON 数据", 400)
            with lock:
                now = time.monotonic()
                active = [j for j in jobs.values() if j.output["state"] in ACTIVE]
                if any(j.owner == owner for j in active):
                    return error("已有任务正在运行，请通过最近任务查看", 409)
                times = recent[owner]
                while times and now - times[0] >= 60:
                    times.popleft()
                if len(times) >= 12 or len(active) >= 8 or len(jobs) >= 256:
                    return error("任务较多，请稍后重试", 429)
                job = Job(owner, body, lock)
                jobs[job.id] = job
                times.append(now)
                pool.submit(job.solve, req)
                return reply(job.snapshot(), 202)
        with lock:
            ident = request.path_params.get("ident")
            job = (jobs.get(ident) if ident else
                   next((j for j in reversed(jobs.values()) if j.owner == owner), None))
            if not job or job.owner != owner:
                return error("没有可用任务，结果保留约 15 分钟", 404)
            if request.method == "DELETE" and job.output["state"] in ACTIVE:
                job.stop.set()
                job.output["state"] = "cancelling"
            return reply(job.snapshot())

    return Starlette(routes=[
        Route("/v1/catalog", api), Route("/v1/jobs", api, methods=["POST", "GET"]),
        Route("/v1/jobs/{ident}", api, methods=["GET", "DELETE"])
    ], lifespan=lifespan)


if __name__ == "__main__":
    import uvicorn
    if not os.environ.get("OPTISCOPE_TOKENS"):
        os.environ["OPTISCOPE_TOKENS"] = secrets.token_urlsafe(24)
        print("Local development access code:", os.environ["OPTISCOPE_TOKENS"], flush=True)
    uvicorn.run(create_app(), host="127.0.0.1", port=8787, access_log=False)
