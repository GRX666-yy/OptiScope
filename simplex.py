"""Classroom LPs. HiGHS performs the primal pivots, one iteration per call."""
import ast
import math
import re
from time import perf_counter

import highspy as hs
import numpy as np

from linear import build, model, MAX, S
from limits import milliseconds

EPS = 1e-8
MAX_FRAMES = 250


def expression(text, n):
    """A restricted affine grammar. Never evaluate input as Python code."""
    if not isinstance(text, str) or not 1 <= len(text.strip()) <= 300:
        raise ValueError('请输入长度不超过 300 的线性表达式')
    text = text.strip().lower().translate(str.maketrans('−－＋×·÷（）', '--+**/()'))
    text = re.sub(r'(?<=[\d.)])\s*(?=[xy(])', '*', text)
    if not re.fullmatch(r'[0-9e.\sxy()+*/-]+', text):
        raise ValueError('变量请使用 x1、x2 等，前两个也可写作 x、y')
    unit = np.eye(n+1)
    def read(node):
        if isinstance(node, ast.Constant) and type(node.value) in (int,float):
            if not abs(node.value) <= 1e12:
                raise ValueError('输入数字过大')
            return node.value * unit[n]
        if isinstance(node, ast.Name):
            key = {'x':'x1','y':'x2'}.get(node.id,node.id)
            if not re.fullmatch('x[1-9][0-9]?', key) or int(key[1:]) > n:
                raise ValueError(f'仅可用 x1 至 x{n}，请检查变量个数')
            return unit[int(key[1:])-1]
        if isinstance(node, ast.UnaryOp) and isinstance(node.op,(ast.UAdd,ast.USub)):
            return read(node.operand) * (-1 if isinstance(node.op,ast.USub) else 1)
        if isinstance(node, ast.BinOp):
            a,b = read(node.left),read(node.right)
            if isinstance(node.op,ast.Add): return a+b
            if isinstance(node.op,ast.Sub): return a-b
            if isinstance(node.op,ast.Mult):
                if not a[:-1].any(): return a[n]*b
                if not b[:-1].any(): return a*b[n]
            if isinstance(node.op,ast.Div) and not b[:-1].any() and b[n]!=0:
                return a/b[n]
        raise ValueError('仅支持线性加减、常数倍和除以非零常数')
    try:
        with np.errstate(all='raise'):
            return read(ast.parse(text,mode='eval').body)
    except (SyntaxError,RecursionError,ArithmeticError):
        raise ValueError('请检查表达式，例如 3x1 + 1/2 x2') from None


def parse(form):
    n, sense = form.get('n'),form.get('sense')
    rows = form.get('rows')
    if type(n)!=int or not 2<=n<=12 or sense not in ('min','max'):
        raise ValueError('请选择最大化或最小化，并设置 2–12 个变量')
    if not isinstance(rows,list) or not 1<=len(rows)<=40:
        raise ValueError('请输入 1–40 条约束')
    def check(a):
        if not np.isfinite(a).all() or np.abs(a).max()>1e8 or np.any((abs(a)>0)&(abs(a)<1e-8)):
            raise ValueError('请调整量纲，非零系数的绝对值需在 10⁻⁸ 至 10⁸ 之间')
        return a
    try:
        c = check(expression(form.get('objective'),n))
    except ValueError as e:
        raise ValueError(f'目标函数 · {e}') from None
    constraints=[]
    for i,row in enumerate(rows):
        try:
            if not isinstance(row,str) or len(row)>600:
                raise ValueError('请填写一条线性约束')
            pieces=re.split(r'(<=|>=|=)',row.replace('≤','<=').replace('≥','>='))
            if len(pieces)!=3:
                raise ValueError('请使用 ≤、≥ 或 =，例如 2x1 + x2 <= 8')
            left,op,right=pieces
            a=check(expression(left,n)-expression(right,n))
            constraints.append([a[:-1].tolist(),op,float(-a[-1])])
        except ValueError as e:
            raise ValueError(f'约束 {i+1} · {e}') from None
    return dict(type='linear',sense=sense,variables=[[f'x{i+1}','C',0,None] for i in range(n)],
                objective=c[:-1].tolist(),offset=float(c[-1]),constraints=constraints)


