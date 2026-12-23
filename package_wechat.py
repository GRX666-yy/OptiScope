"""Export only the files needed by each side of the mobile deployment."""
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from mobile_models import EXAMPLES, TITLES

ROOT = Path(__file__).resolve().parent
OUT = ROOT / "release"
CLIENT = [
    "wechat/project.config.json", "wechat/miniprogram/app.js", "wechat/miniprogram/app.json",
    "wechat/miniprogram/app.wxss", "wechat/miniprogram/config.js", "wechat/miniprogram/api.js",
    "wechat/miniprogram/view.js", "wechat/miniprogram/sitemap.json",
    *["wechat/miniprogram/pages/lab/index." + ext for ext in ("wxml", "json", "js")],
]
SERVER = [
    "app.py", "online.py", "mobile_models.py", "limits.py", "progress.py", "registry.py",
    "adapters.py", "knapsack.py", "highs_adapter.py", "linear.py", "methods.py", "highs_templates.py",
    "requirements-online.txt", "deploy/Dockerfile", "deploy/Dockerfile.dockerignore",
    "deploy/Caddyfile", "deploy/compose.yaml", "Start-Online.cmd", "test_online.py",
]


def export():
    OUT.mkdir(exist_ok=True)
    for name, files in (("WeChat", CLIENT), ("Server", SERVER)):
        path = OUT / ("OptiScope-" + name + ".zip")
        with ZipFile(path, "w", ZIP_DEFLATED) as package:
            for file in files + ["ONLINE.md"]:
                package.write(ROOT / file, file)
            if name == "Server":
                models = {k: EXAMPLES[k] for k in TITLES.values()}
                package.writestr("examples.json", json.dumps(models, ensure_ascii=False))
                config = json.loads((ROOT/"solvers.json").read_text("utf8"))
                if config["highs"]["module"] != "highs_adapter":
                    raise ValueError("Unexpected HiGHS module")
                package.writestr("solvers.json", json.dumps({"highs": config["highs"]}))
        with ZipFile(path) as check:
            if check.testzip() is not None:
                raise ValueError("Corrupt archive")
            print(path.name, len(check.namelist()), "files")


if __name__ == "__main__":
    export()
