'use strict'
function cutOptions(){
 const cut_limit=$('cutLimit').valueAsNumber
 if(!Number.isInteger(cut_limit)||cut_limit<1||cut_limit>40)throw Error('割轮数上限须为 1–40 的整数。')
 return {mode:'cuts',cut_limit}
}
$('cutLimit').oninput=()=>{$('pending').hidden=false}
function expression(a,names,constant=0){
 let out=constant?f(constant):''
 a.forEach((v,j)=>{
  if(!v)return
  out+=(v<0?' − ':out?' + ':'')+(Math.abs(v)===1?'':f(Math.abs(v))+'·')+names[j]
 })
 return out.trim()||'0'
}
function methodPanel(e){
 const bar=$('methodBar'),r=result
 bar.hidden=!r.cuts&&!['stock','facility'].includes(r.kind)
 if(bar.hidden){bar.replaceChildren();return}
 let name,formula,items,hint
 const cutMode=!!r.cuts
 if(cutMode){
  const cut=r.cuts[e.cut_count-1]||r.cuts[0]
  name=e.cut_count?'割 C'+e.cut_count:cut?'首条割预览':'初始松弛'
  formula=cut?expression(cut.a,r.names)+' ≤ '+f(cut.rhs):r.cut_reason
  items=cut?[[cut.family,cut.source],['加入前 LP',f(cut.before)],['加入后 LP',f(cut.after)],['违反量',f(cut.violation)]]:[['LP 界',f(e.b)],['已加割','0']]
  hint=index===r.events.length-1?r.cut_reason:'每次向松弛模型添加一条有效不等式，再由 HiGHS 重解。'
 }else if(r.kind==='stock'){
  name=e.iteration?'第 '+e.iteration+' 轮':'整数方案'
  formula=e.pattern?(e.added?'新增列 P'+(e.columns+1):'候选列')+' = ('+e.pattern.join(', ')+')':r.meta.reason
  items=[['已有模式',e.columns],['受限 LP',f(e.lp)],['检验数',f(e.reduced_cost)],['全局下界',f(e.b)],['原料根数',f(e.v)]]
  hint=e.iteration?'受限主问题给出对偶价格 → 背包定价子问题寻找检验数小于零的切割模式。':'以已生成的切割模式求解整数主问题，全局整数下界为 '+Math.ceil(e.b-1e-6)+'。'
 }else{
  const final=!e.iteration
  name=final?'返回方案':'第 '+e.iteration+' 轮'
  formula=e.dual_cut?'θ ≥ '+expression(e.dual_cut.a,r.names,e.dual_cut.constant):final?'设施选址 · '+r.status:'上下界收敛'
  items=[['主问题下界',f(e.b)],['运输估计 θ',f(e.theta)],['实际运输费',f(e.sub_cost)],['本轮总费用',f(e.candidate??e.v)],['最好上界',f(e.v)]]
  if(r.meta.integrated)items=[['固定费用',f(e.fixed_cost)],['运输费用',f(e.sub_cost)],['总费用',f(e.v)]]
  hint=r.meta.integrated?'整体 MILP 同时决定设施和运输量。':final?'返回历轮中总费用最低的可行方案。':'主问题选址 → 子问题分配运输量 → 将对偶信息反馈给主问题。'+(e.dual_cut?'　本轮低估 '+f(e.dual_cut.violation):'')
 }
 const scroll=bar.querySelector('.rounds')?.scrollLeft||0
 const nav=r.events.map((row,j)=>{
  const label=j===r.events.length-1?'终态':cutMode?(j?'C'+j:'初始 LP'):'第 '+row.iteration+' 轮'
  return '<button data-step="'+j+'" aria-pressed="'+(index===j)+'">'+esc(label)+'</button>'
 }).join('')
 bar.innerHTML='<div class="methodHead"><b>'+esc(name)+'</b><code>'+esc(formula)+'</code></div>'+
  '<div class="methodStats">'+items.map(([label,value])=>'<div><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong></div>').join('')+'</div>'+
  '<div class="rounds">'+nav+'</div><p>'+esc(hint)+'</p>'
 const strip=bar.querySelector('.rounds'),active=strip.children[index]
 strip.scrollLeft=scroll
 if(active.offsetLeft<scroll||active.offsetLeft+active.offsetWidth>strip.clientWidth+scroll)strip.scrollLeft=active.offsetLeft-strip.clientWidth/2
}
$('methodBar').onclick=ev=>{
 const step=ev.target.closest('[data-step]')
 if(step){stop();$('layer').value='main';show(+step.dataset.step)}
}
function cutGeometry(r,e){
 const display=geometry(r,e)
 if(display[0].includes('可行域')&&r.cuts.length){
  const surface=r.names.length===3?'割平面':'割线'
  display[2]=e.cut_count?'红色为本轮'+surface+' · 暗红点为上轮解 · 橙色为当前点'+(r.names.length===2?' · 浅红区域已切除':' · 拖动旋转'):'红色为首条'+surface+'预览 · 橙色为初始松弛解'
 }
 return display
}
function facilityView(e){
 const m=result.meta,n=m.fixed.length,p=m.demand.length
 if(!e.x.length)return ['设施选址',text(320,180,'尚未获得可行方案'),'','']
 const pos=(i,size)=>size===1?185:45+282*i/(size-1)
 const active=e.x.filter(x=>x>.5).length
 let svg=text(30,20,'主问题 · 候选设施',ink,13,'start')+text(610,20,'子问题 · 客户需求',ink,13,'end')
 const links=[],nodes=[]
 for(let i=0;i<n;i++){
  const open=e.x[i]>.5,y=pos(i,n),c=open?green:'#8e9fb5'
  const dispatch=e.ship[i].reduce((a,b)=>a+b,0)
  const msg='设施 F'+(i+1)+(open?' 已开启':' 已关闭')+' · 固定费用 '+f(m.fixed[i])+' · 发出 '+f(dispatch)
  nodes.push('<g data-info="'+esc(msg)+'" data-facility="'+i+'">'+
   rect(142,y-Math.min(12,119/n),24,Math.min(24,238/n),c,msg,4)+
   (n<=12?text(154,y+4,'F'+(i+1),'white',11)+text(127,y+4,open?'固定费 '+f(m.fixed[i]):'关闭',open?ink:'#7c8da7',12,'end'):'')+'</g>')
  for(let j=0;j<p;j++){
   const flow=e.ship[i][j]
   if(flow<=1e-7)continue
   const h=pos(j,p),tone=palette[i%palette.length]
   const label='F'+(i+1)+' → D'+(j+1)+'　运量 '+f(flow)+' · 单位运费 '+f(m.cost[i][j])+' · 运费 '+f(flow*m.cost[i][j])
   links.push('<path d="M166 '+y+' C295 '+y+' 335 '+h+' 473 '+h+'" stroke="'+tone+'" fill="none" stroke-opacity=".74" stroke-width="'+(1.6+4*flow/Math.max(...m.demand))+'" data-info="'+esc(label)+'" data-from="'+i+'" data-to="'+j+'"><title>'+esc(label)+'</title></path>')
  }
 }
 for(let j=0;j<p;j++){
  const y=pos(j,p),msg='客户 D'+(j+1)+' · 需求 '+f(m.demand[j])+' · 供货设施 '+e.ship.map((row,i)=>row[j]>1e-7?'F'+(i+1):'').filter(Boolean).join('、')
  nodes.push('<g data-info="'+esc(msg)+'" data-customer="'+j+'">'+dot([484,y],Math.min(12,125/p),ink,msg)+(p<=12?text(484,y+4,'D'+(j+1),'white',10)+text(510,y+4,'需求 '+f(m.demand[j]),ink,12,'start'):'')+'</g>')
 }
 svg+=links.join('')+nodes.join('')
 return ['选址与运输网络',svg,'绿色方块为开启设施 · 线宽表示运输量 · 点击设施或客户查看供货关系','开启 '+active+' / '+n+'　固定费用 '+f(e.fixed_cost)+'　运输费用 '+f(e.sub_cost)]
}

