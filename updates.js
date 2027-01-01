'use strict'
window.startUpdates=info=>{
 const box=$('updateNotice'),link=$('updateLink'),status=$('updateState'),auto=$('updateAuto')
 const bridge=info.desktop&&window.chrome?.webview
 const buttons=[$('upgradeTop'),$('upgradeHere')]
 const panel=$('installPanel'),meter=$('installMeter'),note=$('installText')
 let seen=null,busy=false,installing=false
 const check=async(action,extra={})=>{
  if(busy||installing)return
  busy=true
  $('updateNow').disabled=auto.disabled=true
  if(action==='manual')status.textContent='正在查询 GitHub…'
  try{
   const res=await fetch('/updates',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action,...extra}),signal:AbortSignal.timeout(10000)})
   const data=await res.json()
   if(!res.ok||data.error||!data.current)throw Error()
   auto.checked=data.auto
   seen=data.latest
   link.hidden=!data.newer
   for(const b of buttons)b.hidden=!bridge||!data.newer||data.failed
   status.textContent=data.failed?'暂时无法检查更新，仍可离线求解。':data.newer?'可更新至 v'+seen:
     seen?'已是最新正式版。':data.auto?'尚未检查更新。':'已关闭自动检查。'
   $('releaseLabel').textContent='OptiScope v'+seen+' 已发布'
   box.hidden=!data.notify
  }catch{
   if(action==='configure')auto.checked=!auto.checked
   status.textContent='暂时无法连接更新服务。'
  }finally{
   busy=false
   $('updateNow').disabled=auto.disabled=false
  }
 }
 const fields=['engine','mode','strategy','nodeLimit','cutLimit','axis','speed','repeats','warmups','goalValue','goalSense']
 window.upgradeSnapshot=()=>({
  schema:1,to:seen,simplex:window.simplexDraft?.(),request,sample:$('sample').value,label:$('sample').selectedOptions[0].text,
  result:$('result').hidden?null:result,index,latency,
  comparison:$('comparison').hidden?null:{input:comparisonRequest,runs:comparisons,summary:$('cmpSummary').textContent},
  clock:$('cmpClock').value,batch,live:$('live').checked,budget:$('budget').value,unit:$('budgetUnit').value,
  fields:Object.fromEntries(fields.map(id=>[id,$(id).value]))
 })
 function restore(s){
  if(s.schema!==1||s.to!==info.version)throw Error()
  window.simplexRestore?.(s.simplex)
  request=s.request
  if(Object.hasOwn(examples,s.sample))$('sample').value=s.sample
  else custom(s.label)
  setup()
  for(const [id,value] of Object.entries(s.fields)){
   if(!fields.includes(id))continue
   const el=$(id)
   if(el.tagName!=='SELECT'||Array.from(el.options).some(o=>o.value===value))el.value=value
  }
  setLimit('budget',+s.budget*+s.unit,+s.unit)
  $('budget').value=s.budget
  $('live').checked=s.live
  modes()
  $('run').disabled=currentType()==='replay'
  if(s.comparison){
   restoreComparison(s.comparison)
   $('cmpSummary').textContent=s.comparison.summary
   $('cmpClock').value=s.clock
   compareDraw()
  }
  if(s.result){latency=s.latency;loadResult(s.result);show(s.index)}
  if(s.batch?.rows?.length){
   batch=s.batch
   $('savedExperiment').hidden=false
   $('savedExperiment').onclick=()=>download(s.batch,'OptiScope-experiment')
  }
 }
 function fail(text){
  installing=false
  $('installTitle').textContent='暂未更新'
  note.textContent=text
  meter.hidden=true
  $('installClose').hidden=false
 }
 for(const b of buttons)b.onclick=()=>{
  if(installing||!seen||!bridge)return
  $('machineInfo').close()
  panel.showModal()
  if((currentType()!=='replay'&&$('run').disabled)||labController||!$('cancelRun').hidden)
    return fail('求解或实验仍在运行。请等任务完成后再更新。')
  stop()
  installing=true
  $('installTitle').textContent='正在更新至 v'+seen
  $('installClose').hidden=true
  meter.hidden=false;meter.value=0
  note.textContent='正在连接 GitHub…'
  bridge.postMessage({action:'upgrade',id:'upgrade',target:seen})
 }
 $('installClose').onclick=()=>panel.close()
 panel.oncancel=e=>{if(installing)e.preventDefault()}
 if(bridge)bridge.addEventListener('message',({data})=>{
  if(data.kind==='upgrade'){
   if(data.percent<0)return fail(data.text)
   note.textContent=data.text;meter.value=data.percent
  }else if(data.kind==='restore'){
   try{restore(data.state);window.restoreStatus=true}
   catch{window.restoreStatus=false}
  }else if(data.kind==='installed'){
   $('installSuccess').hidden=false
   check('auto')
  }
 })
 $('versionNumber').textContent='OptiScope v'+info.version
 $('updateNow').onclick=()=>check('manual')
 $('updateLater').onclick=()=>{box.hidden=true;check('dismiss',{version:seen})}
 auto.onchange=async()=>{await check('configure',{auto:auto.checked});if(auto.checked)check('auto')}
 if(!info.restoring)check('auto')
 setInterval(()=>check('auto'),300000)
 window.addEventListener('focus',()=>check('auto'))
}
