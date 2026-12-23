"""HiGHS via SciPy, also used for LP relaxations in the teaching view."""
from limits import milliseconds
from time import perf_counter

def optimize(d,deadline=None):
    from scipy.optimize import Bounds,LinearConstraint,milp
    from scipy.sparse import coo_matrix
    import numpy as np
    rows=d['constraints']
    n=len(d['variables'])
    ri,ci,val,lb,ub=[],[],[],[],[]
    for i,(a,op,h) in enumerate(rows):
        if op not in ['=','>=','<='] or (isinstance(a,list) and len(a)!=n):
            raise ValueError('约束格式错误')
        for j,b in (enumerate(a) if isinstance(a,list) else a.items()):
            ri.append(i);ci.append(int(j));val.append(b)
        lb.append(h if op!='<=' else -np.inf)
        ub.append(h if op!='>=' else np.inf)
    limits=LinearConstraint(coo_matrix((val,(ri,ci)),shape=(len(rows),n)).tocsc(),lb,ub)
    lo,hi,integers=[],[],[]
    for name,t,l,h in d['variables']:
        if t not in ('I','B','C'):
            raise ValueError('未知变量类型')
        l,h=-np.inf if l is None else l,np.inf if h is None else h
        lo.append(max(0,l) if t=='B' else l)
        hi.append(min(1,h) if t=='B' else h)
        integers.append(int(t!='C'))
    sign={'max':-1,'min':1}[d['sense']]
    start=perf_counter()
    seconds=milliseconds(d.get('budget_ms',15000))/1000 if deadline is None else deadline-start
    if seconds<=0:
        return None
    res=milp(sign*np.asarray(d['objective'],float),integrality=integers,
             bounds=Bounds(lo,hi),constraints=limits,options={'time_limit':seconds})
    return res,sign,start


def solve(d,emit):
    import numpy as np
    res,sign,start=optimize(d)
    state=['最优','达到限制','不可行','无界','未确定'][res.status]
    def value(x):
        return None if x is None or not np.isfinite(x) else sign*x+d.get('offset',0)
    emit(state,x=res.x.tolist() if res.x is not None else [],v=value(res.fun),
         b=value(res.fun if res.success else res.get('mip_dual_bound')),t=perf_counter()-start)
    return state


def teach(d,axis,options):
    from teaching import search
    import scipy.optimize  # import before starting the shared node budget
    variables=[]
    for name,t,l,h in d['variables']:
        if t not in ('C','I','B'):
            raise ValueError('未知变量类型')
        if t=='B':
            l,h=max(0,l or 0),min(1,1 if h is None else h)
        variables.append([name,'C',l,h])
    names=[v[0] or 'x'+str(i) for i,v in enumerate(variables)]
    def relax(path,deadline):
        rows=d['constraints']+[[{j:1},op,h] for j,op,h in path]
        ans=optimize(dict(d,variables=variables,constraints=rows),deadline)
        if ans is None or ans[0].status==1:
            return None
        res,sign,_=ans
        if res.status==2:
            return None,[]
        if not res.success:
            raise ValueError('松弛问题无法得到有限最优解，请使用原生模式确认状态。')
        return sign*res.fun+d.get('offset',0),res.x.tolist()
    out=search(d,axis,names,options,relax,'HiGHS')
    out.update(kind='linear',names=names,sense=d['sense'],rows=len(d['constraints']))
    from progress import linear_view
    linear_view(out,d)
    return out
