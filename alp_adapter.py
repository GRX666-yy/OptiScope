"""Public adapter for the separately distributed Windows solver."""
import hashlib
import math
from pathlib import Path
import sys
from functools import lru_cache

MODULE = '_optialp.pyd'
SHA256 = '29ceabb11479ea4a78015d221c7c034b5434580ef197b850e933f46bbe0dd1e4'
BINARY = Path(__file__).resolve().with_name(MODULE)


@lru_cache(maxsize=1)
def available():
    if sys.platform != 'win32' or sys.version_info[:2] != (3, 14) or sys.maxsize < 2**32:
        return False
    try:
        return BINARY.is_file() and hashlib.sha256(BINARY.read_bytes()).hexdigest() == SHA256
    except OSError:
        return False


def solve(model, budget):
    if model.get('type') != 'knapsack':
        raise ValueError('ALP-AWB3 仅支持 0-1 多维背包。')
    if not available():
        raise ValueError('请使用包含 ALP-AWB3 的完整 Windows x64 发行包。')
    import importlib.util
    import numpy as np
    from progress import EventLog

    values, weights, caps = (model[k] for k in ('values','weights','capacities'))
    seed = model.get('seed', model.get('generation', {}).get('params', {}).get('seed', 0))
    if type(seed) is not int or not 0 <= seed < 2**32:
        raise ValueError('种子应为 0 至 4294967295 的整数。')
    n, m = len(values), len(caps)
    if not (1 <= n <= 3000 and 1 <= m <= 30 and len(weights) == m and all(len(row)==n for row in weights)):
        raise ValueError('请提供 1–3000 件物品、1–30 维资源和逐资源排列的重量矩阵。')
    for row in (values, caps, *weights):
        if any(type(x) not in (float, int) or not 0 <= x <= 10**12 for x in row):
            raise ValueError('价值、容量和重量必须在 0 至 10¹² 之间。')
    if min(values)<=0 or min(caps)<=0:
        raise ValueError('ALP-AWB3 要求物品价值和容量为正。')
    p, w, c = np.asarray(values,float), np.asarray(weights,float).T.copy(), np.asarray(caps,float)
    # Each run uses the workbench's isolated solver worker.
    if '_optialp' not in sys.modules:
        spec = importlib.util.spec_from_file_location('_optialp', BINARY)
        mod = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = mod
        try:
            spec.loader.exec_module(mod)
        except BaseException:
            sys.modules.pop(spec.name,None)
            raise
    raw, elapsed, value, selected = sys.modules['_optialp'].replay(p,w,c,budget/1000,seed)
    events = EventLog()
    for t, objective, packed in raw:
        x = np.unpackbits(np.frombuffer(bytes.fromhex(packed),dtype=np.uint8))[:n]
        if (len(x)!=n or not 0 <= t <= budget/1000+1e-7 or
                (events and t < events[-1]['t']) or (x@w>c+1e-8).any() or
                not math.isclose(float(x@p), objective, abs_tol=1e-7, rel_tol=1e-12)):
            raise ValueError('ALP-AWB3 回放校验未通过。')
        events.append(dict(t=float(t),v=float(objective),b=None,x=x.tolist(),
                           tag='接纳解' if events else '初始状态'))
    if not events or value!=events[-1]['v'] or selected!=np.flatnonzero(events[-1]['x']).tolist():
        raise ValueError('ALP-AWB3 返回解与回放不一致。')
    events.append(dict(events[-1],t=max(events[-1]['t'],float(elapsed)),tag='返回可行解'))
    return dict(kind='cp',engine='ALP-AWB3',status='可行',names=[f'x{i}' for i in range(n)],events=events,
                meta=dict(view='knapsack',values=values,weights=weights,capacities=caps,
                          budget=budget,solve_ms=elapsed*1000,seed=seed))


def demos():
    """Deterministic synthetic models, independent of all research datasets."""
    import random
    cases = {}
    if available():
        for n, ms in ((500,50),(1000,200)):
            seed = 1739+n
            rng = random.Random(seed)
            rows = [[rng.randint(1,80) for _ in range(n)] for _ in range(5)]
            cases[f'ALP-AWB3 · 多维背包 {n} × 5 · {ms} ms'] = dict(
                type='knapsack',preferred_engine='alp',budget_ms=ms,seed=seed,
                values=[rng.randint(1,120) for _ in range(n)],weights=rows,
                capacities=[sum(row)*2//5 for row in rows])
    return cases
