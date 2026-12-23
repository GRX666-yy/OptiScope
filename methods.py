"""Inspectable research runs. Every LP and MIP here is optimized by COPT."""
import math
from fractions import Fraction
from itertools import combinations
from time import perf_counter

from linear import C, cp, STATUS, build, finite, model
from limits import milliseconds
from progress import EventLog

Q=cp.quicksum


def remaining(m,deadline):
    t=deadline-perf_counter()
    if t<=0:
        return False
    m.setParam(C.Param.TimeLimit,t)
    return True


def normalized_rows(d):
    # Turn decimal input into rational rows before rounding the RHS. Never
    # round a continuous column as if it were an integer variable.
    variables=d['variables']
    n=len(variables)
    rows=[]
    def add(a,rhs,source):
        a=list(map(Fraction,map(str,a)))
        rhs=Fraction(str(rhs))
        for j,(_,kind,l,h) in enumerate(variables):
            if kind!='C' or not a[j]:
                continue
            bound=l if a[j]>0 else h
            if bound is None:
                return
            rhs-=a[j]*Fraction(str(bound))
            a[j]=Fraction(0)
        scale=math.lcm(*(v.denominator for v in a))
        coeff=[int(v*scale) for v in a]
        g=math.gcd(*coeff)
        if not g:
            return
        coeff=tuple(v//g for v in coeff)
        rhs=rhs*scale/g
        if max(map(abs,coeff))<=10**8 and abs(rhs)<=10**12:
            rows.append((coeff,rhs,source))
    for i,(a,op,b) in enumerate(d['constraints']):
        v=list(a) if isinstance(a,list) else [a.get(j,a.get(str(j),0)) for j in range(n)]
        if op!='>=':
            add(v,b,'R'+str(i+1))
        if op!='<=':
            add([-z for z in v],-b,'−R'+str(i+1))
    for i,(_,kind,l,h) in enumerate(variables):
        if kind=='C':
            continue
        if kind=='B':
            l=max(0,l or 0)
            h=min(1,h if h is not None else 1)
        for sign,bound in ((1,h),(-1,l)):
            if bound is not None:
                rows.append((tuple(sign*int(j==i) for j in range(n)),sign*Fraction(str(bound)),
                             ('U' if sign>0 else 'L')+str(i+1)))
    return rows


def separate(rows,x,seen,variables):
    # Nonnegative combinations followed by integer division. Evaluate only
    # a bounded set of candidates, not the full CG closure.
    candidates=[]
    def dot(a):
        return sum(v*z for v,z in zip(a,x))
    def check(a,b,source,kind):
        if (a,b) in seen:
            return
        violation=dot(a)-b
        if violation>1e-6:
            candidates.append((violation/math.hypot(*a),dict(a=list(a),rhs=b,source=source,
                               family=kind,violation=violation)))
    for a,b,name in rows:
        check(a,math.floor(b),name,'CG 取整')
        if all(not v or variables[j][1]=='B' or (variables[j][2] is not None and variables[j][2]>=0) for j,v in enumerate(a)):
            for divisor in range(2,13):
                weakened=tuple(v//divisor for v in a)
                if any(weakened):
                    check(weakened,math.floor(b/divisor),name+' / '+str(divisor),'CG 非负取整')
        if all(v>=0 and (not v or variables[j][1]=='B') for j,v in enumerate(a)):
            cover=[]
            weight=0
            for j in sorted((j for j,v in enumerate(a) if v>0),key=lambda j:-x[j]):
                cover.append(j)
                weight+=a[j]
                if weight>b:
                    chosen=set(cover)
                    check(tuple(int(t in chosen) for t in range(len(a))),len(cover)-1,name,'背包覆盖割')
                    break
    active=sorted(rows,key=lambda row:float(row[1])-dot(row[0]))[:18]
    for (a,b,u),(c,d,v) in combinations(active,2):
        for k,l in ((1,1),(2,1),(1,2),(3,1),(1,3),(2,3),(3,2)):
            coeff=tuple(k*p+l*q for p,q in zip(a,c))
            div=math.gcd(*coeff)
            if div:
                check(tuple(p//div for p in coeff),math.floor((b*k+d*l)/div),
                      f'({k}×{u} + {l}×{v}) / {div}','CG 组合割')
    return max(candidates,key=lambda p:p[0])[1] if candidates else None


def cutting_planes(env,d,names,options):
    n=len(names)
    limit=options.get('cut_limit',d.get('cut_limit',12))
    if type(limit)!=int or not 1<=limit<=40:
        raise ValueError('割平面轮数须为 1–40')
    if not 2<=n<=100 or len(d['constraints'])>100:
        raise ValueError('割平面实验支持 2–100 个变量和至多 100 行约束')
    if all(t=='C' for _,t,*_ in d['variables']):
        raise ValueError('纯连续模型无需整数割，请使用原生求解或选择含整数变量的模型。')
    events=EventLog()
    cuts=[]
    start=perf_counter()
    deadline=start+milliseconds(d['budget_ms'])/1000
    relaxed,vs=build(env,d,True)
    rows=normalized_rows(d)
    seen=set()
    bound=None
    final=[]
    value=None
    status='时间限制'
    reason='时间限制'
    while remaining(relaxed,deadline):
        relaxed.solve()
        if relaxed.status!=C.OPTIMAL:
            status=STATUS.get(relaxed.status,'松弛未解')
            reason='松弛问题 · '+status
            if relaxed.status==C.UNBOUNDED:
                status='松弛无界'
            if relaxed.status==C.INFEASIBLE:
                bound=None
            break
        x=[v.x for v in vs]
        bound=relaxed.objval
        integral=all(t=='C' or abs(x[j]-round(x[j]))<=1e-7 for j,(_,t,*_) in enumerate(d['variables']))
        if cuts:
            cuts[-1].update(after=bound,after_x=x)
        events.append(dict(tag='初始 LP' if not cuts else '加入割 C'+str(len(cuts)),x=x,lp=bound,
                           b=bound,v=bound if integral else None,t=perf_counter()-start,cut_count=len(cuts)))
        if integral:
            status='最优'
            reason='LP 解满足整数条件'
            final=x
            value=bound
            break
        cut=separate(rows,x,seen,d['variables']) if len(cuts)<limit else None
        if cut is None:
            reason='达到割轮数上限' if len(cuts)>=limit else '候选集中无违反割'
            mip,integer_vars=build(env,dict(d,constraints=d['constraints']+[[c['a'],'<=',c['rhs']] for c in cuts]))
            if remaining(mip,deadline):
                mip.solve()
                status=STATUS.get(mip.status,'求解停止')
                if mip.hassol:
                    final=[v.x for v in integer_vars]
                    value=mip.objval
                bound=finite(mip.bestbnd) if finite(mip.bestbnd) is not None else bound
                reason+=' · COPT 整数收尾'
            break
        if perf_counter()>=deadline:
            break
        a=tuple(cut['a'])
        b=cut['rhs']
        relaxed.addConstr(Q(z*v for z,v in zip(a,vs) if z)<=b)
        seen.add((a,b))
        cuts.append(dict(cut,before=bound,before_x=x))
        rows.append((a,Fraction(b),'C'+str(len(cuts))))
    events.append(dict(tag=status,x=final,v=value,b=bound,t=perf_counter()-start,cut_count=len(cuts)))
    out=dict(kind='linear',engine='COPT · 显式割平面',events=events,status=status,names=names,
             sense=d['sense'],rows=len(d['constraints']),cuts=cuts,cut_reason=reason,cut_limit=limit)
    out['geom' if n<=3 else 'slice_model']=d
    return out


def facility(d,integrated=False):
    fixed,cost,demand=d['fixed'],d['cost'],d['demand']
    n,p=len(fixed),len(demand)
    if (not 1<=n<=40 or not 1<=p<=120 or len(cost)!=n or any(len(row)!=p for row in cost)
            or min(demand)<=0 or min(fixed)<0 or any(min(row)<0 for row in cost)
            or not all(math.isfinite(v) for v in fixed+demand+sum(cost,[]))):
        raise ValueError('需要 1–40 个设施、1–120 个客户、正需求及非负的固定费和单位运费矩阵')
    limit=d.get('iterations',50)
    if type(limit)!=int or not 1<=limit<=200:
        raise ValueError('Benders 迭代上限为 1–200')
    I,J=range(n),range(p)
    env=cp.Envr()
    events=EventLog()
    start=perf_counter()
    deadline=start+milliseconds(d.get('budget_ms',15000))/1000
    master=model(env)
    master.setParam(C.Param.RelGap,0)
    master.setParam(C.Param.AbsGap,0)
    y=[master.addVar(vtype=C.BINARY) for _ in I]
    master.addConstr(Q(y)>=1)
    construction=Q(fixed[i]*y[i] for i in I)
    theta=master.addVar(lb=0)
    def transport(m,opened):
        q=[[m.addVar(lb=0) for j in J] for i in I]
        eq=[m.addConstr(Q(q[i][j] for i in I)==demand[j]) for j in J]
        caps=[[m.addConstr(q[i][j]<=demand[j]*opened[i]) for j in J] for i in I]
        expense=Q(cost[i][j]*q[i][j] for i in I for j in J)
        return q,eq,caps,expense
    if integrated:
        q,_,_,shipping=transport(master,y)
        master.setObjective(construction+shipping,C.MINIMIZE)
    else:
        master.setObjective(construction+theta,C.MINIMIZE)
    ub=lb=None
    best=[]
    best_ship=[]
    status='迭代限制'
    for iteration in range(1,limit+1):
        if not remaining(master,deadline):
            status='时间限制'
            break
        master.solve()
        status=STATUS.get(master.status,'未确定')
        if master.status!=C.OPTIMAL and not (integrated and master.hassol):
            break
        opened=[round(a.x) for a in y]
        fixed_value=sum(c*v for c,v in zip(fixed,opened))
        if integrated:
            ub=master.objval
            lb=finite(master.bestbnd)
            best=opened
            best_ship=[[v.x for v in row] for row in q]
            break
        lb=master.objval
        sub=model(env)
        q,eq,caps,shipping=transport(sub,opened)
        sub.setObjective(shipping,C.MINIMIZE)
        if not remaining(sub,deadline):
            status='时间限制'
            break
        sub.solve()
        if sub.status!=C.OPTIMAL:
            status=STATUS.get(sub.status,'子问题未解')
            break
        allocation=[[v.x for v in row] for row in q]
        candidate=fixed_value+sub.objval
        if ub is None or candidate<ub:
            ub,best,best_ship=candidate,opened,allocation
        # Dual feasibility: alpha_j + beta_ij <= c_ij, beta_ij <= 0.
        # Clamp tiny positive noise, then enforce feasibility before using a cut.
        beta=[[min(0,caps[i][j].pi) for j in J] for i in I]
        alpha=[min(eq[j].pi,min(cost[i][j]-beta[i][j] for i in I)) for j in J]
        intercept=sum(demand[j]*alpha[j] for j in J)
        slopes=[sum(demand[j]*beta[i][j] for j in J) for i in I]
        if not math.isclose(intercept+sum(a*b for a,b in zip(slopes,opened)),sub.objval,rel_tol=1e-8,abs_tol=1e-6):
            raise ValueError('子问题原始值与对偶值不一致，已停止添加割。')
        done=ub-lb<=1e-7*max(1,abs(ub))
        cut=None
        if not done:
            master.addConstr(theta>=intercept+Q(a*x for a,x in zip(slopes,y)))
            cut=dict(constant=intercept,a=slopes,violation=candidate-lb)
        events.append(dict(tag='第 '+str(iteration)+' 轮 · '+('收敛' if done else '最优性割'),x=opened,
                           v=ub,b=lb,t=perf_counter()-start,iteration=iteration,ship=allocation,
                           fixed_cost=fixed_value,sub_cost=sub.objval,theta=lb-fixed_value,candidate=candidate,
                           dual_cut=cut))
        status='最优' if done else '迭代限制'
        if done:
            break
    events.append(dict(tag=status,x=best,v=ub,b=lb,t=perf_counter()-start,ship=best_ship,
                       fixed_cost=sum(a*b for a,b in zip(fixed,best)) if best else None,
                       sub_cost=sum(cost[i][j]*best_ship[i][j] for i in I for j in J) if best else None))
    return dict(kind='facility',engine='COPT · '+('整体 MILP' if integrated else 'Benders 分解'),
                status=status,events=events,sense='min',names=[f'F{i+1}' for i in I],
                meta=dict(view='facility',fixed=fixed,demand=demand,cost=cost,integrated=integrated,
                          iterations=limit))


def cutting_stock(d):
    """Column generation for 1-D cutting stock, then an integer restricted master."""
    width,sizes,need=d['width'],d['sizes'],d['demand']
    n=len(sizes)
    limit=d.get('iterations',50)
    if (type(width)!=int or not 1<=width<=100000 or len(need)!=n or not 1<=n<=50
            or any(type(s)!=int or not 1<=s<=width for s in sizes)
            or any(type(q)!=int or not 1<=q<=1000000 for q in need)
            or type(limit)!=int or not 1<=limit<=200):
        raise ValueError('请提供 1–50 种正整数规格和需求，规格不超过原料长度，迭代上限 1–200。')
    env=cp.Envr()
    start=perf_counter()
    deadline=start+milliseconds(d.get('budget_ms',15000))/1000
    patterns=[[width//s if i==j else 0 for j in range(n)] for i,s in enumerate(sizes)]
    events=EventLog()
    def master(integer):
        m=model(env)
        counts=[m.addVar(lb=0,vtype=C.INTEGER if integer else C.CONTINUOUS) for _ in patterns]
        m.setObjective(Q(counts),C.MINIMIZE)
        constraints=[m.addConstr(Q(a[i]*x for x,a in zip(counts,patterns))>=need[i]) for i in range(n)]
        return m,counts,constraints
    lower=sum(s*q for s,q in zip(sizes,need))/width
    reason='轮数上限'
    for iteration in range(1,limit+1):
        lp,counts,rows=master(False)
        if not remaining(lp,deadline):
            reason='时间限制'
            break
        lp.solve()
        if lp.status!=C.OPTIMAL:
            reason='受限主问题未解至最优'
            break
        prices=[max(0,row.pi) for row in rows]
        pricing=model(env)
        pricing.setParam(C.Param.RelGap,0)
        pricing.setParam(C.Param.AbsGap,0)
        a=[pricing.addVar(ub=width//s,vtype=C.INTEGER) for s in sizes]
        pricing.addConstr(Q(s*x for s,x in zip(sizes,a))<=width)
        pricing.setObjective(Q(pi*x for pi,x in zip(prices,a)),C.MAXIMIZE)
        if not remaining(pricing,deadline):
            reason='时间限制'
            break
        pricing.solve()
        if pricing.status!=C.OPTIMAL:
            reason='定价未解至最优'
            break
        pattern=[round(x.x) for x in a]
        used=sum(s*q for s,q in zip(sizes,pattern))
        if used>width:
            raise ValueError('新列超过原料长度')
        score=sum(pi*q for pi,q in zip(prices,pattern))
        # Scale dual prices by an upper bound on maximum pattern value.
        # The restricted LP alone is NOT a lower bound on the integer optimum.
        bound=max(1,score,finite(pricing.bestbnd) or 0)
        lower=max(lower,sum(pi*q for pi,q in zip(prices,need))/bound)
        improve=score>1+1e-7 and pattern not in patterns
        events.append(dict(tag='新增切割模式' if improve else '定价停止',iteration=iteration,
                           lp=lp.objval,x=[v.x for v in counts],v=None,b=lower,
                           price=prices,pattern=pattern,reduced_cost=1-score,added=improve,
                           columns=len(patterns),t=perf_counter()-start))
        if not improve:
            reason='无负检验数列' if score<=1+1e-7 else '重复列'
            break
        patterns.append(pattern)
    status='时间限制'
    value=None
    x=[]
    m,counts,_=master(True)
    if remaining(m,deadline):
        m.solve()
        status=STATUS.get(m.status,'未确定')
        if m.hassol:
            x=[round(v.x) for v in counts]
            value=sum(x)
            if any(sum(a[i]*v for v,a in zip(x,patterns))<need[i] for i in range(n)):
                raise ValueError('切割方案未满足需求')
            status='最优' if value==math.ceil(lower-1e-6) else '可行'
    events.append(dict(tag=status,x=x,v=value,b=lower,columns=len(patterns),t=perf_counter()-start))
    return dict(kind='stock',engine='COPT · 列生成',sense='min',status=status,events=events,
                names=[f'P{i+1}' for i in range(len(patterns))],
                meta=dict(view='stock',patterns=patterns,demand=need,sizes=sizes,width=width,reason=reason))
