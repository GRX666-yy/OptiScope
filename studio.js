'use strict'
const families={
 stock:'一维下料 · 列生成',
 facility:'设施选址 · Benders 分解',
 knapsack:'多维背包 · CP-SAT',linear:'线性 / 整数规划',
 assignment:'任务分配',binpack:'一维装箱',jobshop:'车间调度',queens:'N 皇后',
 maxflow:'最大流',mincost:'最小费用流',tsp:'旅行商 TSP',cvrp:'容量车辆路径 CVRP',vrptw:'时间窗路径 VRPTW'
}
const engineNames={copt:'COPT',highs:'HiGHS · SciPy',sat:'OR-Tools CP-SAT'}
function alternatives(type){
 const keys=type==='knapsack'?['copt','highs']:['assignment','binpack','jobshop','queens','maxflow','mincost','routing','facility'].includes(type)?['copt']:[]
 return keys.filter(k=>k!=='copt'||runtime.copt)
  .map(key=>[key,type==='facility'?'COPT · 整体 MILP':engineNames[key]])
}
function currentType(){return request.model?.type||(request.file?request.format==='cp'?'cp':'linear':'replay')}
function familyOf(d){
 if(d?.type==='routing')return d.windows?'vrptw':d.demands?'cvrp':'tsp'
 return d?.type||'linear'
}
let controller=null
function syncTools(){
 $('experiment').disabled=currentType()==='replay'
 $('generate').disabled=false
 $('compare').disabled=$('engine').options.length<2
 $('map').disabled=true
 $('live').disabled=currentType()==='replay'
 $('live').checked=!['replay','maxflow','mincost'].includes(currentType())
}
function stopMonitor(){
 if(controller)controller.abort()
 controller=null
 if(frame)cancelAnimationFrame(frame)
 frame=null
}
function finishMonitor(){
 $('experiment').disabled=currentType()==='replay'
 $('progress').textContent=''
 $('monitor').hidden=true
 $('cancelRun').hidden=true
 $('live').disabled=currentType()==='replay'
 $('compare').disabled=$('engine').options.length<2
}
let frame=null
const dataColors=['#058477','#5c64cf','#d47225','#1184b5','#b83b71','#747e25']
function trajectory(traces,W,H,time=null){
 const series=traces.map(s=>({...s,points:s.points.filter(e=>Number.isFinite(e.t)&&Number.isFinite(e.v))}))
 const pts=series.flatMap(s=>s.points)
 if(!pts.length)return text(W/2,H/2,'还没有可行目标值',ink,14)
 const lo=Math.min(...pts.map(e=>e.v)),hi=Math.max(...pts.map(e=>e.v))
 const extent=Math.max(.000001,...traces.flatMap(s=>s.points.map(e=>e.t||0)))
 const X=t=>86+(W-120)*t/extent,Y=v=>lo===hi?H*.48:H-38-(H-65)*(v-lo)/(hi-lo)
 let s=''
 for(const v of new Set([lo,(lo+hi)/2,hi]))s+=line([86,Y(v)],[W-34,Y(v)])+text(76,Y(v)+4,f(v),ink,12,'end')
 for(let j=0;j<=4;j++)s+=text(X(j*extent/4),H-12,ms(j*extent/4),ink,12)
 for(const set of series){
  let prev=null
  for(const p of set.points){
   const xy=[X(p.t),Y(p.v)]
   if(prev)s+=line(prev,[xy[0],prev[1]],set.color,2)+line([xy[0],prev[1]],xy,set.color,2)
   s+=dot(xy,3.5,set.color,set.name+' · '+ms(p.t)+' ms · '+f(p.v))
   prev=xy
  }
 }
 if(time!=null)s+=line([X(time),12],[X(time),H-35],ink,1.4,'4 4')
 return s
}
function livePaint(events){
 const last=events.at(-1)
 if(!last)return
 $('liveInfo').textContent=events.length+' 条事件 · '+ms(last.t)+' ms'
 $('liveList').innerHTML=events.slice(-5).reverse().map(e=>'<div><span>'+esc(e.tag)+'</span><b>'+esc(f(e.lp??e.v))+'</b><small>'+esc(ms(e.t))+' ms</small></div>').join('')
 const pts=events.map(e=>({...e,v:e.b}))
 const hasB=pts.some(e=>e.v!=null)
 $('livePlot').innerHTML=trajectory([{name:'可行值',color:green,points:events},{name:'全局界',color:violet,points:pts}],640,205)
 $('liveHint').textContent='横轴为时间（ms） · 绿色为可行值'+(hasB?'，紫色为全局界':'')+' · 已收到 '+events.length+' 条记录'
}
async function solveRequest(body,id,label=''){
 $('experiment').disabled=true
 const live=$('live').checked
 controller=new AbortController()
 const events=[]
 $('map').disabled=true
 $('compare').disabled=true
 $('cancelRun').hidden=false
 $('live').disabled=true
 $('monitor').hidden=!live
 $('liveTitle').textContent=(label||$('engine').selectedOptions[0].text)+' · 实时观察'
 $('liveInfo').textContent='启动求解器…'
 $('livePlot').innerHTML=text(320,102,'等待求解器报告首个事件',ink,14)
 $('liveList').replaceChildren()
 $('liveHint').textContent='没有中间回调的接口只返回最终结果。'
 const budget=body.budget_ms??body.model?.budget_ms
 const stream=live||budget>1000
 const started=performance.now()
 const response=await fetch(stream?'/stream':'/solve',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,observe:live}),signal:controller.signal})
 let out
 if(!stream||!response.ok)out=await response.json()
 else{
  const reader=response.body.getReader(),decoder=new TextDecoder()
  let pending=''
  for(;;){
   const {done,value}=await reader.read()
   if(id!==serial)throw Error('请求已更新')
   pending+=decoder.decode(value,{stream:!done})
   const rows=pending.split('\n')
   pending=rows.pop()
   for(const line of rows){
    if(!line.trim())continue
    const data=JSON.parse(line)
    if(data.heartbeat||data.event)$('progress').textContent=(label||'正在求解')+' · 请求已用 '+((performance.now()-started)/1000).toFixed(1)+' 秒'+(budget?'　求解限时 '+duration(budget):'')
    if(data.start)$('liveInfo').textContent='已连接'
    if(data.event){
     events.push(data.event)
     if(events.length>350&&events.length%20!==0)continue
     if(!frame)frame=requestAnimationFrame(()=>{frame=null;if(id===serial)livePaint(events)})
    }
    if(data.result)out=data.result
   }
   if(done)break
  }
  if(frame)cancelAnimationFrame(frame)
  frame=null
  if(out&&live)out.received=events.length
 }
 if(!response.ok||out?.error||!out)throw Error(out?.error||'未收到完整结果，请检查本地服务后重试。')
 if(budget)out.budget_ms=budget
 $('progress').textContent=''
 return out
}
$('cancelRun').onclick=()=>{
 ++serial;stopMonitor();finishMonitor();$('progress').textContent='已停止等待，后台进程会在检测到断开后退出。'
 if(!$('comparison').hidden){
  for(const item of comparisons)if(!item.result&&!item.error)item.state='已停止等待'
  $('cmpClose').disabled=false;$('cmpSave').disabled=false;compareDraw()
 }
 $('run').disabled=false
}
$('live').onchange=()=>{$('pending').hidden=false}
$('live').title='开启后接收真实求解事件，短时预算研究建议关闭采集以减少扰动。'

