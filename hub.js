'use strict'
window.solverHub=function(){
 const bridge=window.chrome?.webview
 if(!bridge)return
 const labels={linear:'线性 / 整数',knapsack:'背包',assignment:'任务分配',jobshop:'调度',binpack:'装箱',queens:'N 皇后',routing:'路径',maxflow:'最大流',mincost:'最小费用流',facility:'选址',stock:'下料'}
 const ids={x:'hubX',v:'hubV',b:'hubB',status:'hubStatus'}
 let serial=0,pending=null,editing='',saved={},busy=false,scanResult=[]
 function note(message='',error=false){
  $('hubNote').hidden=!message
  $('hubNote').classList.toggle('invalid',error)
  $('hubNote').textContent=message
 }
 function send(action,extra={}){
  return new Promise((resolve,reject)=>{
   const id=++serial
   const timer=setTimeout(()=>{if(pending?.id===id){pending=null;reject(Error('桌面连接超时，请关闭并重新打开工作台'))}},90000)
   pending={id,resolve,reject,timer}
   bridge.postMessage({id,action,...extra})
  })
 }
 bridge.addEventListener('message',({data})=>{
  if(!pending||pending.id!==data.id)return
  const p=pending
  pending=null;clearTimeout(p.timer)
  if(data.error)p.reject(Error(data.error));else p.resolve(data.data)
 })
 async function action(fn){
  if(busy)return
  busy=true
  $('hub').setAttribute('aria-busy','true')
  try{await fn()}catch(e){note(e.message,true)}
  finally{busy=false;$('hub').removeAttribute('aria-busy')}
 }
 function listRow(item,badge,actions){
  const row=document.createElement('div')
  row.className='hubRow'
  const desc=document.createElement('div')
  desc.innerHTML='<b>'+esc(item.name)+'</b> <span>'+esc(badge)+'</span><small>'+esc(item.path)+'</small>'
  row.append(desc)
  for(const [text,handler] of actions){
   const button=document.createElement('button')
   button.textContent=text
   button.onclick=handler
   row.append(button)
  }
  return row
 }
 function paint(){
  const cards=[]
  for(const [key,p] of Object.entries(saved)){
   const types=p.types.map(k=>labels[k]||k).join(' / ')
   cards.push(listRow(p,(!p.present?'文件已移动':p.enabled?'已启用':'已停用')+' · '+types,[
    ['编辑',()=>edit(p,key)],
    [p.enabled?'停用':'启用',()=>change('toggle',key)],
    ['移除',()=>{if(confirm('仅移除工作台配置，保留程序文件。继续移除 '+p.name+'？'))change('remove',key)}]
   ]))
  }
  $('hubCount').textContent=cards.length+' 项'
  $('hubProfiles').replaceChildren(...(cards.length?cards:['还没有外部配置。可以从下方接入已检测到的程序，或添加自己的程序。']))
  const detected=scanResult.map(p=>{
   const existing=Object.entries(saved).find(([,s])=>s.path.toLowerCase()===p.path.toLowerCase()&&s.kind===p.kind)
   return listRow(p,existing?'已有配置':'未试算',[[existing?'查看配置':'接入',()=>existing?edit(existing[1],existing[0]):edit(p)]])
  })
  $('hubDetected').replaceChildren(...(detected.length?detected:['未发现其他命令行程序，可手动选择本机文件。']))
 }
 async function refresh(){
  const result=await send('scan')
  saved=result.saved;scanResult=result.found;paint()
  const menu=$('engine'),before=menu.value,type=currentType()
  plugins=await fetch('/solvers').then(r=>r.json())
  if(!request||type==='replay')return
  solverMenu(menu,type,getSolver(type))
  if([...menu.options].some(o=>o.value===before))menu.value=before
  menu.disabled=menu.options.length<=1
  $('compare').disabled=menu.options.length<2
  $('run').disabled=!menu.options.length
  if(menu.value!==before)$('pending').hidden=false
  modes()
 }
 function overview(){
  $('hubEdit').hidden=true;$('hubOverview').hidden=false
  $('hubScan').hidden=$('hubAdd').hidden=false
  note()
 }
 function change(op,key){
  action(async()=>{
   await send(op,{key})
   await refresh()
   note(op==='toggle'?'已更新可选求解器。':'已移除配置。')
  })
 }
 function format(reset){
  const k=$('hubKind').value,custom=['files','stdio','adapter'].includes(k)
  $('hubCustom').hidden=!custom
  $('hubPythonRow').hidden=!custom||!$('hubPath').value.trim().toLowerCase().endsWith('.py')
  if(reset)$('hubArgs').value=k==='files'?'{input}\n{output}':''
  $('hubArgs').parentElement.hidden=k==='adapter'
  $('hubArgs').parentElement.nextElementSibling.hidden=k==='adapter'
  $('hubInstructions').textContent=k.startsWith('sdk_')?
   '选择已安装对应依赖的 python.exe，独立运行，不改变工作台环境。'+(k==='sdk_ortools'?'适用于离散模型、网络流和路径。':'适用于线性与混合整数规划。'):
   k==='adapter'?'选择已有 .py 文件。支持 solve(model) 返回结果字典，或 solve(model, emit) 逐次发送事件。需要依赖时可指定它的解释器。':custom?
   (k==='files'?'默认将输入文件和输出文件依次传给程序。':'从标准输入读取模型，程序最后一行输出结果。')+
   ' 输入为模型 JSON，含 budget_ms。返回示例 {"x":[4,0],"v":20,"status":"可行"}。字段名可调整。':
   '适用于线性和混合整数模型。自动生成 LP 文件，传入限时并读取解文件。保存前建议试算，确认版本和许可证可用。'
  note()
 }
 function edit(p={},key=''){
  if(busy)return
  editing=key
  $('hubOverview').hidden=true;$('hubEdit').hidden=false
  $('hubScan').hidden=$('hubAdd').hidden=true
  $('hubName').value=p.name||''
  $('hubPath').value=p.path||''
  $('hubKind').value=p.kind||'files'
  $('hubPython').value=p.python||''
  $('hubExtra').value=(p.types||[]).filter(t=>!Object.hasOwn(labels,t)).join(', ')
  $('hubMore').open=false
  for(const el of $('hubTypes').querySelectorAll('input'))el.checked=(p.types||['linear']).includes(el.value)
  for(const [k,id] of Object.entries(ids))$(id).value=p.fields?.[k]||k
  format(true)
  if(p.args)$('hubArgs').value=p.args.join('\n')
  $('hub').scrollTop=0
 }
 function profile(){
  const selected=Array.from($('hubTypes').querySelectorAll(':checked'),e=>e.value)
  const fields=Object.fromEntries(Object.entries(ids).map(([k,id])=>[k,$(id).value.trim()||k]))
  return {kind:$('hubKind').value,path:$('hubPath').value.trim(),name:$('hubName').value.trim(),fields,
   python:$('hubPythonRow').hidden?'':$('hubPython').value.trim(),
   types:selected.concat($('hubExtra').value.split(/[,，\s]+/).filter(Boolean)),
   args:$('hubArgs').value.split('\n').map(a=>a.trim()).filter(Boolean)}
 }
 function browseFile(id){
  action(async()=>{
   const path=await send('pick')
   if(!path)return
   $(id).value=path
   if(id==='hubPath'){
    const file=path.split('\\').pop().replace(/\.(py|exe)$/i,'')
    if(!$('hubName').value)$('hubName').value=file
    const kind={copt_cmd:'copt',gurobi_cl:'gurobi',highs:'highs',cbc:'cbc'}[file.toLowerCase()]
    if(!editing&&kind&&path.toLowerCase().endsWith('.exe'))$('hubKind').value=kind
    format(false)
   }
  })
 }
 $('hubTypes').innerHTML=Object.entries(labels).map(([k,v])=>'<label><input type="checkbox" value="'+k+'">'+v+'</label>').join('')
 $('hubBuiltins').innerHTML=$('machineSolvers').innerHTML
 $('hubEnv').textContent=$('machineSpec').textContent
 $('hubOpen').hidden=false
 $('hubOpen').onclick=()=>{stop();overview();$('hub').showModal();if(!busy)action(refresh)}
 $('hubScan').onclick=()=>action(async()=>{note('正在检测本机环境…');await refresh();note('发现 '+scanResult.length+' 项候选接入。')})
 $('hubAdd').onclick=()=>edit()
 $('hubBack').onclick=overview
 $('hubKind').onchange=()=>format(true)
 $('hubPath').oninput=()=>format(false)
 $('hubEdit').addEventListener('input',()=>note())
 $('hubPick').onclick=()=>browseFile('hubPath')
 $('hubPickPy').onclick=()=>browseFile('hubPython')
 $('hubTest').onclick=()=>action(async()=>{
  note('正在试算…')
  const r=await send('test',{profile:profile()})
  note('试算通过 · '+r.status+' · 目标值 '+(r.objective??'—')+' · '+r.count+' 个变量 · '+r.ms+' ms')
  $('hub').scrollTop=0
 })
 $('hubSave').onclick=()=>action(async()=>{
  const p=profile()
  const {key}=await send('save',{key:editing,profile:p})
  await refresh();overview()
  if([...$('engine').options].some(o=>o.value===key)){
   $('engine').value=key;modes();$('pending').hidden=false
   note('已选择 '+p.name+'。关闭此窗口，点击“运行求解”使用它。')
  }else note('已保存。选择匹配的模型后，可在求解器菜单中使用。')
 })
 action(async()=>{const result=await send('scan');saved=result.saved;scanResult=result.found;paint()})
}
