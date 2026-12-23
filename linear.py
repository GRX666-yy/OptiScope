"""Linear adapters, COPT instrumentation and a separate teaching B&B."""
from limits import milliseconds
from progress import EventLog
from time import perf_counter
import coptpy as cp

C = cp.COPT
INF = C.INFINITY
STATUS = {1:'最优', 2:'不可行', 3:'无界', 4:'不可行或无界', 6:'节点限制', 8:'时间限制', 10:'已中断'}


def finite(n):
    return n if n is not None and abs(n) < INF else None


def model(env):
    m = env.createModel()
    m.setParam(C.Param.Logging,0)
    return m


def build(env,d,relax=False):
    m=model(env)
    vs=[]
    for i,(name,t,l,h) in enumerate(d['variables']):
        if t not in ('I','B','C'):
            raise ValueError('变量类型应为 C、I 或 B')
        l,h=(-INF if l is None else l),(INF if h is None else h)
        if t=='B':
            l,h=max(0,l),min(1,h)
        if l>h:
            raise ValueError('变量下界大于上界')
        vs.append(m.addVar(lb=l,ub=h,vtype='C' if relax else t,name='v'+str(i)))
    def expr(a):
        if isinstance(a,list):
            if len(a)!=len(vs):
                raise ValueError('系数数量与变量数量不一致')
            return cp.quicksum(float(b)*x for b,x in zip(a,vs) if b)
        if any(not 0<=int(j)<len(vs) for j in a):
            raise ValueError('变量下标越界')
        return cp.quicksum(float(b)*vs[int(j)] for j,b in a.items())
    m.setObjective(expr(d['objective'])+d.get('offset',0),{'max':C.MAXIMIZE,'min':C.MINIMIZE}[d['sense']])
    for a,op,r in d['constraints']:
        e=expr(a)
        m.addConstr({'<=':e<=r,'>=':e>=r,'=':e==r}[op])
    return m,vs


def extract(m):
    if any([m.hasqobj,m.hasnlobj,m.qconstrs,m.nlconstrs,m.indicators,m.soss,m.cones,
            m.affinecones,m.expcones,m.psdcols,m.multiobjs>1,len(m.getGenConstrs())]):
        raise ValueError('仅支持线性 LP / MPS，含特殊约束的模型请使用原生接口。')
    vs=list(m.getVars())
    a=m.getA().tocsr()
    rows=[]
    for i,r in enumerate(m.getConstrs()):
        sub=a.getrow(i)
        co=dict(zip(sub.indices.tolist(),sub.data.tolist()))
        if r.lb==r.ub:
            rows.append([co,'=',r.lb])
        else:
            if finite(r.lb) is not None:
                rows.append([co,'>=',r.lb])
            if finite(r.ub) is not None:
                rows.append([co,'<=',r.ub])
    return dict(type='linear',variables=[[v.name,v.vtype,finite(v.lb),finite(v.ub)] for v in vs],
                sense='max' if m.objsense==C.MAXIMIZE else 'min',objective=[v.obj for v in vs],
                offset=m.objconst,constraints=rows)


class Watch(cp.CallbackBase):
    def __init__(self,vs,start):
        super().__init__()
        self.vs=vs
        self.start=start
        self.events=EventLog()
        self.count=0
        self.last=None

    def callback(self):
        self.count+=1
        inc=self.where()==C.CBCONTEXT_INCUMBENT
        b=finite(self.getInfo(C.CBInfo.BestBnd))
        relax=self.where()==C.CBCONTEXT_MIPRELAX
        if len(self.events)>=250 or (not inc and not relax and self.last==b):
            return
        if relax and len(self.events)>45:
            return
        self.last=b
        has=self.getInfo(C.CBInfo.HasIncumbent)
        x=self.getRelaxSol(self.vs) if relax else self.getIncumbent(self.vs) if has else []
        self.events.append(dict(tag='LP 松弛' if relax else '新可行解' if inc else '节点处理完成',
                        x=list(x),v=self.getInfo(C.CBInfo.BestObj) if has else None,b=b,
                        lp=self.getInfo(C.CBInfo.RelaxSolObj) if relax else None,t=perf_counter()-self.start))


def teach(env,d,axis,names,options=None):
    from teaching import search
    def relax(path,deadline):
        m,vs=build(env,d,True)
        for j,op,h in path:
            m.addConstr(vs[j]<=h if op=='<=' else vs[j]>=h)
        remaining=deadline-perf_counter()
        if remaining<=0:
            return None
        m.setParam(C.Param.TimeLimit,remaining)
        m.solve()
        if m.status==8:
            return None
        if m.status==C.INFEASIBLE:
            return None,[]
        if m.status!=C.OPTIMAL:
            raise ValueError('松弛问题无法得到有限最优解，请使用原生模式确认状态。')
        return m.objval,[v.x for v in vs]
    return search(d,axis,names,options,relax,'COPT')


def solve_linear(d,mode='native',axis=-1,filename=None,budget_ms=15000,options=None):
    env=cp.Envr()
    if filename:
        m=model(env)
        m.read(str(filename))
        d=dict(extract(m),budget_ms=budget_ms)
        vs=list(m.getVars())
    else:
        m,vs=build(env,d)
    if not vs:
        raise ValueError('未读到变量，请核对文件格式。')
    names=[n or 'x'+str(i) for i,(n,*_) in enumerate(d['variables'])]
    if len(vs)>100000:
        raise ValueError('当前回放最多支持 100000 个变量')
    if mode=='cuts':
        from methods import cutting_planes
        return cutting_planes(env,d,names,options or {})
    if mode=='teach':
        out=teach(env,d,axis,names,options)
    else:
        mip=bool(m.ismip)
        m.setParam(C.Param.TimeLimit,milliseconds(d.get('budget_ms',budget_ms))/1000)
        if d.get('single_thread'):
            m.setParam(C.Param.Threads,1)
        start=perf_counter()
        trace=Watch(vs[:500],start)
        if mip:
            m.setCallback(trace,C.CBCONTEXT_INCUMBENT|C.CBCONTEXT_MIPNODE|C.CBCONTEXT_MIPRELAX)
        m.solve()
        status=STATUS.get(m.status,'状态 '+str(m.status))
        val=m.objval if m.hassol else None
        b=finite(m.bestbnd) if mip else val if m.status==1 else None
        trace.events.append(dict(tag=status,v=val,b=b,x=[v.x for v in vs] if m.hassol else [],t=perf_counter()-start))
        out=dict(engine='COPT · '+('MILP' if mip else 'LP'),status=status,events=trace.events,
                 nodes=m.nodecnt if mip else None,callbacks=trace.count)
    out.update(kind='linear',names=names,sense=d['sense'],rows=len(d['constraints']))
    from progress import linear_view
    linear_view(out,d)
    return out
