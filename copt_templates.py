"""COPT formulations with the same event vectors as the OR-Tools templates."""
from collections import defaultdict
from itertools import combinations
from time import perf_counter
import math
from linear import cp, C, model, finite, STATUS
from limits import milliseconds
from progress import EventLog

Q=cp.quicksum


def network(m,d):
    arcs=d['arcs']
    if not arcs or any(not 0<=a[0]<5000 or not 0<=a[1]<5000 or a[2]<0 for a in arcs):
        raise ValueError('请检查弧起点、终点和容量')
    n=1+max(max(row[:2]) for row in arcs)
    out=defaultdict(list)
    incoming=defaultdict(list)
    flow=[]
    for u,v,c,*_ in arcs:
        x=m.addVar(ub=c,vtype=C.INTEGER)
        flow.append(x)
        out[u].append(x)
        incoming[v].append(x)
    if d['type']=='maxflow':
        s,t=d['source'],d['sink']
        if s==t or min(s,t)<0 or max(s,t)>=n:
            raise ValueError('请检查源点和汇点')
        value=m.addVar(lb=0)
        balances=[value if i==s else -value if i==t else 0 for i in range(n)]
        m.setObjective(value,C.MAXIMIZE)
    else:
        supply=d['supplies']
        balances=supply+[0]*max(0,n-len(supply))
        m.setObjective(Q(x*a[3] for x,a in zip(flow,arcs)),C.MINIMIZE)
    for i,rhs in enumerate(balances):
        m.addConstr(Q(out[i])-Q(incoming[i])==rhs)
    return flow,[f'{u} → {v}' for u,v,*_ in arcs],d,'flow'


def discrete(m,d):
    k=d['type']
    meta={'view':k}
    def binary():
        return m.addVar(vtype=C.BINARY)
    if k=='assignment':
        costs=d['costs']
        n=len(costs)
        p=len(costs[0])
        if not p or any(len(row)!=p for row in costs):
            raise ValueError('需要矩形成本矩阵')
        a=[[binary() for j in range(p)] for i in range(n)]
        for row in a:
            m.addConstr(Q(row)<=1)
        for col in zip(*a):
            m.addConstr(Q(col)==1)
        m.setObjective(Q(x*c for row,values in zip(a,costs) for x,c in zip(row,values)),C.MINIMIZE)
        meta['costs']=costs
        vs=sum(a,[])
        names=[f'{i+1} → {j+1}' for i in range(n) for j in range(p)]
    elif k=='binpack':
        w=d['weights']
        n=len(w)
        if not 1<=n<=100 or min(w)<=0 or d['capacity']<=0:
            raise ValueError('需 1–100 件正重量物品和正容量')
        a=[[binary() for j in range(n)] for i in range(n)]
        used=[binary() for j in range(n)]
        for i,row in enumerate(a):
            m.addConstr(Q(row)==1)
            for j in range(i+1,n):
                m.addConstr(row[j]==0)
        for j,col in enumerate(zip(*a)):
            m.addConstr(Q(x*v for x,v in zip(col,w))<=d['capacity']*used[j])
            if j:
                m.addConstr(used[j-1]>=used[j])
        m.setObjective(Q(used),C.MINIMIZE)
        vs=used+sum(a,[])
        names=[f'箱 {j+1}' for j in range(n)]+[f'{i+1} → {j+1}' for i in range(n) for j in range(n)]
        meta.update(weights=w,capacity=d['capacity'])
    elif k=='queens':
        n=d['n']
        if not 1<=n<=100:
            raise ValueError('棋盘边长范围为 1–100')
        board=[[binary() for _ in range(n)] for _ in range(n)]
        vs=[]
        diagonals=defaultdict(list)
        for i,row in enumerate(board):
            m.addConstr(Q(row)==1)
            col=m.addVar(ub=n-1,vtype=C.INTEGER)
            m.addConstr(col==Q(j*x for j,x in enumerate(row)))
            vs.append(col)
            for j,x in enumerate(row):
                for sign in [-1,1]:
                    diagonals[sign,i+sign*j].append(x)
        for col in zip(*board):
            m.addConstr(Q(col)==1)
        for line in diagonals.values():
            m.addConstr(Q(line)<=1)
        meta['n']=n
        names=[f'列 {j+1}' for j in range(n)]
    elif k=='jobshop':
        horizon=sum(t for job in d['jobs'] for machine,t in job)
        jobs=defaultdict(list)
        tasks=[]
        vs=[]
        names=[]
        end=m.addVar(ub=horizon,vtype=C.INTEGER)
        for i,job in enumerate(d['jobs']):
            prev=0
            for j,(machine,t) in enumerate(job):
                if t<=0 or type(t)!=int:
                    raise ValueError('工时须为正整数')
                x=m.addVar(ub=horizon-t,vtype=C.INTEGER)
                m.addConstr(x>=prev)
                prev=x+t
                jobs[machine].append((x,t))
                tasks.append([len(vs),machine,t,i])
                vs.append(x)
                names.append(f'J{i+1}.{j+1}')
            m.addConstr(end>=prev)
        for group in jobs.values():
            for (x,p),(y,q) in combinations(group,2):
                first=binary()
                m.addConstr(x+p<=y+horizon*(1-first))
                m.addConstr(y+q<=x+horizon*first)
        m.setObjective(end,C.MINIMIZE)
        vs.append(end)
        names.append('makespan')
        meta['tasks']=tasks
    else:
        raise ValueError('未支持的 COPT 模板')
    return vs,names,meta,'cp'