const lens={title:null,x:0,y:0,z:1,w:640,h:360}
const graph=$('graph')
let gesture=null
function resetLens(){
 lens.title=null
 gesture=null
 clearObject()
}
function clearObject(){
 $('objectInfo').hidden=true
 graph.querySelector('.itemMark')?.remove()
 graph.querySelectorAll('.picked,.faint').forEach(n=>n.classList.remove('picked','faint'))
}
function applyLens(title,compact){
 if(title!==lens.title||lens.w!==(compact?370:640)){
  Object.assign(lens,{title,w:compact?370:640,h:compact?780:360,x:0,y:0,z:1})
 }
 setViewport()
}
function setViewport(){
 const {w,h,z}=lens
 lens.x=Math.max(0,Math.min(w-w/z,lens.x))
 lens.y=Math.max(0,Math.min(h-h/z,lens.y))
 graph.setAttribute('viewBox',[lens.x,lens.y,w/z,h/z].join(' '))
 $('lensFit').textContent=Math.round(z*100)+'%'
 $('lensMinus').disabled=z<=1
 $('lensPlus').disabled=z>=16
 graph.classList.toggle('canPan',z>1)
}
function zoomModel(mult,point){
 const {w,h,x,y,z}=lens
 const px=point?.x??x+w/(2*z),py=point?.y??y+h/(2*z)
 lens.z=Math.max(1,Math.min(16,z*mult))
 lens.x=px-(px-x)*z/lens.z
 lens.y=py-(py-y)*z/lens.z
 setViewport()
}
function cursor(ev){
 return new DOMPoint(ev.clientX,ev.clientY).matrixTransform(graph.getScreenCTM().inverse())
}
$('lensPlus').onclick=()=>zoomModel(1.4)
$('lensMinus').onclick=()=>zoomModel(1/1.4)
$('lensFit').onclick=()=>{zoomModel(0);clearObject()}
$('clearObject').onclick=clearObject
graph.addEventListener('wheel',ev=>{
 ev.preventDefault()
 zoomModel(Math.exp(-Math.max(-250,Math.min(250,ev.deltaY*(ev.deltaMode?16:1)))*.002),cursor(ev))
},{passive:false})
function linkObjects(){
 clearObject()
 graph.querySelectorAll('title').forEach(t=>{
  const p=t.parentElement
  if(t.textContent&&!p.closest('[data-info]'))p.dataset.info=t.textContent
 })
}
function selectObject(target,ev){
 const picked=target.closest('[data-info]')
 clearObject()
 let info=picked?.dataset.info
 if($('view').textContent==='物品选择与资源占用'){
  const q=cursor(ev),a=result.events[index].x,{cols,cell,x,y}=itemGrid(a.length)
  const col=Math.floor((q.x-x)/cell),row=Math.floor((q.y-y)/cell),i=row*cols+col
  if(col>=0&&col<cols&&row>=0&&i<a.length&&q.y<340){
   info=itemDescription(result,a,i)
   const mark=document.createElementNS('http://www.w3.org/2000/svg','rect')
   for(const [key,value] of Object.entries({x:x+col*cell,y:y+row*cell,width:cell,height:cell,fill:'none',stroke:'#3654dc','stroke-width':1.8,'pointer-events':'none',class:'itemMark'}))mark.setAttribute(key,value)
   graph.append(mark)
  }
 }
 if(!info)return
 stop()
 if(picked){
  picked.classList.add('picked')
  const {facility,customer,group}=picked.dataset
  if(group){
   const active=new Set(group.split(' '))
   graph.querySelectorAll('[data-group]').forEach(node=>{
    node.classList.toggle('faint',!node.dataset.group.split(' ').some(k=>active.has(k)))
   })
  }
  if(facility!=null||customer!=null)graph.querySelectorAll('[data-from]').forEach(path=>{
   path.classList.toggle('faint',facility!=null?path.dataset.from!==facility:path.dataset.to!==customer)
  })
 }
 $('objectText').textContent=info
 $('objectInfo').hidden=false
}
graph.onpointerdown=ev=>{
 if(ev.button!==0||!ev.isPrimary)return
 const rotate=graph.classList.contains('rotate')&&!ev.shiftKey
 gesture={id:ev.pointerId,x:ev.clientX,y:ev.clientY,target:ev.target,rotate,moved:false}
 if(rotate||lens.z>1)graph.setPointerCapture(ev.pointerId)
}
graph.onpointermove=ev=>{
 if(!gesture){
  if($('view').textContent==='物品选择与资源占用'){
   const p=cursor(ev),a=result.events[index].x,{cols,cell,x,y}=itemGrid(a.length)
   const i=Math.floor((p.x-x)/cell),j=Math.floor((p.y-y)/cell),k=i+j*cols
   $('pick').textContent=p.y<345&&i>=0&&i<cols&&j>=0&&k<a.length?itemDescription(result,a,k).split(' · 单件')[0]:''
  }
  return
 }
 if(gesture.id!==ev.pointerId)return
 const dx=ev.clientX-gesture.x,dy=ev.clientY-gesture.y
 if(!gesture.moved&&Math.hypot(dx,dy)<4)return
 gesture.moved=true
 gesture.x=ev.clientX;gesture.y=ev.clientY
 if(gesture.rotate){
  yaw+=dx/115
  pitch=Math.max(-1.4,Math.min(1.4,pitch+dy/140))
  drawMain()
 }else if(lens.z>1){
  const transform=graph.getScreenCTM()
  lens.x-=dx/transform.a;lens.y-=dy/transform.d
  setViewport()
 }
}
graph.onpointerup=ev=>{
 if(gesture?.id===ev.pointerId&&!gesture.moved)selectObject(gesture.target,ev)
 gesture=null
}
graph.onlostpointercapture=graph.onpointercancel=()=>{gesture=null}
graph.onpointerleave=ev=>{if(!graph.hasPointerCapture(ev.pointerId))gesture=null;$('pick').textContent=''}
function stockView(e){
 const m=result.meta
 let svg=''
 function strip(pattern,y,label,total,highlight=false){
  const lengths=pattern.map((q,j)=>q*m.sizes[j]),used=lengths.reduce((a,b)=>a+b,0)
  const tip=label+' · 模式 ('+pattern.join(', ')+') · 余料 '+(m.width-used)
  svg+='<g data-info="'+esc(tip)+'">'+text(73,y+16,label,highlight?violet:ink,13,'end')+rect(85,y,413,22,'#dfe7f2',tip,4)
  let x=85
  lengths.forEach((len,j)=>{
   if(!len)return
   const w=413*len/m.width
   svg+=rect(x,y,Math.max(.3,w-1),22,palette[j%palette.length],tip,3)
   if(w>48)svg+=text(x+w/2,y+15,m.sizes[j]+'×'+pattern[j],'white',11)
   x+=w
  })
  svg+=text(610,y+16,total,ink,12,'end')+'</g>'
 }
 let rows=e.x.map((v,i)=>({i,v})).filter(r=>r.v>1e-8)
 rows.sort((a,b)=>b.v-a.v)
 if(e.pattern)strip(e.pattern,18,e.added?'新模式':'定价',e.added?'下轮使用':'停止加列',true)
 svg+=text(85,67,'受限主问题 · 规格长度 × 件数',ink,13,'start')+text(610,67,e.iteration?'LP 用量':'实际用量',ink,12,'end')
 rows.slice(0,8).forEach(({i,v},j)=>strip(m.patterns[i],81+33*j,'P'+(i+1),f(v)))
 return ['下料与切割模式',svg,'原料长度 '+m.width+' · 颜色区分产品规格 · 灰色为余料','使用中 '+rows.length+' 种，展示用量前 8 种'+(e.price?'　对偶价格 '+e.price.map(f).join(' / '):'')]
}
