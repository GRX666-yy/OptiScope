import math

def linear_proto(proto, mathopt=False):
    def bound(a):
        return a if math.isfinite(a) else None
    if mathopt:
        p = proto
        if any((p.auxiliary_objectives, p.quadratic_constraints, p.second_order_cone_constraints,
                p.sos1_constraints, p.sos2_constraints, p.indicator_constraints,
                p.objective.quadratic_coefficients.row_ids)):
            raise ValueError('MathOpt 仅接收单目标线性模型，请移除二次项或特殊约束。')
        vs, cs = p.variables, p.linear_constraints
        ids = {n:i for i,n in enumerate(vs.ids)}
        names = vs.names or ['x'+str(i) for i in vs.ids]
        variables = [[n, 'I' if i else 'C', bound(l), bound(h)]
                     for n,i,l,h in zip(names,vs.integers,vs.lower_bounds,vs.upper_bounds,strict=True)]
        objective = [0.]*len(ids)
        coeff = p.objective.linear_coefficients
        for j,v in zip(coeff.ids,coeff.values,strict=True):
            objective[ids[j]] = v
        matrix = {r:{} for r in cs.ids}
        a = p.linear_constraint_matrix
        for i,j,v in zip(a.row_ids,a.column_ids,a.coefficients,strict=True):
            matrix[i][ids[j]] = v
        rows = zip(matrix.values(),cs.lower_bounds,cs.upper_bounds,strict=True)
        maximize, offset = p.objective.maximize, p.objective.offset
    else:
        p = proto
        if p.general_constraint or p.HasField('quadratic_objective'):
            raise ValueError('MPModelProto 仅支持线性约束及线性目标。')
        variables = [[v.name,'I' if v.is_integer else 'C',bound(v.lower_bound),bound(v.upper_bound)] for v in p.variable]
        objective = [v.objective_coefficient for v in p.variable]
        rows = ((dict(zip(r.var_index,r.coefficient,strict=True)),r.lower_bound,r.upper_bound) for r in p.constraint)
        maximize, offset = p.maximize, p.objective_offset
    cons = []
    for a,l,h in rows:
        if l==h:
            cons.append([a,'=',h])
        else:
            if math.isfinite(l):
                cons.append([a,'>=',l])
            if math.isfinite(h):
                cons.append([a,'<=',h])
    return dict(type='linear',variables=variables,objective=objective,offset=offset,
                sense='max' if maximize else 'min',constraints=cons)