def routing(m,d):
    points=d.get('points')
    distance=d.get('matrix')
    n=len(distance or points)
    k=d.get('vehicles',1)
    h=d.get('depot',0)
    if not 2<=n<=500 or not 1<=k<=100 or not 0<=h<n or k*n*(n-1)>60000:
        raise ValueError('COPT 路径模板最多 60000 个车辆弧变量，请减少车辆或节点数。')
    if points and (len(points)!=n or any(len(p)!=2 for p in points)):
        raise ValueError('节点坐标须为二维')
    if distance is None:
        distance=[[round(math.dist(p,q)) for q in points] for p in points]
    if any(len(row)!=n or any(type(v)!=int or v<0 for v in row) for row in distance):
        raise ValueError('请提供非负整数距离矩阵')
    demand=d.get('demands')
    caps=d.get('capacities')
    windows=d.get('windows')
    if demand is not None and (len(demand)!=n or not caps or len(caps)!=k or min(demand)<0 or demand[h]!=0):
        raise ValueError('请提供各车容量、非负需求，仓库需求应为 0')
    if windows is not None and (len(windows)!=n or any(a<0 or a>b for a,b in windows)):
        raise ValueError('节点时间窗无效')
    vertices=range(n)
    clients=[i for i in vertices if i!=h]
    edges={}
    visits=defaultdict(list)
    for v in range(k):
        for i in vertices:
            for j in vertices:
                if i!=j:
                    edges[v,i,j]=m.addVar(vtype=C.BINARY)
        order={i:m.addVar(lb=1,ub=n-1) for i in clients}
        outgoing={i:Q(edges[v,i,j] for j in vertices if i!=j) for i in vertices}
        for i in vertices:
            m.addConstr(outgoing[i]==Q(edges[v,j,i] for j in vertices if j!=i))
            if i!=h:
                visits[i].append(outgoing[i])
        m.addConstr(outgoing[h]<=1)
        for i in clients:
            for j in clients:
                if i!=j:
                    m.addConstr(order[i]+1<=order[j]+n*(1-edges[v,i,j]))
        if demand is not None:
            m.addConstr(Q(outgoing[i]*demand[i] for i in clients)<=caps[v])
        if windows is not None:
            times={i:m.addVar(lb=a,ub=b) for i,(a,b) in enumerate(windows)}
            end=m.addVar(lb=windows[h][0],ub=windows[h][1])
            for i in vertices:
                for j in vertices:
                    if i==j:
                        continue
                    arrival=end if j==h else times[j]
                    big=max(0,windows[i][1]+distance[i][j]-windows[j][0])
                    m.addConstr(times[i]+distance[i][j]<=arrival+big*(1-edges[v,i,j]))
    for i in clients:
        m.addConstr(Q(visits[i])==1)
    m.setObjective(Q(distance[i][j]*x for (v,i,j),x in edges.items()),C.MINIMIZE)
    def decode(raw):
        next_node={(v,i):j for (v,i,j),x in zip(edges,raw) if x>.5}
        routes=[]
        for v in range(k):
            p=[h]
            for _ in vertices:
                p.append(next_node.get((v,p[-1]),h))
                if p[-1]==h:
                    break
            routes.append(p)
        if sorted(i for p in routes for i in p[1:-1])!=clients or any(p[-1]!=h for p in routes):
            raise ValueError('路径解未通过客户覆盖校验')
        return dict(routes=routes,x=[len(p)-2 for p in routes])
    return list(edges.values()),[f'车 {v+1} 停靠数' for v in range(k)],dict(count=n,points=points,windows=windows,demands=demand,capacities=caps),'routing',decode


def solve(d):
    env=cp.Envr()
    m=model(env)
    k=d['type']
    if k=='routing':
        vs,names,meta,kind,decode=routing(m,d)
    else:
        vs,names,meta,kind=(network if k in ('mincost','maxflow') else discrete)(m,d)
        def decode(raw):
            return dict(x=[round(x) for x in raw])
    events=EventLog()
    m.setParam(C.Param.TimeLimit,milliseconds(d.get('budget_ms',15000))/1000)
    feasibility=k=='queens'
    start=perf_counter()
    class Incumbent(cp.CallbackBase):
        def callback(self):
            if len(events)>=min(80,200000//max(len(vs),1)) or not self.getInfo(C.CBInfo.HasIncumbent):
                return
            rec=decode(self.getIncumbent(self.vs))
            events.append(dict(tag='新可行解',v=None if feasibility else self.getInfo(C.CBInfo.BestObj),
                          b=None if feasibility else finite(self.getInfo(C.CBInfo.BestBnd)),
                          t=perf_counter()-start,**rec))
    observer=Incumbent()
    observer.vs=vs
    m.setCallback(observer,C.CBCONTEXT_INCUMBENT)
    m.solve()
    status=STATUS.get(m.status,'状态 '+str(m.status))
    if feasibility and m.hassol:
        status='可行'
    last=decode([x.x for x in vs]) if m.hassol else dict(x=[])
    events.append(dict(tag=status,t=perf_counter()-start,
                       v=m.objval if m.hassol and not feasibility else None,
                       b=None if feasibility else finite(m.bestbnd),**last))
    return dict(engine='COPT · '+('可行性' if feasibility else 'MILP'),status=status,
                names=names,meta=meta,kind=kind,events=events,nodes=m.nodecnt)
