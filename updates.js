'use strict'
window.startUpdates=info=>{
 const box=$('updateNotice'), link=$('updateLink'), status=$('updateState'), auto=$('updateAuto')
 let seen=null, busy=false
 const check=async(action,extra={})=>{
  if(busy)return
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
 $('versionNumber').textContent='OptiScope v'+info.version
 $('updateNow').onclick=()=>check('manual')
 $('updateLater').onclick=()=>{box.hidden=true;check('dismiss',{version:seen})}
 auto.onchange=async()=>{await check('configure',{auto:auto.checked});if(auto.checked)check('auto')}
 check('auto')
 setInterval(()=>check('auto'),300000)
 window.addEventListener('focus',()=>check('auto'))
}
