'use strict'
let examples,plugins,request,result,index=0,timer=null,serial=0,latency=0
let runtime={copt:true}
function solverMenu(menu,type,title){
 menu.replaceChildren()
 if((type!=='linear'||runtime.copt)&&(type==='replay'||title!=='自动匹配'))menu.add(new Option(title,'auto'))
 for(const [key,p] of Object.entries(plugins))if(p.types.includes(type))menu.add(new Option(p.name,key))
 for(const [key,name] of alternatives(type))menu.add(new Option(name,key))
}
let page=0,zoom=false
const message=t=>{$('error').hidden=!t;$('error').textContent=t}
const MAX_BUDGET=86400000
const defaults={knapsack:200,routing:5000,tsp:5000,cvrp:5000,vrptw:5000}
const hasLimit=type=>!['maxflow','mincost','replay'].includes(type)
function duration(ms){
 return ms%60000===0?ms/60000+' 分钟':ms>=1000?ms/1000+' 秒':ms+' ms'
}
function timeField(id){
 return '<div class="duration"><input type="number" required step="any" id="'+id+'" aria-label="求解限时" title="1 毫秒至 24 小时，最小精度 1 毫秒"><select aria-label="限时单位" id="'+id+'Unit"><option value="1">毫秒</option><option value="1000">秒</option><option value="60000">分钟</option></select></div>'
}
function setLimit(id,value,unit=1){
 const input=$(id),select=$(id+'Unit')
 select.value=String(unit)
 input.min=1/unit
 input.max=MAX_BUDGET/unit
 input.value=Number.isFinite(value)?Number((value/unit).toPrecision(14)):''
 select.onchange=()=>{
  const ms=input.valueAsNumber*unit
  setLimit(id,ms,+select.value)
  input.select()
 }
}
function getLimit(id='budget'){
 const raw=$(id).valueAsNumber*Number($(id+'Unit').value),ms=Math.round(raw)
 if(!Number.isFinite(raw)||ms<1||ms>MAX_BUDGET||Math.abs(ms-raw)>1e-6)
  throw Error('请将求解限时设在 1 毫秒至 24 小时之间，精确到整数毫秒。')
 return ms
}
function applyLimit(target,ms){
 if(target.model){
  target.model.budget_ms=ms
  if(target.model.generation?.params)target.model.generation.params.budget=ms
 }else target.budget_ms=ms
}
$('importTime').innerHTML=timeField('importBudget')
$('timeInput').innerHTML=timeField('budget')
$('cmpInput').innerHTML=timeField('cmpBudget')
function setup(){
 const type=request.model?.type??(request.format==='cp'?'cp':'linear')
 const linear=type==='linear'
 $('budgetBox').hidden=!hasLimit(currentType())
 const budget=request.budget_ms??request.model?.budget_ms??defaults[type]??15000
 setLimit('budget',budget,budget%60000===0?60000:budget%1000===0?1000:1)
 solverMenu($('engine'),currentType(),currentType()==='replay'?'离线回放':getSolver(type))
 $('engine').disabled=$('engine').options.length===1
 $('edit').disabled=!request.model
 $('axis').replaceChildren(new Option('最分数变量','-1'))
 request.model?.variables?.slice(0,24).forEach(([n],i)=>$('axis').add(new Option(n,String(i))))
 $('mode').value=linear&&runtime.copt&&request.model?.mode==='cuts'?'cuts':linear&&($('sample').value==='整数规划 · 二维分支'||request.model?.mode==='teach')?'teach':'native'
 $('cutLimit').value=request.model?.cut_limit??12
 $('nodeLimit').value=request.model?.node_limit??120
 $('strategy').value=request.model?.strategy??'bfs'
 if(request.model?.axis!=null)$('axis').value=request.model.axis
 if(!request.model&&!request.file)$('engine').disabled=true
 modes()
 syncTools()
}
function modes(){
 $('modeBox').hidden=!(request.model?.type==='linear'||['lp','mps','mp','math'].includes(request.format))||$('engine').value!==(runtime.copt?'auto':'highs')
 if(['maxflow','mincost'].includes(currentType()))$('budgetBox').hidden=$('engine').value==='auto'
 $('cutSettings').hidden=$('modeBox').hidden||$('mode').value!=='cuts'
 $('teachSettings').hidden=$('modeBox').hidden||$('mode').value!=='teach'
 $('axisBox').hidden=$('teachSettings').hidden||!request.model
}
function custom(name){
 const list=$('sample')
 if(list.options.length>Object.keys(examples).length)list.remove(list.options.length-1)
 list.add(new Option(name,'custom'))
 list.value='custom'
}
function stop(){clearInterval(timer);timer=null;setPlay(false)}
function choose(){
 if($('sample').value!=='custom'){
  if($('sample').options.length>Object.keys(examples).length)$('sample').remove($('sample').options.length-1)
  request={model:structuredClone(examples[$('sample').value])}
  setup()
  run()
 }
}
async function run(){
 const id=++serial
 stop();message('')
 stopMonitor()
 $('comparison').hidden=true
 $('result').hidden=true
 $('progress').textContent='正在求解…'
 $('run').disabled=true;$('save').disabled=true
 const start=performance.now()
 try{
  const body=runInput()
  const r=await solveRequest(body,id)
  if(id!==serial)return
  latency=performance.now()-start
  loadResult(r)
 }catch(e){if(id===serial)message(e.message)}
 finally{if(id===serial){$('run').disabled=false;$('progress').textContent='';finishMonitor()}}
}
function loadResult(r){
 if(!r.events?.length||!Array.isArray(r.names)||!r.events.every(e=>Array.isArray(e.x)))throw Error('回放数据格式无效')
 result=r
 resourcePage=0
 selectedRow=-1
 $('map').disabled=!r.names.length
 $('mapped')?.remove()
 updateMappingOption()
 setupLinearViews(r)
 $('pending').hidden=true
 $('layer').value=r.mapping?'mapped':'main'
 $('nEvents').textContent=r.events.length
 $('layer').options[2].disabled=r.events.length<2
 $('layer').options[0].textContent=canSpecialize(r)?'模型视图':'变量概览'
  zoom=r.meta?.view==='knapsack'
 $('zoom').hidden=!zoom
 page=0
 $('title').textContent=r.engine
 $('filter').value=''
 $('slider').max=r.events.length-1
 prepareLog(r)
 prepareTree(r)
 prepareSlice(r)
 resetLens()
 $('result').hidden=false
 $('save').disabled=false
 const meta=r.meta
 const source=!request.file&&!request.model?'已导入历史回放，未重新求解。':
  r.cuts?'割平面来自显式分离步骤。公式中的 R 是归一化约束，L / U 是变量下界和上界，C 是此前加入的割。':
  r.kind==='stock'?'定价子问题寻找负检验数列。最后以已生成列求整数方案，仅当方案成本匹配全局下界向上取整时标为最优。':
  r.kind==='facility'?'固定费用与运输费用之和最小。候选方案对应当前轮，当前可行值保留历轮最优。':
  r.teaching?'教学分支由程序指定，节点 LP 由 '+(r.teaching.solver||'COPT')+' 求解。'+strategyLabels[r.teaching.strategy]+'，节点上限 '+r.teaching.node_limit+'。本次已处理 '+r.nodes+' 个节点，剩余 '+r.teaching.open_nodes+' 个。':
  r.kind==='linear'?'原生求解。只显示求解器可观测的记录，可能对中间事件采样。':
  r.kind==='routing'?'仅记录改善路线和最终结果。可行状态不代表已经证明最优。':'原生求解。只有最终记录时，未获得可回放的中间解。'
 $('note').textContent=source+'　时间为求解器或适配器记录，回放按事件逐步推进。'
 show(r.events[0].path||r.cuts||['stock','facility'].includes(r.kind)?0:r.events.length-1)
 $('timing').textContent=(r.teaching?'终态 '+r.status+'　':'')+(r.budget_ms?'限时 '+duration(r.budget_ms)+'　':'')+(latency?'请求 '+latency.toFixed(1)+' ms　':'离线回放　')+r.names.length+' 个变量或指标　'+r.events.length+' 条记录'+(r.received!=null?'　实时收到 '+r.received+' 条':'')
}
function show(i){
 const r=result,events=r.events
 index=Math.min(Math.max(0,i),events.length-1)
 const e=events[index]
 $('status').dataset.state=index!==events.length-1?'progress':['可行','最优'].includes(r.status)?'ok':'warn'
 $('status').textContent=index===events.length-1?r.status:'过程回放'
 $('slider').style.setProperty('--played',100*index/Math.max(1,events.length-1)+'%')
 $('slider').value=index
 $('position').textContent=(index+1)+'/'+events.length
 $('back').disabled=!index
 $('forward').disabled=index===events.length-1
 $('play').disabled=events.length===1
 syncLog(index)
 const m=r.meta||{}
 const values=[['当前可行值',f(e.v)],['全局界',f(e.b)],e.lp!=null?[r.kind==='stock'?'受限主问题 LP':r.cuts?'松弛 LP':'节点 LP',f(e.lp)]:e.v!=null&&e.b!=null?['相对差距',e.v===e.b?'0%':e.v===0?'∞':(Math.abs((e.v-e.b)/e.v)*100).toFixed(2)+'%']:['记录值数量',e.x.length],['当前时间 / ms',ms(e.t)]]
 const pts=events.slice(0,index+1).filter(p=>Number.isFinite(p.v))
 const lo=Math.min(...pts.map(p=>p.v)),hi=Math.max(...pts.map(p=>p.v))
 const spark=pts.length>1&&hi!==lo?'<svg class="spark" viewBox="0 0 100 54" preserveAspectRatio="none" aria-hidden="true"><path d="M0 54 '+pts.map((p,i)=>'H'+(i*100/(pts.length-1))+'V'+(49-44*(p.v-lo)/(hi-lo))).join(' ')+'V54Z" fill="#63e4d51a" stroke="#70eadd99" stroke-width="1.5"/></svg>':''
 $('metrics').innerHTML=values.map(([name,v],j)=>'<div class="stat"><div class="symbol">'+icon(['goal','limit','delta','watch'][j])+'</div><div><small>'+esc(name)+'</small><strong>'+esc(v)+'</strong></div>'+(j===0?spark:'')+'</div>').join('')
 methodPanel(e)
 drawMain()
 trend()
 tree()
 variables()
}
function drawMain(){
 $('pick').textContent=''
 wantedProjection=null
 $('graphSave').disabled=false
 const slice=(result.slice_model||result.geom?.variables?.length===3)&&$('layer').value==='main'
 $('sliceAxes').hidden=!slice
 const event=result.events[index]
 const [title,svg,key,cap]=$('layer').value==='analysis'?objectiveView(result,event):$('layer').value==='main'&&result.kind==='stock'?stockView(event):$('layer').value==='main'&&result.kind==='facility'?facilityView(event):slice?sliceView(event):$('layer').value==='main'&&result.cuts?cutGeometry(result,event):$('layer').value==='mapped'?mappedView(result,result.events[index]):visual(result,result.events[index],result.events[index-1],$('layer').value)
 const rotate=title==='三维可行域'||title==='三维切片'||title==='三维投影'
 $('graph').classList.toggle('rotate',rotate)
 $('resetAngle').hidden=!rotate
 $('view').textContent=title
 const compact=key==='items'&&matchMedia('(max-width:560px)').matches
 $('graph').classList.toggle('stacked',compact)
 applyLens(title,compact)
 $('graph').innerHTML=defs()+svg
 linkObjects()
 const resources=result.meta?.capacities?.length??0
 $('resources').hidden=key!=='items'||resources<=6
 $('resPrev').disabled=resourcePage===0
 $('resNext').disabled=(resourcePage+1)*6>=resources
 $('legend').innerHTML=key==='items'?(event.x.some(v=>v>1e-6&&v<1-1e-6)?[[green,'全选'],[gold,'部分选取'],['#dbe4f0','未选']]:[[green,'已选'],[gold,'新增'],[violet,'移除'],['#dbe4f0','未选']]).map(([c,l])=>'<span><b style="background:'+c+'"></b>'+l+'</span>').join(''):esc(key);$('caption').textContent=cap
 showConstraints()
}
$('resPrev').onclick=()=>{resourcePage--;drawMain()}
$('resNext').onclick=()=>{resourcePage++;drawMain()}
let selectedRow=-1
function showConstraints(){
 const d=result.geom||result.slice_model,x=result.events[index].x
 const hidden=!d?.constraints.length||x.length!==result.names.length||!['一维可行区间','二维可行域','三维可行域','二维切片','三维切片'].includes($('view').textContent)
 $('constraints').hidden=hidden
 if(hidden)return
 let tight=0
 const shown=d.constraints.slice(0,200)
 const html=shown.map(([a,op,b],j)=>{
  const co=x.map((_,i)=>Number(a[i]||0))
  const lhs=sum(co,x),gap=op==='>='?lhs-b:op==='='?-Math.abs(lhs-b):b-lhs
  const hit=Math.abs(gap)<=1e-7
  if(hit)tight++
  const terms=co.map((c,i)=>c?[(c<0?'−':'+'),(Math.abs(c)===1?'':f(Math.abs(c))+'·')+result.names[i]]:null).filter(Boolean)
  const expr=(terms.map(([sign,value],i)=>(i?' '+sign+' ':sign==='−'?sign:'')+value).join('')||'0')+' '+({'<=':'≤','>=':'≥','=':'='}[op]||op)+' '+f(b)
  const val=hit?'紧约束 · 0':gap<0?'违反 '+f(-gap):'余 '+f(gap)
  return '<button data-row="'+j+'" aria-pressed="'+(selectedRow===j)+'" title="'+esc('左端值 '+f(lhs)+' · '+expr)+'"><span>'+esc(expr)+'</span><b class="'+(hit?'tight':gap<0?'violation':'')+'">'+esc(val)+'</b></button>'
 }).join('')
 $('bindingCount').textContent=tight+' / '+shown.length+' 条紧约束'+(shown.length<d.constraints.length?'（前 200 行）':'')
 $('slacks').innerHTML=html
}
$('slacks').onclick=e=>{
 const button=e.target.closest('[data-row]')
 if(!button)return
 const j=Number(button.dataset.row)
 selectedRow=selectedRow===j?-1:j
 drawMain()
 $('slacks').children[j].focus({preventScroll:true})
}
function variables(){
 const vals=result.events[index].x
 const filter=$('filter').value.toLowerCase()
 let s='',count=0
 for(let j=0;j<vals.length;j++){
  const alias=result.mapping?.aliases?.[j]
  const name=(alias?alias+' · ':'')+(result.names[j]??j)
  if(filter&&!name.toLowerCase().includes(filter))continue
  if(Math.floor(count++/50)===page)s+='<div><span>'+esc(name)+'</span><b>'+esc(f(vals[j]))+'</b></div>'
 }
 if(page>0&&page*50>=count){page=0;return variables()}
 $('pages').hidden=count<=50
 $('prevPage').disabled=page===0
 $('nextPage').disabled=(page+1)*50>=count
 $('page').textContent=(page+1)+' / '+Math.ceil(count/50)
 $('variableTitle').textContent='变量 / 指标　'+count+' / '+result.names.length
 $('vars').innerHTML=s||'<p>没有匹配的记录</p>'
}
function trend(){
 const q=result.events
 const skip=zoom&&index>0&&q.length>2?1:0
 const nums=q.slice(skip).flatMap(z=>[z.v,z.b]).filter(Number.isFinite)
 $('zoom').textContent=zoom?'完整曲线':'放大改善段'
 $('trendKey').innerHTML=q.some(z=>z.b!=null)?'<span style="color:'+green+'">● 可行值</span>　<span style="color:'+violet+'">◆ 全局界</span>':'● 目标值'
 $('trendTitle').textContent=skip?'初始解后的目标值 · ms':'目标轨迹 · ms'
 if(q.length>300&&nums.length){denseTrend(q,nums);return}
 if(!nums.length){
  $('trend').onclick=null;$('trend').style.cursor='default'
  $('trendTitle').textContent='非零变量数量';$('trendKey').textContent='按事件顺序'
  const counts=q.map(e=>e.x.filter(v=>v!==0).length),peak=Math.max(1,...counts)
  $('trend').innerHTML=counts.some(v=>v)?counts.map((v,i)=>{
   const w=566/q.length,h=100*v/peak
   return rect(40+i*w+w*.15,138-h,w*.7,h,i===index?green:'#b9d9d5','记录 '+(i+1)+' · '+v)+(q.length<=15?text(40+(i+.5)*w,128-h,v):'')
  }).join(''):text(320,85,'没有非零变量记录')
  return
 }
 const lo=Math.min(...nums),hi=Math.max(...nums),span=hi-lo||1
 const begin=skip?q[1].t:0
 const x=i=>80+525*(q.at(-1).t>begin?(q[i].t-begin)/(q.at(-1).t-begin):i/Math.max(1,q.length-1))
 const y=v=>hi===lo?77:132-108*(v-lo)/span
 let s=''
 const trace=q.map((e,i)=>[i,e.v]).filter(([i,v])=>i>=skip&&Number.isFinite(v))
 if(trace.length>1){
  const first=x(trace[0][0]),last=x(trace.at(-1)[0])
  s+='<defs><linearGradient id="trendFade" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#10ad96" stop-opacity=".19"/><stop offset="1" stop-color="#10ad96" stop-opacity=".02"/></linearGradient></defs><path fill="url(#trendFade)" d="M'+first+' 138'+trace.map(([i,v])=>'H'+x(i)+'V'+y(v)).join('')+'H'+last+'V138Z"/>'
 }
 for(const v of new Set([hi,lo]))s+=line([80,y(v)],[615,y(v)])+text(70,y(v)+4,f(v),ink,12,'end')
 s+=line([x(index),12],[x(index),140],gold,1.6,'4 3')+text(80,159,ms(begin))+text(613,159,ms(q.at(-1).t),ink,13,'end')
 for(const [key,c] of [['b',violet],['v',green]]){
  let prev=null
  q.forEach((e,i)=>{
   if(i<skip||e[key]==null)return
   const pt=[x(i),y(e[key])]
   if(prev)s+=line(prev,[pt[0],prev[1]],c,2)+line([pt[0],prev[1]],pt,c,2)
   s+=key==='b'?poly([[pt[0]-4,pt[1]],[pt[0],pt[1]-4],[pt[0]+4,pt[1]],[pt[0],pt[1]+4]],c,c):dot(pt,i===index?5:3,c,ms(e.t)+' ms · '+f(e[key]))
   prev=pt
  })
 }
 $('trend').innerHTML=s
 $('trend').style.cursor='crosshair'
 $('trend').onclick=ev=>{
  const pt=new DOMPoint(ev.clientX,ev.clientY).matrixTransform($('trend').getScreenCTM().inverse())
  let best=skip
  for(let i=skip+1;i<q.length;i++)if(Math.abs(x(i)-pt.x)<Math.abs(x(best)-pt.x))best=i
  stop();show(best)
 }
}
$('resetAngle').onclick=()=>{yaw=.72;pitch=.48;drawMain()}
$('filter').oninput=()=>{page=0;variables()}
function changePage(delta){page+=delta;variables();$('vars').scrollTop=0}
$('prevPage').onclick=()=>changePage(-1)
$('nextPage').onclick=()=>changePage(1)
$('zoom').onclick=()=>{zoom=!zoom;trend()}
$('slider').oninput=()=>{stop();show(+$('slider').value)}
$('back').onclick=()=>{stop();show(index-1)}
$('forward').onclick=()=>{stop();show(index+1)}
function play(){
 if(timer){stop();return}
 if(index===result.events.length-1)show(0)
 setPlay(true)
 timer=setInterval(()=>{show(index+1);if(index===result.events.length-1)stop()},+$('speed').value)
}
$('play').onclick=play
$('speed').onchange=()=>{if(timer){stop();play()}}
$('engine').onchange=modes;$('mode').onchange=modes
$('run').onclick=run
$('sample').onchange=choose
function download(data,name){
 const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
 const a=document.createElement('a');a.href=url;a.download=name+'.json';a.click()
 setTimeout(()=>URL.revokeObjectURL(url),2000)
}
$('save').onclick=()=>{if(result)download(result,'OptiScope-replay')}
$('edit').onclick=()=>{
 stop()
 $('guide').textContent=request.model.type==='linear'?'变量依次填写名称、类型 C / I / B、下界、上界。null 表示无界。每行约束为系数、关系和右端值。':
 '按示例修改数据，保留 type 字段。节点和机器从 0 编号。'
 if(!$('budgetBox').hidden){try{applyLimit(request,getLimit())}catch{}}
 const editable=structuredClone(request.model)
 if(!$('teachSettings').hidden)Object.assign(editable,teachingOptions())
 if(!$('cutSettings').hidden)Object.assign(editable,cutOptions())
 if(!$('modeBox').hidden)editable.mode=$('mode').value
 $('json').value=JSON.stringify(editable,null,2).replace(/\[\s*([\d., \n\-]+)\s*\]/g,(_,s)=>'['+s.trim().replace(/,\s*/g,', ')+']')
 $('syntax').textContent='';$('editor').showModal()
}
function parsed(){
 const d=JSON.parse($('json').value)
 if(!d.type)throw Error('需要 type 字段')
 return d
}
$('modelSave').onclick=()=>{try{download(parsed(),'model')}catch(e){$('syntax').textContent=e.message}}
$('apply').onclick=()=>{
 try{
  const mode=$('mode').value,engine=$('engine').value
  request={model:parsed()};custom('自定义模型');setup()
  if([...$('engine').options].some(o=>o.value===engine))$('engine').value=engine
  $('mode').value=request.model.mode??mode;modes();$('editor').close();run()
 }catch(e){$('syntax').textContent=e.message}
}
document.querySelectorAll('.close').forEach(b=>b.onclick=()=>b.closest('dialog').close())
const paths={
 sliders:'M3 6h4m4 0h10M3 18h10m4 0h4M7 3h4v6H7zM13 15h4v6h-4z',
 compare:'M3 20h18M5 16V8h5v8m4 0V4h5v12',
 map:'M9 5H3v6h6V5zM21 13h-6v6h6zM9 8h9v5M6 11v5h9',
 reset:'M3 5v6h6M4 10a8 8 0 1 1 2 8',
 grid:'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
 book:'M12 6Q6 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
 upload:'M12 16V3m-5 5 5-5 5 5M4 14v6h16v-6',
 download:'M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5',
 edit:'M13 5H4v15h15v-9M10 15l1-4 8-8 3 3-8 8z',
 play:'M6 4v16l13-8z',pause:'M7 5v14M17 5v14',
 prev:'M5 5v14M19 5 9 12l10 7z',next:'M19 5v14M5 5l10 7-10 7z',
 expand:'M4 10V4h6M14 4h6v6M4 14v6h6M20 14v6h-6',
 collapse:'M10 4v6H4M20 10h-6V4M10 20v-6H4M20 14h-6v6',
 log:'M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5',
 goal:'M21 12a9 9 0 1 1-9-9m5 9a5 5 0 1 1-5-5m0 5 9-9m-4 0v4h4',
 time:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2',
 limit:'M3 4h18M4 19l6-6 4 3 6-8m-6 0h6v6',
 delta:'M3 12h5l3-9 4 18 3-9h3',
 watch:'M20 14a8 8 0 1 1-16 0 8 8 0 1 1 16 0M9 2h6M12 2v4m6 2 2-2m-8 8 3-4'
}
function icon(name){
 return '<svg class="icon" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(name==='pause'?3.3:1.8)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[name]+'"/></svg>'
}
document.querySelectorAll('[data-icon]').forEach(el=>el.insertAdjacentHTML('afterbegin',icon(el.dataset.icon)))
function setPlay(on){
 $('play').innerHTML=icon(on?'pause':'play')+'<span>'+(on?'暂停':'播放')+'</span>'
 $('play').setAttribute('aria-label',on?'暂停':'播放')
}
function toggleBig(){
 const on=$('stage').classList.toggle('full')
 $('enlarge').innerHTML=icon(on?'collapse':'expand')
 $('enlarge').title=on?'退出放大 · Esc':'放大视图'
 $('enlarge').setAttribute('aria-label',$('enlarge').title)
 if(on)$('enlarge').focus()
}
$('enlarge').onclick=toggleBig
document.addEventListener('keydown',e=>{
 if(document.querySelector('dialog[open]')||$('result').hidden)return
 if(e.key==='Escape'&&$('stage').classList.contains('full'))toggleBig()
 if(e.key==='Escape'&&$('treeWrap').classList.contains('expanded'))expandTree()
 if(e.target.matches('input,textarea,select,button')||e.ctrlKey||e.altKey||e.metaKey)return
 if(['ArrowLeft','ArrowRight',' '].includes(e.key)){
  e.preventDefault()
  if(e.key===' '){if(!$('play').disabled)play()}
  else{stop();show(index+(e.key==='ArrowLeft'?-1:1))}
 }
})
$('layer').onchange=drawMain
matchMedia('(max-width:560px)').onchange=()=>{if(result)drawMain()}
for(const id of ['mode','engine','axis','budget','nodeLimit','strategy','cutLimit'])$(id).addEventListener('change',()=>$('pending').hidden=false)

