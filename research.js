'use strict'
const strategyLabels={bfs:'广度优先',dfs:'深度优先',best_bound:'最佳界优先'}
function teachingOptions(){
 const node_limit=$('nodeLimit').valueAsNumber,strategy=$('strategy').value
 if(!Number.isInteger(node_limit)||node_limit<1||node_limit>5000)throw Error('节点上限须为 1 至 5000 的整数。')
 if(!strategy)throw Error('请选择教学搜索顺序。')
 return {mode:'teach',node_limit,strategy,axis:Number($('axis').value||-1)}
}
function runInput(){
 const options=!$('cutSettings').hidden?cutOptions():$('teachSettings').hidden?{mode:'native'}:teachingOptions()
 if(!$('budgetBox').hidden)applyLimit(request,getLimit())
 return {...request,engine:$('engine').value,...options}
}

// Page long traces, keeping the selected event visible without rebuilding the list on every step.
let logStart=-1,logSelected=null
function prepareLog(){
 logStart=-1;logSelected=null
 $('eventList').replaceChildren()
}
function syncLog(i){
 const list=$('eventList'),es=result.events,size=250
 const start=Math.floor(i/size)*size
 if(start!==logStart){
  logStart=start
  list.replaceChildren()
  function more(name,j){
   const b=document.createElement('button')
   b.className='moreLog';b.textContent=name;b.onclick=()=>{stop();show(j)}
   list.append(b)
  }
  if(start)more('上一组记录',start-1)
  es.slice(start,start+size).forEach((e,k)=>{
   const btn=document.createElement('button'),n=k+start
   const label=(e.path?.length?pathLabel(e.path.slice(-1),result.names)+' · ':'')+
    (e.lp!=null?'LP '+f(e.lp):e.v!=null?'目标值 '+f(e.v):'—')
   btn.innerHTML='<small>'+String(n+1).padStart(2,'0')+'</small><b>'+esc((e.id!=null?'#'+e.id+' · ':'')+e.tag)+'<small>'+esc(label)+'</small></b><small>'+esc(ms(e.t))+'</small>'
   btn.onclick=()=>{stop();show(n)}
   list.append(btn)
  })
  if(start+size<es.length)more('下一组记录',start+size)
 }
 const current=list.children[i-start+Number(start>0)]
 logSelected?.removeAttribute('aria-current')
 current.setAttribute('aria-current','true');logSelected=current
 const top=current.getBoundingClientRect().top-list.getBoundingClientRect().top
 if(top<0||top+current.offsetHeight>list.clientHeight)list.scrollTop+=top-list.clientHeight/2
}
function denseTrend(q,nums){
 const lo=Math.min(...nums),hi=Math.max(...nums),end=q.at(-1).t
 const X=i=>80+520*(end?q[i].t/end:i/(q.length-1)),Y=v=>hi===lo?77:132-108*(v-lo)/(hi-lo)
 let s=line([X(index),12],[X(index),140],gold,1.6,'4 3')+text(80,159,'0')+text(613,159,ms(end),ink,13,'end')
 for(const v of new Set([lo,hi]))s+=line([80,Y(v)],[615,Y(v)])+text(70,Y(v)+4,f(v),ink,12,'end')
 for(const [key,c] of [['b',violet],['v',green]]){
  let path='',last
  q.forEach((e,i)=>{
   if(e[key]==null||last===e[key])return
   last=e[key];path+=(path?'H':'M')+X(i)+(path?'V':' ')+Y(last)
  })
  if(path)s+='<path d="'+path+'H600" fill="none" stroke="'+c+'" stroke-width="2"/>'
  if(q[index][key]!=null)s+=dot([X(index),Y(q[index][key])],4,c)
 }
 $('trend').innerHTML=s
 $('trend').style.cursor='crosshair'
 $('trend').onclick=ev=>{
  const pt=new DOMPoint(ev.clientX,ev.clientY).matrixTransform($('trend').getScreenCTM().inverse())
  let best=0
  for(let i=1;i<q.length;i++)if(Math.abs(X(i)-pt.x)<Math.abs(X(best)-pt.x))best=i
  stop();show(best)
 }
}