// Simultaneous display, sequential solves. All runs share a frozen request.
let comparisons=[],comparisonRequest=null
function compareOptions(){
 stop()
 const isBag=currentType()==='knapsack'
 $('compareIntro').textContent=isBag?'各求解器使用相同的价值、重量和容量。CP-SAT 需要整数数据。':'使用同一模型的原生求解模式，各求解器报告自己能提供的轨迹。'
 if(currentType()==='facility')$('compareIntro').textContent='同一设施选址模型，对比 COPT 分解求解与整体建模。'
 if(['maxflow','mincost'].includes(currentType()))$('compareIntro').textContent='仅 COPT 支持求解限时，OR-Tools 图算法按原生方式运行。'
 $('cmpLimit').hidden=$('budgetBox').hidden&&!['maxflow','mincost'].includes(currentType())
 const unit=+$('budgetUnit').value
 setLimit('cmpBudget',$('budget').valueAsNumber*unit,unit)
 $('compareEngines').innerHTML=[...$('engine').options].map(o=>'<label><input type="checkbox" checked value="'+esc(o.value)+'">'+esc(o.text)+'</label>').join('')
 $('cmpError').textContent=''
 $('compareOptions').showModal()
}
$('compare').onclick=compareOptions
$('cmpStart').onclick=async()=>{
 const keys=[...$('compareEngines').querySelectorAll(':checked')]
 if(keys.length<2){$('cmpError').textContent='请至少选择两个求解器。';return}
 let budget
 try{if(!$('cmpLimit').hidden)budget=getLimit('cmpBudget')}
 catch(e){$('cmpError').textContent=e.message;return}
 $('compareOptions').close()
 const id=++serial
 stopMonitor();message('')
 comparisonRequest=structuredClone(request)
 if(!$('cmpLimit').hidden){
  applyLimit(comparisonRequest,budget)
  applyLimit(request,budget)
  setLimit('budget',budget,+$('cmpBudgetUnit').value)
 }
 comparisons=keys.map((o,j)=>({key:o.value,name:o.parentElement.textContent,color:dataColors[j%dataColors.length],state:'等待中'}))
 $('result').hidden=true;$('run').disabled=true;$('save').disabled=true;$('map').disabled=true
 $('comparison').hidden=false;$('cmpClose').disabled=true;$('cmpSave').disabled=true
 $('cmpClock').value=1000
 $('cmpSummary').textContent=$('sample').selectedOptions[0].text+($('cmpLimit').hidden?'':(['maxflow','mincost'].includes(currentType())?' · COPT 限时 ':' · 每次限时 ')+duration(budget))
 $('cmpNote').textContent=compareNote
 for(const item of comparisons){
  if(id!==serial)return
  item.state='求解中';compareDraw()
  const started=performance.now()
  try{
   const r=await solveRequest({...comparisonRequest,mode:'native',engine:item.key},id,item.name)
   if(id!==serial)return
   item.result=r;item.state=r.status;item.latency=performance.now()-started
  }catch(e){if(id!==serial)return;item.state='失败';item.error=e.message}
 }
 if(id!==serial)return
 finishMonitor()
 $('run').disabled=false;$('cmpClose').disabled=false;$('cmpSave').disabled=false
 compareDraw()
 const ok=comparisons.find(item=>item.result)
 if(ok)inspectComparison(ok)
}
const compareNote='横轴为各求解器报告的毫秒数。首条可行记录可能是空背包。仅有终态的引擎只画终点，空白表示该时刻还没有记录。实际耗时可能超过预算。'
function inspectComparison(entry){
 stop();latency=currentType()==='replay'?0:entry.latency
 loadResult(entry.result)
 $('timing').textContent='对比详情 · '+$('timing').textContent
}
function compareDraw(){
 const series=comparisons.map(o=>({name:o.name,points:o.result?.events||[],color:o.color}))
 const maxT=Math.max(0,...series.flatMap(s=>s.points.map(p=>p.t)))
 const cursor=maxT*(+$('cmpClock').value/1000)
 $('clockValue').textContent=ms(cursor)+' ms'
 $('cmpChart').innerHTML=trajectory(series,900,240,cursor)
 $('cmpLegend').innerHTML=series.map(s=>'<span><b style="color:'+s.color+'">●</b> '+esc(s.name)+'</span>').join('')
 $('cmpTable').innerHTML='<table><thead><tr>'+['求解器','状态','观察时刻的值','最终可行值','最终界','首个可行记录 / ms','求解 / ms','请求 / ms','详情'].map(v=>'<th>'+v+'</th>').join('')+'</tr></thead><tbody>'+comparisons.map((item,j)=>{
  const pts=item.result?.events||[],last=pts.at(-1),first=pts.find(e=>e.v!=null),active=pts.filter(e=>e.t<=cursor+1e-10&&e.v!=null).at(-1)
  const status=item.state+(last&&!first&&!['不可行','无界'].includes(item.state)?' · 未找到可行解':'')
  const vals=[status,f(active?.v),f(last?.v),f(last?.b),ms(first?.t),ms(last?.t),item.latency?.toFixed(1)??'—']
  return '<tr><td><b style="color:'+item.color+'">●</b> '+esc(item.name)+'</td>'+vals.map(v=>'<td>'+esc(v)+'</td>').join('')+'<td><button data-run="'+j+'" '+(!last||$('cmpClose').disabled?'disabled':'')+'>查看</button></td></tr>'+(item.error?'<tr><td class="issue" colspan="9">'+esc(item.error)+'</td></tr>':'')
 }).join('')+'</tbody></table>'
}
$('cmpTable').onclick=e=>{
 const b=e.target.closest('button[data-run]')
 if(b){inspectComparison(comparisons[+b.dataset.run]);$('result').scrollIntoView({behavior:'smooth'})}
}
$('cmpClock').oninput=compareDraw
$('cmpClose').onclick=()=>$('comparison').hidden=true
$('cmpSave').onclick=()=>download({input:comparisonRequest,runs:comparisons,summary:$('cmpSummary').textContent},'OptiScope-comparison')
function restoreComparison(bundle){
 comparisons=bundle.runs.map((row,i)=>({...row,color:dataColors[i%dataColors.length]}))
 comparisonRequest=bundle.input
 $('comparison').hidden=false
 $('cmpClose').disabled=false;$('cmpSave').disabled=false
 $('cmpClock').value=1000
 $('cmpSummary').textContent='离线 · '+(bundle.summary||'对比回放')
 $('cmpNote').textContent=compareNote
 compareDraw()
 const ok=comparisons.find(v=>v.result)
 if(ok)inspectComparison(ok)
}