def standard(d):
    n=len(d['variables'])
    names=[v[0] for v in d['variables']]
    rows=d['constraints']
    a=np.asarray([r[0] for r in rows],float)
    b=np.array([r[2] for r in rows],float)
    art={}
    basis=[]
    signs=[]
    extra=[]
    for i,(_,op,_) in enumerate(rows):
        if b[i]<0:
            a[i]*=-1
            b[i]*=-1
            op={'<=':'>=','>=':'<=','=':'='}[op]
        signs.append(op)
        e=np.zeros(len(rows))
        e[i]=1
        if op!='=':
            extra.append(e if op=='<=' else -e)
            names.append(('s' if op=='<=' else 'u')+str(i+1))
        if op!='<=':
            art[len(names)]=i
            extra.append(e)
            names.append('a'+str(i+1))
        basis.append(len(names)-1)
    return np.column_stack([a,*extra]),b,names,basis,art,signs


def state(a,b,basis,c,names,d,phase):
    m=len(b)
    tab=np.linalg.solve(a[:,basis],np.column_stack((a,b))) if m else np.empty((0,len(c)+1))
    tab[np.abs(tab)<1e-10]=0
    x=np.zeros(len(c))
    x[basis]=tab[:,-1]
    if x.min() < -1e-6 or not np.isfinite(tab).all():
        raise ValueError('基矩阵数值不稳定，请调整输入量纲')
    rc=c-c[basis]@tab[:,:-1]
    rc[np.abs(rc)<1e-10]=0
    point=x[:len(d['variables'])]
    return dict(phase=phase,names=names,basis=basis.copy(),table=tab.tolist(),cost=c.tolist(),
                reduced=rc.tolist(),x=point.tolist(),z=float(point@d['objective']+d['offset']),
                aux=float(-c@x) if phase==1 else 0.,action='optimal')


def pivot(frame,row,col,cleanup=False):
    t=frame['table']
    ratios=[max(r[-1],0)/r[col] if r[col]>1e-10 else None for r in t]
    frame.update(action='cleanup' if cleanup else 'pivot',row=row,col=col,
                 ratios=[] if cleanup else ratios,pivot=t[row][col])


def phase_run(a,b,basis,c,names,d,phase,frames,deadline):
    h=model()
    for k,v in dict(presolve='off',solver='simplex',simplex_strategy=4,
                    simplex_iteration_limit=1,simplex_scale_strategy=0,
                    simplex_primal_edge_weight_strategy=0).items():
        if h.setOptionValue(k,v)!=hs.HighsStatus.kOk:
            raise ValueError('当前 HiGHS 不支持逐次单纯形迭代')
    xs=h.addVariables(len(c),lb=0,obj=c.tolist())
    h.changeObjectiveSense(MAX)
    for r,rhs in zip(a,b):
        h.addConstr(h.qsum(float(v)*xs[j] for j,v in enumerate(r) if v)==float(rhs))
    bs=hs.HighsBasis()
    B=hs.HighsBasisStatus
    bs.col_status=[B.kBasic if j in basis else B.kLower for j in range(len(c))]
    bs.row_status=[B.kLower]*len(b)
    bs.valid=True
    if h.setBasis(bs)!=hs.HighsStatus.kOk:
        raise ValueError('无法初始化单纯形基')
    visited=set()
    while True:
        if len(frames)>=MAX_FRAMES or perf_counter()>=deadline or tuple(basis) in visited:
            raise ValueError('逐步演示已达到时间或迭代上限，请增加限时或缩小模型')
        visited.add(tuple(basis))
        f=state(a,b,basis,c,names,d,phase)
        frames.append(f)
        h.setOptionValue('time_limit',max(0.,deadline-perf_counter()))
        h.run()
        status=h.getModelStatus()
        if status==S.kTimeLimit:
            raise ValueError('单纯形演示超时，请增加求解限时')
        if status not in (S.kOptimal,S.kUnbounded,S.kIterationLimit):
            raise ValueError('未能获得稳定的单纯形基，请简化模型或调整系数')
        new={i for i,s in enumerate(h.getBasis().col_status) if s==B.kBasic}
        if len(b)==0:
            new=set()
        entering=new-set(basis)
        leaving=set(basis)-new
        if len(entering)==len(leaving)==1:
            j=entering.pop()
            i=basis.index(leaving.pop())
            if f['table'][i][j]<=0:
                raise ValueError('换基数值异常，请检查模型量纲')
            pivot(f,i,j)
            basis[i]=j
            continue
        if entering or leaving or status==S.kIterationLimit:
            raise ValueError('求解器未返回单步换基，请检查模型量纲')
        if status==S.kUnbounded:
            for j,v in enumerate(f['reduced']):
                if v>0 and all(r[j]<=1e-10 for r in f['table']):
                    ray=np.zeros(len(c))
                    ray[j]=1
                    ray[basis]=[-r[j] for r in f['table']]
                    f.update(action='unbounded',col=j,ray=ray[:len(d['variables'])].tolist())
                    return '无界'
            raise ValueError('未能核验无界方向，请调整系数')
        return '最优'


