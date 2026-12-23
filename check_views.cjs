const {chromium}=require('playwright')
const assert=require('node:assert/strict')
require('node:fs').mkdirSync('.run',{recursive:true})
const {spawn}=require('node:child_process')
const {once}=require('node:events')
const path=require('node:path')
;(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true})
 const p=await browser.newPage({viewport:{width:1480,height:1050}})
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.setDefaultTimeout(21500)
 const portable=process.argv.includes('--portable')
 const cwd=portable?path.resolve('release/OptiScope/app'):process.cwd()
 const python=portable?path.resolve('release/OptiScope/runtime/python.exe'):process.env.OPTISCOPE_TEST_PYTHON||path.resolve('.venv/Scripts/python.exe')
 const child=spawn(python,['-B','app.py','--desktop'],{cwd,windowsHide:true,env:{...process.env,OPTISCOPE_DESKTOP_DATA:path.resolve('.local-data')}})
 const ready=async()=>{
  await p.waitForFunction(()=>!$('run').disabled&&(!$('result').hidden||!$('error').hidden))
  assert.equal(await p.innerText('#error'),'')
  const [title,bad]=await p.evaluate(()=>[$('view').textContent,/NaN|undefined|Infinity/.test($('graph').innerHTML)])
  assert(!bad,title)
  assert(!['变量分布','变量取值','变量取值图'].includes(title),title)
  return title
 }
 const pick=async title=>{
  const key=await p.evaluate(title=>Object.keys(examples).find(n=>n.includes(title)),title)
  assert(key,title)
  await p.selectOption('#sample',key)
  return ready()
 }
 const generate=async(n,m)=>{
  await p.click('#generate')
  await p.fill('#p_n',String(n));await p.fill('#p_m',String(m))
  await p.click('#makeForm button[type=submit]')
  return ready()
 }
 const capture=name=>p.locator('#stage').screenshot({path:'.run/verify-'+name+'.png'})
 try{
  const [buf]=await once(child.stdout,'data')
  await p.goto(buf.toString().trim());await ready()
  assert.equal(await pick('二维分支'),'二维可行域')
  assert.equal(await generate(1,4),'一维可行区间')
  assert.equal(await generate(2,140),'二维可行域')
  assert(await p.isVisible('#treeWrap'))
  assert.equal(await pick('三维多面体'),'三维可行域')
  assert.equal(await generate(3,120),'三维可行域')
  await capture('3d')
  const project=async(dim)=>{
   await p.selectOption('#spaceMode','project')
   await p.waitForSelector('#graph [data-vertex]')
   assert.equal(await ready(),dim===3?'三维投影':'二维投影')
   await p.locator('#graph [data-vertex]').last().click({force:true})
   assert(await p.isVisible('#objectInfo'))
   await capture('project'+dim)
  }
  await p.selectOption('#sliceMode','2')
  await project(2)
  await p.selectOption('#sliceMode','full')
  assert.equal(await generate(6,12),'三维切片')
  await p.selectOption('#sliceZ','1')
  assert.equal(await p.evaluate(()=>new Set(['sliceX','sliceY','sliceZ'].map(k=>$(k).value)).size),3)
  await p.click('#slacks button:first-child')
  assert(await p.isVisible('#resetAngle'))
  await capture('slice')
  await project(3)
  await p.selectOption('#sliceX','5')
  await p.selectOption('#sliceY','4')
  await p.selectOption('#sliceMode','2')
  await project(2)
  assert.match(await p.innerText('#legend'),/紫色/)
  await p.selectOption('#spaceMode','slice')
  assert.equal(await p.inputValue('#sliceX'),'5')
  assert.equal(await p.inputValue('#sliceY'),'4')
  await p.selectOption('#sliceMode','2')
  assert.equal(await ready(),'二维切片')
  await p.selectOption('#sliceMode','matrix')
  assert.equal(await ready(),'约束矩阵')
  await capture('matrix')
  await p.selectOption('#sliceMode','3')
  await p.click('#edit')
  await p.fill('#json',JSON.stringify({type:'linear',sense:'max',objective:[1,1],variables:[['a','C',-5,5],['b','C',-5,5]],constraints:[[[1,1],'=',2]]}))
  await p.click('#apply')
  assert.equal(await ready(),'二维可行域')
  const trials=await p.evaluate(()=>{
   for(let n=2;n<=3;n++)for(let k=0;k<24;k++){
    const ranges=seq(n).map(()=>[-3,4])
    const box=ranges.flatMap(([a,b],j)=>[[vector(n,j),b],[vector(n,j).map(x=>-x),-a]])
    const rows=seq(10).map(i=>[seq(n).map(j=>Math.sin(14*i+7*j+(i*j+k)*.65)),1+Math.cos(i*k)])
    const old=vertices(box.concat(rows),n),now=clippedVertices(rows,ranges)
    if(old.length!==now.length||old.some(p=>!now.some(q=>q.every((x,i)=>Math.abs(x-p[i])<1e-6))))return {k,n,old,now}
   }
   return 'ok'
  })
  assert.equal(trials,'ok',JSON.stringify(trials))
  for(const name of await p.evaluate(()=>Object.keys(examples))){
   const title=await pick(name)
   console.log(name,title)
   if(name.includes('多维背包')){
    assert.equal(title,'物品选择与资源占用')
    await p.locator('[data-resource]').first().click()
    assert.match(await p.innerText('#objectInfo'),/剩余/)
    const pt=await p.evaluate(()=>{
     const {x,y,cell}=itemGrid(result.names.length)
     const pt=new DOMPoint(x+cell/2,y+cell/2).matrixTransform(graph.getScreenCTM())
     return [pt.x,pt.y]
    })
    await p.mouse.click(...pt)
    assert(await p.isVisible('.itemMark'))
    if(name.includes('多维背包')){
     assert.match(await p.innerText('#objectInfo'),/单件消耗/)
     await capture('bag')
    }
   }
   if(['分配成本矩阵','装箱方案','机器甘特图','皇后布局','车辆载重路线','最大流与最小割','最小费用流'].includes(title)){
    await p.locator('#graph [data-group] rect,#graph [data-group] circle').last().click({force:true})
    assert(await p.isVisible('#objectInfo'),title)
    assert(await p.locator('#graph .faint').count()>0,title)
    if(title==='机器甘特图')await capture('jobs')
    await p.click('#clearObject')
    assert.equal(await p.locator('#graph .faint').count(),0)
   }
   if(name.includes('生产计划')||name.includes('启动成本')){
    await p.selectOption('#layer','analysis')
    assert.equal(await ready(),name.includes('生产计划')?'资源使用与产量':'混合决策与成本')
    await capture(name.includes('生产计划')?'production':'startup')
   }
   if(['旅行商巡回图','车辆载重路线','时间窗路线','最大流与最小割','最小费用流'].includes(title))await capture(title)
  }
  await pick('二维分支')
  await p.selectOption('#mode','native')
  if(await p.isEnabled('#engine'))await p.selectOption('#engine','highs')
  else assert.equal(await p.inputValue('#engine'),'highs')
  assert.equal(await generate(5,9),'二维切片')
  assert.equal(await p.inputValue('#engine'),'highs')
  await p.click('#load')
  await p.setInputFiles('#file','import-samples/same.cp.pbtxt');await p.click('#upload')
  assert.equal(await ready(),'CP-SAT 变量域')
  assert.deepEqual(errors,[])
  console.log('Model view suite passed')
 }finally{child.kill();await browser.close()}
})().catch(e=>{console.error(e); process.exitCode=1})