// Deterministic local instance generator, with different schemas for each family.
const param=(label,value,min,max)=>({label,value,min,max})
const seedParam=param('数据种子',42,0,2147483647)
function fieldsFor(type){
 const d=request.model||{},same=familyOf(d)===type
 const cap=param('容量占总重量的百分比',35,1,100)
 const weights={maxWeight:param('单项最大重量',50,1,10000),maxValue:param('物品最大价值',100,1,10000)}
 const schema={
  stock:{n:param('规格数量',d.sizes?.length||5,1,50),width:param('原料长度',d.width||110,5,100000),qty:param('最大需求',50,1,10000),iterations:param('迭代上限',d.iterations??50,1,200)},
  facility:{n:param('候选设施数',d.fixed?.length||5,1,40),m:param('客户数',d.demand?.length||8,1,120),fixed:param('最大固定费',45,1,10000),cost:param('最大单位运费',12,1,10000),qty:param('最大需求',8,1,10000),iterations:param('迭代上限',d.iterations??50,1,200)},
  knapsack:{n:param('物品数',d.values?.length||30,1,3000),m:param('资源维数',d.capacities?.length||2,1,30),ratio:cap,...weights},
  linear:{n:param('变量个数',d.variables?.length||2,1,500),m:param('约束行数',d.constraints?.length||4,1,500),kind:{label:'变量类型',choices:{I:'整数',C:'连续',B:'二元',M:'混合整数'},value:d.variables?.[0]?.[1]||'I'},upper:param('变量上界（二元变量固定为 1）',10,1,1000),ratio:param('资源上限占比 / %',45,1,100),maxValue:param('最大目标系数',10,1,1000)},
  assignment:{n:param('人员数',d.costs?.length||6,1,60),m:param('任务数',d.costs?.[0]?.length||5,1,60),cost:param('最大分配成本',120,1,99999)},
  jobshop:{n:param('作业数',d.jobs?.length||6,1,60),m:param('机器数',d.jobs?.[0]?.length||4,1,20),duration:param('最长工序时间',12,1,1000)},
  binpack:{n:param('物品数',d.weights?.length||12,1,80),capacity:param('每箱容量',typeof d.capacity==='number'?d.capacity:10,1,10000),weight:param('最大物品重量',8,1,10000)},
  queens:{n:param('棋盘边长',d.n||8,1,100)},
  maxflow:{n:param('节点数',8,2,80),capacity:param('最大弧容量',50,1,10000),extra:param('附加弧数',4,0,90)},
  mincost:{n:param('节点数',8,2,80),capacity:param('弧容量',50,1,10000),extra:param('附加弧数',4,0,90),cost:param('最大单位费用',12,1,1000),supply:param('源点供给量',30,1,10000)}
 }
 const route={n:param('客户数（不含仓库）',same?Math.max(1,(d.points||d.matrix||[]).length-1):15,1,150),range:param('坐标范围',100,10,10000)}
 schema.tsp=route
 const cars=param('车辆数',d.vehicles||3,1,30)
 schema.cvrp={...route,cars,cap:param('单车容量',40,1,10000),demand:param('客户最大需求',5,1,1000)}
 schema.vrptw={...route,cars,window:param('时间窗宽度',150,1,99999)}
 const params=schema[type]
 if(hasLimit(type)){
  let ms=defaults[type]??15000
  if(same)try{ms=getLimit()}catch{}
  params.budget=param('求解限时',ms,1,MAX_BUDGET)
 }
 if(type!=='queens')params.seed=seedParam
 return params
}
let fieldSpec
function builderFields(){
 const t=$('family').value
 fieldSpec=fieldsFor(t)
 const prior=request.model?.generation?.family===t?request.model.generation.params:{}
 $('fields').innerHTML=Object.entries(fieldSpec).map(([key,a])=>{
  if(key==='budget')return '<div class="budgetField"><label for="p_budget">求解限时 · 最长 24 小时</label>'+timeField('p_budget')+'</div>'
  const v=prior[key]??a.value
  const input=a.choices?'<select id="p_'+key+'">'+Object.entries(a.choices).map(([k,n])=>'<option value="'+k+'" '+(v===k?'selected':'')+'>'+n+'</option>').join('')+'</select>':
   '<input required type="number" id="p_'+key+'" min="'+a.min+'" max="'+a.max+'" step="1" value="'+Math.max(a.min,Math.min(a.max,Number(v)||0))+'">'
  return '<label>'+a.label+input+'</label>'
 }).join('')
 if(fieldSpec.budget){
  const ms=fieldSpec.budget.value
  setLimit('p_budget',ms,ms%60000===0?60000:ms%1000===0?1000:1)
 }
 $('buildError').textContent=''
 $('sizeHint').textContent=({
  stock:'生成不同长度的产品。价格由受限主问题的对偶值给出。',
  facility:'无容量限制。先由主问题选址，再解运输 LP。可以和整体 MILP 比较。',
  linear:'1 个变量查看区间，2 或 3 个变量查看可行域，三个及以上变量可选轴，对比切片与投影，或查看约束矩阵。',
  assignment:'每项任务恰好分给一个人，每人最多一项。',
  jobshop:'每个作业以随机顺序各访问一台机器一次。',
  cvrp:'容量太小可能无解。距离为欧氏距离取整。',
  vrptw:'时间窗围绕一组可执行的参考路线生成，距离为欧氏距离取整。',
  tsp:'0 号节点为仓库，使用一辆车。',
  knapsack:'使用整数权重和价值，可对比多种求解器。'
 })[t]||'个别参数组合可能没有可行解，程序会保留求解器返回的状态。'
}
function generateData(type,p){
 let state=p.seed>>>0
 const rnd=(l,h)=>{
  state=(Math.imul(1664525,state)+1013904223)>>>0
  return l+Math.floor((state/4294967296)*(h-l+1))
 }
 const {n,m}=p
 const arr=(len,cb)=>Array.from({length:len},(_,i)=>cb(i))
 const nums=(len,hi)=>arr(len,()=>rnd(1,hi))
 const shuffled=len=>{
  const a=seq(len)
  for(let i=len-1;i>0;i--){const k=rnd(0,i);[a[k],a[i]]=[a[i],a[k]]}
  return a
 }
 let d={type,generation:{family:type,params:p}}
 if(hasLimit(type))d.budget_ms=p.budget
 if(type==='knapsack'){
  const rows=arr(m,()=>nums(n,p.maxWeight))
  const caps=rows.map(row=>Math.max(1,Math.floor(row.reduce((a,b)=>a+b,0)*p.ratio/100)))
  d.values=nums(n,p.maxValue)
  d.weights=rows;d.capacities=caps
 }else if(type==='linear'){
  if(n*m>100000)throw Error('本地稠密模板最多生成 100000 个系数，请减少行数或变量数。')
  d.sense='max';d.objective=nums(n,p.maxValue)
  d.variables=arr(n,i=>[n<=3?'xyz'[i]:'x'+i,p.kind==='M'?(i%2?'C':'I'):p.kind,0,p.kind==='B'?1:p.upper])
  d.constraints=arr(m,()=>{
   const row=nums(n,10)
   return [row,'<=',Math.max(1,Math.floor(sum(row,d.variables.map(v=>v[3]))*p.ratio/100))]
  })
 }else if(type==='stock'){
  if(n>p.width)throw Error('规格数量不能超过原料长度。')
  d.sizes=arr(n,i=>rnd(Math.floor(i*p.width/n)+1,Math.floor((i+1)*p.width/n)))
  d.width=p.width;d.demand=nums(n,p.qty);d.iterations=p.iterations
 }else if(type==='facility'){
  d.fixed=nums(n,p.fixed)
  d.cost=arr(n,()=>nums(m,p.cost))
  d.demand=nums(m,p.qty)
  d.iterations=p.iterations
 }else if(type==='assignment'){
  if(m>n)throw Error('人员数不得少于任务数。')
  d.costs=arr(n,()=>nums(m,p.cost))
 }else if(type==='jobshop'){
  d.jobs=arr(n,()=>shuffled(m).map(machine=>[machine,rnd(1,p.duration)]))
 }else if(type==='binpack'){
  if(p.weight>p.capacity)throw Error('最大物品重量不能超过每箱容量。')
  d.weights=nums(n,p.weight);d.capacity=p.capacity
 }else if(type==='queens')d.n=n
 else if(['mincost','maxflow'].includes(type)){
  const pairs=[]
  for(let i=0;i<n-1;i++)for(let j=i+2;j<n;j++)pairs.push([i,j])
  if(p.extra>pairs.length)throw Error('当前节点数最多可增加 '+pairs.length+' 条弧。')
  const edges=arr(n-1,i=>[i,i+1]).concat(shuffled(pairs.length).slice(0,p.extra).map(i=>pairs[i]))
  if(type==='maxflow'){
   d.arcs=edges.map(a=>[...a,rnd(1,p.capacity)]);d.source=0;d.sink=n-1
  }else{
   d.arcs=edges.map(a=>[...a,p.capacity,rnd(1,p.cost)])
   d.supplies=arr(n,i=>i===0?p.supply:i===n-1?-p.supply:0)
  }
 }else{
  d.type='routing';d.vehicles=p.cars||1
  d.points=[[Math.floor(p.range/2),Math.floor(p.range/2)],...arr(n,()=>[rnd(0,p.range),rnd(0,p.range)])]
  if(type==='cvrp'){
   d.demands=[0,...nums(n,p.demand)];d.capacities=arr(p.cars,()=>p.cap)
   if(Math.max(...d.demands)>p.cap||d.demands.reduce((a,b)=>a+b)>p.cars*p.cap)throw Error('车辆容量不足，请增加车辆数或单车容量。')
  }
  if(type==='vrptw'){
   const cost=(i,j)=>Math.round(Math.hypot(...d.points[i].map((v,k)=>v-d.points[j][k])))
   d.windows=[[0,0]]
   for(let j=0;j<p.cars;j++){
    let prev=0,t=0
    for(let i=j+1;i<=n;i+=p.cars){
     t+=cost(prev,i);prev=i
     const l=Math.max(0,t-rnd(0,p.window))
     d.windows[i]=[l,l+p.window]
    }
    d.windows[0][1]=Math.max(d.windows[0][1],t+cost(prev,0)+p.window)
   }
  }
 }
 return d
}
function createInstance(onlySave){
 if(!$('makeForm').reportValidity())return
 try{
  const t=$('family').value,p={}
  for(const [k,a] of Object.entries(fieldSpec))p[k]=k==='budget'?getLimit('p_budget'):a.choices?$('p_'+k).value:Number($('p_'+k).value)
  const model=generateData(t,p)
  const same=familyOf(request.model)===t,engine=$('engine').value
  if(t==='linear'&&same){
   if(p.n>3)model.slice_dim=request.model?.variables?.length===3||($('sliceMode').value==='3'&&result?.slice_model)?3:2
   if(!$('teachSettings').hidden&&p.n<=24&&p.m<=300){
    Object.assign(model,teachingOptions())
    if(model.axis>=p.n)model.axis=-1
   }else if(!$('cutSettings').hidden&&p.kind!=='C'&&p.n>=2&&p.n<=100&&p.m<=100){
    Object.assign(model,cutOptions())
   }
  }
  if(onlySave){download(model,t+'-'+p.n);return}
  $('builder').close()
  request={model};custom(families[t]+' · '+p.n+(p.m?' × '+p.m:'')+' · 自定义')
  setup()
  if(same&&Array.from($('engine').options).some(o=>o.value===engine)){$('engine').value=engine;modes()}
  run()
 }catch(err){$('buildError').textContent=err.message}
}
for(const [k,name] of Object.entries(families))$('family').add(new Option(name,k))
$('family').onchange=builderFields
$('generate').onclick=()=>{
 stop()
 const t=familyOf(request.model)
 $('family').value=families[t]?t:'linear'
 builderFields();$('builder').showModal()
}
$('makeForm').onsubmit=e=>{e.preventDefault();createInstance(false)}
$('genSave').onclick=()=>createInstance(true)