const kindLabel={stock:'COPT · 列生成',facility:'COPT · Benders',linear:'COPT',routing:'OR-Tools Routing',maxflow:'OR-Tools Graph',mincost:'OR-Tools Graph',cp:'OR-Tools CP-SAT'}
const viewLabel={stock:'下料与切割模式',facility:'选址与运输网络',jobshop:'机器甘特图',assignment:'分配成本矩阵',knapsack:'物品位图与资源占用',binpack:'装箱方案',queens:'皇后布局',routing:'车辆路线',maxflow:'网络流量',mincost:'网络流量'}
const getSolver=type=>kindLabel[type]||(['jobshop','assignment','knapsack','binpack','queens'].includes(type)?kindLabel.cp:'自动匹配')
function getView(d){
 const n=d.variables?.length
 if(d.type==='linear'&&n===1)return '一维可行区间'
 if(d.type==='linear'&&n>3)return '二维 / 三维切片与投影 · 约束矩阵'
 if(d.type==='linear'&&[2,3].includes(n)){
  return (n===2?'二维可行域':'三维可行域')+(d.variables.some(x=>x[1]!=='C')?' · 可选分支树':'')
 }
 if(d.type==='routing')return d.windows?'时间窗路线':d.demands?'车辆载重路线':'旅行商巡回图'
 if(d.type==='maxflow')return '最大流与最小割'
 if(d.type==='mincost')return '最小费用流'
 return viewLabel[d.type]||'变量取值图'
}
function thumb(d){
 const t=d.type
 let s=''
 if(t==='linear'){
  s=d.variables.length===2?poly([[13,38],[13,19],[33,9],[51,38]],'#ade5d9',green)+line([9,29],[52,7],violet,2,'4 3')+dot([33,9],3,gold):
  poly([[12,16],[33,6],[53,17],[32,28]],'#c6ebde',green)+poly([[12,16],[32,28],[32,43],[12,32]],'#86d4ba',green)+poly([[32,28],[53,17],[53,33],[32,43]],'#3eac96',green)
 }else if(['routing','maxflow','mincost'].includes(t)){
  const pts=[[10,25],[23,11],[47,8],[56,29],[34,38],[10,25]]
  for(let i=0;i<5;i++)s+=line(pts[i],pts[i+1],green,2)+dot(pts[i],3,i?green:gold)
  if(t!=='routing')s+=line(pts[1],pts[4],violet,2)+line(pts[0],pts[2],violet,1)
 }else if(t==='jobshop'){
  for(let i=0;i<3;i++)s+=rect(8+i*6,10+i*11,20,8,palette[i])+rect(30+i*6,10+i*11,15,8,palette[(i+1)%3])
 }else if(['knapsack','binpack'].includes(t)){
  ;[21,32,15,28,25].forEach((h,i)=>{s+=rect(9+i*10,40-h,8,h,i===2?gold:green)})
 }else{
  const n=5
  for(let i=0;i<n*4;i++)s+=rect(9+i%n*(48/n),9+Math.floor(i/n)*8,48/n-1.5,6,(t==='queens'?i%2:i*7%5<2)?green:'#c5e4e1','',1)
 }
 return '<svg class="preview" viewBox="0 0 66 49">'+rect(0,0,66,49,'#eff7f6')+s+'</svg>'
}
function catalog(){
 const query=$('query').value.trim().toLowerCase()
 const tiles=[]
 for(const [name,d] of Object.entries(examples)){
  const view=getView(d),solver=getSolver(d.type)
  if(![name,view,solver,d.type,d.type==='linear'?'LP MILP IP 线性规划 整数规划':''].join(' ').toLowerCase().includes(query))continue
  const tile=document.createElement('div')
  tile.className='tile'
  tile.innerHTML='<button class="choose">'+thumb(d)+'<span>'+esc(name)+'<small>'+esc(view)+'</small></span></button><button class="mini" title="下载 JSON 模板" aria-label="下载 '+esc(name)+'">'+icon('download')+'</button>'
  tile.querySelector('.choose').onclick=()=>{$('library').close();$('sample').value=name;choose()}
  tile.querySelector('.mini').onclick=()=>download(d,name.replaceAll('/','-'))
  tiles.push(tile)
 }
 $('catalog').replaceChildren(...(tiles.length?tiles:['没有匹配的算例，请试试其他关键词。']))
}
$('query').oninput=catalog
function browse(){stop();$('query').value='';catalog();$('library').showModal()}
$('browse').onclick=browse
$('templates').onclick=()=>{$('manual').close();browse()}
const guides={
 'COPT':['导出 LP 或 MPS','在建好模型后运行下面任意一行，选择生成的文件导入。支持单目标线性和混合整数线性模型。','model.write("problem.lp")\nmodel.write("problem.mps")','导入后重新求解。一至三维显示区间或可行域，高维模型支持切片和约束矩阵。要求保留原来那次求解的搜索过程时，请导入事件回放。'],
 'OR-Tools':['导出 MPSolver、MathOpt 或 CP-SAT 模型','在项目目录中使用 adapters.py。把 model 换成你代码里的模型对象。','from adapters import export_model\npath = export_model(model, "problem")\nprint(path)','按输出后缀自动匹配 .mp.pb、.math.pb 和 .cp.pbtxt。普通 .pb 请手选来源。MathOpt 与 MPSolver 限单目标线性模型。CP-SAT 用原生求解器，默认显示变量视图。'],
 '车辆路径':['保留 RoutingModel 自定义约束','用下面的调用替换现有 SolveWithParameters。points 为可选的二维坐标列表。','from adapters import solve_routing, save_replay\nr = solve_routing(routing, manager, params, points)\nsave_replay(r, "routes.json")','将 routes.json 作为回放导入。若要改需求、容量或时间窗再求解，请下载算例库的 CVRP 或 VRPTW 模板。'],
 '自研求解器':['导入自己的求解记录','输出 UTF-8 JSON。t 表示秒，x 是与 names 同序的向量，v 为最好可行值，b 是全局界。未知值用 null。',JSON.stringify({engine:'自研算法',kind:'generic',status:'可行',names:['x','y'],events:[{tag:'初始解',t:0,x:[1,0],v:1,b:null},{tag:'可行解',t:0.012,x:[1,1],v:2,b:null}]},null,1),'导入后可播放变量变化。要在界面中启动算法，请按项目内 SOLVERS.md 注册 Python 适配器。'],
 '视图范围':['模型信息决定能画什么图','同样一组 0 和 1，既可能是物品选择，也可能是车辆派遣。专用图需要物品、机器或道路等信息。','','20 个算例都有对应图。自定义任务可下载相近的 JSON 模板后替换数据。通用模型优先显示可行域或变量分布，也能比较相邻事件。只有最终结果时无法还原中间过程。']
}
function guideTab(key){
 const [title,intro,code,after]=guides[key]
 for(const btn of $('methods').children)btn.setAttribute('aria-pressed',btn.textContent===key?'true':'false')
 $('instructions').innerHTML='<h3>'+esc(title)+'</h3><p>'+esc(intro)+'</p>'+(code?'<pre>'+esc(code)+'</pre>':'')+'<p>'+esc(after)+'</p>'
}
for(const key of Object.keys(guides)){
 const btn=document.createElement('button')
 btn.textContent=key
 btn.onclick=()=>guideTab(key)
 $('methods').append(btn)
}
function help(){stop();guideTab(runtime.copt?'COPT':'OR-Tools');$('manual').showModal()}
$('help').onclick=help
$('how').onclick=()=>{$('importer').close();help()}
$('begin').onclick=()=>{$('manual').close();$('load').click()}

