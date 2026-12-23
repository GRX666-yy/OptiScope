"""Time budgets are always integral milliseconds on the wire."""
MAX_MS = 86_400_000
DEFAULT_MS = {'knapsack': 200, 'routing': 5000}


def milliseconds(value):
    if (type(value) not in (int, float) or not 1 <= value <= MAX_MS
            or int(value) != value):
        raise ValueError('求解限时须为 1 至 86,400,000 的整数毫秒（最长 24 小时）')
    return int(value)


def request_budget(req):
    model = req.get('model', {})
    default = DEFAULT_MS.get(model.get('type'), 15000)
    return milliseconds(req.get('budget_ms', model.get('budget_ms', default)))


def watchdog(budget):
    # Process startup, parsing, presolve and serializing a replay need extra time.
    return milliseconds(budget) / 1000 + 30
