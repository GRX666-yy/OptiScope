"""Local release notifications. Only the fixed public metadata URL is queried."""
import json
import os
from pathlib import Path
import re
import threading
import time
import tempfile
import urllib.request

VERSION = '1.6.0'
URL = 'https://api.github.com/repos/GRX666-yy/OptiScope/releases/latest'
HOME = Path(os.environ.get('OPTISCOPE_DESKTOP_DATA') or
            Path(os.environ.get('LOCALAPPDATA', Path.home()))/'OptiScope')
PREFS = HOME/'release-notifications.json'
LOCK = threading.Lock()
last_attempt = None
latest = None
failed = False


def version(tag):
    if not isinstance(tag,str) or not re.fullmatch(r'v?[0-9]{1,6}\.[0-9]{1,6}\.[0-9]{1,6}',tag):
        raise ValueError('Invalid version')
    return tuple(map(int,tag.removeprefix('v').split('.')))


def release():
    req=urllib.request.Request(URL,headers={'User-Agent':'OptiScope-update-check',
                                          'Accept':'application/vnd.github+json'})
    with urllib.request.urlopen(req,timeout=5) as response:
        if response.geturl()!=URL:
            raise ValueError('Unexpected release source')
        obj=json.loads(response.read(256*1024))
    if not isinstance(obj,dict) or obj.get('draft') is not False or obj.get('prerelease') is not False:
        raise ValueError('Not a stable release')
    tag=obj.get('tag_name')
    version(tag)
    return obj


def fetch():
    return release()['tag_name'].removeprefix('v')


def preferences():
    try:
        data=json.loads(PREFS.read_text('utf8'))
        if type(data) is dict and isinstance(data.get('auto'),bool):
            return dict(auto=data['auto'],dismissed=data.get('dismissed'))
    except FileNotFoundError:
        return dict(auto=True,dismissed=None)
    except (OSError, ValueError):
        pass
    return dict(auto=False,dismissed=None)


def save(prefs):
    PREFS.parent.mkdir(parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile(dir=PREFS.parent,delete=False) as tmp:
        tmp.write(json.dumps(prefs).encode())
    Path(tmp.name).replace(PREFS)


def handle(request):
    global last_attempt,latest,failed
    action=request.get('action')
    with LOCK:
        prefs=preferences()
        if action=='configure' and type(request.get('auto')) is bool:
            prefs['auto']=request['auto']
            save(prefs)
        elif action=='dismiss' and latest and request.get('version')==latest:
            prefs['dismissed']=latest
            save(prefs)
        elif action not in ('status','manual','auto'):
            raise ValueError('Invalid update action')
        now=time.monotonic()
        if action=='manual' or (action=='auto' and prefs['auto']):
            if last_attempt is None or now-last_attempt >= (10 if action=='manual' else 295):
                last_attempt=now
                try:
                    latest=fetch()
                    failed=False
                except (OSError, ValueError, TimeoutError):
                    failed=True
        newer=bool(latest and version(latest)>version(VERSION))
        return dict(current=VERSION,auto=prefs['auto'],latest=latest,newer=newer,failed=failed,
                    notify=newer and prefs['auto'] and prefs['dismissed']!=latest)
