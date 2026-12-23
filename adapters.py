"""OR-Tools adapters. Public functions return JSON-serializable replays."""
from time import perf_counter
import math
import json
from limits import milliseconds
from progress import EventLog
from pathlib import Path


def export_model(model, path):
    """Write a solver-neutral, typed protobuf for the browser importer."""
    from ortools.linear_solver import linear_solver_pb2
    path=Path(path)
    if hasattr(model,'ExportModelToProto'):
        pb=linear_solver_pb2.MPModelProto()
        model.ExportModelToProto(pb)
        suffix='.mp.pb'
    elif hasattr(model,'export_model'):
        pb=model.export_model()
        suffix='.math.pb'
    else:
        suffix='.cp.pbtxt'
        out=Path(str(path)+suffix)
        out.write_text(str(model.proto),encoding='utf8')
        return out
    out=Path(str(path)+suffix)
    out.write_bytes(pb.SerializeToString())
    return out


def import_proto(raw,fmt,text):
    from google.protobuf import text_format
    from ortools.sat import cp_model_pb2
    from ortools.linear_solver import linear_solver_pb2
    from ortools.math_opt import model_pb2
    pb={'mp':linear_solver_pb2.MPModelProto,'cp':cp_model_pb2.CpModelProto,
        'math':model_pb2.ModelProto}[fmt]()
    if text:
        text_format.Parse(raw.decode('utf-8-sig'),pb)
    else:
        pb.ParseFromString(raw)
    if fmt=='cp':
        from ortools.sat.python import cp_model
        if not pb.variables:
            raise ValueError('模型没有变量，请确认选择了 CP-SAT 格式')
        m=cp_model.CpModel()
        if not m.proto.parse_text_format(text_format.MessageToString(pb,as_utf8=True)):
            raise ValueError('CP-SAT 模型解析失败')
        m.rebuild_constant_map()
        return m
    from interop import linear_proto
    return linear_proto(pb,fmt=="math")


def solve_cp(m,meta=None,budget_ms=15000):
    from ortools.sat.python import cp_model as cp
    invalid=m.validate()
    if invalid:
        raise ValueError(invalid[:400])
    names=[v.name or 'x'+str(i) for i,v in enumerate(m.proto.variables)]
    has=m.has_objective()
    if len(names)>100000:
        raise ValueError('当前回放最多支持 100000 个变量')
    if not meta:
        # The CP-SAT protobuf retains disjoint domains, even with no feasible solution.
        meta=dict(view='cp_domains',domains=[list(m.proto.variables[j].domain)[:32] for j in range(min(12,len(names)))])
    events=EventLog()
    class Observer(cp.CpSolverSolutionCallback):
        def on_solution_callback(self):
            if len(events)<200:
                events.append(dict(tag='可行解',x=list(self.response_proto.solution)[:(10000 if meta.get('view')!='cp_domains' else 500)],
                                   v=self.objective_value if has else None,
                                   b=self.best_objective_bound if has else None,t=self.wall_time))
    solver=cp.CpSolver()
    solver.parameters.max_time_in_seconds=milliseconds(budget_ms)/1000
    solver.parameters.num_workers=1
    status=solver.solve(m,Observer())
    ok=status in (cp.OPTIMAL,cp.FEASIBLE)
    state={cp.OPTIMAL:'最优' if has else '可行',cp.FEASIBLE:'可行',cp.INFEASIBLE:'不可行',
           cp.MODEL_INVALID:'模型无效',cp.UNKNOWN:'未确定'}[status]
    events.append(dict(tag=state,x=list(solver.response_proto.solution) if ok else [],
                       v=solver.objective_value if ok and has else None,
                       b=solver.best_objective_bound if ok and has else None,t=solver.wall_time))
    return dict(kind='cp',engine='OR-Tools · CP-SAT',names=names,events=events,
                rows=len(m.proto.constraints),status=state,branches=solver.num_branches,meta=meta or {})


