"""Project a linear relaxation using supporting LPs in the original variables."""
from math import isfinite
from time import perf_counter

import numpy as np
from scipy.optimize import linprog
from scipy.sparse import coo_matrix
from scipy.spatial import ConvexHull, QhullError

TOL = 2e-7


def number(value):
    x = float(value)
    if not isfinite(x):
        raise ValueError("系数和边界必须为有限数值")
    return x


def matrices(model, path, cuts):
    variables = model['variables']
    n = len(variables)
    bounds = []
    for _, kind, low, high in variables:
        lo = None if low is None else number(low)
        hi = None if high is None else number(high)
        if kind == 'B':
            lo = max(0, lo or 0)
            hi = min(1, hi if hi is not None else 1)
        bounds.append((lo, hi))
    rows = list(model['constraints'])
    if len(rows) > 2500 or len(path) > 2*n or len(cuts) > 1000:
        raise ValueError("约束数超出交互投影范围")
    rows.extend(({j: 1}, op, b) for j, op, b in path)
    rows.extend((c['a'], '<=', c['rhs']) for c in cuts)
    groups = [([], [], [], []) for _ in range(2)]
    for row, op, rhs in rows:
        if op not in ('=', '==', '<=', '>='):
            raise ValueError("无法识别约束方向")
        if not isinstance(row, dict) and (not isinstance(row, list) or len(row) != n):
            raise ValueError("约束维数不匹配")
        i, j, data, b = groups[op in ('=', '==')]
        sign = -1 if op == '>=' else 1
        for col, value in (row.items() if isinstance(row, dict) else enumerate(row)):
            k = int(col)
            if not 0 <= k < n:
                raise ValueError("列号超出范围")
            a = number(value)
            if a:
                i.append(len(b))
                j.append(k)
                data.append(sign*a)
        b.append(sign*number(rhs))
    args = {}
    for suffix, (i, j, data, b) in zip(('ub', 'eq'), groups):
        if b:
            args['A_'+suffix] = coo_matrix((data, (i, j)), shape=(len(b), n)).tocsc()
            args['b_'+suffix] = np.array(b)
    return bounds, args


class StopProjection(Exception):
    pass


def project(request, max_calls=192, seconds=6):
    start = perf_counter()
    model, axes = request['model'], request['axes']
    n, dim = len(model['variables']), len(axes)
    if not (2 <= n <= 2000 and dim in (2, 3) and
            all(type(i) is int and 0 <= i < n for i in axes) and len(set(axes)) == dim):
        raise ValueError("请选择两个或三个不同的变量")
    bounds, args = matrices(model, request.get('path', []), request.get('cuts', []))
    cache, points, witnesses = {}, [], []
    calls = 0

    def support(direction):
        nonlocal calls
        direction = direction / np.max(np.abs(direction))
        key = tuple(direction)
        if key not in cache:
            left = seconds - (perf_counter()-start)
            if calls >= max_calls or left <= 0:
                raise StopProjection('limit')
            c = np.zeros(n)
            c[axes] = -direction
            calls += 1
            result = linprog(c, **args, bounds=bounds, method='highs',
                             options={'time_limit': left, 'primal_feasibility_tolerance': 1e-9,
                                      'dual_feasibility_tolerance': 1e-9})
            if result.status != 0:
                raise StopProjection({1:'limit', 2:'empty', 3:'unbounded'}.get(result.status,'numeric'))
            cache[key] = result.x
        return cache[key]

    def finish(status, **kw):
        return dict(status=status, calls=calls, ms=round(1000*(perf_counter()-start), 1), **kw)

    def add(x):
        points.append(x[axes])
        witnesses.append(x)

    # Extremes in each visible coordinate detect unbounded projections.
    try:
        for axis in np.eye(dim):
            add(support(axis))
            add(support(-axis))
    except StopProjection as stop:
        return finish(str(stop))

    origin = np.min(points, axis=0)
    scale = np.ptp(points, axis=0)
    scale[scale == 0] = 1
    verified = True
    while True:
        P = (np.asarray(points)-origin)/scale
        center = P.mean(axis=0)
        _, singular, basis = np.linalg.svd(P-center, full_matrices=False)
        rank = int(np.sum(singular > 1e-9))
        local = (P-center) @ basis[:rank].T
        # Test the missing dimensions too. Axis extremes alone can be coplanar.
        tests = [(sign*u, 0.) for u in basis[rank:] for sign in (-1, 1)]
        hull = None
        if rank >= 2:
            try:
                hull = ConvexHull(local)
            except QhullError:
                return finish('numeric')
            ids = hull.vertices.tolist()
            tests.extend((a[:-1] @ basis[:rank], -a[-1]) for a in hull.equations)
        elif rank == 1:
            ids = [int(local.argmin()), int(local.argmax())]
        else:
            ids = [0]
        if not verified:
            break
        old_count = len(points)
        pending = []
        try:
            for normal, height in tests:
                x = support(normal/scale)
                p = (x[axes]-origin)/scale
                if normal @ (p-center) > height + TOL:
                    if not any(max(abs(p-q)) < 1e-9 for q in pending):
                        pending.append(p)
                        add(x)
        except StopProjection as stop:
            if str(stop) != 'limit':
                return finish(str(stop))
            verified = False
        if len(points) == old_count:
            break

    faces = []
    if rank == 3:
        # Merge coplanar triangles so the renderer only draws physical edges.
        groups = {}
        for tri, eq in zip(hull.simplices, hull.equations):
            groups.setdefault(tuple(eq.round(10)), set()).update(tri)
        for eq, corners in groups.items():
            corners = list(corners)
            flat = local[corners]-local[corners].mean(axis=0)
            u = flat[0]/np.linalg.norm(flat[0])
            v = np.cross(eq[:3], u)
            order = np.argsort(np.arctan2(flat@v, flat@u))
            faces.append([ids.index(corners[i]) for i in order])
    elif rank == 2:
        faces = [list(range(len(ids)))]
    # A feasible completion for each visible vertex, truncated for large models.
    hidden = [j for j in range(n) if j not in axes][:8]
    return finish('ok', verified=verified, rank=rank, faces=faces,
                  points=[points[i].tolist() for i in ids], hidden=hidden,
                  witnesses=[witnesses[i][hidden].tolist() for i in ids],
                  measure=float(hull.volume*np.prod(scale)) if rank == dim else None)
