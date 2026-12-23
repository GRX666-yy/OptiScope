'use strict'
// Clip a bounded window plane by plane, including equalities and flat faces.
// The returned points describe the relaxation inside the window only.
function clippedVertices(rows,ranges){
 const n=ranges.length,eps=1e-8
 const corners=seq(1<<n).map(id=>ranges.map((p,i)=>p[(id>>i)&1]))
 const unique=points=>{
  const map=new Map()
  for(const p of points)map.set(p.map(v=>Math.round(v/eps)).join('/'),p)
  return [...map.values()]
 }
 let faces=n===2?[[0,1,3,2]]:[[0,1,3,2],[4,5,7,6],[0,1,5,4],[2,3,7,6],[0,2,6,4],[1,3,7,5]]
 faces=faces.map(face=>face.map(i=>corners[i]))
 for(const [a,b] of rows){
  const cap=[],out=[]
  for(const face of faces){
   const keep=[]
   let p=face.at(-1),h=sum(a,p)-b
   for(const q of face){
    const k=sum(a,q)-b
    if((h>eps&&k< -eps)||(k>eps&&h< -eps)){
     const cross=p.map((x,j)=>x+(q[j]-x)*h/(h-k))
     keep.push(cross);cap.push(cross)
    }
    if(k<=eps)keep.push(q)
    p=q;h=k
   }
   if(keep.length)out.push(keep)
  }
  if(!out.length)return []
  if(n===3&&cap.length){
   for(const face of out)for(const p of face)if(Math.abs(sum(a,p)-b)<=eps)cap.push(p)
   const border=unique(cap)
   if(border.length>=3){
    const drop=a.map(Math.abs).indexOf(Math.max(...a.map(Math.abs)))
    const [i,j]=[0,1,2].filter(k=>k!==drop)
    const u=avg(border.map(p=>p[i])),v=avg(border.map(p=>p[j]))
    const angle=p=>Math.atan2(p[j]-v,p[i]-u)
    out.push(border.sort((p,q)=>angle(p)-angle(q)))
   }
  }
  faces=out
 }
 return unique(faces.flat())
}
function displayWindow(d,rows,events){
 const n=d.variables.length
 if(rows.length<=30)return vertices(rows,n)
 const limits=d.variables.map(([,kind,l,h])=>kind==='B'?[l??0,h??1]:[l,h])
 const ext=seq(n).map(()=>[0,1])
 for(const [a,b] of rows)for(let i=0;i<n;i++){
  if(!a[i])continue
  const val=b/a[i],side=+(a[i]>0)
  if(!Number.isFinite(val))continue
  if(a.every((v,j)=>!v||j===i)){
   const old=limits[i][side]
   limits[i][side]=old==null?val:side?Math.min(val,old):Math.max(val,old)
  }
  ext[i][0]=Math.min(ext[i][0],val)
  ext[i][1]=Math.max(ext[i][1],val)
 }
 const ranges=limits.map(([a,b],i)=>{
  const xs=events.filter(e=>Number.isFinite(e.x[i])).map(e=>e.x[i])
  let l=a??Math.min(...xs,ext[i][0]),h=b??Math.max(...xs,ext[i][1])
  if(h<=l){h=l+1;l--}
  return [l,h]
 })
 const pts=clippedVertices(rows,ranges)
 return pts.length?pts:[ranges.map(p=>p[0]),ranges.map(p=>p[1])]
}
function intervalView(r,e){
 const d=r.geom,[name,kind]=d.variables[0],x=e.x[0]
 let l=-Infinity,h=Infinity,empty=false
 for(const [[a],b] of planes(d,e.path)){
  if(a>0)h=Math.min(h,b/a)
  else if(a<0)l=Math.max(l,b/a)
  else if(b< -1e-8)empty=true
 }
 const integral=kind!=='C',intL=Math.ceil(l-1e-8),intH=Math.floor(h+1e-8)
 const fmt=v=>Number.isFinite(v)?f(v):v<0?'−∞':'+∞'
 const label='['+fmt(l)+', '+fmt(h)+']'
 let svg=text(42,41,name+'  ·  '+({C:'连续变量',B:'二元变量',I:'整数变量'}[kind]),ink,17,'start')
 const delta=Number.isFinite(h-l)?Math.max(1,h-l):5
 const left=Number.isFinite(l)?l:Number.isFinite(h)?h-delta:-delta
 const right=Number.isFinite(h)?h:left+2*delta
 const a=left-.12*delta,b=Math.max(left,right)+.12*delta
 const px=v=>44+552*(v-a)/(b-a)
 if(empty||l>h+1e-8)return ['一维可行区间',svg+text(320,180,'当前松弛区间为空','#bb4256',16),'','']
 const lo=Number.isFinite(l)?px(l):44,hi=Number.isFinite(h)?px(h):596
 svg+=text(595,41,label,green,16,'end')+line([38,186],[602,186],ink,1.6)
 svg+=rect(lo,174,Math.max(hi-lo,2),24,'#8be1d8ad','松弛区间 '+label,10)
 for(let j=0;j<=6;j++){
  const value=left+(right-left)*j/6
  if(j&&left===right)break
  svg+=line([px(value),198],[px(value),204],ink)+text(px(value),226,f(value),ink,12)
 }
 for(const v of [l,h])if(Number.isFinite(v))svg+=dot([px(v),186],6,green,'区间端点 '+fmt(v))
 if(integral){
  const first=Math.max(intL,Math.ceil(a)),last=Math.min(intH,Math.floor(b))
  if(last-first<100)for(let k=0;k<=last-first;k++)svg+=dot([px(first+k),186],3.8,ink,name+' = '+fmt(first+k))
 }
 if(Number.isFinite(x)){
  svg+=line([px(x),126],[px(x),180],gold,2,'4 3')+dot([px(x),186],8,gold,'当前解 '+fmt(x))
  svg+=text(Math.min(550,Math.max(90,px(x))),112,name+' = '+fmt(x),gold,15)
 }
 if(selectedRow>=0){
  const [c,,rhs]=d.constraints[selectedRow]||[]
  if(c?.[0]&&rhs/c[0]>=a&&rhs/c[0]<=b)svg+=line([px(rhs/c[0]),146],[px(rhs/c[0]),224],violet,3)
 }
 svg+=text(320,291,(d.sense==='min'?'最小化  ':'最大化  ')+expression(d.objective,r.names,d.offset||0),ink,16)
 return ['一维可行区间',svg,'青色为连续松弛区间 · 橙色为当前点',integral?(intL>intH?'无可行整数':'可行整数范围 '+fmt(intL)+' 至 '+fmt(intH)):'连续可行区间 '+label]
}
function signedMatrix(r,d){
 const pre=r.matrix_summary
 const rows=pre?.rows??d.constraints.length,cols=pre?.cols??d.variables.length
 const nx=pre?64:Math.min(64,cols),ny=pre?32:Math.min(32,rows)
 if(!rows)return ['约束矩阵',text(320,175,'模型只有变量上下界'),'',cols+' 个变量']
 const cells=new Map()
 let peak=0
 function add(i,j,v){
  if(!v)return
  const iy=Math.floor(i*ny/rows),ix=Math.floor(j*nx/cols),key=iy*nx+ix
  if(!cells.has(key))cells.set(key,[iy,ix,0,0,i,j,v])
  const cell=cells.get(key)
  cell[v>0?2:3]++
  cell[7]=(cell[7]||0)+Math.abs(v)
  peak=Math.max(peak,cell[7])
 }
 if(!pre)d.constraints.forEach(([row],i)=>{
  if(Array.isArray(row))row.forEach((v,j)=>add(i,j,v))
  else for(const j in row)add(i,+j,row[j])
 })
 let svg=rect(66,40,548,276,'#eef3f9'),count=0
 const w=548/nx,h=276/ny
 if(pre)peak=Math.max(1,...pre.cells.map(c=>c[2]+c[3]))
 const individual=!pre&&rows===ny&&cols===nx
 for(const [y,x,pos,neg,i,j,v,weight] of pre?.cells||cells.values()){
  count+=pos+neg
  const info=pos+neg===1&&!pre?'约束 '+(i+1)+' · '+r.names[j]+' 的系数 '+f(v):
   '行 '+(Math.ceil(y*rows/ny)+1)+'–'+Math.ceil((y+1)*rows/ny)+' · 列 '+(Math.ceil(x*cols/nx)+1)+'–'+Math.ceil((x+1)*cols/nx)+' · 正 '+pos+' · 负 '+neg
  const opacity=.16+.84*(weight??pos+neg)/(peak||1)
  svg+='<g data-info="'+esc(info)+'"><g opacity="'+opacity+'">'+rect(66+x*w,40+y*h,w-1,h-1,pos&&neg?violet:pos?green:gold,info,1.6)+'</g>'
  if(individual&&h>=17&&w>=f(v).length*7+8)svg+=text(66+(x+.5)*w,44+(y+.5)*h,f(v),opacity>.69&&pos?'white':ink,12)
  svg+='</g>'
 }
 if(individual&&w>=42)for(let j=0;j<cols;j++)svg+=text(66+(j+.5)*w,28,r.names[j].slice(0,Math.floor(w/13)),ink,12)
 else svg+=text(66,26,'变量 1',ink,12,'start')+text(614,26,String(cols),ink,12,'end')
 if(individual&&h>=16)for(let i=0;i<rows;i++)svg+=text(55,44+(i+.5)*h,'R'+(i+1),ink,11,'end')
 else svg+=text(56,52,'行 1',ink,12,'end')+text(56,314,rows,ink,12,'end')
 return ['约束矩阵',svg,'青正 · 橙负 · 紫色混合 · 灰色为零 · 深浅表示'+(pre?'非零数量':individual?'系数绝对值':'分块系数绝对值之和'),rows+' 行 × '+cols+' 列 · 非零系数 '+count+' · 密度 '+f(count*100/(rows*cols))+'%']
}
function domainView(r,e){
 const domains=r.meta.domains,n=Math.min(domains.length,12),step=292/n
 let svg=text(158,24,'变量',ink,13,'end')+text(344,24,'初始允许区间',ink,13)+text(582,24,'取值',ink,13)
 for(let i=0;i<n;i++){
  const bounds=domains[i],lo=bounds[0],hi=bounds.at(-1),x=e.x[i],y=46+step*i
  const px=v=>hi===lo?350:188+(v-lo)/(hi-lo)*325
  const info=r.names[i]+' · '+bounds.reduce((s,v,j)=>s+(j%2?f(v)+'] ':'['+f(v)+', '),'')+' · 当前值 '+f(x)
  svg+=text(159,y+5,r.names[i].slice(0,18),ink,12,'end')+line([188,y],[513,y],grid,3)
  for(let j=0;j<bounds.length;j+=2)svg+=rect(px(bounds[j])-2,y-5,px(bounds[j+1])-px(bounds[j])+4,10,'#5cb7af',info,4)
  if(Number.isFinite(x)&&x>=lo&&x<=hi)svg+=dot([px(x),y],5,gold,info)
  svg+=text(581,y+5,f(x))
 }
 return ['CP-SAT 变量域',svg,'各行独立缩放 · 点击区间查看允许取值 · 橙色为本步解','显示前 '+n+' / '+r.names.length+' 个变量，每个最多显示前 16 段初始域。']
}
function valueMap(r,e){
 const a=e.x
 if(!a.length)return ['变量取值图',text(320,180,'当前事件没有变量记录'),'','']
 const n=Math.min(a.length,1200),cols=Math.ceil(Math.sqrt(n*1.95)),rows=Math.ceil(n/cols)
 const w=570/cols,h=288/rows,scale=Math.max(1e-12,...a.slice(0,n).map(Math.abs))
 let svg=''
 for(let i=0;i<n;i++){
  const x=35+i%cols*w,y=32+Math.floor(i/cols)*h,v=a[i],name=r.names[i]||'x'+i
  const color=v===0?'#e9eff6':v>0?green:violet
  const label=esc(name+' = '+f(v))
  svg+='<g data-info="'+label+'"><g opacity="'+(v===0?1:.25+.75*Math.abs(v)/scale)+'">'+rect(x,y,w-2,h-2,color)+'</g>'
  if(w>=55&&h>30)svg+=text(x+w/2,y+h/2-4,name.slice(0,8),Math.abs(v)/scale>.55?'white':ink,11)+text(x+w/2,y+h/2+12,f(v),Math.abs(v)/scale>.55?'white':ink,12)
  svg+='</g>'
 }
 return ['变量取值图',svg,'颜色深浅表示绝对值 · 青色为正 · 紫色为负 · 浅灰为零','依变量顺序显示前 '+n+' / '+a.length+' 个值，未提供业务结构。']
}