def discrete(d):
    from ortools.sat.python import cp_model as cp
    m=cp.CpModel()
    kind=d['type']
    meta={'view':kind}
    if kind=='jobshop':
        horizon=sum(t for job in d['jobs'] for machine,t in job)
        machines={}
        tasks=[]
        ends=[]
        for i,job in enumerate(d['jobs']):
            prev=0
            for j,(machine,duration) in enumerate(job):
                if duration<=0:
                    raise ValueError('工时须为正整数')
                name=f'J{i+1}.{j+1}'
                x=m.new_int_var(0,horizon-duration,name)
                m.add(x>=prev)
                prev=x+duration
                iv=m.new_fixed_size_interval_var(x,duration,name)
                machines.setdefault(machine,[]).append(iv)
                tasks.append([x.index,machine,duration,i])
            ends.append(prev)
        for group in machines.values():
            m.add_no_overlap(group)
        end=m.new_int_var(0,horizon,'makespan')
        m.add_max_equality(end,ends)
        m.minimize(end)
        meta['tasks']=tasks
    elif kind=='queens':
        n=d['n']
        if not 1<=n<=100:
            raise ValueError('棋盘边长范围为 1–100')
        q=[m.new_int_var(0,n-1,f'列 {i+1}') for i in range(n)]
        for k in (-1,0,1):
            m.add_all_different([v+k*i for i,v in enumerate(q)])
        meta['n']=n
    elif kind=='knapsack':
        xs=[m.new_bool_var(f'物品 {i+1}') for i in range(len(d['values']))]
        for weights,cap in zip(d['weights'],d['capacities'],strict=True):
            m.add(sum(x*w for x,w in zip(xs,weights,strict=True))<=cap)
        m.maximize(sum(x*v for x,v in zip(xs,d['values'],strict=True)))
        meta.update(weights=d['weights'],capacities=d['capacities'],values=d['values'])
    elif kind=='binpack':
        w=d['weights']
        n=len(w)
        if n>100 or any(i<=0 for i in w):
            raise ValueError('装箱模板支持 1–100 个正重量物品')
        used=[m.new_bool_var(f'箱 {j+1}') for j in range(n)]
        a=[[m.new_bool_var(f'{i+1} → {j+1}') for j in range(n)] for i in range(n)]
        for row in a:
            m.add_exactly_one(row)
        for j in range(n):
            m.add(sum(w[i]*a[i][j] for i in range(n))<=d['capacity']*used[j])
            if j:
                m.add(used[j-1]>=used[j])
        m.minimize(sum(used))
        meta.update(weights=w,capacity=d['capacity'])
    elif kind=='assignment':
        costs=d['costs']
        size=len(costs[0])
        a=[[m.new_bool_var(f'{i+1} → {j+1}') for j in range(size)] for i in range(len(costs))]
        for row in a:
            m.add_at_most_one(row)
        for j in range(size):
            m.add_exactly_one([row[j] for row in a])
        m.minimize(sum(x*v for row,values in zip(a,costs) for x,v in zip(row,values,strict=True)))
        meta.update(costs=costs)
    else:
        raise ValueError('无法识别该模板')
    return solve_cp(m,meta,d.get('budget_ms',15000))


def flow(d):
    from ortools.graph.python import max_flow,min_cost_flow
    ismax=d['type']=='maxflow'
    m=max_flow.SimpleMaxFlow() if ismax else min_cost_flow.SimpleMinCostFlow()
    start=perf_counter()
    arcs=d['arcs']
    if not arcs or any(not 0<=a[0]<5000 or not 0<=a[1]<5000 or a[2]<0 for a in arcs):
        raise ValueError('需要合法的弧、节点编号 0–4999 及非负容量')
    if ismax:
        for i,j,c in arcs:
            m.add_arc_with_capacity(i,j,c)
        if d['source']==d['sink'] or not all(0<=d[k]<m.num_nodes() for k in ['source','sink']):
            raise ValueError('请检查源点和汇点')
        status=m.solve(d['source'],d['sink'])
    else:
        for i,j,c,w in arcs:
            m.add_arc_with_capacity_and_unit_cost(i,j,c,w)
        for i,s in enumerate(d['supplies']):
            m.set_node_supply(i,s)
        status=m.solve()
    ok=status==m.OPTIMAL
    state='最优' if ok else str(status).split('.')[-1]
    value=(m.optimal_flow() if ismax else m.optimal_cost()) if ok else None
    return dict(kind='flow',engine='OR-Tools · '+('MaxFlow' if ismax else 'MinCostFlow'),status=state,
                names=[f'{a[0]} → {a[1]}' for a in arcs],meta=d,
                events=[dict(tag=state,v=value,b=value,t=perf_counter()-start,
                             x=[m.flow(i) for i in range(len(arcs))] if ok else [])])


