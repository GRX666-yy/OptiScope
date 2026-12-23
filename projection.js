'use strict'
// Only one geometry request runs at a time. Rapid changes replace the queued view.
const projectionCache=new WeakMap()
let wantedProjection=null,projectionBusy=false,projectionTimer
function scheduleProjection(){
 clearTimeout(projectionTimer)
 projectionTimer=setTimeout(async()=>{
  if(!wantedProjection||projectionBusy)return
  const {r,key,body,entries}=wantedProjection
  if(entries.has(key))return
  projectionBusy=true
  let data
  try{
   const response=await fetch('/project',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
   data=await response.json()
   if(!response.ok||data.error)throw Error(data.error||'投影接口不可用')
  }catch(err){data={status:'error',reason:String(err.message).slice(0,180)}}
  projectionBusy=false
  if(entries.size>=24)entries.delete(entries.keys().next().value)
  entries.set(key,data)
  if(wantedProjection?.r===r&&wantedProjection.key===key&&result===r)drawMain()
  else if(wantedProjection)scheduleProjection()
 },160)
}
function projectedView(r,d,e,axes,section){
 const dim=axes.length,names=axes.map(i=>r.names[i]),is3=dim===3
 const title=is3?'三维投影':'二维投影',path=tightPath(e.path)
 const cuts=(r.cuts||[]).slice(0,e.cut_count||0).map(({a,rhs})=>({a,rhs}))
 const key=JSON.stringify([axes,path,cuts.length])
 if(!projectionCache.has(r))projectionCache.set(r,new Map())
 const entries=projectionCache.get(r),data=entries.get(key)
 const kind=d.variables.some(v=>v[1]!=='C')?'连续松弛投影':'可行域投影'
 const description=kind+' · '+names.join(' × ')
 if(!data){
  wantedProjection={r,key,entries,body:{model:{variables:d.variables,constraints:d.constraints},axes,path,cuts}}
  scheduleProjection()
  $('graphSave').disabled=true
  return [title,text(320,168,'正在计算投影边界…',ink,18)+text(320,201,'保留全部约束，逐个方向求解线性规划。','#627792',13),description,'投影计算单独计时，不计入原模型求解。']
 }
 if(data.status!=='ok'){
  const msg={empty:'当前节点的连续可行域为空',unbounded:'所选方向无界，无法绘制封闭投影',limit:'计算达到上限，未确定各轴范围',numeric:'数值不稳定，无法可靠绘制边界'}[data.status]||'未能计算投影'
  return [title,text(320,179,msg,ink,17),description,data.reason||'可切换坐标轴或检查约束与变量上下界。']
 }
 const {points,faces,rank,verified,measure}=data
 const ranges=axes.map((_,i)=>{
  const col=points.map(p=>p[i]),lo=Math.min(...col),hi=Math.max(...col)
  return lo===hi?[lo-.5,hi+.5]:[lo,hi]
 })
 const screen=q=>{
  const [x,y,z]=q
  if(!is3)return [88+478*x,306-256*y,0]
  const u=(x-.5)*Math.cos(yaw)-(y-.5)*Math.sin(yaw)
  const w=(x-.5)*Math.sin(yaw)+(y-.5)*Math.cos(yaw)
  return [320+177*u,182+177*(w*Math.sin(pitch)-(z-.5)*Math.cos(pitch)),w*Math.cos(pitch)+(z-.5)*Math.sin(pitch)]
 }
 const normalize=p=>p.map((v,j)=>(v-ranges[j][0])/(ranges[j][1]-ranges[j][0]))
 const pos=p=>screen(normalize(p)),coords=points.map(pos)
 const xy=p=>p.slice(0,2)
 const boundary=verified?green:'#ac681d'
 let svg=''
 if(is3){
  for(let j=0;j<=5;j++){
   svg+=line(screen([0,j/5,0]),screen([1,j/5,0]))+line(screen([j/5,0,0]),screen([j/5,1,0]))
  }
  names.forEach((name,j)=>{
   const unit=vector(3,j),[x,y]=screen(unit.map(v=>1.08*v))
   svg+=line(screen([0,0,0]),screen(unit),palette[j],1.8)
   svg+=text(x,Math.min(350,Math.max(16,y+4)),name.slice(0,12),palette[j],13,x<320?'end':'start')
  })
 }else{
  for(let j=0;j<=5;j++){
   const [x,y]=screen([j/5,j/5]),tick=i=>f(ranges[i][0]+j/5*(ranges[i][1]-ranges[i][0]))
   svg+=line([88,y],[566,y])+line([x,50],[x,306])+text(x,329,tick(0),ink,12)+text(76,y+4,tick(1),ink,12,'end')
  }
  svg+=text(195,30,names[1].slice(0,20),ink,14,'start')+text(566,350,names[0].slice(0,20),ink,14,'end')
  svg+=line([88,50],[88,306],ink,1.5)+line([88,306],[566,306],ink,1.5)
 }
 const depth=face=>avg(face.map(i=>coords[i][2]))
 for(const face of [...faces].sort((a,b)=>depth(a)-depth(b))){
  const fill=is3?(depth(face)<0?'#3580bc2e':'#11ae9963'):'url(#relaxFill)'
  svg+=poly(face.map(i=>xy(coords[i])),fill,boundary)
 }
 if(rank===1)svg+=line(coords[0],coords[1],boundary,3)
 let overlay=''
 if(!is3&&section){
  const {geom,sample,cuts}=section
  const rows=planes(geom,sample.path)
  for(const c of cuts?.slice(0,e.cut_count||0)||[])rows.push([c.a,c.rhs])
  const slice=clippedVertices(rows,ranges).map(p=>xy(pos(p)))
  if(slice.length){
   svg+='<g stroke-dasharray="5 4">'+(slice.length>2?poly(ordered(slice),'#7657d51a',violet):slice.length===2?line(slice[0],slice[1],violet,3):dot(slice[0],9,violet))+'</g>'
   overlay=' · 紫色为当前切片'
  }
 }
 const label=p=>names.map((n,j)=>n+' = '+f(p[j])).join('，')
 const current=axes.map(i=>e.x[i])
 const visible=current.every(Number.isFinite)&&normalize(current).every(v=>v>=-1e-6&&v<=1+1e-6)
 if(visible)svg+=dot(pos(current),11,'#f0823355')
 coords.forEach((p,i)=>{
  const hidden=data.hidden.map((j,k)=>r.names[j]+' = '+f(data.witnesses[i][k]))
  const tip='顶点 '+(i+1)+' · '+label(points[i])+(hidden.length?'　其余变量的一组可行值　'+hidden.join('，')+(data.hidden.length+dim<r.names.length?' …':''):'')
  svg+='<g data-vertex="'+i+'" data-info="'+esc(tip)+'">'+dot(p,7,'transparent')+dot(p,4,'white')+dot(p,2.8,boundary,tip)+'</g>'
 })
 if(visible)svg+='<g pointer-events="none">'+dot(pos(current),5,gold)+'</g>'
 const verifiedText=verified?'边界已核验':'达到计算上限 · 仅为内近似'
 svg+=rect(12,9,verified?72:161,23,verified?'#e5f5f1':'#fff1dd','',5)+text(20,25,verifiedText,boundary,12,'start')
 const metric=measure!=null?(is3?'体积 ':'面积 ')+f(measure):['单点','线段','平面'][rank]
 const limits=names.map((n,i)=>n+' ∈ ['+[Math.min(...points.map(p=>p[i])),Math.max(...points.map(p=>p[i]))].map(f).join(', ')+']').join('　')
 const scope=path.length||cuts.length?' · '+path.length+' 个分支界 / '+cuts.length+' 个割':''
 return [title,svg,description+(visible?' · 橙色为当前点':'')+overlay+(is3?' · 拖动旋转':''),
  verifiedText+' · '+points.length+' 个顶点 · '+metric+' · '+data.calls+' 次 LP · '+data.ms+' ms'+scope+'　点击顶点查看可行值'+(is3?'　'+limits:'')]
}