def solve(form,budget=15000):
    start=perf_counter()
    deadline=start+milliseconds(budget)/1000
    d=parse(form)
    a,b,names,basis,art,signs=standard(d)
    frames=[]
    n=len(d['variables'])
    status=None
    if art:
        c=np.array([-1. if j in art else 0. for j in range(len(names))])
        phase_run(a,b,basis,c,names,d,1,frames,deadline)
        if frames[-1]['aux']>EPS:
            frames[-1]['action']='infeasible'
            status='不可行'
        else:
            # At zero auxiliary cost, replace zero basic artificials, or remove
            # a redundant equation using the original unit column as witness.
            alive=list(range(len(b)))
            while any(j in art for j in basis):
                f=frames[-1]
                i=next(i for i,j in enumerate(basis) if j in art)
                candidates=[j for j,v in enumerate(f['table'][i][:-1])
                            if j not in art and j not in basis and abs(v)>1e-10]
                if candidates:
                    pivot(f,i,candidates[0],True)
                    basis[i]=candidates[0]
                else:
                    orig=art[basis.pop(i)]
                    k=alive.index(orig)
                    f.update(action='redundant',row=i,removed=orig+1)
                    a=np.delete(a,k,axis=0)
                    b=np.delete(b,k)
                    alive.pop(k)
                frames.append(state(a,b,basis,c,names,d,1))
            frames[-1]['action']='phase2'
            keep=[j for j in range(len(names)) if j not in art]
            a=a[:,keep]
            names=[names[j] for j in keep]
            basis=[keep.index(j) for j in basis]
    if not status:
        c=np.zeros(len(names))
        c[:n]=np.array(d['objective'])*(1 if d['sense']=='max' else -1)
        status=phase_run(a,b,basis,c,names,d,2,frames,deadline)
    # Independent solve in original coordinates, including the objective offset.
    check,_=build(d)
    check.setOptionValue('solver','simplex')
    check.setOptionValue('presolve','off')
    check.setOptionValue('simplex_strategy',4)
    check.setOptionValue('time_limit',max(.001,deadline-perf_counter()))
    check.run()
    if check.getModelStatus()!={'最优':S.kOptimal,'无界':S.kUnbounded,'不可行':S.kInfeasible}[status]:
        raise ValueError('原模型与标准形式未能通过交叉验证，请检查系数或增加限时')
    if status=='最优' and not math.isclose(check.getObjectiveValue(),frames[-1]['z'],rel_tol=1e-7,abs_tol=1e-7):
        raise ValueError('目标值复核失败，请调整系数')
    return dict(model=d,frames=frames,status=status,signs=signs,elapsed=perf_counter()-start,
                engine='HiGHS · 原始单纯形法',pivots=sum(f['action'] in ('pivot','cleanup') for f in frames))