// A mapping is a view of the variable vector, never a change to the model.
const mapSpec={
 assign:['变量，人员，任务','矩阵中的数值为当前变量值。'],
 gantt:['变量，机器，工时，作业名','变量值表示开始时间，工时须大于零。'],
 flow:['变量，起点，终点，容量','节点允许使用文字名称，最多显示 36 个节点。'],
 items:['变量，物品名，价值','数值大于 0.5 时标为选中。'],
 alias:['变量，显示名','名称也会出现在右下角的变量表中。']
}
function seedMap(force=false){
 const k=$('mapKind').value
 $('mapHelp').textContent='每行填写 '+mapSpec[k][0]+'。'+mapSpec[k][1]
 $('mapError').textContent=''
 if(!force&&result.mapping?.kind===k){$('bindings').value=result.mapping.text;return}
 const size=Math.ceil(Math.sqrt(result.names.length))
 $('bindings').value=result.names.slice(0,Math.min(100,k==='flow'?24:100)).map((name,i)=>{
  const parts=name.match(/\d+/g)||[]
  const [one,two]=parts.length>1?parts.slice(-2):[Math.floor(i/size)+1,i%size+1]
  const data={assign:['人员'+one,'任务'+two],gantt:['M'+two,1,'J'+one],flow:parts.length>1?[one,two,1]:[i,i+1,1],items:['物品'+(i+1),1],alias:['变量'+(i+1)]}
  return ['#'+i,...data[k]].join(', ')
 }).join('\n')
}
function readMap(r,kind,raw){
 if(!Object.hasOwn(mapSpec,kind)||typeof raw!=='string')throw Error('未知映射类型')
 const rows=[],aliases={},used=new Set(),cells=new Set()
 const names=new Map()
 r.names.forEach((n,i)=>names.set(n,names.has(n)?-1:i))
 for(const line of raw.split(/\r?\n/)){
  if(!line.trim())continue
  const args=line.split(/[,，\t]/).map(s=>s.trim())
  if(args.length!==mapSpec[kind][0].split('，').length||args.some(v=>!v))throw Error('第 '+(rows.length+1)+' 行的列数或内容有误。')
  const [key,a,b,c]=args
  const j=/^#\d+$/.test(key)?Number(key.slice(1)):names.get(key)
  if(!Number.isInteger(j)||j<0||j>=r.names.length)throw Error('找不到唯一变量 '+key+'，请使用 #0、#1 等编号。')
  if(used.has(j))throw Error('变量 '+key+' 被重复使用。')
  used.add(j)
  if(kind==='assign'){
   const pair=JSON.stringify([a,b])
   if(cells.has(pair))throw Error('同一人员和任务只能对应一个变量。')
   cells.add(pair)
  }
  if(['gantt','items','flow'].includes(kind)){
   const v=Number(kind==='flow'?c:b)
   if(!Number.isFinite(v)||v<=0)throw Error('工时、容量或物品价值必须为正数。')
  }
  aliases[j]=kind==='assign'?a+' / '+b:kind==='gantt'?a+' · '+c:kind==='flow'?a+' → '+b:a
  rows.push([j,a,b,c])
 }
 if(!rows.length||rows.length>1000)throw Error('请输入 1–1000 条映射。')
 if(kind==='flow'&&new Set(rows.flatMap(q=>q.slice(1,3))).size>36)throw Error('请保留最多 36 个节点。')
 return {kind,rows,aliases,text:raw}
}
function updateMappingOption(){
 if(result.mapping){
  const {kind,text}=result.mapping
  result.mapping=readMap(result,kind,text)
  const opt=new Option('映射视图','mapped')
  opt.id='mapped';$('layer').add(opt)
 }
}
function applyMapping(mapping){
 result.mapping=mapping
 $('mapped')?.remove();updateMappingOption()
 $('layer').value=mapping?'mapped':'main'
 page=0;$('filter').value='';drawMain();variables()
 $('mapping').close()
}
$('map').onclick=()=>{
 stop()
 $('mapKind').value=result.mapping?.kind||'assign'
 $('mapNames').textContent=result.names.slice(0,12).map((v,i)=>'#'+i+' '+v).join('　')+(result.names.length>12?' …':'')
 seedMap();$('mapping').showModal()
}
$('mapKind').onchange=()=>seedMap()
$('fillMap').onclick=()=>seedMap(true)
$('clearMap').onclick=()=>applyMapping(null)
$('saveMap').onclick=()=>{
 try{applyMapping(readMap(result,$('mapKind').value,$('bindings').value))}
 catch(e){$('mapError').textContent=e.message}
}
function mappedView(r,e){
 const {rows,aliases,kind}=r.mapping
 const valid=rows.filter(([j])=>Number.isFinite(e.x[j]))
 const note='映射 '+valid.length+' / '+rows.length+' 项 · 未记录的变量不参与绘制'
 if(!valid.length)return ['映射视图',text(320,180,'本次事件未记录所选变量'),'',note]
 const values=valid.map(([j])=>e.x[j])
 const unique=i=>[...new Set(valid.map(q=>q[i]))]
 const short=v=>v.length>9?v.slice(0,8)+'…':v
 const chart=(title,key,s)=>[title,s,key,note]
 let s=''
 if(kind==='alias'){
  const names=valid.map(([j])=>aliases[j])
  const out=bars({names},{x:values})
  return chart('自定义变量',out[2],out[1])
 }
 if(kind==='assign'){
  const x=unique(2),y=unique(1),w=488/x.length,h=287/y.length
  x.forEach((v,i)=>{if(w>28)s+=text(124+(i+.5)*w,26,short(v),ink,Math.min(13,w/Math.max(2,v.length)))})
  y.forEach((v,i)=>{if(h>15)s+=text(112,48+(i+.5)*h,short(v),ink,13,'end')})
  for(const [j,a,b] of valid){
   const col=x.indexOf(b),row=y.indexOf(a),val=e.x[j]
   const l=124+col*w,t=44+row*h
   s+=rect(l,t,Math.max(1,w-2),Math.max(1,h-2),val>.5?green:'#e6edf1',aliases[j]+' = '+f(val))
   if(w>38&&h>17)s+=text(l+w/2,t+h/2+4,f(val),val>.5?'white':ink,12)
  }
  return chart('分配矩阵','绿色表示取值大于 0.5，空白表示无对应记录',s)
 }
 if(kind==='gantt'){
  const machines=unique(1),jobs=unique(3),h=290/machines.length
  const start=Math.min(0,...values),end=Math.max(...valid.map(([j,a,b])=>e.x[j]+Number(b)))
  const X=t=>105+510*(t-start)/(end-start)
  for(let i=0;i<=5;i++){
   const v=start+i*(end-start)/5
   s+=line([X(v),15],[X(v),315])+text(X(v),339,f(v))
  }
  machines.forEach((v,i)=>{if(h>14)s+=text(95,26+(i+.5)*h,short(v),ink,13,'end')})
  for(const [j,a,b,c] of valid){
   const x=X(e.x[j]),y=22+machines.indexOf(a)*h,w=X(e.x[j]+Number(b))-x
   s+=rect(x,y,w,h*.78,palette[jobs.indexOf(c)%palette.length],aliases[j]+' · '+f(e.x[j])+' – '+f(e.x[j]+Number(b)))
   if(w>42&&h>20)s+=text(x+w/2,y+h*.4+4,short(c),'white',12)
  }
  return chart('作业甘特图','同一作业采用相同颜色',s)
 }
 if(kind==='flow'){
  const nodes=[...new Set(valid.flatMap(q=>q.slice(1,3)))]
  const arcs=valid.map(([j,a,b,c])=>[nodes.indexOf(a),nodes.indexOf(b),Number(c)])
  s=draw({kind:'flow',meta:{arcs}},{x:values})[1]
  return ['映射网络',s,'流量 / 容量',nodes.map((n,i)=>i+' = '+n).join('　')+'　'+note]
 }
 const max=Math.max(...valid.map(q=>Number(q[2]))),w=580/valid.length
 valid.forEach(([j,a,b],i)=>{
  const v=Number(b),h=v/max*235
  s+=rect(32+i*w,275-h,w*.84,h,e.x[j]>.5?green:grid,a+' · '+v+' · '+f(e.x[j]))
  if(w>40)s+=text(32+(i+.4)*w,299,short(a),ink,12)+text(32+(i+.4)*w,262-h,v)
 })
 return chart('物品选择','绿色为选中 · 高度为价值',s)
}
