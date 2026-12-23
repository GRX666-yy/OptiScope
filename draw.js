'use strict'
const $=id=>document.getElementById(id)
const esc=v=>String(v).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const f=x=>x==null?'—':Number.isInteger(x)?String(x):String(+x.toPrecision(6))
const ms=t=>t==null?'—':(t*1000).toFixed(2)
const ink='#233d5c',green='#098579',gold='#f08233',violet='#7254cf',grid='#dbe4ef'
const palette=[green,'#405cda',gold,violet,'#c84377','#537d23']
const text=(x,y,t,color=ink,size=14,anchor='middle')=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'" font-size="'+size+'" fill="'+color+'">'+esc(t)+'</text>'
const line=(a,b,c=grid,w=1,dash='')=>'<line x1="'+a[0]+'" y1="'+a[1]+'" x2="'+b[0]+'" y2="'+b[1]+'" stroke="'+c+'" stroke-width="'+w+'" stroke-dasharray="'+dash+'"/>'
const dot=([x,y],r,c,tip='')=>'<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'"><title>'+esc(tip)+'</title></circle>'
const rect=(x,y,w,h,c,tip='',r=3)=>'<rect x="'+x+'" y="'+y+'" width="'+Math.max(0,w)+'" height="'+Math.max(0,h)+'" rx="'+r+'" fill="'+c+'"><title>'+esc(tip)+'</title></rect>'
const poly=(p,fill,stroke)=>'<polygon points="'+p.map(a=>a.join(',')).join(' ')+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="1.6"/>'
const sum=(a,b)=>a.reduce((v,z,i)=>v+z*b[i],0)
const seq=n=>Array.from({length:n},(_,i)=>i)
const avg=a=>a.reduce((v,b)=>v+b,0)/a.length
const vector=(n,i)=>seq(n).map(j=>+(i===j))
const pathLabel=(p,names)=>p.map(([j,op,r])=>names[j]+(op==='<='?' ≤ ':' ≥ ')+f(r)).join('  ·  ')
let yaw=.72,pitch=.48
function tightPath(path){
 const cuts=new Map()
 for(const [i,op,b] of path||[]){
  const k=i+op,old=cuts.get(k)
  if(!old||(op==='<='?b<old[2]:b>old[2]))cuts.set(k,[i,op,b])
 }
 return [...cuts.values()]
}
function planes(d,path){
 const n=d.variables.length, list=[]
 function add(a,op,b){
  const row=seq(n).map(i=>a[i]||0)
  if(op!=='>=')list.push([row,b])
  if(op!=='<=')list.push([row.map(v=>-v),-b])
 }
 d.constraints.forEach(r=>add(...r))
 d.variables.forEach(([,t,l,h],i)=>{
  if(t==='B'){l=Math.max(0,l??0);h=Math.min(1,h??1)}
  if(l!=null)add(vector(n,i),'>=',l)
  if(h!=null)add(vector(n,i),'<=',h)
 })
 for(const [i,op,b] of tightPath(path))add(vector(n,i),op,b)
 return list
}
function vertices(cs,n){
 const pts=[]
 function visit(start,rows){
  if(rows.length<n){
   for(let j=start;j<cs.length;j++)visit(j+1,rows.concat([cs[j]]))
   return
  }
  const m=rows.map(([a,b])=>[...a,b])
  for(let i=0;i<n;i++){
   for(let j=i+1;j<n;j++)if(Math.abs(m[j][i])>Math.abs(m[i][i]))[m[i],m[j]]=[m[j],m[i]]
   const v=m[i][i]
   if(Math.abs(v)<1e-10)return
   m[i]=m[i].map(a=>a/v)
   for(let j=0;j<n;j++)if(j!==i){
    const q=m[j][i]
    for(let k=i;k<=n;k++)m[j][k]-=q*m[i][k]
   }
  }
  const p=m.map(row=>row[n])
  if(cs.every(([a,b])=>sum(a,p)<=b+1e-7)&&!pts.some(q=>p.every((z,i)=>Math.abs(z-q[i])<1e-7)))pts.push(p)
 }
 visit(0,[])
 return pts
}
function ordered(points){
 const center=[0,1].map(i=>avg(points.map(p=>p[i])))
 const angle=p=>Math.atan2(p[1]-center[1],p[0]-center[0])
 return points.sort((a,b)=>angle(a)-angle(b))
}
function geometry(r,e){
 const d=r.geom,n=r.names.length,is3=n===3,base=planes(d),cs=planes(d,e.path)
 const added=r.cuts?.slice(0,e.cut_count||0)||[]
 for(const cut of added)cs.push([cut.a,cut.rhs])
 const latest=added.at(-1)
 const planned=latest||r.cuts?.[0]
 const v=displayWindow(d,base,r.events)
 const ranges=seq(n).map(i=>{
  const a=[0,...v.map(p=>p[i]),...r.events.filter(q=>Number.isFinite(q.x[i])).map(q=>q.x[i])]
  let l=Math.floor(Math.min(...a)),h=Math.ceil(Math.max(...a))
  if(h===l){
   const [,kind,lower,upper]=d.variables[i]
   if(kind==='B'){l=0;h=1}
   else if(Number.isFinite(lower)&&Number.isFinite(upper)&&upper>lower){l=lower;h=upper}
   else h=l+5
  }
  return [l,h]
 })
 const box=ranges.flatMap(([l,h],i)=>[[vector(n,i),h],[vector(n,i).map(a=>-a),-l]])
 const pts=clippedVertices(cs,ranges)
 let s=''
 function project(p){
  const [x,y,z]=p.map((a,i)=>(a-ranges[i][0])/(ranges[i][1]-ranges[i][0]))
  if(!is3)return [60+510*x,318-287*y]
  const u=(x-.5)*Math.cos(yaw)-(y-.5)*Math.sin(yaw)
  const w=(x-.5)*Math.sin(yaw)+(y-.5)*Math.cos(yaw)
  const depth=w*Math.cos(pitch)+(z-.5)*Math.sin(pitch)
  const px=185/(1-.12*depth)
  return [320+px*u,178+px*(w*Math.sin(pitch)-(z-.5)*Math.cos(pitch)),depth]
 }
 if(!is3){
  ranges.forEach(([l,h],i)=>{
   const step=Math.max(1,Math.ceil((h-l)/10))
   for(let j=0;j<=10&&l+step*j<=h;j++){
    const a=l+step*j
    const [x,y]=project(i?[0,a]:[a,0])
    s+=i?line([60,y],[570,y])+text(45,y+5,f(a),ink,13,'end'):line([x,31],[x,318])+text(x,339,f(a))
   }
  })
  s+=text(60,19,r.names[1].slice(0,12))+text(615,314,r.names[0].slice(0,9),ink,14,'end')
  s+=line([60,31],[60,318],ink,1.5)+line([60,318],[570,318],ink,1.5)
  if(v.length>=3&&e.path?.length)s+=poly(ordered(v.map(project)),'#e8eef6b8','#b2c3d7')
  if(pts.length>=2)s+=poly(ordered(pts.map(project)),'url(#relaxFill)',green)
  for(const [a,b] of cs.slice(base.length,cs.length-added.length)){
   const ends=vertices([...box,[a,b],[a.map(x=>-x),-b]],2)
   if(ends.length===2)s+=line(...ends.map(project),green,2,'4 5')
  }
  if(e.x.length){
   const a=d.objective,b=sum(a,e.x)
   const ends=vertices([...box,[a,b],[a.map(x=>-x),-b]],2)
   if(ends.length===2)s+=line(...ends.map(project),violet,2.6,'8 4')
  }
 }else{
  const corner=ranges.map(z=>z[0])
  function point(x,y,z=0){return [x,y,z].map((v,j)=>corner[j]+v*(ranges[j][1]-corner[j]))}
  // Ground plane and grid use exactly the same projection as the solid.
  const floor=[[0,0],[1,0],[1,1],[0,1]].map(p=>project(point(...p)).slice(0,2))
  s+=poly(floor,'#edf2faf0','#bdcde0')
  for(let j=1;j<10;j++){
   const u=j/10
   s+=line(project(point(0,u)),project(point(1,u)),'#d6e0ee')+line(project(point(u,0)),project(point(u,1)),'#d6e0ee')
  }
  const faces=[],seen=new Set()
  const view=[Math.sin(yaw)*Math.cos(pitch),Math.cos(yaw)*Math.cos(pitch),Math.sin(pitch)]
  for(const [a,b] of cs.concat(box)){
   const face=pts.filter(p=>Math.abs(sum(a,p)-b)<1e-7)
   const id=face.map(p=>pts.indexOf(p)).join(',')
   if(face.length<3||seen.has(id))continue
   seen.add(id)
   const normal=a.map((v,i)=>v*(ranges[i][1]-corner[i]))
   const length=Math.hypot(...normal)
   if(!length)continue
   const unit=normal.map(x=>x/length)
   const front=sum(view,unit)>0
   const depth=avg(face.map(p=>project(p)[2]))
   const light=32+Math.round(15*(1+sum(unit,[-.35,.45,.82])))
   const fill=front?'hsla('+(185+Math.round(22*unit[0]))+',69%,'+light+'%,.59)':'#6182c326'
   faces.push({front,depth,shape:poly(ordered(face.map(p=>project(p).slice(0,2))),fill,front?'#14778e':'#94b3d3')})
  }
  faces.sort((a,b)=>a.front-b.front||a.depth-b.depth)
  s+=faces.map(q=>q.shape).join('')
  if(pts.length===2)s+=line(project(pts[0]),project(pts[1]),green,2)
  const center=project(point(.5,.5,.5))
  ranges.forEach(([l,h],i)=>{
   const end=corner.slice();end[i]=h
   const u=project(end),o=project(corner)
   const x=Math.max(38,Math.min(598,u[0]+(u[0]<320?-27:27)))
   const y=Math.max(17,Math.min(345,u[1]+(u[1]<center[1]?-6:15)))
   s+=line(o,u,ink,1.5)+rect(x-30,y-14,60,20,'#ffffffdd','',6)+text(x,y,r.names[i].slice(0,5)+' '+f(h),ink,12)
  })
  s+=text(16,340,'起点 ('+corner.join(', ')+')',ink,12,'start')
  if(e.x.length){
   const ground=project([e.x[0],e.x[1],corner[2]])
   s+=line(ground,project(e.x),gold,1.8,'4 3')+dot(ground,3,gold)
  }
 }
 if(planned){
  const {a,rhs}=planned
  const prev=latest?cs.slice(0,-1):cs
  const flipped=[a.map(v=>-v),-rhs]
  const border=vertices([...box,[a,rhs],flipped],n).map(p=>project(p).slice(0,2))
  if(!is3&&latest){
   const loss=clippedVertices([...prev,flipped],ranges)
   if(loss.length>=3)s+=poly(ordered(loss.map(project)),'#f16a692f','#e98277')
  }
  const label=(latest?'割 C'+added.length:'预览 C1')+' · '+planned.family
  s+='<g class="cutSurface" data-info="'+esc(label)+'">'
  if(border.length>=3)s+=poly(ordered(border),'#fc6c683b','#d84950')
  if(border.length===2)s+=line(...border,'#d84950',2.6,latest?'':'6 4')
  s+='</g>'
  if(latest?.before_x&&e.x.length){
   const old=project(latest.before_x)
   s+=line(old,project(e.x),'#ba485a',1.8,'4 4')+dot(old,5,'#c63b54','上轮松弛解 · '+latest.before_x.map(f).join(', '))
  }
 }
 if(pts.length===1&&e.x.length)s+=text(617,16,'当前窗口内仅一个可行点',ink,12,'end')
 if(e.tag?.includes('不可行')&&!e.x.length)s+=rect(202,151,236,48,'#fff2f5','',9)+text(320,180,'该分支的松弛域为空','#ae3855',15)
 if(selectedRow>=0&&d.constraints[selectedRow]){
  const [row,,b]=d.constraints[selectedRow],a=seq(n).map(i=>row[i]||0)
  const face=vertices([...box,[a,b],[a.map(z=>-z),-b]],n).map(p=>project(p).slice(0,2))
  if(face.length>=3)s+=poly(ordered(face),'#4860ec28','#405be1')
  else if(face.length===2)s+=line(face[0],face[1],'#405be1',3)
  else if(face.length===1)s+=dot(face[0],5,'#405be1')
  s+=text(624,pts.length===1?40:20,'约束 '+(selectedRow+1)+(!a.some(Boolean)?' · 与坐标轴变量无关':face.length?'':' · 边界在窗外'),'#3752c3',12,'end')
 }
 if(d.variables.every(a=>a[1]!=='C')&&ranges.reduce((q,[l,h])=>q*(h-l+1),1)<=1800){
  function lattice(p){
   if(p.length===n){
    if(cs.every(([a,b])=>sum(a,p)<=b+1e-7))s+=dot(project(p),is3?2.35:3.8,is3?'#132e55ac':ink,p.join(', '))
    return
   }
   const [l,h]=ranges[p.length]
   for(let j=0;j<=h-l;j++)lattice([...p,l+j])
  }
  lattice([])
 }
 for(const p of pts){
  const tip=r.names.map((name,i)=>name+' = '+f(p[i])).join('　')+'　目标值 '+f(sum(d.objective,p)+(d.offset||0))
  s+='<g data-info="'+esc(tip)+'">'+dot(project(p),6,'transparent')+dot(project(p),4,green)+dot(project(p),2,'white',tip)+'</g>'
 }
 if(e.x.length){
  const xy=project(e.x)
  const label='('+e.x.map(f).join(', ')+')'
  const w=label.length*7+16
  const x=Math.max(w/2+4,Math.min(636-w/2,xy[0]+(xy[0]>410?-1:1)*(w/2+24)))
  const y=xy[1]<70?xy[1]+36:xy[1]-31
  s+=line(xy,[x,y],gold,1.4)+rect(x-w/2,y-13,w,26,ink,'',7)+text(x,y+4,label,'white',13)
  s+='<g data-info="'+esc('当前点 '+label+' · 目标值 '+f(sum(d.objective,e.x)+(d.offset||0)))+'">'+dot(xy,14,'#ff9b4b55')+dot(xy,8,'white')+dot(xy,6,gold,label)+'</g>'
 }
 return [is3?'三维可行域':'二维可行域',s,is3?'拖动旋转　橙色为当前点　深色点为可行整数点（小规模纯整数模型）':'青色为松弛域　紫虚线为目标等值线　橙色为当前点',
  (e.path?.length?pathLabel(tightPath(e.path),r.names)+'　':'')+(e.x.length?'当前点 ('+e.x.map(f).join(', ')+')':'无当前点')+'　图形按坐标窗口裁剪']
}
function canSpecialize(r){
 return !!(r.geom||r.slice_model||r.matrix_summary||['routing','flow','facility','stock'].includes(r.kind)||r.meta?.view==='cp_domains'||viewLabel[r.meta?.view])
}
function histogram(r,e){
 if(!e.x.length)return ['变量分布',text(320,180,'当前事件没有记录变量向量'),'','']
 const values=e.x
 let low=Infinity,high=-Infinity,zero=0
 for(const v of values){low=Math.min(v,low);high=Math.max(v,high);if(v===0)zero++}
 const discrete=values.every(Number.isInteger)&&high-low<=9
 const n=high===low?1:discrete?high-low+1:8
 const counts=seq(n).map(()=>0)
 const step=discrete||n===1?1:(high-low)/n
 for(const v of values)counts[Math.min(n-1,Math.floor((v-low)/step))]++
 const peak=Math.max(...counts)
 let s=''
 const w=548/n,bw=Math.min(w*.73,144)
 for(const level of new Set([0,Math.round(peak*.25),Math.round(peak*.5),Math.round(peak*.75),peak])){
  const y=305-245*level/peak
  s+=line([65,y],[615,y])+text(56,y+5,level,ink,13,'end')
 }
 counts.forEach((c,i)=>{
  const left=65+w*i,x=left+w/2,h=245*c/peak
  const label=discrete||n===1?f(low+i*step):'['+f(low+i*step)+', '+f(low+(i+1)*step)+(i===n-1?']':')')
  s+=rect(x-bw/2,305-h,bw,h,low+i*step===0?'#8296a9':green,label+' · '+c,5)
  if(c)s+=text(x,296-h,c)
  if(discrete||n===1)s+=text(x,330,label)
  else if(i%2===0)s+=text(left,330,f(low+i*step),ink,13)
 })
 if(!discrete&&n!==1)s+=text(615,330,f(high),ink,13,'end')
 return ['变量分布',s,'横轴为变量值，纵轴为数量','当前记录 '+values.length+' / '+r.names.length+' 个值　非零 '+(values.length-zero)+'　零值 '+zero]
}
function difference(r,e,p){
 if(!p?.x.length||!e.x.length)return ['相邻事件对比',text(320,180,'请选择相邻两次均有变量值的事件'),'','当前事件缺少可对比的前一组数值。']
 const n=Math.min(e.x.length,p.x.length)
 const rows=[]
 for(let i=0;i<n;i++){
  const v=e.x[i]-p.x[i]
  if(v!==0)rows.push({i,v})
 }
 const inc=rows.filter(q=>q.v>0).length
 rows.sort((a,b)=>Math.abs(b.v)-Math.abs(a.v))
 let s=rows.length?line([330,14],[330,344],'#9eb3be',1.5):text(320,180,'已记录的变量值没有变化')
 rows.slice(0,10).forEach(({i,v},j)=>{
  const y=21+j*33,w=145*Math.abs(v)/Math.abs(rows[0].v)
  s+=text(152,y+12,(r.names[i]||String(i)).slice(0,15),ink,14,'end')+rect(330+(v<0?-w:0),y,w,16,v>0?green:violet,f(p.x[i])+' → '+f(e.x[i]))+text(600,y+12,(v>0?'+':'')+f(v),ink,14,'end')
 })
 return ['相邻事件对比',s,'按变化绝对值显示前 10 项　绿色增加，紫色减少','共同记录 '+n+' 项　增加 '+inc+'　减少 '+(rows.length-inc)+'　不变 '+(n-rows.length)]
}
function visual(r,e,p,layer){
 if(layer==='dist')return histogram(r,e)
 if(layer==='diff')return difference(r,e,p)
 if(r.matrix_summary)return signedMatrix(r)
 if(r.geom?.variables?.length===1)return intervalView(r,e)
 if(r.meta?.view==='cp_domains')return domainView(r,e)
 return draw(r,e,p)
}
let resourcePage=0
function itemGrid(n){
 const cols=Math.ceil(Math.sqrt(n*1.26))
 const rows=Math.ceil(n/cols),cell=Math.min(327/cols,263/rows)
 return {cols,cell,x:185-cols*cell/2,y:194-rows*cell/2}
}
function itemDescription(r,a,i){
 const m=r.meta||{},v=a[i],name=r.names[i]||'x'+i
 const state=v>1e-6&&v<1-1e-6?'选取 '+f(100*v)+'%':v>.5?'已选':'未选'
 const cost=m.weights?.slice(resourcePage*6,resourcePage*6+6).map((row,j)=>'R'+(resourcePage*6+j+1)+' '+f(row[i])).join('，')
 return name+' · '+state+(m.values?' · 价值 '+f(m.values[i]):'')+(cost?' · 单件消耗　'+cost:'')
}
function bag(r,e,prev){
 const a=e.x,cap=r.meta?.capacities||[],total=a.length
 const {cols,cell,x,y}=itemGrid(total)
 const count=a.reduce((s,v)=>s+(v>.5),0),paths=new Map()
 const fraction=a.some(v=>v>1e-6&&v<1-1e-6)
 const changed=prev?.x?.length===total&&!fraction&&!prev.x.some(v=>v>1e-6&&v<1-1e-6)
 let labels=''
 const pageSize=6,start=resourcePage*pageSize
 let s=''
 s+=text(22,35,fraction?'LP 松弛 · 选取比例':'已选物品',ink,14,'start')+text(347,35,(fraction?f(a.reduce((s,v)=>s+v,0)):count)+' / '+total,green,16,'end')
 s+=line([22,48],[346,48])
 s+=line([386,48],[610,48])
 a.forEach((v,i)=>{
  const selected=v>.5,partial=v>1e-6&&v<1-1e-6
  const c=partial?'#dbe4f0':changed&&(prev.x[i]>.5)!==selected?(selected?gold:violet):selected?green:'#dbe4f0'
  const cx=x+(i%cols+.5)*cell,cy=y+(Math.floor(i/cols)+.5)*cell
  if(partial)labels+=rect(cx-cell*.41,cy+cell*(.41-.82*v),cell*.82,cell*.82*v,gold,'',0)
  if(cell>=31)labels+=text(cx,cy+4,i+1,selected&&!partial?'white':ink,Math.min(16,cell*.32))
  const k=(cell*.82).toFixed(2)
  paths.set(c,(paths.get(c)||'')+'M'+(x+(i%cols+.09)*cell).toFixed(2)+' '+(y+(Math.floor(i/cols)+.09)*cell).toFixed(2)+'h'+k+'v'+k+'h-'+k+'z')
 })
 for(const [c,path] of paths)s+='<path fill="'+c+'" d="'+path+'"/>'
 s+=labels
 const compact=matchMedia('(max-width:560px)').matches
 s+='<g'+(compact?' transform="translate(-458 327) scale(1.29)"':'')+'>'+rect(368,12,260,336,'#ffffff','',10)
 s+=text(386,35,'资源占用',ink,14,'start')+text(610,35,'剩余容量','#60748d',12,'end')+line([386,48],[610,48])
 const used=e.use.slice(start,start+pageSize),step=Math.min(54,286/used.length)
 used.forEach((u,j)=>{
  const i=j+start,top=60+j*step
  const pct=(u*100).toFixed(2)+'%',rem=cap[i]==null?'—':f(+((1-u)*cap[i]).toPrecision(9))
  const amt=cap[i]==null?'':f(+(u*cap[i]).toPrecision(9))+' / '+f(cap[i])
  const diff=prev?.use?.[i]!=null?' · 较上一步 '+f((u-prev.use[i])*100)+' 个百分点':''
  const tip='资源 '+(i+1)+' · 使用 '+amt+' · 剩余 '+rem+diff
  s+='<g data-resource="'+i+'" data-info="'+esc(tip)+'"><title>'+esc(tip)+'</title>'+rect(383,top-2,229,36,'transparent')
  s+=text(386,top+12,'R'+String(i+1).padStart(2,'0'),ink,13,'start')+text(432,top+12,pct,green,13,'start')+text(610,top+12,rem,ink,13,'end')
  s+=rect(386,top+21,224,8,'#e6ecf5','',4)+rect(386,top+21,224*Math.min(1,u),8,'url(#capacityFill)',amt,4)
  if(prev?.use?.[i]!=null&&prev.use[i]!==u){
   const px=386+224*Math.max(0,Math.min(1,prev.use[i]))
   s+=line([px,top+19],[px,top+31],'#7357cd',1.6)
  }
  s+='</g>'
 })
 s+='</g>'
 const detail=changed?'　新增 '+e.added+'　移除 '+e.removed:''
 return ['物品选择与资源占用',s,'items',(fraction?'松弛点 · 橙色为部分选取':'选中 '+count+' / '+total)+detail+'　资源 '+(start+1)+'–'+(start+used.length)+' / '+e.use.length]
}
function defs(){
 return '<defs><linearGradient id="capacityFill"><stop stop-color="#0d9088"/><stop offset="1" stop-color="#2ac1ae"/></linearGradient><linearGradient id="relaxFill" x1="0" y1="1" x2="1" y2="0"><stop stop-color="#27c4b5" stop-opacity=".32"/><stop offset="1" stop-color="#1b95c8" stop-opacity=".13"/></linearGradient></defs>'
}
function flowLayout(n,arcs){
 // Rank acyclic networks by longest path. Use the circular layout for cycles
 // and networks too wide for the labels to remain readable.
 const next=seq(n).map(()=>[]),incoming=seq(n).map(()=>0),rank=seq(n).map(()=>0)
 for(const [u,v] of arcs){next[u].push(v);incoming[v]++}
 const queue=seq(n).filter(i=>!incoming[i])
 for(const u of queue){
  for(const v of next[u]){
   rank[v]=Math.max(rank[v],rank[u]+1)
   if(!--incoming[v])queue.push(v)
  }
 }
 const last=Math.max(...rank)
 if(queue.length!==n||last<1||last>8)return null
 const columns=seq(last+1).map(j=>seq(n).filter(i=>rank[i]===j))
 const size=Math.max(...columns.map(a=>a.length))
 if(size>10)return null
 const coords=Array(n)
 columns.forEach((col,j)=>col.forEach((i,k)=>{
  coords[i]=[j,k-(col.length-1)/2]
 }))
 return coords
}
function draw(r,e,prev){
 const m=r.meta||{}, a=e.x
 let s='',hint=''
 const color=i=>palette[i%palette.length]
 if(r.geom)return geometry(r,e)
 if(!a.length)return ['求解结果',text(320,180,'本次未返回可行解'),'','']
 if(r.kind==='routing'||r.kind==='flow'){
  const route=r.kind==='routing'
  const n=route?m.count:m.arcs.reduce((n,[i,j])=>Math.max(n,i+1,j+1),0)
  if(!route&&(n>500||m.arcs.length>180))return flowMatrix(m,a,n)
  if(route&&!e.routes)return valueMap(r,e)
  const cut=route?null:cutEdges(m,a)
  const coords=m.points||(!route&&flowLayout(n,m.arcs))||seq(n).map(i=>[Math.cos(i*2*Math.PI/n+Math.PI),Math.sin(i*2*Math.PI/n+Math.PI)])
  const dims=[0,1].map(j=>coords.map(p=>p[j]))
  const bounds=dims.map(a=>[Math.min(...a),Math.max(...a)])
  const [sx,sy]=bounds.map(([lo,hi],i)=>(i?282:562)/(hi-lo||Infinity))
  const scale=Math.min(sx||Infinity,sy||Infinity)
  const pos=coords.map(p=>p.map((v,i)=>(i?180:320)+(v-avg(bounds[i]))*(m.points?(Number.isFinite(scale)?scale:1):i?sy:sx)*(i&&m.points?-1:1)))
  const labels=[],radius=n>80?3.5:n>32?7:n>16?10:14
  function edge(u,v,c,label,weight=2.6,vehicle){
   const [x,y]=pos[u],[X,Y]=pos[v],theta=Math.atan2(Y-y,X-x)
   const mid=[x+.72*(X-x),y+.72*(Y-y)]
   const tip=label?u+' → '+v+' · '+label:u+' → '+v
   const group=route?'v'+vehicle:'n'+u+' n'+v
   s+='<g data-group="'+group+'" data-info="'+esc(route?'车 '+(vehicle+1)+' · '+tip:tip)+'"><title>'+esc(tip)+'</title>'+line(pos[u],pos[v],'transparent',9)+line(pos[u],pos[v],c,weight)
   if(Math.hypot(Y-y,X-x)>radius*3+10&&n<=80)s+=poly([0,2.55,-2.55].map(t=>[mid[0]+6*Math.cos(theta+t),mid[1]+6*Math.sin(theta+t)]),c,c)
   s+='</g>'
   if(label&&m.arcs.length<=20){
    const cx=(x+X)/2,cy=(y+Y)/2,w=label.length*7+12
    labels.push('<g data-group="'+group+'" data-info="'+esc(tip)+'">'+rect(cx-w/2,cy-10,w,20,'#ffffffee',tip,5)+text(cx,cy+4,label,ink,12)+'</g>')
   }
  }
  if(route){
   e.routes.forEach((p,i)=>p.slice(1).forEach((v,j)=>{if(p[j]!==v)edge(p[j],v,color(i),'',2.6,i)}))
   hint=e.routes.map((p,i)=>'车 '+(i+1)+'　'+p.join(' → ')).join('　 /　')
  }else m.arcs.forEach(([u,v,c,cost],i)=>edge(u,v,cut.has(i)?gold:a[i]?green:'#b9c8dc',a[i]+'/'+c+(cost!=null?' · '+f(a[i]*cost):''),1.4+3.8*a[i]/(c||1)))
  s+=labels.join('')
  pos.forEach((p,i)=>{
   const depot=route&&i===e.routes[0][0],source=!route&&(m.source===i||m.supplies?.[i]>0),sink=!route&&(m.sink===i||m.supplies?.[i]<0)
   const c=depot||source?'#ca5b1c':sink?violet:ink
   const tip=(depot?'仓库 ':source?'源点 ':sink?'汇点 ':'节点 ')+i+(m.points?' · ('+coords[i].join(', ')+')':'')
   const r=depot?Math.max(10,radius+2):radius
   const detail=route?e.routes.flatMap((path,j)=>path.includes(i)?['车 '+(j+1)+(depot?'':' · 第 '+path.indexOf(i)+' 站')]:[]).join('，')+(m.demands?' · 需求 '+m.demands[i]:'')+(m.windows?' · 时间窗 '+m.windows[i].join('–'):''):'流入 '+f(m.arcs.reduce((s,b,j)=>s+(b[1]===i?a[j]:0),0))+' · 流出 '+f(m.arcs.reduce((s,b,j)=>s+(b[0]===i?a[j]:0),0))
   const group=route?e.routes.flatMap((path,j)=>path.includes(i)?['v'+j]:[]).join(' '):'n'+i
   s+='<g data-group="'+group+'" data-info="'+esc(tip+'　'+detail)+'"><title>'+esc(tip)+'</title>'+dot(p,r+2,'white',tip)+dot(p,r,c,tip)
   if(n<=32||depot)s+=text(p[0],p[1]+4,i,'white',n<=16?13:10)
   s+='</g>'
  })
  if(route)return routePanel(m,e,s)
  return [networkTitle(m),s,'流量 / 容量'+(m.supplies?' · 该弧总费用':cut.size?' · 橙色弧为最小割':'')+'　线宽表示占用比例',
   m.supplies?'总费用 '+f(m.arcs.reduce((s,row,i)=>s+a[i]*row[3],0))+' · 供给与需求按节点区分':cut.size?'割容量 '+f([...cut].reduce((v,i)=>v+m.arcs[i][2],0))+' · '+cut.size+' 条割边':'箭头表示流向，节点位置为示意布局。']
 }
 if(m.view==='jobshop'&&a.length===r.names.length){
  const rows=[...new Set(m.tasks.map(q=>q[1]))],end=Math.max(...m.tasks.map(([i,,d])=>a[i]+d),1),h=290/rows.length
  rows.forEach((z,i)=>{s+=rect(70,19+i*h,554,h-3,i%2?'#edf3fa':'#ffffff','',6)})
  for(let i=0;i<=Math.min(end,10);i++){
   const t=Math.round(i*end/Math.min(end,10)),x=80+535*t/end
   s+=line([x,16],[x,322])+text(x,344,t)
  }
  rows.forEach((z,i)=>{s+=text(39,27+h*(i+.5),'M'+z)})
  m.tasks.forEach(([i,machine,d,j])=>{
   const x=80+535*a[i]/end,y=26+h*rows.indexOf(machine),w=535*d/end
   const tip='作业 '+(j+1)+' · 机器 M'+machine+' · 开始 '+f(a[i])+' · 结束 '+f(a[i]+d)+' · 耗时 '+f(d)
   s+='<g data-group="job'+j+'" data-info="'+esc(tip)+'">'
   s+=rect(x+Math.min(1,w*.08),y,Math.max(w*.84,w-2),h*.77,color(j),r.names[i]+' '+a[i]+'–'+(a[i]+d))
   if(w>34&&h>19)s+=text(x+w/2,y+h*.4+5,'J'+(j+1),'white')
   s+='</g>'
  })
  return ['机器甘特图',s,'点击工序，追踪同一作业经过的机器','完工时间 '+f(end)]
 }
 if(m.view==='queens'){
  const w=333/m.n
  for(let i=0;i<m.n;i++)for(let j=0;j<m.n;j++){
   const group='c'+i+' r'+j+' a'+(i+j)+' d'+(i-j)
   const tip='第 '+(i+1)+' 列 · 第 '+(j+1)+' 行'+(j===a[i]?' · 皇后':'')
   s+='<g data-group="'+group+'" data-info="'+esc(tip)+'">'
   s+=rect(153+i*w,12+j*w,w,w,(i+j)%2?'#badcd3':'#ebf2f4','第 '+(i+1)+' 列 · 第 '+(j+1)+' 行'+(j===a[i]?' · 皇后':''),0)
   if(j===a[i])s+=text(153+(i+.5)*w,12+(j+.76)*w,'♛',ink,w*.8)
   s+='</g>'
  }
  return ['皇后布局',s,'点击任意格，查看同行、同列和对角线','每列一枚皇后，行和对角线互不冲突。']
 }
 if(m.view==='assignment'&&a.length===r.names.length){
  const w=520/m.costs[0].length,h=285/m.costs.length
  m.costs.forEach((row,i)=>{
   if(i%Math.ceil(16/h)===0)s+=text(45,40+h*(i+.5),'P'+(i+1))
   row.forEach((v,j)=>{
    const yes=a[i*row.length+j],x=82+j*w,y=35+i*h
    if(!i&&j%Math.ceil(26/w)===0)s+=text(x+w/2,24,'T'+(j+1))
    s+='<g data-group="p'+i+' t'+j+'" data-info="'+esc('人员 '+(i+1)+' · 任务 '+(j+1)+' · 成本 '+v+(yes?' · 已分配':' · 未分配'))+'">'+rect(x,y,w-Math.min(4,w*.1),h-Math.min(4,h*.1),yes?green:'#edf2f5')+(w>=28&&h>=18?text(x+w/2,y+h/2+3,v,yes?'white':ink):'')+'</g>'
   })
  })
  return ['分配成本矩阵',s,'绿色为已选任务','点击单元格，对照同一人员和任务的成本。']
 }
 if(m.view==='binpack'&&a.length===r.names.length){
  const n=m.weights.length,used=seq(n).filter(j=>a[j]),w=580/used.length
  used.forEach((j,u)=>{
   let y=311
   const load=m.weights.reduce((v,weight,i)=>v+weight*a[n+i*n+j],0)
   const tip='箱 '+(j+1)+' · 已装 '+f(load)+' / '+m.capacity+' · 剩余 '+f(m.capacity-load)
   const width=Math.max(w*.75,w-7)
   s+='<g data-group="bin'+j+'" data-info="'+esc(tip)+'">'+rect(30+u*w,21,width,290,grid)+'</g>'
   m.weights.forEach((v,i)=>{
    if(!a[n+i*n+j])return
    const h=290*v/m.capacity
    y-=h
    s+='<g data-group="bin'+j+'" data-info="'+esc('物品 '+(i+1)+' · 重量 '+v+' · '+tip)+'">'+rect(30+u*w,y,width,Math.max(.8*h,h-1),color(i),'物品 '+(i+1))
    if(h>16&&width>22)s+=text(30+u*w+width/2,y+h/2+5,v,'white')
    s+='</g>'
   })
   if(u%Math.ceil(44/w)===0)s+=text(30+u*w+width/2,338,'箱 '+(j+1))
  })
  return ['装箱方案',s,'每箱容量 '+m.capacity,'数字表示物品重量。']
 }
 if(m.view==='knapsack'&&a.length===r.names.length){
  const usage=x=>m.weights.map((w,j)=>m.capacities[j]>0?sum(w,x)/m.capacities[j]:0)
  const before=prev?.x?.length===a.length?prev.x:null
  const added=before?a.filter((v,i)=>v>.5&&before[i]<=.5).length:0
  const removed=before?a.filter((v,i)=>v<=.5&&before[i]>.5).length:0
  return bag(r,{...e,use:usage(a),added,removed},before?{...prev,use:usage(before)}:null)
 }
 return valueMap(r,e)
}