const treeTypes={
 split:['分支','#4a62ce','#eff3ff'],solution:['新解','#008578','#d9f7ed'],
 bound:['界剪枝','#b26419','#fff2de'],empty:['不可行','#c24666','#ffe9ef']
}
function treeKind(e){
 if(e.tag.includes('不可行'))return 'empty'
 if(e.tag.includes('界剪枝'))return 'bound'
 if(e.tag.includes('可行解'))return 'solution'
 return 'split'
}
let branch=null,treeFrame=0
const svgTree=$('tree')
function prepareTree(r){
 cancelAnimationFrame(treeFrame);treeFrame=0
 branch=null
 $('treeWrap').classList.remove('expanded')
 $('treeTip').hidden=true
 $('nodeId').value=''
 $('treeHint').textContent='滚轮缩放 · 拖动平移 · 点击节点'
 const nodes=[],ids=new Map(),byIndex=new Map()
 for(const [i,e] of r.events.entries()){
  if(!Number.isSafeInteger(e.id)||ids.has(e.id))continue
  const parent=ids.get(e.parent),depth=parent?parent.depth+1:0
  const label=e.path?.length?pathLabel(e.path.slice(-1),r.names):parent?'节点 '+e.id:'根节点'
  const n={i,e,parent,depth,children:[],label,kind:treeKind(e)}
  if(parent)parent.children.push(n)
  nodes.push(n);ids.set(e.id,n);byIndex.set(i,n)
 }
 $('treeWrap').hidden=!nodes.length
 document.querySelector('.layout').classList.toggle('hasTree',!!nodes.length)
 svgTree.replaceChildren()
 if(!nodes.length)return
 // Post-order, not recursive. Each leaf takes one slot and parents straddle their children.
 const stack=nodes.filter(n=>!n.parent),order=[]
 while(stack.length){
  const node=stack.pop();order.push(node)
  for(const child of node.children)stack.push(child)
 }
 let leaves=0,depth=0
 for(const n of order.reverse()){
  n.x=n.children.length?avg(n.children.map(c=>c.x)):82+158*leaves++
  n.descendants=n.children.reduce((sum,c)=>sum+1+c.descendants,0)
  n.y=43+91*n.depth
  depth=Math.max(n.depth,depth)
 }
 const W=leaves*158+6,H=depth*91+86
 branch={nodes,ids,byIndex,W,H,cx:W/2,cy:H/2,z:1,initial:true,fit:false,current:null}
 $('treeStats').textContent=nodes.length+' 个已解节点 · '+(depth+1)+' 层'+(r.teaching?' · '+r.status:'')
 $('treeKeys').innerHTML=Object.entries(treeTypes).map(([k,[name,c]])=>{
  const count=nodes.filter(n=>n.kind===k).length
  return '<button data-kind="'+k+'" title="跳到下一个'+name+'节点" '+(!count?'disabled':'')+'><i style="background:'+c+'"></i>'+name+' '+count+'</button>'
 }).join('')
}
// A compact local layout preserves each real parent-child link. Counts mark omitted descendants.
function neighborhood(){
 const b=branch,source=b.current||b.nodes[0],nodes=[]
 let root=source
 if(root.parent)root=root.parent
 if(!source.children.length&&root.parent)root=root.parent
 const depthLimit=root.depth+2
 function visit(node,parent){
  const n={...node,parent,children:[],y:46+96*(node.depth-root.depth)}
  nodes.push(n)
  if(node.depth<depthLimit)n.children=node.children.map(c=>visit(c,n))
  n.collapsed=n.children.length?0:node.descendants
  n.x=n.children.length?avg(n.children.map(c=>c.x)):82+158*leaves++
  return n
 }
 let leaves=0
 visit(root,null)
 const W=leaves*158+6,H=nodes.some(n=>n.y>150)?298:204
 b.localView={nodes,W,H,current:nodes.find(n=>n.i===source.i)}
 b.cx=W/2;b.cy=H/2;b.fit=false
 b.z=Math.max(.55,Math.min(1.06,svgTree.clientWidth/W,svgTree.clientHeight/H))
 if(W*b.z>svgTree.clientWidth)b.cx=b.localView.current.x
}
function showLocal(){
 branch.local=true;neighborhood();paintTree()
}
function showAll(){
 branch.local=false;branch.fit=true;paintTree()
}
function overview(b,w,h){
 const sx=(w-22)/b.W,sy=(h-32)/b.H,px=n=>11+n.x*sx,py=n=>9+n.y*sy
 const radius=Math.min(6,Math.max(1.7,sx*38))
 const paths=[],marks=[]
 for(const n of b.nodes){
  const x=px(n),y=py(n)
  if(n.parent)paths.push('M'+px(n.parent)+' '+py(n.parent)+'L'+x+' '+y)
  marks.push('<g data-i="'+n.i+'" data-id="'+n.e.id+'" aria-label="'+esc('#'+n.e.id+' · '+n.e.tag+' · LP '+f(n.e.lp))+'">'+dot([x,y],radius,treeTypes[n.kind][1])+'</g>')
 }
 let active=''
 for(let n=b.current;n;n=n.parent)if(n.parent)active+=line([px(n),py(n)],[px(n.parent),py(n.parent)],'#2539b5',2.2)
 if(b.current)active+=dot([px(b.current),py(b.current)],7,'#203875')+dot([px(b.current),py(b.current)],3,'white')
 return '<path d="'+paths.join('')+'" fill="none" stroke="#9baed3" stroke-width="1" opacity=".7"/>'+marks.join('')+'<g pointer-events="none">'+active+'</g>'
}
function treeSize(){
 const w=svgTree.clientWidth||540,h=svgTree.clientHeight||325
 return {w,h,fit:Math.min(w/branch.W,h/branch.H,1.2)}
}
function focusNode(n,restore=false){
 if(!n)return
 const b=branch
 if(b.local){neighborhood();return}
 if(restore)b.z=Math.max(.88,b.z)
 b.cx=n.x;b.cy=n.y
 b.fit=false
}
function tree(){
 const b=branch
 if(!b)return
 const n=b.byIndex.get(index)
 b.current=n
 const {w,h,fit}=treeSize()
 $('nodeId').value=n?.e.id??''
 if(b.initial){
  b.initial=false;b.fit=fit>=.6
  if(!b.fit){b.local=true;neighborhood()}
 }else if(b.local)neighborhood()
 else if(n&&!b.fit&&(Math.abs(n.x-b.cx)+74>w/(2*b.z)||Math.abs(n.y-b.cy)+34>h/(2*b.z)))focusNode(n)
 nodeDetail(n)
 paintTree()
}
function nodeDetail(n){
 const e=result.events[index],t=result.teaching
 const path=n&&e.path?.length?pathLabel(e.path,result.names):n?'根节点 · 原始松弛域':'最终求解结果'
 const pairs=n?[['节点 LP',f(e.lp)],['全局界',f(e.b)],['可行值',f(e.v)],['待处理',e.open_nodes??'—'],['本节点 / ms',ms(e.node_s)]]:
  [['终态',result.status],['可行值',f(e.v)],['全局界',f(e.b)],['待处理',t?.open_nodes??'—']]
 const vars=e.x.map((v,i)=>result.names[i]+' = '+f(v)).join('　')
 $('nodeDetail').innerHTML='<div class="bar"><b>'+esc(n?'#'+e.id+' · 深度 '+n.depth+' · '+e.tag:result.status)+'</b><span class="grow"></span><small>第 '+(index+1)+' 步 · '+ms(e.t)+' ms</small>'+
  (n?.parent?'<button class="mini" id="toParent">父节点 #'+n.parent.e.id+'</button>':'')+'</div>'+
  '<div class="nodeStats">'+pairs.map(([k,v])=>'<div><small>'+esc(k)+'</small><strong>'+esc(v)+'</strong></div>').join('')+'</div>'+
  '<div class="nodePath">'+esc(path)+'</div><div class="nodeVector">'+esc(vars||(n?.kind==='empty'?'此分支的松弛域为空。':'无可用变量向量'))+'</div>'
 if(n?.parent)$('toParent').onclick=()=>jumpNode(n.parent)
}
function treeArtwork(full=false){
 const main=branch,{w,h}=treeSize()
 const b=full||!main.local?main:{...main,...main.localView}
 const z=full?1:b.z,small=z<.54
 const trail=new Set()
 for(let p=b.current;p;p=p.parent)trail.add(p)
 const x0=b.cx-w/(2*z)-78,x1=b.cx+w/(2*z)+78,y0=b.cy-h/(2*z)-38,y1=b.cy+h/(2*z)+38
 const base=[],highlight=[],boxes=[]
 for(const n of b.nodes){
  const p=n.parent,{x,y,e}=n,active=b.current===n
  if(p&&(full||!(Math.max(x,p.x)<x0||Math.min(x,p.x)>x1||y<y0||p.y>y1))){
   const mid=(p.y+y)/2
   const link='M'+p.x+' '+p.y+'C'+p.x+' '+mid+' '+x+' '+mid+' '+x+' '+y
   ;(trail.has(n)?highlight:base).push(link)
  }
  if(!full&&(x<x0||x>x1||y<y0||y>y1))continue
  const [kind,c,fill]=treeTypes[n.kind],edge=active?'#294cd0':trail.has(n)?'#657ce9':c
  const title='#'+e.id+' · '+n.label+' · '+e.tag+' · LP '+f(e.lp)+' · '+ms(e.t)+' ms'
  const label=n.label.length>12?n.label.slice(0,11)+'…':n.label
  const value=e.lp!=null?'LP '+f(e.lp):'无解'
  let body
  if(small){
   body=dot([x,y],active?34:22,active?'#142b62':c,title)
   if(active)body+=dot([x,y],13,'white',title)
  }else{
   body='<rect x="'+(x-68)+'" y="'+(y-30)+'" width="136" height="60" rx="10" stroke="'+edge+'" stroke-width="'+(active?2.8:1.2)+'" fill="'+(active?'#203875':fill)+'"/>'
   body+=text(x-57,y-10,'#'+e.id,active?'#bfcffa':c,12,'start')+text(x+57,y-10,n.collapsed?'下级 '+n.collapsed:kind,active?'#92f0db':c,11,'end')
   body+=text(x,y+7,label,active?'white':ink,13)+text(x,y+22,value,active?'#d7e4ff':c,11)
  }
  boxes.push('<g data-i="'+n.i+'" data-id="'+e.id+'" aria-label="'+esc(title)+'" aria-current="'+active+'" role="button" tabindex="'+(active?0:-1)+'">'+body+'</g>')
 }
 const edges=(a,c,width)=>a.length?'<path d="'+a.join('')+'" fill="none" stroke="'+c+'" stroke-width="'+width+'"/>':''
 return edges(base,'#aabdd6',small?6:1.7)+edges(highlight,'#5065df',small?11:3)+boxes.join('')
}
function paintTree(){
 if(!branch||$('result').hidden)return
 const b=branch,{w,h,fit}=treeSize()
 $('treeLocal').setAttribute('aria-pressed',String(!!b.local))
 $('treeFit').setAttribute('aria-pressed',String(!!b.fit))
 $('treeTip').hidden=true
 $('treeHint').textContent=b.local?'局部视图 · 点击节点展开相邻分支':b.fit&&fit<.54?'全树概览 · 点击节点进入局部':'滚轮缩放 · 拖动平移 · 点击节点'
 if(b.fit&&fit<.54){
  b.z=fit;b.cx=b.W/2;b.cy=b.H/2
  svgTree.setAttribute('viewBox','0 0 '+w+' '+h)
  svgTree.innerHTML=overview(b,w,h)
  $('treeScale').textContent='概览'
  return
 }
 if(b.fit){b.z=fit;b.cx=b.W/2;b.cy=b.H/2}
 const width=w/b.z,height=h/b.z
 function clamp(v,len,span){
  return len<span?len/2:Math.min(len-span/2+16,Math.max(span/2-16,v))
 }
 if(b.local){
  b.cx=Math.max(0,Math.min(b.localView.W,b.cx))
  b.cy=Math.max(0,Math.min(b.localView.H,b.cy))
 }else{
  b.cx=clamp(b.cx,b.W,width);b.cy=clamp(b.cy,b.H,height)
 }
 svgTree.setAttribute('viewBox',[b.cx-width/2,b.cy-height/2,width,height].join(' '))
 svgTree.innerHTML=treeArtwork()
 $('treeScale').textContent=(b.z<.1?(b.z*100).toFixed(1):Math.round(b.z*100))+'%'
 $('treeTip').hidden=true
}
function requestTree(){
 if(!treeFrame)treeFrame=requestAnimationFrame(()=>{treeFrame=0;paintTree()})
}
new ResizeObserver(()=>{if(branch){if(branch.local)neighborhood();requestTree()}}).observe(svgTree)
function zoomTree(factor,x=0,y=0){
 const b=branch,{fit}=treeSize(),old=b.z
 if(b.fit&&fit<.54){if(factor>1)showLocal();return}
 b.fit=false;b.z=Math.max(b.local ? .4 : Math.min(.15,fit),Math.min(3,old*factor))
 b.cx+=x*(1/old-1/b.z);b.cy+=y*(1/old-1/b.z)
 requestTree()
}
function jumpNode(n,center=false){
 if(!n)return
 stop();$('layer').value='main'
 if(branch.z<.54||center&&treeSize().fit<.54)branch.local=true
 if(center&&!branch.local)focusNode(n,true)
 show(n.i)
}
$('treeFit').onclick=showAll
$('treeLocal').onclick=showLocal
$('treeCenter').onclick=()=>{
 if(treeSize().fit<.54){showLocal();return}
 focusNode(branch.current||branch.nodes[0],true);paintTree()
}
$('treeScale').onclick=()=>{
 const b=branch
 b.local=false;b.fit=false;b.z=1
 focusNode(b.current||b.nodes[0]);paintTree()
}
$('treeMore').onclick=()=>zoomTree(1.35)
$('treeLess').onclick=()=>zoomTree(1/1.35)
$('treeFind').onsubmit=ev=>{
 ev.preventDefault()
 const n=branch.ids.get(+$('nodeId').value)
 if(n)jumpNode(n,true)
 else $('treeHint').textContent='未找到该编号的已解节点'
}
$('treeKeys').onclick=ev=>{
 const kind=ev.target.closest('button')?.dataset.kind
 if(!kind)return
 const matches=branch.nodes.filter(n=>n.kind===kind)
 jumpNode(matches.find(n=>n.i>index)||matches[0],true)
}
function expandTree(){
 const on=$('treeWrap').classList.toggle('expanded')
 $('treeExpand').innerHTML=icon(on?'collapse':'expand')
 $('treeExpand').title=on?'还原布局 · Esc':'展开分支树'
 $('treeExpand').setAttribute('aria-label',$('treeExpand').title)
 requestTree()
}
$('treeExpand').onclick=expandTree
svgTree.addEventListener('wheel',ev=>{
 ev.preventDefault()
 const box=svgTree.getBoundingClientRect()
 zoomTree(Math.exp(-Math.max(-300,Math.min(300,ev.deltaY*(ev.deltaMode?16:1)))*.002),ev.clientX-box.x-box.width/2,ev.clientY-box.y-box.height/2)
},{passive:false})
const touches=new Map()
let moved=false
function fingers(){
 const [a,b]=[...touches.values()]
 return b?[(a.x+b.x)/2,(a.y+b.y)/2,Math.hypot(a.x-b.x,a.y-b.y)]:[a.x,a.y,0]
}
svgTree.onpointerdown=ev=>{
 if(ev.button!==0)return
 stop()
 if(!touches.size)moved=false
 const hit=ev.target.closest('[data-i]')
 touches.set(ev.pointerId,{x:ev.clientX,y:ev.clientY,i:hit?.dataset.i})
 if(touches.size>1)moved=true
 svgTree.setPointerCapture(ev.pointerId)
 $('treeTip').hidden=true
}
svgTree.onpointermove=ev=>{
 const p=touches.get(ev.pointerId)
 if(!p){
  const hit=ev.target.closest('[data-i]'),tip=$('treeTip')
  tip.hidden=!hit
  if(hit){
   tip.textContent=hit.getAttribute('aria-label')
   tip.style.left=Math.min(svgTree.clientWidth-tip.offsetWidth-6,ev.clientX-svgTree.getBoundingClientRect().left+12)+'px'
   tip.style.top=Math.max(4,ev.clientY-svgTree.getBoundingClientRect().top-tip.offsetHeight-12)+'px'
  }
  return
 }
 if(!moved&&Math.hypot(p.x-ev.clientX,p.y-ev.clientY)<4)return
 moved=true
 if(branch.fit&&branch.z<.54)return
 const a=fingers();p.x=ev.clientX;p.y=ev.clientY
 const b=fingers(),box=svgTree.getBoundingClientRect()
 branch.fit=false;branch.cx-=(b[0]-a[0])/branch.z;branch.cy-=(b[1]-a[1])/branch.z
 if(a[2]&&b[2])zoomTree(b[2]/a[2],b[0]-box.x-box.width/2,b[1]-box.y-box.height/2)
 requestTree()
}
svgTree.onpointerup=ev=>{
 const p=touches.get(ev.pointerId)
 touches.delete(ev.pointerId)
 if(!moved&&p?.i!=null)jumpNode(branch.byIndex.get(+p.i))
}
svgTree.onlostpointercapture=svgTree.onpointercancel=ev=>touches.delete(ev.pointerId)
svgTree.onpointerleave=()=>$('treeTip').hidden=true
svgTree.onkeydown=ev=>{
 if(ev.key==='Enter'||ev.key===' '){
  ev.preventDefault();ev.stopPropagation()
  jumpNode(branch.byIndex.get(+ev.target.dataset.i))
 }
}

