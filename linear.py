"""Linear optimization, LP import and improving-solution callbacks via HiGHS."""
from time import perf_counter
import math
import highspy as hs
from limits import milliseconds
from progress import EventLog, linear_view

S = hs.HighsModelStatus
V = hs.HighsVarType
MIN, MAX = hs.ObjSense.kMinimize, hs.ObjSense.kMaximize
Q = hs.Highs.qsum
STATUS = {S.kOptimal:'最优', S.kInfeasible:'不可行', S.kUnbounded:'无界',
          S.kUnboundedOrInfeasible:'不可行或无界', S.kTimeLimit:'时间限制',
          S.kIterationLimit:'迭代限制', S.kInterrupt:'已中断', S.kSolutionLimit:'解数量限制'}


def finite(x):
    return float(x) if x is not None and math.isfinite(x) else None


def feasible(m):
    return m.getInfo().primal_solution_status == int(hs.SolutionStatus.kSolutionStatusFeasible)


def model():
    m = hs.Highs()
    m.silent()
    m.setOptionValue('mip_rel_gap', 0.)
    m.setOptionValue('mip_abs_gap', 0.)
    m.setOptionValue('threads', 1)
    return m


def build(d,relax=False):
    m = model()
    vs = []
    for i,(_,kind,lo,hi) in enumerate(d['variables']):
        lo = -math.inf if lo is None else lo
        hi = math.inf if hi is None else hi
        if kind == 'B':
            lo,hi=max(0,lo),min(1,hi)
        if lo>hi or kind not in ('I','B','C'):
            raise ValueError('请检查变量类型与上下界')
        t = V.kContinuous if relax or kind=='C' else V.kInteger
        vs.append(m.addVariable(lb=lo,ub=hi,type=t))
    def expr(row):
        if isinstance(row,list):
            if len(row)!=len(vs):
                raise ValueError('系数数量不匹配')
            terms=enumerate(row)
        else:
            if any(not 0<=int(j)<len(vs) for j in row):
                raise ValueError('变量下标越界')
            terms=row.items()
        return Q(float(v)*vs[int(j)] for j,v in terms if v)
    m.setObjective(expr(d['objective'])+d.get('offset',0),{'max':MAX,'min':MIN}[d['sense']])
    for a,op,b in d['constraints']:
        e=expr(a)
        if op=='<=':
            m.addConstr(e<=b)
        elif op=='>=':
            m.addConstr(e>=b)
        elif op=='=':
            m.addConstr(e==b)
        else:
            raise ValueError('约束符号须为 <=、>= 或 =')
    return m,vs


def read_lp(filename):
    m=model()
    if m.readModel(str(filename)) != hs.HighsStatus.kOk or m.getHessianNumNz() or m.getNumLinearObjectives():
        raise ValueError('仅支持单目标线性 LP，请检查文件或改用 MPS。')
    lp=m.getLp()
    variables=[]
    if not 1<=lp.num_col_<=100000:
        raise ValueError('变量数须在 1 到 100000 之间')
    for j in range(lp.num_col_):
        kind=lp.integrality_[j] if lp.integrality_ else V.kContinuous
        if kind not in (V.kContinuous,V.kInteger):
            raise ValueError('不支持半连续或半整数变量')
        lo,hi=finite(lp.col_lower_[j]),finite(lp.col_upper_[j])
        t='C' if kind==V.kContinuous else 'B' if (lo,hi)==(0,1) else 'I'
        variables.append([lp.col_names_[j] if lp.col_names_ else 'x'+str(j),t,lo,hi])
    m.ensureRowwise()
    rows=[]
    for i,(lo,hi) in enumerate(zip(lp.row_lower_,lp.row_upper_)):
        status,indices,values=m.getRowEntries(i)
        if status!=hs.HighsStatus.kOk:
            raise ValueError('约束读取失败')
        row=dict(zip(map(int,indices),map(float,values)))
        if lo==hi:
            rows.append([row,'=',lo])
        else:
            if math.isfinite(lo): rows.append([row,'>=',lo])
            if math.isfinite(hi): rows.append([row,'<=',hi])
    return dict(type='linear',sense='max' if lp.sense_==MAX else 'min',variables=variables,
                constraints=rows,objective=list(map(float,lp.col_cost_)),offset=lp.offset_)


def run_model(m,vs,d,decode,feasibility=False,mip=True):
    events=EventLog()
    m.setOptionValue('time_limit',milliseconds(d.get('budget_ms',15000))/1000)
    ids=[int(v) for v in vs]
    start=perf_counter()
    def incumbent(e):
        if len(events)>=min(80,200000//max(len(ids),1)):
            return
        info=e.data_out
        events.append(dict(tag='新可行解',t=perf_counter()-start,
            v=None if feasibility else finite(info.mip_primal_bound),
            b=None if feasibility else finite(info.mip_dual_bound),
            **decode([float(info.mip_solution[i]) for i in ids])))
    if mip:
        m.cbMipImprovingSolution.subscribe(incumbent)
    m.run()
    good=feasible(m) and m.getModelStatus() not in (S.kUnbounded,S.kUnboundedOrInfeasible)
    status='可行' if feasibility and good else STATUS.get(m.getModelStatus(),'未确定')
    value=m.getObjectiveValue() if good and not feasibility else None
    bound=finite(m.getInfo().mip_dual_bound) if mip and not feasibility else None
    if status=='最优':
        bound=value
    last=decode([m.val(v) for v in vs]) if good else dict(x=[])
    events.append(dict(tag=status,t=perf_counter()-start,v=value,b=bound,**last))
    return dict(status=status,events=events,nodes=m.getInfo().mip_node_count if mip else None,
                callbacks=len(events)-1)


def solve_linear(d,mode='native',axis=-1,options=None):
    names=[name or 'x'+str(i) for i,(name,*_) in enumerate(d['variables'])]
    if not 1<=len(names)<=100000:
        raise ValueError('变量数须在 1 到 100000 之间')
    if mode=='cuts':
        from methods import cutting_planes
        return cutting_planes(d,names,options or {})
    if mode=='teach':
        from highs_adapter import teach
        return teach(d,axis,options or {})
    m,vs=build(d)
    mip=any(t!='C' for _,t,*_ in d['variables'])
    out=run_model(m,vs,d,lambda values:dict(x=values),mip=mip)
    out.update(kind='linear',names=names,sense=d['sense'],rows=len(d['constraints']),
               engine='HiGHS · '+('MILP' if mip else 'LP'))
    linear_view(out,d)
    return out
