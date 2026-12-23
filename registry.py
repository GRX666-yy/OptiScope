"""Solver plugin protocol. Only modules named by local solvers.json can run."""
import importlib
import os
from progress import EventLog
import json
from pathlib import Path
from time import perf_counter

CONFIG=json.loads(Path(__file__).with_name('solvers.json').read_text('utf8'))

# Retain custom module registrations without overwriting newer bundled adapters.
ORIGINAL = None
if os.getenv("OPTISCOPE_BASE_APP"):
    import sys
    ORIGINAL = Path(os.environ["OPTISCOPE_BASE_APP"])
    previous = ORIGINAL/'solvers.json'
    if previous.is_file():
        for key, value in json.loads(previous.read_text('utf-8-sig')).items():
            CONFIG.setdefault(key, value)
    sys.path.append(str(ORIGINAL))


def catalog():
    if os.getenv("OPTISCOPE_DESKTOP")=="1":
        import solver_hub
        return {**CONFIG, **solver_hub.menu()}
    return CONFIG


def run(key,d):
    if key.startswith('local_') and key not in CONFIG and os.getenv("OPTISCOPE_DESKTOP")=="1":
        import solver_hub
        return solver_hub.invoke(key,d)
    plugin=CONFIG[key]
    if d['type'] not in plugin['types']:
        raise ValueError('此求解器不支持当前模型类型')
    solve=importlib.import_module(plugin['module']).solve
    events=EventLog()
    names=[v[0] or 'x'+str(i) for i,v in enumerate(d.get('variables',[]))]
    start=perf_counter()
    def emit(tag,*,x=(),v=None,b=None,t=None,**extra):
        events.append(dict(tag=tag,x=list(x),v=v,b=b,t=perf_counter()-start if t is None else t,**extra))
    status=solve(d,emit)
    if not events:
        raise ValueError('求解器没有返回任何事件')
    result=dict(engine=plugin['name'],kind=d['type'],names=names,events=events)
    if isinstance(status,dict):
        result.update(status)
    else:
        result['status']=status
    if d['type']=='linear':
        from progress import linear_view
        linear_view(result,d)
    return result