let pasteMode=false,selectedFile=null,checked=null,revision=0
const proto=fmt=>['mp','cp','math'].includes(fmt)
function selectSource(isText){
 pasteMode=isText
 $('fromFile').setAttribute('aria-pressed',String(!isText))
 $('fromText').setAttribute('aria-pressed',String(isText))
 $('drop').hidden=isText;$('paste').hidden=!isText
 if(isText){$('encoding').value='text';$('format').value='json';$('paste').focus();inspect()}
 else setFile(selectedFile)
}
$('fromFile').onclick=()=>selectSource(false)
$('fromText').onclick=()=>selectSource(true)
$('load').onclick=()=>{stop();$('importer').showModal();inspect()}
function setFile(file){
 selectedFile=file
 const name=file?.name.toLowerCase()||''
 const ext=name.split('.').at(-1)
 $('filename').textContent=file?.name||'选择文件或拖到这里'
 $('fileinfo').textContent=file?(file.size/1024).toFixed(1)+' KB · 点击重新选择':'JSON、LP、MPS、PB、PBTXT、TextProto · 最大 16 MB'
 $('format').value=['lp','mps','json'].includes(ext)?ext:name.includes('.math.')?'math':name.includes('.mp.')?'mp':name.includes('.cp.')?'cp':''
 $('encoding').value=['pbtxt','txt','textproto'].includes(ext)?'text':'binary'
 inspect()
}
$('file').onchange=()=>setFile($('file').files[0])
$('drop').ondragover=e=>{e.preventDefault();$('drop').classList.add('over')}
$('drop').ondragleave=()=>$('drop').classList.remove('over')
$('drop').ondrop=e=>{e.preventDefault();$('drop').classList.remove('over');setFile(e.dataTransfer.files[0])}
$('format').onchange=inspect
$('encoding').onchange=inspect
$('paste').oninput=inspect
function validateReplay(r){
 if(!Array.isArray(r.events)||!r.events.length||!Array.isArray(r.names)||r.names.some(n=>typeof n!=='string'))throw Error('回放需要变量名称 names 和非空事件 events。')
 let time=0
 for(const e of r.events){
  if(!Array.isArray(e.x)||e.x.length>r.names.length||!e.x.every(Number.isFinite)||!Number.isFinite(e.t)||e.t<time||[e.v,e.b].some(v=>v!=null&&!Number.isFinite(v)))throw Error('检查事件时间和变量。t 应为递增的非负秒数，x 为数值数组，长度不能超过 names。')
  time=e.t
 }
}
async function inspect(){
 const token=++revision
 const previousEngine=$('importEngine').value
 checked=null
 const file=pasteMode?new File([$('paste').value],'粘贴的模型'):selectedFile
 const fmt=$('format').value,preview=$('preview')
 $('textBox').hidden=!proto(fmt)||pasteMode
 $('importLimit').hidden=true
 $('importEngineBox').hidden=true
 $('upload').disabled=true;$('upload').textContent='导入并求解'
 preview.classList.remove('invalid')
 preview.textContent='请选择文件，或从算例库下载 JSON 模板。'
 if(!file||!file.size)return
 try{
  if(file.size>16*1024**2)throw Error('当前导入上限为 16 MB。')
  if(!fmt)throw Error('请按模型来源选择格式。仅凭 .pb 后缀无法区分三种 OR-Tools 模型。')
  if(fmt==='lp'&&!runtime.copt)throw Error('读取 LP 文件需要本机 COPT。也可以从建模软件导出 MPS 再导入。')
  let type=fmt==='cp'?'cp':'linear',view=fmt==='cp'?'CP-SAT 变量域':'按变量数显示可行区间、几何可行域、切片或矩阵'
  let info=fmt==='cp'?'专用图需使用含业务信息的 JSON 模板。':'单目标线性模型。实际维度、约束和可行性在求解时检查。'
  let payload={file,format:fmt,text:pasteMode||$('encoding').value==='text'}
  if(fmt==='json'){
   const content=await file.text()
   if(token!==revision)return
   let d
   try{d=JSON.parse(content)}catch{throw Error('JSON 无法解析，请检查英文引号、括号和逗号。')}
   if(Array.isArray(d?.runs)){
    if(!d.runs.length||d.runs.length>48)throw Error('对比记录数量不在支持范围内。')
    for(const row of d.runs){
     if(!row||typeof row.name!=='string'||(row.latency!=null&&!Number.isFinite(row.latency)))throw Error('对比记录字段不完整。')
     if(row.result)validateReplay(row.result)
    }
    view='同题对比 · '+d.runs.length+' 个求解器'
    info='使用已保存的轨迹，打开后不会重新求解。'
    payload={comparison:d};type='replay';$('upload').textContent='打开对比'
   }else if(d?.events){
    validateReplay(d)
    view='离线回放 · '+d.events.length+' 条事件'
    info=(d.engine||'求解记录')+' · '+d.names.length+' 个变量或指标 · 不重新求解'
    payload={replay:d};type='replay';$('upload').textContent='打开回放'
   }else{
    if(!d?.type||![...Object.values(examples).map(x=>x.type),...Object.values(plugins).flatMap(x=>x.types)].includes(d.type))throw Error('未识别 JSON 模型类型，请检查 type 或下载对应模板。')
    if(d.type==='linear'&&(!Array.isArray(d.variables)||!d.variables.length||!Array.isArray(d.objective)||d.variables.length!==d.objective.length||!Array.isArray(d.constraints)))throw Error('请检查 variables、objective 和 constraints。目标系数须与变量一一对应。')
    type=d.type;view=getView(d)
    info=type==='linear'?d.variables.length+' 个变量 · '+d.constraints.length+' 行约束 · '+(d.sense==='max'?'最大化':'最小化'):'JSON · '+type+' · 数据结构在求解时检查。'
    payload={model:d}
   }
  }
  if(type!=='replay'){
   const menu=$('importEngine')
   solverMenu(menu,type,getSolver(type))
   if([...menu.options].some(o=>o.value===previousEngine))menu.value=previousEngine
   if(menu.options.length>1&&!getSolver(type).includes('COPT')&&getSolver(type)==='自动匹配')menu.remove(0)
   $('importEngineBox').hidden=false
   if(hasLimit(type)){
    $('importLimit').hidden=false
    const ms=payload.model?.budget_ms??defaults[type]??15000
    setLimit('importBudget',ms,ms%60000===0?60000:ms%1000===0?1000:1)
   }
  }
  const renderPreview=()=>{
   const isHi=$('importEngine').value==='highs'&&type!=='replay'
   const title=isHi?view.split(' · 可选分支树')[0]:view
   preview.innerHTML='<strong>'+esc(title)+'</strong>'+esc(info)+(isHi?'　HiGHS 原生模式仅返回最终结果。':'')
  }
  $('importEngine').onchange=()=>{
   if(['maxflow','mincost'].includes(type)){
    $('importLimit').hidden=$('importEngine').value==='auto'
    if(!$('importLimit').hidden)setLimit('importBudget',payload.model?.budget_ms??15000,1000)
   }
   renderPreview()
  }
  $('importEngine').onchange()
  checked={payload,name:file.name}
  $('upload').disabled=false
 }catch(e){
  if(token===revision){preview.classList.add('invalid');preview.textContent=e.message}
 }
}
$('upload').onclick=async()=>{
 if(!checked)return
 const {payload,name}=checked,engine=$('importEngine').value
 if(!$('importLimit').hidden){
  try{applyLimit(payload,getLimit('importBudget'))}
  catch(e){$('preview').textContent=e.message;$('preview').classList.add('invalid');return}
 }
 $('importer').close()
 const token=++serial
 stopMonitor();finishMonitor();$('comparison').hidden=true
 $('run').disabled=true;$('save').disabled=true;$('result').hidden=true
 $('progress').textContent='读取文件…';message('')
 try{
  if(payload.comparison){
   request={};custom('离线对比 · '+name);setup();$('run').disabled=true
   $('progress').textContent='';restoreComparison(payload.comparison);return
  }
  if(payload.replay){
   request={};custom('离线回放 · '+name);setup();$('run').disabled=true
   $('progress').textContent='';latency=0;loadResult(payload.replay);return
  }
  if(payload.file){
   const bytes=new Uint8Array(await payload.file.arrayBuffer())
   if(token!==serial)return
   let s=''
   for(let i=0;i<bytes.length;i+=32000)s+=String.fromCharCode(...bytes.subarray(i,i+32000))
   request={...payload,file:btoa(s)}
  }else request=payload
  custom(name);setup();$('engine').value=engine;modes();run()
 }catch(e){$('progress').textContent='';$('run').disabled=!request.model&&!request.file;message(e.message)}
}
function configureMachine(info,data){
 if(!info?.python)return
 runtime=info
 if(!info.copt){
  kindLabel.linear='HiGHS · SciPy'
  $('mode').querySelector('[value=cuts]').remove()
  $('format').querySelector('[value=lp]').textContent='LP（需 COPT）'
 }
 const allowed=d=>(info.copt||(!['facility','stock'].includes(d.type)&&d.mode!=='cuts'))
 for(const [name,d] of Object.entries(data))if(!allowed(d))delete data[name]
 for(const option of [...$('family').options])if(!allowed({type:option.value}))option.remove()
 $('machine').textContent=info.desktop?'本机求解':'本地运行'
 $('machineSpec').textContent=(info.portable?'便携环境':info.desktop?'本机环境':'本地服务')+' · Python '+info.python+' · '+info.cpu+' 个逻辑处理器'
 const rows=[['OR-Tools','离散优化、路径和网络流',info.ortools],['HiGHS','线性与整数规划',info.scipy?'SciPy '+info.scipy:null],
  ['COPT','割平面、分解和列生成',info.copt]]
 $('machineSolvers').innerHTML=rows.map(([key,n,v])=>'<div class="bar"><b>'+key+'</b><span>'+n+'</span><strong class="'+(v?'':'missing')+'">'+esc(v||'未检测到')+'</strong></div>').join('')
 $('machineTip').textContent=info.copt?'已检测到 COPT 包，许可证由本机求解时验证。':'基础功能无需 COPT。使用有相应授权的 Python 环境可启用 COPT 研究算例。'
}
$('machine').onclick=()=>$('machineInfo').showModal()
window.addEventListener('DOMContentLoaded',()=>Promise.all(['/examples.json','/solvers','/runtime'].map(u=>fetch(u).then(res=>res.json()))).then(([data,config,info])=>{
 configureMachine(info,data)
 examples=data;plugins=config
 if(info.desktop&&window.solverHub)window.solverHub()
 for(const name of Object.keys(data))$('sample').add(new Option(name.replace(/ \/ \d+ ms$/,''),name))
 choose()
}).catch(e=>message(e.message)))
