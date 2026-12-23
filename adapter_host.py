"""Child process entry point for installed Python SDKs and local solve() adapters."""
import importlib.util
import inspect
import json
from pathlib import Path
import sys
from time import perf_counter


def call(kind,source,d):
    if kind=='sdk_copt':
        from linear import solve_linear
        r=solve_linear(d)
        return dict(status=r['status'],events=r['events'][-1:])
    if kind=='sdk_ortools':
        import adapters
        fn={'maxflow':adapters.flow,'mincost':adapters.flow,'routing':adapters.routing}.get(d['type'],adapters.discrete)
        return fn(d)
    if kind=='sdk_highs':
        from highs_adapter import solve
    else:
        sys.path.insert(0,str(Path(source).parent))
        spec=importlib.util.spec_from_file_location('optiscope_user_adapter',source)
        mod=importlib.util.module_from_spec(spec)
        sys.modules[spec.name]=mod
        spec.loader.exec_module(mod)
        solve=mod.solve
    events=[]
    start=perf_counter()
    def emit(tag,*,x=(),v=None,b=None,t=None,**extra):
        events.append(dict(tag=tag,x=list(x),v=v,b=b,t=perf_counter()-start if t is None else t))
    try:
        inspect.signature(solve).bind(d,emit)
    except TypeError:
        return solve(d)
    status=solve(d,emit)
    result=status if isinstance(status,dict) else {'status':status}
    if events:
        result['events']=events
    return result


if __name__=='__main__':
    model=json.loads(Path('input.json').read_text('utf8'))
    result=call(sys.argv[1],sys.argv[2],model)
    Path('output.json').write_text(json.dumps(result,allow_nan=False),encoding='utf8')