// Export numerical fields without display rounding and quote spreadsheet text safely.
function saveFile(name,type,body){
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([body],{type}));a.download=name;a.click()
 setTimeout(()=>URL.revokeObjectURL(a.href),2000)
}
function csvFile(name,rows){
 const field=v=>{
  if(v==null)return ''
  if(typeof v==='number')return String(v)
  const raw=String(v),safe=/^\s*[=+@-]/.test(raw)?"'"+raw:raw
  return '"'+safe.replaceAll('"','""')+'"'
 }
 const keys=Object.keys(rows[0])
 saveFile(name+'.csv','text/csv;charset=utf-8','\ufeff'+keys.join(',')+'\r\n'+rows.map(row=>keys.map(k=>field(row[k])).join(',')).join('\r\n'))
}
function asMS(t){return Number.isFinite(t)?1000*t:null}
function gap(e){return e.v==null||e.b==null?null:e.v===e.b?0:e.v===0?null:Math.abs((e.v-e.b)/e.v)}
$('eventCSV').onclick=()=>{
 const rows=result.events.map((e,i)=>({
  engine:result.engine,strategy:result.teaching?.strategy,node_limit:result.teaching?.node_limit,
  budget_ms:result.budget_ms,step:i+1,node:e.id,parent:e.parent,depth:e.path?.length,tag:e.tag,
  path:e.path?.length?pathLabel(e.path,result.names):'',elapsed_ms:asMS(e.t),node_ms:asMS(e.node_s),
  cut_count:e.cut_count,cut:e.cut_count?JSON.stringify(result.cuts[e.cut_count-1]):null,
  iteration:e.iteration,pattern:e.pattern?JSON.stringify(e.pattern):null,prices:e.price?JSON.stringify(e.price):null,reduced_cost:e.reduced_cost,master_estimate:e.theta,subproblem:e.sub_cost,candidate:e.candidate,dual_cut:e.dual_cut?JSON.stringify(e.dual_cut):null,
  lp:e.lp,incumbent:e.v,bound:e.b,relative_gap:gap(e),open_nodes:e.open_nodes,vector:JSON.stringify(e.x)
 }))
 csvFile('OptiScope-events',rows)
}
function saveVector(name,box,svg,heading,caption){
 const [x,y,w,h]=box
 const pad=18,width=Math.max(640,w)+2*pad,height=h+100
 const image='<svg xmlns="http://www.w3.org/2000/svg" width="'+width+'" height="'+height+'" viewBox="0 0 '+width+' '+height+'" font-family="Segoe UI, Microsoft YaHei, sans-serif">'+
  rect(0,0,width,height,'white','',0)+text(pad,27,heading,ink,16,'start')+text(pad,50,caption,'#586d87',12,'start')+
  '<g transform="translate('+((width-w)/2-x)+' '+(66-y)+')">'+svg+'</g></svg>'
 saveFile('OptiScope-'+name+'.svg','image/svg+xml',image)
}
$('treeSave').onclick=()=>saveVector('tree',[0,0,branch.W,branch.H],treeArtwork(true),'分支定界树 · '+result.engine,$('treeStats').textContent+'　'+(strategyLabels[result.teaching?.strategy]||'')+'　深蓝色为当前选中节点')
for(const id of ['graph','trend'])$(id+'Save').onclick=()=>{
 const v=id==='graph'?{x:0,y:0,width:lens.w,height:lens.h}:$(id).viewBox.baseVal
 const title=$(id==='graph'?'view':'trendTitle').textContent
 const event=result.events[index]
 const meta=result.engine+' · 第 '+(index+1)+' 步'+(event.id!=null?' · 节点 #'+event.id:'')+' · '+event.tag+' · '+ms(event.t)+' ms'
 const subtitle=id==='trend'?$('trendKey').textContent:!$('methodBar').hidden?$('methodBar').querySelector('code').textContent:event.path?.length?pathLabel(event.path,result.names):$('caption').textContent
 saveVector(id,[v.x,v.y,v.width,v.height],$(id).innerHTML,title+'　'+meta,subtitle.length>64?subtitle.slice(0,63)+'…':subtitle)
}