def solve_routing(routing,manager,params,points=None):
    """Call instead of SolveWithParameters for a user-built RoutingModel."""
    from ortools.constraint_solver import routing_enums_pb2 as enums
    events=EventLog()
    start=perf_counter()
    def capture(read,cost,tag):
        paths=[]
        for i in range(routing.vehicles()):
            node=routing.Start(i)
            path=[manager.IndexToNode(node)]
            while not routing.IsEnd(node):
                node=read(routing.NextVar(node))
                path.append(manager.IndexToNode(node))
            paths.append(path)
        events.append(dict(tag=tag,routes=paths,x=[max(0,len(p)-2) for p in paths],
                           v=cost,b=None,t=perf_counter()-start))
    def observe():
        cost=routing.CostVar().Value()
        if len(events)<100 and (not events or cost<events[-1]['v']):
            capture(lambda var:var.Value(),cost,'路线改善')
    routing.AddAtSolutionCallback(observe)
    solution=routing.SolveWithParameters(params)
    code=enums.RoutingSearchStatus.DESCRIPTOR.enum_types[0].values_by_number[routing.status()].name
    state={'ROUTING_OPTIMAL':'最优','ROUTING_SUCCESS':'可行','ROUTING_FAIL_TIMEOUT':'超时',
           'ROUTING_PARTIAL_SUCCESS_LOCAL_OPTIMUM_NOT_REACHED':'可行','ROUTING_INFEASIBLE':'不可行'}.get(code,code)
    if solution:
        capture(solution.Value,solution.ObjectiveValue(),state)
    else:
        events.append(dict(tag=state,v=None,b=None,x=[],t=perf_counter()-start))
    return dict(kind='routing',engine='OR-Tools · Routing',names=[f'车 {i+1} 停靠数' for i in range(routing.vehicles())],
                meta={'points':points,'count':manager.GetNumberOfNodes()},events=events,status=state)


def routing(d):
    from ortools.constraint_solver import pywrapcp as rt,routing_enums_pb2 as enums
    points=d.get('points')
    matrix=d.get('matrix')
    n=len(matrix or points)
    vehicles=d.get('vehicles',1)
    depot=d.get('depot',0)
    if not 2<=n<=500 or not 1<=vehicles<=100 or not 0<=depot<n:
        raise ValueError('路径模板支持 2–500 个节点、1–100 辆车，请同时检查仓库编号')
    if points and (len(points)!=n or any(len(p)!=2 for p in points)):
        raise ValueError('坐标数量或维度不正确')
    if matrix is None:
        matrix=[[round(math.dist(a,b)) for b in points] for a in points]
    if any(len(row)!=n or any(type(v)!=int or v<0 for v in row) for row in matrix):
        raise ValueError('距离矩阵必须为非负整数方阵')
    manager=rt.RoutingIndexManager(n,vehicles,depot)
    m=rt.RoutingModel(manager)
    ix=m.RegisterTransitMatrix(matrix)
    m.SetArcCostEvaluatorOfAllVehicles(ix)
    if 'demands' in d:
        if len(d['demands'])!=n or len(d['capacities'])!=vehicles:
            raise ValueError('需求或车辆容量数量不匹配')
        m.AddDimensionWithVehicleCapacity(m.RegisterUnaryTransitVector(d['demands']),0,d['capacities'],True,'Load')
    if 'windows' in d:
        windows=d['windows']
        if len(windows)!=n or any(a<0 or b<a for a,b in windows):
            raise ValueError('时间窗应按节点填写，且起点不超过终点')
        horizon=max(b for a,b in windows)
        m.AddDimension(ix,horizon,horizon,False,'Time')
        dim=m.GetDimensionOrDie('Time')
        for i,pair in enumerate(windows):
            if i!=depot:
                dim.CumulVar(manager.NodeToIndex(i)).SetRange(*pair)
        for j in range(vehicles):
            for index in (m.Start(j),m.End(j)):
                dim.CumulVar(index).SetRange(*windows[depot])
    params=rt.DefaultRoutingSearchParameters()
    params.first_solution_strategy=enums.FirstSolutionStrategy.PATH_CHEAPEST_ARC
    params.time_limit.FromMilliseconds(milliseconds(d.get('budget_ms',5000)))
    out=solve_routing(m,manager,params,points)
    out['meta'].update({k:d[k] for k in ('windows','demands','capacities','depot') if k in d})
    return out


def save_replay(data,path):
    Path(path).write_text(json.dumps(data,ensure_ascii=False,allow_nan=False),encoding='utf-8')
