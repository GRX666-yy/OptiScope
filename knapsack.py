"""Translate a standard resource-by-item knapsack to a binary linear model."""
from math import isclose
from limits import milliseconds


def solve(d, engine):
    values, weights, caps = d['values'], d['weights'], d['capacities']
    n = len(values)
    if not n or not caps or len(caps) != len(weights) or any(len(row) != n for row in weights):
        raise ValueError('请核对物品数量、资源维数和容量向量')
    budget = milliseconds(d.get('budget_ms', 200))
    if engine == 'sat':
        from adapters import discrete
        return discrete(d)
    model = dict(type='linear', sense='max', single_thread=True, budget_ms=budget,
                 objective=values, variables=[[f'x{j}', 'B', 0, 1] for j in range(n)],
                 constraints=[[row, '<=', b] for row,b in zip(weights,caps)])
    if engine == 'highs':
        from registry import run
        output = run('highs', model)
    elif engine == 'copt':
        from linear import solve_linear
        output = solve_linear(model)
    else:
        raise ValueError('请选择可用的背包求解器')
    for field in ('geom','slice_model','matrix_summary'):
        output.pop(field,None)
    output.update(kind='cp', meta=dict(view='knapsack', weights=weights,
                  capacities=caps, values=values, budget=budget))
    event = output['events'][-1]
    if event['x']:
        raw = event['x']
        x = list(map(round, raw))
        if len(raw) != n or any(z not in (0,1) or abs(v-z)>1e-5 for v,z in zip(raw,x)):
            raise ValueError('解向量没有通过二元变量检查')
        def total(row):
            return sum(w for w,selected in zip(row,x) if selected)
        if (any(total(row)>b+1e-6 for row,b in zip(weights,caps)) or
                not isclose(total(values), event['v'], abs_tol=1e-5, rel_tol=1e-8)):
            raise ValueError('解向量没有通过可行性检查')
        event['x'] = x
    return output