// Frozen input, serial paired rounds. Streaming is used for cancellation, with live telemetry disabled.
let batch=null,labController=null
function variants(){
 const b=batch.input
 if($('labMode').value==='cuts')return [{name:'HiGHS · 显式加割',options:{mode:'cuts'}},{name:'HiGHS · 原生 MIP',options:{mode:'native'}}]
 if($('labMode').value==='tree')return Object.entries(strategyLabels).map(([strategy,name])=>({name,options:{strategy}}))
 if($('labMode').value==='engines')return [...$('engine').options].map(o=>({name:o.text,options:{mode:'native',engine:o.value}}))
 return [{name:b.mode==='cuts'?'HiGHS · 割平面':b.mode==='teach'?strategyLabels[b.strategy]:$('engine').selectedOptions[0].text,options:{}}]
}
function labPlan(){
 const total=variants().length*(+$('repeats').value+ +$('warmups').value)
 $('labPlan').textContent='共 '+total+' 次求解。固定同一份输入，逐轮轮换执行顺序，关闭实时回调推送。实验 JSON 含模型输入，请留意数据隐私。'
}
$('experiment').onclick=()=>{
 stop()
 try{
  batch={input:structuredClone(runInput()),model:$('sample').selectedOptions[0].text,rows:[]}
 }catch(e){message(e.message);return}
 const b=batch.input,mode=$('labMode')
 $('goalValue').value=''
 $('goalSense').value=b.model?.sense??(['knapsack','maxflow'].includes(currentType())?'max':'min')
 mode.options[1].disabled=b.mode!=='teach'
 mode.options[2].disabled=b.mode!=='native'||$('engine').options.length<2
 mode.options[3].disabled=b.mode!=='cuts'
 mode.value=b.mode==='teach'?'tree':b.mode==='cuts'?'cuts':'single'
 const budget=b.budget_ms??b.model?.budget_ms
 $('labModel').textContent=batch.model+'　'+(budget?'每次限时 '+duration(budget):'')+(b.mode==='teach'?'　最多 '+b.node_limit+' 个节点':'')
 $('labOutput').hidden=$('labProgress').hidden=true
 $('labCSV').disabled=$('labJSON').disabled=true
 $('labStatus').textContent=''
 labPlan()
 $('lab').showModal()
}
$('labSetup').oninput=labPlan
$('labClose').onclick=()=>$('lab').close()
$('lab').oncancel=e=>{if(labController){e.preventDefault();labController.abort()}}
$('labStop').onclick=()=>labController?.abort()
function quantile(values,p){
 const a=values.filter(Number.isFinite).sort((a,b)=>a-b)
 if(!a.length)return null
 const i=(a.length-1)*p,j=Math.floor(i)
 return a[j]+(a[Math.ceil(i)]-a[j])*(i-j)
}
function renderLab(){
 const rows=batch.rows.filter(r=>!r.warmup)
 const summaries=batch.variants.map(({name},i)=>{
  const all=rows.filter(r=>r.variant===i),ok=all.filter(r=>!r.error)
  const q=(key,p=.5)=>quantile(ok.map(r=>r[key]),p)
  return {name,attempts:all.length,errors:all.length-ok.length,feasible:ok.filter(r=>r.feasible).length,
   q1_ms:q('solve_ms',.25),median_ms:q('solve_ms'),q3_ms:q('solve_ms',.75),
   median_request_ms:q('request_ms'),median_value:q('objective'),median_gap:q('gap'),median_nodes:q('nodes'),median_first_ms:q('first_ms'),
   hits:batch.goal==null?null:ok.filter(r=>r.hit_ms!=null).length,median_hit_ms:q('hit_ms')}
 })
 batch.summary=summaries
 const table=(head,lines)=>'<table><thead><tr>'+head.map(t=>'<th>'+esc(t)+'</th>').join('')+'</tr></thead><tbody>'+lines.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v??'—')+'</td>').join('')+'</tr>').join('')+'</tbody></table>'
 const fmt=v=>Number.isFinite(v)?v.toFixed(2):'—'
 $('labTable').innerHTML=table(['方案','可行 / 正式',...(batch.goal?['达标 / 正式','达标 ms']:[]),'报错','求解 ms','请求 ms','首解 ms','目标值','相对差距','节点'],summaries.map(s=>[
  s.name,s.feasible+' / '+s.attempts,...(batch.goal?[s.hits+' / '+s.attempts,fmt(s.median_hit_ms)]:[]),s.errors,fmt(s.median_ms),fmt(s.median_request_ms),fmt(s.median_first_ms),f(s.median_value),s.median_gap==null?'—':fmt(100*s.median_gap)+'%',s.median_nodes]))
 $('labRows').innerHTML=table(['轮次','方案','状态','求解 ms','请求 ms','目标值','全局界','节点',...(batch.goal?['达标 ms']:[])],batch.rows.map(r=>[
  (r.warmup?'预热 ':'')+r.round,r.name,r.error||r.status,fmt(r.solve_ms),fmt(r.request_ms),f(r.objective),f(r.bound),r.nodes,...(batch.goal?[fmt(r.hit_ms)]:[])]))
 const H=35+summaries.length*38,max=Math.max(.001,...summaries.map(s=>s.q3_ms??0))
 const X=v=>175+430*v/max
 let chart=''
 for(let i=0;i<=4;i++){
  const t=max*i/4
  chart+=line([X(t),4],[X(t),H-28])+text(X(t),H-8,fmt(t),ink,11)
 }
 summaries.forEach((s,i)=>{
  const y=21+i*38,c=dataColors[i%dataColors.length]
  chart+=text(6,y+4,s.name.slice(0,22),ink,13,'start')
  if(s.median_ms!=null)chart+=rect(X(s.q1_ms),y-6,X(s.q3_ms)-X(s.q1_ms),12,c,'',5)+dot([X(s.median_ms),y],7,'white')+dot([X(s.median_ms),y],5,c)+text(690,y+4,fmt(s.median_ms),c,12,'end')
 })
 $('labPlot').setAttribute('viewBox','0 0 700 '+H)
 $('labPlot').innerHTML=chart
 $('labOutput').hidden=!batch.rows.length
 $('labCSV').disabled=$('labJSON').disabled=!batch.rows.length
}
async function trial(body,signal){
 const start=performance.now()
 const res=await fetch('/stream',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...body,observe:false}),signal})
 if(!res.ok)throw Error('请求失败 '+res.status)
 const rows=(await res.text()).trim().split('\n')
 const r=JSON.parse(rows.at(-1)).result
 if(r?.error||!r?.events?.length)throw Error(r?.error||'未收到完整结果')
 const end=r.events.at(-1),first=r.events.find(e=>Number.isFinite(e.v))
 const goal=batch.goal
 const hit=goal?r.events.find(e=>Number.isFinite(e.v)&&(goal.sense==='max'?e.v>=goal.value:e.v<=goal.value)):null
 return {engine:r.engine,status:r.status,request_ms:performance.now()-start,solve_ms:asMS(end.t),hit_ms:asMS(hit?.t),
  feasible:end.v!=null||end.x.length>0,objective:end.v,bound:end.b,gap:gap(end),first_ms:asMS(first?.t),
  cuts:r.cuts?.length??(r.kind==='facility'?r.events.filter(e=>e.dual_cut).length:null),iterations:['stock','facility'].includes(r.kind)?r.events.filter(e=>e.iteration).length:null,nodes:r.nodes,branches:r.branches,open_nodes:r.teaching?.open_nodes,events:r.events.length}
}
$('labForm').onsubmit=async e=>{
 e.preventDefault()
 if(labController)return
 const warmups=+$('warmups').value,repeats=+$('repeats').value,plans=variants()
 const goal=$('goalValue').value===''?null:{sense:$('goalSense').value,value:$('goalValue').valueAsNumber}
 Object.assign(batch,{goal,started:new Date().toISOString(),warmups,repeats,variants:plans,rows:[],observe:false})
 const control=new AbortController()
 labController=control
 $('labSetup').disabled=$('labClose').disabled=$('labRun').disabled=true
 $('labStop').hidden=$('labProgress').hidden=false
 $('labProgress').max=(warmups+repeats)*plans.length
 $('labProgress').value=0
 renderLab()
 try{
  outer:for(let i=0;i<warmups+repeats;i++){
   const warmup=i<warmups,round=i+1-(warmup?0:warmups)
   for(let j=0;j<plans.length;j++){
    const variant=(j+round-1)%plans.length,{name,options}=plans[variant]
    const row={round,warmup,order:j+1,name,variant,goal_sense:goal?.sense,goal:goal?.value}
    $('labStatus').textContent=(warmup?'预热':'正式')+' '+round+' · '+name
    try{Object.assign(row,await trial({...batch.input,...options},control.signal))}
    catch(err){if(control.signal.aborted)break outer;row.error=err.message}
    batch.rows.push(row)
    $('labProgress').value=batch.rows.length
    renderLab()
   }
  }
 }finally{
  batch.stopped=control.signal.aborted
  batch.finished=new Date().toISOString()
  $('labStatus').textContent=(batch.stopped?'已停止':'已完成')+' · '+batch.rows.length+' 次'
  labController=null
  $('labSetup').disabled=$('labClose').disabled=$('labRun').disabled=false
  $('labStop').hidden=true
 }
}
$('labJSON').onclick=()=>download(batch,'OptiScope-experiment')
$('labCSV').onclick=()=>{
 const keys=['round','warmup','order','variant','name','engine','status','request_ms','solve_ms','feasible','objective','bound','gap','first_ms','nodes','branches','cuts','iterations','open_nodes','events','goal_sense','goal','hit_ms','error']
 csvFile('OptiScope-experiment',batch.rows.map(r=>Object.fromEntries(keys.map(k=>[k,r[k]]))))
}
function prepareSlice(r){
 if(!r.slice_model&&r.geom?.variables?.length!==3)return
 const x=r.events.find(e=>e.x.length===r.names.length)?.x||[]
 const priority=j=>Math.abs((x[j]||0)-Math.round(x[j]||0))>1e-6?2:x[j]?1:0
 const initial=seq(r.names.length).sort((a,b)=>priority(b)-priority(a))
 const ids=['sliceX','sliceY','sliceZ']
 const mode=$('sliceMode'),space=$('spaceMode'),native=!!r.geom
 mode.querySelector('[value="full"]').hidden=!native
 mode.value=native?'full':r.slice_model.slice_dim===3?'3':'2'
 space.value='slice'
 mode.onchange=space.onchange=()=>{
  selectedRow=-1
  resetLens()
  drawMain()
 }
 for(const [i,id] of ids.entries()){
  const sel=$(id)
  sel.replaceChildren(...r.names.map((name,j)=>new Option(name,String(j))))
  sel.selectedIndex=initial[i]
  sel.onchange=()=>{
   const other=ids.findIndex((key,j)=>j!==i&&$(key).value===sel.value)
   if(other>=0)$(ids[other]).selectedIndex=initial[i]
   ids.forEach((key,j)=>initial[j]=$(key).selectedIndex)
   resetLens();drawMain()
  }
 }
}
function sliceView(e){
 const d=result.slice_model||result.geom,mode=$('sliceMode').value,dim=Number(mode)
 const space=$('spaceMode'),project=space.value==='project'
 for(const n of [2,3])$('sliceMode').querySelector('[value="'+n+'"]').textContent=(n===2?'二维':'三维')+(project?'投影':'切片')
 space.parentElement.hidden=!dim
 for(const [i,key] of ['sliceX','sliceY','sliceZ'].entries())$(key).parentElement.hidden=!dim||i>=dim
 const note=$('sliceNote')
 if(mode==='full'){
  note.textContent='选择二维可切片或投影，选择三维可重新排列坐标轴。'
  return result.cuts?cutGeometry(result,e):geometry(result,e)
 }
 if(mode==='matrix'){
  note.textContent='原始约束行 × 变量列'
  return signedMatrix(result,d)
 }
 const axes=['sliceX','sliceY','sliceZ'].slice(0,dim).map(k=>+$(k).value)
 const complete=e.x.length===result.names.length&&e.x.every(Number.isFinite)
 note.textContent=dim===result.names.length?(project?'保留所有变量，按所选轴顺序显示连续可行域。':'已选全部变量，显示完整的连续松弛域。'):project?'其余 '+(result.names.length-dim)+' 个变量可在约束内自由变化。投影由 HiGHS 计算。':'其余 '+(result.names.length-dim)+' 个变量固定在当前解。'
 if(!project&&!complete){
  note.textContent='当前事件没有完整解，无法固定其余变量。可切换为投影。'
  return signedMatrix(result,d)
 }
 if(project&&(!complete||dim===3))return projectedView(result,d,e,axes,null)
 const names=axes.map(i=>result.names[i]),pair=a=>axes.map(i=>a[i]??0)
 const fixed=row=>{
  let sum=0
  for(const i in row)if(!axes.includes(+i)&&row[i])sum+=e.x[i]*row[i]
  return sum
 }
 const constraints=d.constraints.map(([row,op,rhs])=>[pair(row),op,rhs-fixed(row)])
 const path=tightPath(e.path).filter(([i])=>axes.includes(i)).map(([i,op,v])=>[axes.indexOf(i),op,v])
 const variables=pair(d.variables).map(([name,t,l,h])=>[name,'C',t==='B'?Math.max(0,l??0):l,t==='B'?Math.min(1,h??1):h])
 const geom={variables,constraints,objective:pair(d.objective),offset:(d.offset||0)+fixed(d.objective)}
 const sample={...e,path,x:pair(e.x)}
 const cuts=result.cuts?.map(c=>({...c,a:pair(c.a),rhs:c.rhs-fixed(c.a),before_x:null}))
 if(project)return projectedView(result,d,e,axes,{geom,sample,cuts})
 const [,picture,,caption]=geometry({geom,names,events:[sample],cuts},sample)
 const title=dim===3?'三维切片':'二维切片'
 const held=result.names.flatMap((s,i)=>axes.includes(i)?[]:[s+'='+f(e.x[i])])
 const label=held.slice(0,4).join('，')+(held.length>4?' 等 '+held.length+' 项':'')
 return [title,picture,names.join(' × ')+'　松弛域切片 · 橙色为当前点'+(dim===3?' · 拖动旋转':'')+(cuts?' · 红色为割':''),caption+(label?'　固定 '+label:'')]
}