function cutEdges(m,a){
 if(m.source==null||m.sink==null)return new Set()
 const next=new Map()
 function add(i,j){if(!next.has(i))next.set(i,[]);next.get(i).push(j)}
 m.arcs.forEach(([u,v,c],i)=>{
  if(c-a[i]>1e-6)add(u,v)
  if(a[i]>1e-6)add(v,u)
 })
 const reach=new Set([m.source]),cut=new Set()
 for(const i of reach)for(const j of next.get(i)||[])reach.add(j)
 if(!reach.has(m.sink))m.arcs.forEach(([u,v,c],i)=>{
  if(c>0&&reach.has(u)&&!reach.has(v))cut.add(i)
 })
 return cut
}
function networkTitle(m){
 return m.supplies?'最小费用流':'最大流与最小割'
}
function flowMatrix(m,a,n){
 const gridN=Math.min(n,38),w=520/gridN,h=276/gridN,blocks=new Map()
 for(let i=0;i<m.arcs.length;i++){
  const [u,v,c,k]=m.arcs[i],y=Math.floor(u*gridN/n),x=Math.floor(v*gridN/n),key=y*gridN+x
  const b=blocks.get(key)||{x,y,c:0,f:0,cost:0,count:0}
  b.f+=a[i];b.c+=c;b.cost+=(k||0)*a[i];b.count++;blocks.set(key,b)
 }
 let s=rect(70,43,520,276,'#f3f6fa')
 for(const b of blocks.values()){
  const label=j=>Math.ceil(j*n/gridN)+(n>gridN?'–'+(Math.ceil((j+1)*n/gridN)-1):'')
  const tip=label(b.y)+' → '+label(b.x)+' · '+b.count+' 条弧 · 流量 '+f(b.f)+' / '+f(b.c)+(m.supplies?' · 费用 '+f(b.cost):'')
  s+=rect(70+b.x*w,43+b.y*h,w-1,h-1,b.c&&b.f===b.c?gold:b.f?green:'#ccd7e6',tip,1)
 }
 s+=text(70,27,'出发节点 ↓',ink,12,'start')+text(590,27,'到达节点 →',ink,12,'end')
 return [m.supplies?'费用流矩阵':'网络流矩阵',s,'橙色为满载 · 青色有流量 · 灰色为空弧',n+' 个节点 · '+m.arcs.length+' 条弧 · 点击方格查看流量和费用']
}
function routePanel(m,e,svg){
 const routes=e.routes
 const timed=!!m.windows,loaded=!!m.demands
 const title=timed?'时间窗路线':loaded?'车辆载重路线':routes.length===1?'旅行商巡回图':'多车路线'
 const blue='#e6eef8',rail=124
 let s='<g transform="translate(0 37) scale(.766)">'+svg+'</g>'+line([489,30],[489,330],grid)
 let hint=routes.map((p,i)=>'车 '+(i+1)+'　'+p.join(' → ')).join('　 /　')
 if(timed){
  const stops=routes.flatMap((p,i)=>p.slice(1,-1).map(j=>({j,i})))
  const end=Math.max(...m.windows.map(w=>w[1]),1)
  s+=text(505,40,'允许到达时间',ink,13,'start')
  const step=Math.min(32,236/Math.max(1,stops.length))
  stops.forEach(({i,j},k)=>{
   const [a,b]=m.windows[j],y=62+k*step
   s+='<g pointer-events="bounding-box" data-group="v'+i+'" data-info="'+esc('节点 '+j+' · 车 '+(i+1)+' · 时间窗 '+a+'–'+b)+'">'
   if(step>=14)s+=text(523,y+5,j,ink,11,'end')
   s+=line([530,y],[626,y],blue,2)+rect(530+96*a/end,y-step*.18,Math.max(2,96*(b-a)/end),Math.max(1,step*.36),palette[i%palette.length],'节点 '+j+' · 车 '+(i+1)+' · 时间窗 '+a+'–'+b)+'</g>'
  })
  s+=text(530,317,'0',ink,11)+text(626,317,end,ink,11,'end')
 }else if(loaded){
  s+=text(505,40,'载重 / 容量',ink,13,'start')
  const step=Math.min(61,272/routes.length)
  routes.forEach((p,i)=>{
   const load=p.slice(1,-1).reduce((v,j)=>v+m.demands[j],0),cap=m.capacities?.[i],top=60+i*step
   const tag='车 '+(i+1)+'　'+load+' / '+(cap??'—')
   s+='<g pointer-events="bounding-box" data-group="v'+i+'" data-info="'+esc(tag+' · '+p.join(' → '))+'">'
   if(step>24)s+=text(505,top+10,tag,ink,12,'start')
   const y=top+(step>24?17:0)
   s+=rect(505,y,rail,Math.min(12,step*.7),blue,tag)+rect(505,y,rail*Math.min(1,load/(cap||load||1)),Math.min(12,step*.7),palette[i%palette.length],tag)+'</g>'
  })
 }else{
  const order=routes.flatMap((path,i)=>path.map((j,k)=>({j,i,k})))
  s+=text(505,39,'访问顺序',ink,13,'start')
  const step=Math.min(26,260/Math.ceil(order.length/3))
  order.forEach(({i,j,k},t)=>{
   const x=519+(t%3)*40,y=63+Math.floor(t/3)*step
   const tip='车 '+(i+1)+' · 第 '+k+' 站 · 节点 '+j
   s+='<g pointer-events="bounding-box" data-group="v'+i+'" data-info="'+esc(tip)+'">'+dot([x,y],Math.min(10,step*.44),j===routes[i][0]?gold:palette[i%palette.length],tip)
   if(step>11)s+='<text x="'+x+'" y="'+(y+4)+'" text-anchor="middle" font-size="10" fill="white" pointer-events="none">'+j+'</text></g>'
   else s+='</g>'
  })
 }
 return [title,s,'橙色为仓库 · 连线颜色区分车辆'+(m.points?' · 等比例坐标':' · 示意布局')+(timed?' · 右侧为时间窗，非实际到达时刻':''),hint]
}


