'use strict'
;(()=>{
const el=id=>document.getElementById('sx'+id)
const dlg=document.getElementById('simplexLab')
const demos={
 basic:[2,'max','3x1 + 5x2','x1 <= 4','x2 <= 6','3x1 + 2x2 <= 18'],
 phase:[2,'min','2x1 + 3x2','x1 + x2 >= 3','2x1 + x2 >= 4'],
 equal:[2,'max','2x1 + 4x2','x1 + x2 = 5','x1 + 2x2 <= 8'],
 multi:[3,'max','5x1 + 4x2 + 3x3','2x1 + 3x2 + x3 <= 5','4x1 + x2 + 2x3 <= 11','3x1 + 4x2 + 2x3 <= 8'],
 none:[2,'max','x1 + x2','x1 + x2 <= 2','x1 >= 3'],
 open:[2,'max','x1 + x2','x1 - x2 <= 1','x1 <= 4']
}
let data=null,step=0,playing=0,fractions=false,job=0,dirty=true,scale=1,shift=[0,0],drag=null
const workspace=dlg.querySelector('.sxWorkspace')
const name=s=>s.replace(/\d+/g,t=>t.replace(/\d/g,d=>'₀₁₂₃₄₅₆₇₈₉'[d]))
function num(v){
 if(v==null)return '—'
 if(Math.abs(v)<1e-10)return '0'
 if(fractions&&!Number.isInteger(v)&&Math.abs(v)<1e7){
  for(let d=2;d<=500;d++){
   const n=Math.round(v*d)
   if(Math.abs(n/d-v)<1e-9)return n+'/'+d
  }
 }
 return String(+v.toPrecision(7))
}
const list=x=>'('+x.map(num).join(', ')+')'
const dot=(a,x)=>a.reduce((s,v,i)=>s+v*x[i],0)
function format(row,names,offset=0){
 const terms=[]
 for(let i=0;i<names.length;i++){
  const v=Array.isArray(row)?row[i]:row[i]||0
  if(v)terms.push((v<0?'-':'+')+(Math.abs(v)===1?'':Math.abs(v)+'*')+names[i])
 }
 if(offset)terms.push((offset>0?'+':'')+offset)
 return terms.join('').replace(/^\+/,'')||'0'
}
function error(t=''){
 el('Error').hidden=!t
 el('Error').textContent=t
}
function pause(){clearInterval(playing);playing=0;el('Play').textContent='播放'}
function invalidate(){
 pause();discard();dirty=true;job++;el('Solve').disabled=false;el('Solve').textContent='求解并展示步骤'
 workspace.classList.add('dirty')
 workspace.inert=true;el('Save').disabled=true
 el('Step').textContent='输入已修改，请重新求解'
 error()
}
function lines(){return [...el('Rows').querySelectorAll('input')].map(x=>x.value)}
function rows(values){
 el('Rows').replaceChildren()
 values.forEach((value,i)=>{
  const line=document.createElement('div')
  line.className='sxLine'
  line.innerHTML='<span>C'+(i+1)+'</span><input type="text" maxlength="600" placeholder="2x1 + x2 <= 8" spellcheck="false" aria-label="约束 '+(i+1)+'"><button aria-label="删除约束 '+(i+1)+'" title="删除约束">×</button>'
  const input=line.querySelector('input')
  input.value=value
  input.onpaste=e=>{
   const batch=e.clipboardData.getData('text').split(/[\r\n;；]+/).map(x=>x.trim()).filter(Boolean)
   if(batch.length<2)return
   e.preventDefault()
   const a=lines()
   a.splice(i,1,...batch)
   if(a.length>40)return error('一次最多展示 40 条约束')
   rows(a);invalidate()
  }
  const b=line.querySelector('button')
  b.disabled=values.length===1
  b.onclick=()=>{const a=lines();a.splice(i,1);rows(a);invalidate()}
  el('Rows').append(line)
 })
 el('Count').value=values.length
 el('Add').disabled=values.length>=40
}
function domain(){
 const n=+el('N').value
 el('Domain').textContent=n>=2&&n<=12?'x1 至 x'+n+' 均为非负连续变量。'+(n>2?'图中显示二维切片。':''):'支持 2–12 个变量。'
}
function load([n,sense,obj,...a]){
 el('N').value=n;el('Sense').value=sense;el('Obj').value=obj
 rows(a);domain();invalidate()
}
el('N').oninput=domain
dlg.querySelector('.sxInputs').addEventListener('input',invalidate)
el('Count').onchange=()=>{
 const count=el('Count').valueAsNumber,a=lines()
 if(!Number.isInteger(count)||count<1||count>40){
  el('Count').value=a.length;return error('约束条数应为 1–40')
 }
 while(a.length<count)a.push('')
 rows(a.slice(0,count));invalidate()
}
el('Add').onclick=()=>{rows([...lines(),'']);invalidate();el('Rows').lastChild.querySelector('input').focus()}
el('Demo').onchange=()=>{
 if(!el('Demo').value)return
 const dual=el('Demo').value==='dual'
 el('Method').value=dual?'dual':'primal'
 load(demos[dual?'phase':el('Demo').value]);el('Demo').value='';solve()
}
el('Current').onclick=()=>{
 const d=request?.model
 if(d?.type!=='linear'||d.variables.length<2||d.variables.length>12||d.variables.some(([,kind,lb])=>kind!=='C'||lb==null||lb<0))
  return error('请先在主工作台打开 2–12 个非负连续变量的线性模型。整数模型请先明确改为连续松弛。')
 const keys=d.variables.map((_,i)=>'x'+(i+1))
 const a=d.constraints.map(([r,op,b])=>format(r,keys)+' '+op+' '+b)
 d.variables.forEach(([,,lo,hi],i)=>{
  if(lo>0)a.push(keys[i]+' >= '+lo)
  if(hi!=null)a.push(keys[i]+' <= '+hi)
 })
 if(!a.length||a.length>40)return error('含变量界在内需有 1–40 条约束')
 load([keys.length,d.sense,format(d.objective,keys,d.offset),...a]);solve()
}
window.simplexDraft=()=>el('Rows').childElementCount?{...form(),seconds:el('Time').value}:null
window.simplexRestore=s=>{
 if(s){el("Method").value=s.method||"primal";load([s.n,s.sense,s.objective,...s.rows]);el('Time').value=s.seconds;error('已恢复上次输入，请点击求解。')}
}
function form(){
 return {method:engine(),n:+el('N').value,sense:el('Sense').value,objective:el('Obj').value,rows:lines()}
}
let manual=false,picks=[],pending=null,streaming=false,view=null,restore=null
const engine=()=>el('Method').value
const hint=t=>el('Live').textContent=t
function discard(){
 pending=drag=restore=null
 el("Graph").classList.remove("moving")
 el('Revert').disabled=true
 hint('')
}
async function fetchLP(input,seconds){
 const response=await fetch('/simplex',{method:'POST',headers:{'Content-Type':'application/json'},
   body:JSON.stringify({_simplex:input,budget_ms:seconds*1000})})
 const r=await response.json()
 if(r.error)throw Error(r.error.replace(/^\w+ · /,''))
 return r
}
function install(r,index,reset){
 data=r;dirty=false
 workspace.classList.remove('dirty');workspace.inert=false;el('Save').disabled=false
 el('Axes').hidden=r.model.variables.length===2
 if(reset){
  for(const [axis,i] of [['AxisX',0],['AxisY',1]]){
   el(axis).replaceChildren(...r.model.variables.map(([v],j)=>new Option(name(v),j)))
   el(axis).value=i
  }
  scale=1;shift=[0,0]
 }
 el('Range').max=r.frames.length-1
 el('Engine').textContent=r.engine
 paint(Math.min(index,r.frames.length-1))
}
async function solve(selected=[],index=0,reset=true){
 pause();error()
 const input=form(),seconds=el('Time').valueAsNumber
 if(!Number.isInteger(seconds)||seconds<1||seconds>120)return error('演示限时为 1–120 秒')
 const id=++job
 if(reset)discard()
 el('Solve').disabled=true
 el('Solve').textContent='正在逐步求解…'
 try{
  const r=await fetchLP({...input,pivots:selected},seconds)
  if(id!==job)return
  picks=selected
  install(r,index,reset)
  if(reset&&innerWidth<=890)workspace.scrollIntoView({block:'nearest'})
 }catch(e){if(id===job)error(e.message)}
 finally{
  if(id===job){el('Solve').disabled=false;el('Solve').textContent='求解并展示步骤'}
 }
}
el('Solve').onclick=()=>solve()
el('Method').onchange=()=>{invalidate();solve()}
el('Manual').onclick=()=>{
 pause();manual=!manual
 el('Manual').setAttribute('aria-pressed',manual)
 paint(step)
}
el('Undo').onclick=()=>{if(picks.length&&!streaming&&!pending&&!drag&&!el('Solve').disabled)solve(picks.slice(0,-1),picks.at(-1)[0],false)}
el('Revert').onclick=()=>{
 if(!restore||el('Solve').disabled)return
 job++;pending=drag=null;pause();error()
 const old=restore
 rows(old.rows);picks=old.picks
 discard();install(old.data,old.step,false)
}
el('Save').onclick=()=>download({input:{...form(),pivots:picks},...data},'OptiScope-simplex')
function report(){
 const info=data.sensitivity
 el('SensTitle').textContent='灵敏度分析 · '+(info?'最终最优基':'无最优基')
 if(!info){el('SensBody').textContent='仅在找到有限最优解后显示允许范围。';return}
 const block=(a,label,headers,values)=>'<div class="sxReport"><table><thead><tr><th>'+headers.join('</th><th>')+'</th></tr></thead><tbody>'+
 a.map((r,i)=>{
  const [l,h]=r.limits
  return '<tr><th>'+label(i)+'</th>'+values.map(k=>'<td>'+num(r[k])+'</td>').join('')+
   '<td>'+(l==null?'−∞':num(l))+'</td><td>'+(h==null?'+∞':num(h))+'</td></tr>'
 }).join('')+'</tbody></table></div>'
 el('SensBody').innerHTML='<p>每次只改一个参数。区间内当前基仍最优，右端增加 1 单位时，目标值按影子价格变化。'+
  (info.degenerate?'当前基退化，区间可能很窄，其他最优基可给出不同价格。':'')+'</p>'+
  (info.rhs?block(info.rhs,i=>'C'+(i+1),['约束','右端','余量','影子价格','下限','上限'],['value','slack','price']):'<p>消去了冗余等式，右端可能联动，暂不报告独立价格和区间。</p>')+
  block(info.objective,i=>name('x'+(i+1)),['变量','目标系数','检验数','下限','上限'],['value','reduced'])
}
document.getElementById('simplexOpen').onclick=()=>{
 stop();dlg.showModal()
 if(!data&&!el('Rows').childElementCount){load(demos.basic);solve()}
}
dlg.addEventListener('close',pause)
el('Fraction').onclick=()=>{
 fractions=!fractions;el('Fraction').setAttribute('aria-pressed',fractions)
 el('Fraction').textContent=fractions?'小数':'分数';paint(step)
}
el('Full').onclick=()=>{
 const wide=dlg.querySelector('.sxBoard').classList.toggle('wide')
 el('Full').textContent=wide?'并排':'展开'
}
function jump(i){pause();if(data&&!dirty)paint(Math.max(0,Math.min(data.frames.length-1,i)))}
el('Prev').onclick=()=>jump(step-1)
el('Next').onclick=()=>jump(step+1)
el('End').onclick=()=>jump(data.frames.length-1)
el('Range').oninput=()=>jump(+el('Range').value)
el('Play').onclick=()=>{
 if(playing)return pause()
 if(step===data.frames.length-1)paint(0)
 el('Play').textContent='暂停'
 playing=setInterval(()=>{paint(step+1);if(step===data.frames.length-1)pause()},2300)
}
dlg.addEventListener('keydown',e=>{
 if(e.key==='Enter'&&e.target.closest('.sxInputs')&&e.target.tagName==='INPUT'){e.preventDefault();solve()}
 if(['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName))return
 if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();jump(step+(e.key==='ArrowLeft'?-1:1))}
})
function paint(i){
 step=i
 const {model:d,frames:all,status}=data,f=all[i],end=all.at(-1),last=i===all.length-1
 const stat=(label,value)=>'<div><small>'+label+'</small><b>'+value+'</b></div>'
 el('Stats').innerHTML=stat(f.phase===1?'人工变量总和 W':'当前目标值 Z',num(f.phase===1?f.aux:f.z))+
  stat(f.dual&&f.action!=='optimal'?'基解 · 原始不可行':f.phase===1&&f.aux>1e-8?'辅助问题的当前点':'当前解',list(f.x))+
  stat('最终结果 · '+data.pivots+' 次换基',status==='最优'?'Z* = '+num(end.z)+'　x* = '+list(end.x):status==='不可行'?'原问题不可行':'目标函数无界')
 el('Step').textContent=(f.dual?'对偶单纯形法':f.phase===1?'阶段 I · 寻找可行解':'阶段 II · 优化目标')+'　'+(i+1)+' / '+all.length
 el('Prev').disabled=!i;el('Next').disabled=el('End').disabled=last;el('Play').disabled=all.length<2
 el('Range').value=i
 el('Steps').replaceChildren(...all.map((a,j)=>{
   const b=document.createElement('button')
   b.textContent=(j+1)+' · '+(a.phase===1?'W ':'Z ')+num(a.phase===1?a.aux:a.z)
   b.classList.toggle('now',i===j)
   b.onclick=()=>jump(j)
   return b
 }))
 const active=el('Steps').children[i]
 el('Steps').scrollLeft=Math.max(0,active.offsetLeft-el('Steps').children[0].offsetLeft-60)
 el('Undo').disabled=!picks.length
 drawTable(f,all[i+1],d)
 report()
 graph()
}
function drawTable(f,next,d){
 const {names,basis,table,reduced,cost,action,row,col}=f
 const normal=action==='pivot'&&!f.dual
 const v=j=>name(names[j]),rowName=i=>v(basis[i])
 const cell=(x,j,i,tag='td')=>{
  const allowed=manual&&i>=0&&f.choices?.some(([a,b])=>a===i&&b===j)
  const cls=j===col?(i===row&&row!=null?'sxPivot':'sxEnter'):''
  const title=v(j)+' 进基，'+(i>=0?rowName(i):'')+' 出基'
  return '<'+tag+' class="'+cls+'">'+(allowed?'<button class="sxPick" data-pick="'+i+','+j+'" title="'+title+'" aria-label="'+title+'">'+x+'</button>':x)+'</'+tag+'>'
 }
 const cells=(a,i,tag)=>a.map((x,j)=>cell(x,j,i,tag)).join('')
 const ratio=normal?'<th>比值 θ</th>':''
 let html='<table><thead><tr><th>基变量</th><th>Cᵦ</th>'+cells(names.map(name),-1,'th')+'<th>右端 b</th>'+ratio+'</tr></thead><tbody>'
 html+='<tr><th>Cⱼ</th><th></th>'+cells(cost.map(num),-1)+'<td></td>'+(normal?'<td></td>':'')+'</tr>'
 table.forEach((r,i)=>{
  html+='<tr class="'+(i===row?'sxLeave':'')+'"><th>'+rowName(i)+'</th><td>'+num(cost[basis[i]])+'</td>'+
   cells(r.slice(0,-1).map(num),i)+'<td>'+num(r.at(-1))+'</td>'+(normal?'<td class="sxRatio">'+num(f.ratios[i])+'</td>':'')+'</tr>'
 })
 if(f.dual&&action==='pivot')html+='<tr><th>对偶比值</th><td></td>'+cells(f.ratios.map(num),-1)+'<td></td></tr>'
 el('Table').innerHTML=html+'</tbody><tfoot><tr><th title="检验数 Cⱼ − Zⱼ">Cⱼ − Zⱼ</th><th></th>'+cells(reduced.map(num),-1,'th')+
 '<th title="当前标准目标值">'+num(basis.reduce((s,j,i)=>s+cost[j]*table[i].at(-1),0))+'</th>'+(normal?'<th></th>':'')+'</tr></tfoot></table>'
 for(const button of el('Table').querySelectorAll('[data-pick]'))button.onclick=()=>{
  if(streaming||pending||drag||el('Solve').disabled)return
  const [i,j]=button.dataset.pick.split(',').map(Number)
  solve([...picks.filter(a=>a[0]<step),[step,i,j]],step+1,false)
 }
 el('Help').textContent=manual?(f.choices?.length?'点击描边数字选主元，共 '+f.choices.length+' 个合法选项。深绿色为当前路径。':'这一步没有可选主元，可回到上一步。'):''
 const scroll=el('Table'),p=scroll.querySelector('.sxPivot')
 scroll.scrollTop=p?Math.max(0,p.offsetTop-scroll.querySelector('table').offsetTop-scroll.clientHeight/2):0
 scroll.scrollLeft=p?Math.max(0,p.offsetLeft-scroll.querySelector('table').offsetLeft-scroll.clientWidth/2):0
 const why=[],algebra=[]
 if(data.note)why.push(data.note)
 if(f.manual)why.push('<b>本步由你选择</b>')
 if(f.phase===1)why.push('先最小化人工变量总和 W，表中最大化 −W。'+(f.aux>1e-8?'当前点还不满足原约束。':'已找到原问题的可行点。'))
 else if(d.sense==='min')why.push('原目标为最小化，表中按最大化 −Z 计算检验数。')
 if(f.dual&&action==='pivot'){
  why.push('<b>① '+rowName(row)+' 出基</b>　右端 '+num(table[row].at(-1))+' 为负，需要恢复原始可行性。')
  why.push('<b>② '+v(col)+' 进基</b>　只比较主行负系数。最小对偶比值为 '+num(reduced[col])+' ÷ ('+num(f.pivot)+') = '+num(f.ratios[col])+'。')
  why.push('<b>③ 主元 '+num(f.pivot)+'</b>　换基后保持检验数非正，下一基解 '+list(next.x)+'。')
 }else if(normal){
  why.push('<b>① '+v(col)+' 进基</b>　检验数 '+num(reduced[col])+' 为正，沿此方向可改进标准目标。')
  const theta=f.ratios[row]
  why.push('<b>② '+rowName(row)+' 出基</b>　只对进基列正系数计算比值。最小比值为 '+num(table[row].at(-1))+' ÷ '+num(f.pivot)+' = '+num(theta)+'。')
  why.push('<b>③ 主元 '+num(f.pivot)+'</b>　'+(theta===0?'退化换基，坐标不变。':'下一点 '+list(next.x)+'，'+(f.phase===1?'W = '+num(next.aux):'Z = '+num(next.z))+'。'))
 }else if(action==='cleanup'){
  why.push('<b>移出零值人工变量</b>　用 '+v(col)+' 替换 '+rowName(row)+'，不改变当前可行点。')
 }else if(action==='redundant'){
  why.push('<b>删除冗余等式</b>　约束 C'+f.removed+' 经消元后不再提供独立限制，移除相应行。')
 }else if(action==='phase2'){
  why.push('<b>进入阶段 II</b>　W = 0，删除人工变量列，用原目标重新计算检验数。')
 }else if(action==='unbounded'){
  why.push('<b>目标无界</b>　'+v(col)+' 的检验数为正，列中没有正系数限制步长。沿方向 '+list(f.ray)+' 可无限改进。')
 }else if(action==='infeasible'&&f.dual){
  why.push('<b>原问题不可行</b>　'+rowName(row)+' 所在行右端为负，却没有负系数可以换入。')
 }else if(action==='infeasible'){
  why.push('<b>原问题不可行</b>　W 的最小值为 '+num(f.aux)+'，人工变量无法全部降到 0。')
 }else{
  why.push('<b>达到最优</b>　所有检验数均不大于 0，继续换基不能改善目标。')
  why.push('令非基变量为 0，从右端列读出基变量。原目标值 Z = '+num(f.z)+'。')
  if(reduced.some((x,j)=>x===0&&!basis.includes(j)))why.push('存在检验数为 0 的非基变量，可进一步检查是否有其他最优解。')
 }
 el('Why').innerHTML=why.join('<br>')
 algebra.push(f.dual?'约束统一为 ≤，等式拆为两个相反的不等式。s 和 u 为对应的松弛变量。下列为初始基行。':'s 为松弛变量，u 为剩余变量，a 为人工变量。右端为负时整行乘以 −1 并翻转不等号。')
 if(d.offset)algebra.push('单纯形表只计算变量项，原目标值已计入常数 '+num(d.offset)+'。')
 const first=data.frames[0]
 first.table.forEach((r,i)=>algebra.push((f.dual?'R':'C')+(i+1)+'　'+format(r,first.names).replaceAll('*','')+' = '+num(r.at(-1))))
 if(action==='pivot'||action==='cleanup'){
  algebra.push('主行 R'+(row+1)+' ← R'+(row+1)+' ÷ ('+num(f.pivot)+')')
  table.forEach((r,k)=>{if(k!==row&&r[col])algebra.push('R'+(k+1)+' ← R'+(k+1)+' − ('+num(r[col])+') × 新主行')})
  algebra.push('检验数行 ← 检验数行 − ('+num(reduced[col])+') × 新主行')
 }
 algebra.push('检验数 Cⱼ − Zⱼ = Cⱼ − Σ Cᵦ·āᵢⱼ，检验时统一使用最大化形式。')
 el('Algebra').textContent=algebra.join('\n')
 el('Algebra').style.whiteSpace='pre-line'
}
const colors=['#38799c','#725caf','#b96c42','#208978','#5365ad','#b38331']
function graph(){
 if(!data)return
 const d=data.model,f=data.frames[step],x=+el('AxisX').value,y=+el('AxisY').value
 const two=f.x.length===2
 const slice=f.x.map((v,i)=>i===x||i===y?0:v)
 const a=d.constraints.map(([r,op,b])=>[r[x],r[y],b-dot(r,slice),op])
 const planes=[[-1,0,0],[0,-1,0]]
 for(const [u,v,r,op] of a){
  if(op!=='>=')planes.push([u,v,r])
  if(op!=='<=')planes.push([-u,-v,-r])
 }
 const meet=([u,v,r],[c,h,b])=>{
  const det=u*h-c*v
  return Math.abs(det)<1e-14?null:[(r*h-b*v)/det,(u*b-c*r)/det]
 }
 const fit=([k,l])=>planes.every(([u,v,r])=>u*k+v*l<=r+1e-7*Math.max(1,Math.abs(r)))
 const vertices=[]
 planes.forEach((p,i)=>planes.slice(i+1).forEach(q=>{
  const t=meet(p,q)
  if(t&&fit(t)&&!vertices.some(z=>Math.hypot(z[0]-t[0],z[1]-t[1])<1e-8))vertices.push(t)
 }))
 const point=g=>[g.x[x],g.x[y]]
 const points=data.frames.map(point)
 const max=k=>Math.max(0,...vertices.map(v=>v[k]),...points.map(v=>v[k]))
 const extent=k=>max(k)||Math.max(1,...a.filter(r=>r[k]).map(r=>Math.min(10000,Math.abs(r[2]/r[k]))))
 const X=drag?.X||extent(0)*1.22/scale,Y=drag?.Y||extent(1)*1.22/scale
 const L=49+shift[0],B=295+shift[1],W=359,H=266
 view={X,Y,W,H}
 const tx=v=>L+v*W/X,ty=v=>B-v*H/Y
 const xy=p=>[tx(p[0]),ty(p[1])]
 const loX=(42-L)*X/W,hiX=(415-L)*X/W,loY=(B-301)*Y/H,hiY=(B-14)*Y/H
 const bounds=[[1,0,loX],[1,0,hiX],[0,1,loY],[0,1,hiY]]
 const cut=r=>{
  const pts=[]
  for(const edge of bounds){
   const p=meet(r,edge)
   if(!p)continue
   const [u,v]=xy(p)
   if(u>=41.99&&u<=415.01&&v>=13.99&&v<=301.01&&!pts.some(([a,b])=>Math.hypot(a-u,b-v)<.01))pts.push([u,v])
  }
  return pts
 }
 let poly=[[loX,loY],[hiX,loY],[hiX,hiY],[loX,hiY]]
 for(const [u,v,b] of planes){
  const out=[],side=p=>u*p[0]+v*p[1]-b
  poly.forEach((p,i)=>{
   const q=poly[(i+1)%poly.length],s=side(p),t=side(q)
   if(s<=1e-10)out.push(p)
   if((s<=1e-10)!==(t<=1e-10))out.push(p.map((z,j)=>z+(q[j]-z)*s/(s-t)))
  })
  poly=out
 }
 const line=(p,q,color,width=1,extra='')=>'<line x1="'+p[0]+'" y1="'+p[1]+'" x2="'+q[0]+'" y2="'+q[1]+'" stroke="'+color+'" stroke-width="'+width+'" '+extra+'/>'
 const label=(u,v,t,c='#618095',anchor='middle')=>'<text x="'+u+'" y="'+v+'" fill="'+c+'" font-size="11" text-anchor="'+anchor+'">'+t+'</text>'
 const circle=(p,r,fill,extra='')=>'<circle cx="'+p[0]+'" cy="'+p[1]+'" r="'+r+'" fill="'+fill+'" '+extra+'/>'
 let svg='<defs><clipPath id="sxClip"><rect x="42" y="14" width="373" height="287"/></clipPath><marker id="sxArrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0 0L6 3L0 6Z" fill="#db741c"/></marker><marker id="sxGrad" markerWidth="5" markerHeight="5" refX="4.5" refY="2.5" orient="auto"><path d="M0 0L5 2.5L0 5Z" fill="#835bc4"/></marker></defs>'
 let s='',labels='',handles=''
 const ticks=(lo,hi,count)=>{
  const base=(hi-lo)/count,k=10**Math.floor(Math.log10(base))
  const size=[1,2,2.5,5,10].find(d=>d*k>=base)*k
  return Array.from({length:Math.ceil(count)+1},(_,j)=>(j+Math.ceil(lo/size))*size).filter(u=>u<=hi)
 }
 for(const u of ticks(loX,hiX,6)){
  const xx=tx(u)
  s+=line([xx,14],[xx,301],'#e3ecf2')
  labels+=label(xx,318,+u.toPrecision(4))
 }
 for(const v of ticks(loY,hiY,6)){
  const yy=ty(v)
  s+=line([42,yy],[415,yy],'#e3ecf2')
  labels+=label(37,yy+4,+v.toPrecision(4),'#618095','end')
 }
 if(poly.length)s+='<polygon points="'+poly.map(xy).join(' ')+'" fill="#2eb79a" fill-opacity=".20" stroke="#088574" stroke-width="2.6"/>'
 a.forEach((r,i)=>{
  const q=cut(r),color=colors[i%colors.length]
  if(q.length<2)return
  const t0=.2+(i%5)*.13
  const h=q[0].map((v,j)=>v*(1-t0)+q[1][j]*t0)
  s+='<g><title>C'+(i+1)+'</title>'+
   line(q[0],q[1],color,drag?.i===i?3:1.6)+'</g>'
  if(two)handles+='<g data-boundary="'+i+'"><title>C'+(i+1)+' · 拖动改变右端</title>'+line(q[0],q[1],'transparent',12)+circle(h,6,color,'stroke="white" stroke-width="2"')+'</g>'
  if(i<10){
   const t=t0
   const [u,v]=q[0].map((z,j)=>z*(1-t)+q[1][j]*t)
   handles+=label(u+8,v-9,'C'+(i+1),color,'start')
  }
 })
 s+=line([L,14],[L,301],'#526d80',1.35)+line([42,B],[415,B],'#526d80',1.35)
 const iso=cut([d.objective[x],d.objective[y],f.z-d.offset-dot(d.objective,slice)])
 if(two&&data.frames[step+1]?.phase===2&&f.phase===2){
  const nextIso=cut([d.objective[x],d.objective[y],data.frames[step+1].z-d.offset])
  if(nextIso.length>=2)s+=line(nextIso[0],nextIso[1],'#8055c5',1.7,'stroke-dasharray="3 5" opacity=".55"')
 }
 if(iso.length>=2)s+=line(iso[0],iso[1],'#835bc4',2.2,'stroke-dasharray="7 5"')
 const here=xy(point(f))
 if(two){
  for(let i=1;i<=step;i++){
   const aux=data.frames[i-1].aux>1e-8
   s+=line(xy(points[i-1]),xy(points[i]),aux?'#9d7998':'#1958bb',3,aux?'stroke-dasharray="4 4"':'')
   s+=circle(xy(points[i-1]),3,'#1958bb')
  }
  let next=points[step+1]&&xy(points[step+1])
  if(f.ray)next=xy([f.x[x]+f.ray[x]*2*Math.max(X,Y),f.x[y]+f.ray[y]*2*Math.max(X,Y)])
  if(next){
   const delta=next.map((v,i)=>v-here[i]),dist=Math.hypot(...delta)
   if(dist>8){
    const length=f.ray?Math.min(65,dist):dist-6
    s+=line(here,delta.map((v,i)=>here[i]+v*length/dist),'#db741c',2.8,'stroke-dasharray="6 3" marker-end="url(#sxArrow)"')
   }
  }
 }
 const gain=d.sense==='max'?1:-1
 const vector=[d.objective[x],d.objective[y]]
 const dirs=planes.flatMap(([a,b])=>[[b,-a],[-b,a]]).filter(([a,b])=>Math.hypot(a,b)>0)
 const rays=dirs.filter(([a,b])=>planes.every(([u,v])=>a*u+b*v<=1e-10))
 const improving=rays.some(r=>gain*dot(vector,r)>1e-10)
 const values=vertices.map(p=>dot(vector,p)+dot(d.objective,slice)+d.offset)
 const best=improving?null:gain*Math.max(...values.map(v=>gain*v))
 const winners=vertices.map((_,i)=>i).filter(i=>best!=null&&Math.abs(values[i]-best)<1e-7*Math.max(1,Math.abs(best)))
 const agrees=two&&((!vertices.length&&data.status==='不可行')||
   (vertices.length&&improving&&data.status==='无界')||
   (winners.length&&data.status==='最优'&&Math.abs(best-data.frames.at(-1).z)<1e-7*Math.max(1,Math.abs(best))))
 el('GeoLabel').textContent=(two?'图解验证':'切片顶点')+' · '+
   (!vertices.length?'无可行点':improving?'目标无界':(winners.length>1?'多个最优顶点，':'')+'Z* = '+num(best))+
   (agrees?'　✓ 与表一致':'')
 const vertexBox=el('GeoList')
 vertexBox.replaceChildren()
 vertices.forEach((p,i)=>{
  const button=document.createElement('button')
  button.textContent=list(p)+'　Z = '+num(values[i])
  if(winners.includes(i))button.className='winner'
  button.onclick=()=>el('Graph').querySelector('[data-v="'+i+'"]').onclick()
  vertexBox.append(button)
 })
 if(improving||!vertices.length){
  const detail=document.createElement('small')
  detail.textContent=!vertices.length?'没有同时满足所有半平面的点。':'存在能无限改进目标的可行方向，不能只比较顶点。'
  vertexBox.append(detail)
 }
 if(!improving&&winners.length>1){
  const p=xy(vertices[winners[0]]),q=xy(vertices[winners[1]])
  s+=line(p,q,'#095e51',4,'opacity=".65"')
 }
 const nx=gain*vector[0]*X/W,ny=-gain*vector[1]*Y/H,norm=Math.hypot(nx,ny)
 if(norm>0){
  const pt=[374,49]
  s+=circle(pt,28,'#fff','opacity=".88"')+line(pt,[pt[0]+nx/norm*21,pt[1]+ny/norm*21],'#835bc4',2.3,'marker-end="url(#sxGrad)"')
  s+=label(pt[0],90,'改进方向','#8158b7')
 }
 s+=handles
 vertices.forEach((p,i)=>{
  s+=circle(xy(p),4,'white','stroke="#077b6f" stroke-width="2" data-v="'+i+'" tabindex="0" role="button" aria-label="顶点 '+list(p)+'"')
 })
 s+=circle(here,11,'#1d56c3','fill-opacity=".15" pointer-events="none"')+circle(here,5.5,'#1855c4','stroke="white" stroke-width="1.6" pointer-events="none"')
 s+=label(here[0]+(here[0]>305?-12:12),here[1]+(here[1]<40?18:-11),list(point(f)),'#173e85',here[0]>305?'end':'start')
 el('Graph').innerHTML=svg+'<g clip-path="url(#sxClip)">'+s+'</g>'+labels+label(410,331,name('x'+(x+1)),'#253f62')+label(50,11,name('x'+(y+1)),'#253f62')
 el('GraphTitle').textContent=two?'图解法 · 二维可行域':'当前解的二维切片'
 const fixed=two?'拖动彩色边界或圆柄可实时重算。':'其余变量固定于当前值。'
 el('Point').textContent=fixed+(vertices.length?'点顶点查看，滚轮缩放，拖空白平移。':'当前范围没有可行点。')+
  (f.aux>1e-8?' 阶段 I 的辅助点可能在可行域外。':'')+(f.ray?' 目标可沿改进方向无限变化。':'')
 for(const node of el('Graph').querySelectorAll('[data-v]')){
  const p=vertices[+node.dataset.v]
  const inspect=()=>{
   const q=slice.slice();q[x]=p[0];q[y]=p[1]
   const hit=two?points.findIndex(v=>Math.hypot(v[0]-p[0],v[1]-p[1])<1e-7):-1
   if(hit!==-1)jump(hit)
   el('Point').textContent='顶点 '+list(q)+'　Z = '+num(dot(d.objective,q)+d.offset)+(hit>=0?' · 第 '+(hit+1)+' 步':'')
  }
  node.onclick=inspect
  node.onkeydown=e=>{if(e.key==='Enter')inspect()}
 }
}
const zoom=k=>{scale=Math.max(.3,Math.min(40,scale*k));graph()}
el('Plus').onclick=()=>zoom(1.3)
el('Minus').onclick=()=>zoom(1/1.3)
el('Reset').onclick=()=>{scale=1;shift=[0,0];graph()}
for(const [a,b] of [['AxisX','AxisY'],['AxisY','AxisX']])el(a).onchange=()=>{
 if(el(a).value===el(b).value)el(b).value=el(a).value==='0'?'1':'0'
 el('Reset').click()
}
const svg=el('Graph')
svg.addEventListener('wheel',e=>{e.preventDefault();if(!drag)zoom(e.deltaY<0?1.15:1/1.15)},{passive:false})
// Only one request at a time. Commit the input, tableau and graph together.
async function flush(){
 if(streaming||!pending)return
 streaming=true
 el('Save').disabled=true
 try{
  while(pending){
   const {id,index,rhs,input}=pending
   pending=null
   try{
    const r=await fetchLP(input,+el('Time').value)
    if(id!==job)continue
    el('Rows').querySelectorAll('input')[index].value=input.rows[index]
    picks=[];error()
    install(r,Infinity,false)
    el('Revert').disabled=false
    hint('C'+(index+1)+' 右端 '+num(rhs)+' · '+r.status+' · '+Math.round(1000*r.elapsed)+' ms')
   }catch(e){if(id===job&&!pending)error(e.message)}
  }
 }finally{
  streaming=false
  el('Save').disabled=dirty
 }
}
function coords(e){return new DOMPoint(e.clientX,e.clientY).matrixTransform(svg.getScreenCTM().inverse())}
svg.onpointerdown=e=>{
 if(drag||!e.isPrimary||e.button!==0||e.target.hasAttribute('data-v')||el('Solve').disabled)return
 pause()
 const hit=e.target.closest('[data-boundary]')
 const p=coords(e)
 if(hit){
  const i=+hit.dataset.boundary
  const [r,op,b]=data.model.constraints[i]
  const input=form()
  if(!Number.isInteger(+el('Time').value)||+el('Time').value<1||+el('Time').value>120)return error('演示限时为 1–120 秒')
  job++;pending=null
  drag={...view,p,i,r,b,op,input,last:b,id:job,old:{data,rows:input.rows,picks,step}}
  svg.classList.add('moving')
 }else drag={p,shift}
 svg.setPointerCapture(e.pointerId)
}
svg.onpointermove=e=>{
 if(!drag||!svg.hasPointerCapture(e.pointerId))return
 const p=coords(e),dx=p.x-drag.p.x,dy=p.y-drag.p.y
 if(drag.shift){shift=[drag.shift[0]+dx,drag.shift[1]+dy];graph();return}
 const {i,r,b,op,X,Y,W,H,input,id}=drag
 const value=b+r[0]*dx*X/W-r[1]*dy*Y/H
 const rhs=+value.toFixed(Math.min(10,Math.max(2,3-Math.floor(Math.log10(Math.abs(b)||1)))))
 if(drag.last===rhs||Math.abs(rhs)>1e8)return
 drag.last=rhs
 restore=drag.old
 const a=input.rows.slice()
 a[i]=format(r,['x1','x2'])+' '+op+' '+rhs
 pending={id,index:i,rhs,input:{...input,rows:a}}
 if(!streaming)requestAnimationFrame(flush)
}
svg.onpointerup=svg.onpointercancel=svg.onlostpointercapture=()=>{
 if(!drag)return
 const resized=!drag.shift
 drag=null
 svg.classList.remove('moving')
 if(resized){graph();flush()}
}
})()
