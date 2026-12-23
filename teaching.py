"""Shared branch-and-bound visualization, with a native LP engine at each node."""
import heapq
import math
from time import perf_counter
from progress import EventLog
from limits import milliseconds


def search(d,axis,names,options,relax,solver):
    options=options or {}
    limit=options.get('node_limit',d.get('node_limit',120))
    strategy=options.get('strategy',d.get('strategy','bfs'))
    if type(limit) is not int or not 1<=limit<=5000:
        raise ValueError('教学节点上限须为 1 至 5000 的整数')
    if strategy not in ('bfs','dfs','best_bound'):
        raise ValueError('未知的教学搜索策略')
    if axis < -1 or axis >= len(names):
        raise ValueError('优先分支变量编号超出范围')
    if len(names)>24 or len(d['constraints'])>300:
        raise ValueError('教学模式限 24 个变量和 300 行约束，大模型请用原生模式。')
    sign=1 if d['sense']=='max' else -1
    events=EventLog()
    # The search order and the global LP bound are independent.
    queue=[(0,0,None,[],None)]
    bounds=[]
    active=set()
    def enqueue(idx,parent,path,bound):
        priority={'bfs':idx,'dfs':-len(path),'best_bound':-sign*bound}[strategy]
        heapq.heappush(queue,(priority,idx,parent,path,bound))
        heapq.heappush(bounds,(-sign*bound,idx))
        active.add(idx)
    inc=best=None
    number=0
    start=perf_counter()
    def global_bound():
        while bounds and bounds[0][1] not in active:
            heapq.heappop(bounds)
        if not bounds:
            return inc
        top=-sign*bounds[0][0]
        return top if inc is None or top*sign>inc*sign else inc
    deadline=start+milliseconds(d.get('budget_ms',15000))/1000
    while queue and len(events)<limit and perf_counter()<deadline:
        opened=perf_counter()
        _,idx,parent,path,inherited=queue[0]
        result=relax(path,deadline)
        if result is None:
            break
        heapq.heappop(queue)
        active.discard(idx)
        lp,x=result
        if lp is None:
            tag='不可行剪枝'
        else:
            candidates=[i for i,(_,t,_,_) in enumerate(d['variables'])
                        if t!='C' and abs(x[i]-round(x[i]))>1e-6]
            if inc is not None and sign*(lp-inc)<=1e-7:
                tag='界剪枝'
            elif not candidates:
                inc,best=lp,x
                tag='新整数可行解'
            else:
                j=axis if axis in candidates else max(candidates,key=lambda i:abs(x[i]-round(x[i])))
                tag='分支 · '+names[j]+' = '+format(x[j],'.4g')
                for op,h in [('<=' ,math.floor(x[j])),('>=',math.ceil(x[j]))]:
                    number+=1
                    enqueue(number,idx,path+[[j,op,h]],lp)
        events.append(dict(tag=tag,id=idx,parent=parent,path=path,lp=lp,x=x,v=inc,b=global_bound(),
                           inherited=inherited,open_nodes=len(queue),node_s=perf_counter()-opened,t=perf_counter()-start))
    status=('节点限制' if len(events)>=limit else '时间限制') if queue else '最优' if inc is not None else '不可行'
    events.append(dict(tag=status,x=best or [],v=inc,b=global_bound(),t=perf_counter()-start))
    return dict(engine='教学 B&B · '+solver+' LP',events=events,status=status,nodes=len(events)-1,
                teaching=dict(solver=solver,node_limit=limit,strategy=strategy,axis=axis,open_nodes=len(queue),
                              budget_ms=milliseconds(d.get('budget_ms',15000))))