// Keep the original geometry available. The second view uses the actual
// objective coefficients and the selected event, including LP relaxations.
function analysisName(d){
 const mix=new Set(d.variables.map(v=>v[1])).size>1
 if(mix)return d.sense==='min'?'混合决策与成本':'混合决策与收益'
 if(d.variables.every(v=>v[1]==='C')&&d.constraints.length&&d.constraints.every(([a,op,b])=>op==='<='&&b>0&&Object.values(a).every(x=>x>=0))&&d.variables.every(v=>v[2]>=0&&v[2]!=null))return '资源使用与产量'
 return '目标贡献'
}
function setupLinearViews(r){
 $('analysisOption')?.remove()
 const d=r.geom||r.slice_model
 if(!d)return
 const opt=new Option(analysisName(d),'analysis')
 opt.id='analysisOption';$('layer').add(opt)
}
function objectiveView(r,e){
 const d=r.geom||r.slice_model,title=analysisName(d),x=e.x
 if(x.length!==d.variables.length)return [title,text(320,180,'当前事件没有完整解向量'),'','']
 const contributions=x.map((v,i)=>v*d.objective[i]),total=contributions.reduce((s,v)=>s+v,d.offset||0)
 const active=seq(x.length).sort((i,j)=>Math.abs(contributions[j])-Math.abs(contributions[i]))
 if(title==='资源使用与产量'){
  const rows=d.constraints.map(([row,,rhs],i)=>{
   const use=x.map((v,j)=>v*(row[j]||0)),sum=use.reduce((a,b)=>a+b,0)
   return {i,rhs,use,sum}
  }).sort((a,b)=>b.sum/b.rhs-a.sum/a.rhs).slice(0,6)
  const shown=active.slice(0,6),yp=(i,n)=>60+(i+.5)*260/n
  let s=text(25,32,'约束用量 / 上限',ink,14,'start')+text(605,32,'变量取值',ink,14,'end')
  rows.forEach(({i,rhs,use,sum},a)=>{
   const y=yp(a,rows.length)
   shown.forEach((j,b)=>{
    if(!use[j])return
    const z=yp(b,shown.length)
    const tip='约束 '+(i+1)+' · '+r.names[j]+' 消耗 '+f(use[j])+' · 占容量 '+f(100*use[j]/rhs)+'%'
    s+='<path d="M 175 '+y+' C 300 '+y+' 340 '+z+' 466 '+z+'" fill="none" stroke="'+palette[b]+'" stroke-width="'+(1+20*Math.min(1,use[j]/rhs))+'" opacity=".57"><title>'+esc(tip)+'</title></path>'
   })
  })
  rows.forEach(({i,rhs,sum},a)=>{
   const y=yp(a,rows.length),tight=Math.abs(sum-rhs)<1e-7
   s+='<g data-info="'+esc('约束 '+(i+1)+' · 余量 '+f(rhs-sum))+'">'+rect(22,y-19,153,38,'#ebf2f9','',7)+rect(22,y+13,153*Math.max(0,Math.min(1,sum/rhs)),5,tight?gold:green)+text(34,y+3,'R'+(i+1)+'   '+f(sum)+' / '+f(rhs),ink,13,'start')+'</g>'
  })
  shown.forEach((j,b)=>{
   const y=yp(b,shown.length)
   s+='<g data-info="'+esc(r.names[j]+' · 目标贡献 '+f(contributions[j]))+'">'+rect(466,y-17,150,34,palette[b],'',7)+text(541,y+5,r.names[j].slice(0,7)+'  '+f(x[j]),'white',13)+'</g>'
  })
  return [title,s,'线宽为各变量使用的容量比例 · 橙色下划线表示约束已满','按使用率和贡献绝对值各显示前 6 项 · 目标值 '+f(total)]
 }
 let s=text(40,34,'变量与类型',ink,14,'start')+text(290,34,'取值 × 目标系数',ink,14)+text(599,34,'目标贡献',ink,14,'end')
 const shown=active.slice(0,7),step=Math.min(68,236/shown.length)
 shown.forEach((j,i)=>{
  const y=69+i*step,kind=d.variables[j][1],c={C:green,I:'#4362cf',B:violet}[kind]
  const tip=r.names[j]+' · '+f(x[j])+' × '+f(d.objective[j])+' = '+f(contributions[j])
  s+='<g data-info="'+esc(tip)+'">'+rect(27,y-14,586,28,'#f0f5fa','',7)+rect(34,y-11,48,22,c,'',5)+text(58,y+4,{C:'连续',I:'整数',B:'二元'}[kind],'white',11)+text(95,y+5,r.names[j].slice(0,10),ink,13,'start')+text(290,y+5,f(x[j])+' × '+f(d.objective[j]),ink,13)+line([395,y],[476,y],c,2)+dot([476,y],4,c)+text(598,y+5,f(contributions[j]),c,15,'end')+'</g>'
 })
 s+=rect(27,295,586,42,'#162d4d','',8)+text(45,322,'目标值（含常数项 '+f(d.offset||0)+'）','white',14,'start')+text(592,322,f(total),'#8eefd9',18,'end')
 return [title,s,'各变量对当前目标值的贡献',x.length>7?'按绝对值显示贡献最大的 7 项，合计使用所有变量。':'当前事件的解向量与原始目标系数相乘。']
}
