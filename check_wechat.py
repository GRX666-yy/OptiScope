"""Run the mobile Page handlers against a short-lived loopback API."""
import os
from pathlib import Path
import subprocess
from test_online import running

if __name__ == "__main__":
    with running(bool(os.getenv("LAB_COPT"))) as (url, keys):
        subprocess.run(["node", "check_wechat.cjs"], cwd=Path(__file__).parent,
                       env=dict(os.environ, LAB_TEST_URL=url, LAB_TEST_KEY=keys[0]), check=True)
