"""The online service only accepts known, bounded data. No file/adapter paths."""
import json
from pathlib import Path

TITLES = {
    "ip2": "整数规划 · 二维分支", "ip3": "整数规划 · 三维多面体",
    "lp": "线性规划 · 生产计划", "mip": "混合整数 · 启动成本",
    "assign": "任务分配", "pack": "多维背包", "bins": "一维装箱",
    "jobs": "车间调度 · Job Shop", "queens": "约束满足 · N 皇后",
    "flow": "最大流", "cost": "最小费用流", "tsp": "旅行商 · TSP",
    "cvrp": "车辆路径 · CVRP", "tw": "带时间窗路径 · VRPTW",
    "cut2": "割平面实验 · 二维整数规划", "cut3": "割平面实验 · 三维多面体",
    "facility": "Benders 分解 · 设施选址", "stock": "列生成 · 一维下料"
}
EXAMPLES = json.loads(Path(__file__).with_name("examples.json").read_text("utf8"))
EDITABLE = {
    "linear": "可修改目标、约束和变量，最多 50 个变量、100 条约束。变量类型 C、I、B 分别代表连续、整数和二元。",
    "assignment": "每行是一位人员，每列是一项任务。最多 30 人、30 项任务。",
    "knapsack": "每行重量对应一种资源，容量与资源一一对应。最多 100 件物品、10 种资源。",
    "queens": "修改 n 调整棋盘边长，范围为 1 到 20。",
    "binpack": "可修改箱容量和物品重量，最多 30 件。",
}


def catalog(copt):
    out = []
    for key, title in TITLES.items():
        d = EXAMPLES[title]
        kind = d["type"]
        if kind in ("stock", "facility") or d.get("mode") == "cuts":
            if not copt:
                continue
            choices = {"auto": "COPT"}
            if kind == "facility":
                choices = {"auto": "COPT · Benders", "copt": "COPT · 整体 MILP"}
        else:
            choices = {"highs": "HiGHS"} if kind == "linear" else {"auto": "OR-Tools"}
            if kind == "knapsack":
                choices["highs"] = "HiGHS"
            if copt:
                choices["auto" if kind == "linear" else "copt"] = "COPT"
        hint = EDITABLE.get(kind) if "mode" not in d else None
        out.append(dict(id=key, title=title, kind=kind, hint=hint,
                        data={k: v for k, v in d.items() if k != "type"} if hint else None,
                        engines=[dict(id=k, name=v) for k, v in choices.items()]))
    return out


class Invalid(ValueError):
    pass


def require(ok, message="请核对模型参数的格式和范围"):
    if not ok:
        raise Invalid(message)


def array(x, n, low=1):
    return isinstance(x, list) and low <= len(x) <= n


def number(x):
    return type(x) in (int, float) and abs(x) <= 1_000_000


def positive(x):
    return type(x) is int and 1 <= x <= 1_000_000


def vector(x, n, test=number):
    return array(x, n, n) and all(test(v) for v in x)


def check_data(kind, d):
    if kind == "linear":
        vs = d["variables"]
        require(array(vs, 50) and d["sense"] in ("min", "max"))
        for row in vs:
            require(array(row, 4, 4))
            name, t, lo, hi = row
            require(isinstance(name, str) and name.isprintable() and 1 <= len(name) <= 32)
            require(t in ("I", "B", "C") and all(x is None or number(x) for x in (lo, hi)))
            require(lo is None or hi is None or lo <= hi, "变量下界超过上界")
            if t == "B":
                require(lo in (0, None) and hi in (1, None), "二元变量请使用 0 和 1 作为上下界")
        require(len(set(r[0] for r in vs)) == len(vs), "变量名不能重复")
        require(vector(d["objective"], len(vs)), "目标系数数量应与变量数相同")
        require(array(d["constraints"], 100))
        for row in d["constraints"]:
            require(array(row, 3, 3) and vector(row[0], len(vs))
                    and row[1] in ("<=", "=", ">=") and number(row[2]), "请检查约束维度、符号和右端值")
    elif kind == "assignment":
        a = d["costs"]
        require(array(a, 30) and array(a[0], 30))
        require(all(vector(row, len(a[0]), lambda x: type(x) is int and number(x)) for row in a),
                "成本矩阵需为等长的整数行")
    elif kind == "knapsack":
        p, w, c = d["values"], d["weights"], d["capacities"]
        require(array(p, 100) and all(map(positive, p)) and array(c, 10) and all(map(positive, c)))
        require(array(w, len(c), len(c)) and all(vector(row, len(p), positive) for row in w),
                "重量需为正整数，行数等于资源数，列数等于物品数")
    elif kind == "binpack":
        require(positive(d["capacity"]) and array(d["weights"], 30) and all(map(positive, d["weights"])))
    elif kind == "queens":
        require(positive(d["n"]) and d["n"] <= 20, "棋盘边长请输入 1 到 20 的整数")
    else:
        raise Invalid("该模型只支持内置数据")


def build_request(body, models):
    require(type(body) is dict and body.keys() <= {"id", "engine", "budget_ms", "data"})
    item = next((m for m in models if m["id"] == body.get("id")), None)
    require(item and any(e["id"] == body.get("engine") for e in item["engines"]), "当前服务不支持此算例或引擎")
    ms = body.get("budget_ms")
    require(type(ms) is int and 1 <= ms <= 60_000, "在线版限时为 1 到 60000 整数毫秒")
    model = EXAMPLES[item["title"]]
    if "data" in body:
        data = body["data"]
        require(item["hint"] and type(data) is dict and data.keys() == item["data"].keys())
        check_data(item["kind"], data)
        model = dict(data, type=item["kind"])
    return dict(model=model, engine=body["engine"], mode=model.get("mode", "native"), budget_ms=ms)
