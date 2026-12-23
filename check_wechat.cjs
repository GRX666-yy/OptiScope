// Node bridge for the page logic. Only the WeChat transport is substituted.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const delay = ms => new Promise(resolve => setTimeout(resolve, ms))
let page
global.Page = def => { page = def; page.setData = patch => Object.assign(page.data,patch) }
const cfg = require('./wechat/miniprogram/config')
const url = process.env.LAB_TEST_URL
assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/v1$/)
global.wx = {
  getDeviceInfo(){ return {platform:'devtools'} },
  request(opts) {
    assert.ok(opts.url.startsWith(cfg.origin+'/v1/'))
    fetch(opts.url.replace(cfg.origin+'/v1',url), {
      method:opts.method, headers:opts.header, body:JSON.stringify(opts.data)
    }).then(async r => opts.success({statusCode:r.status,data:await r.json()})).catch(opts.fail)
  }
}
require('./wechat/miniprogram/pages/lab/index')
let render
if (process.env.WXML_TEST) {
  global.window = global
  const wxml = fs.readFileSync('.run/lab.wxml.js','utf8')
  const gwx = new Function('global',wxml)({})
  render = gwx('pages/lab/index.wxml')
  assert.equal(typeof render,'function')
}
const event = value => ({detail:{value}})
function check(text) {
  if (!render) return
  const tree = JSON.stringify(render(JSON.parse(JSON.stringify(page.data))))
  assert.ok(tree.includes(text),text+' missing')
}
async function run(){
  page.onShow()
  check('连接服务')
  const code = process.env.LAB_TEST_KEY
  await page.connect(event({code}))
  const d = page.data
  assert.ok(d.connected,d.error)
  assert.ok(!JSON.stringify(d).includes(code))
  check('实验配置')
  page.budget(event('0'))
  await page.submit()
  assert.match(d.error,/60000/)
  page.budget(event('3000'))
  for (const id of ['ip2','queens','jobs','cvrp','pack','cut2','cut3','facility','stock']) {
    const i = d.models.findIndex(m => m.id === id)
    if (i < 0) { assert.ok(!process.env.LAB_COPT); continue }
    page.selectModel(event(i))
    if (id === 'queens') page.draft(event('{"n":6}'))
    if (id === 'pack') page.selectEngine(event(1))
    await page.submit()
    if (id === 'ip2') {
      page.onHide()
      await delay(150)
      page.onShow()
    }
    for (let n=0;d.busy && n<150;n++) await delay(100)
    assert.equal(d.job?.state,'done',JSON.stringify(d.error))
    check('已完成')
    if (id === 'ip2') assert.equal(d.result.objective,'20')
    if (id === 'queens') assert.equal(d.result.board.length,6)
    if (id === 'jobs') assert.equal(d.result.machines.length,3)
    if (id === 'cvrp') {
      assert.equal(d.result.map.routes.length,3)
      assert.equal(d.result.map.nodes.length,13)
      assert.ok(d.total>1)
      page.play()
      assert.equal(d.step,0)
      page.jump(event(d.total-1))
      assert.equal(d.playing,false)
    }
    if (id === 'pack') assert.equal(d.result.objective,'49')
    console.log(id, d.job.engine, d.result.objective, d.total+' frames')
  }
  const last = d.job.id
  page.disconnect()
  assert.equal(d.job,null)
  await page.connect(event({code}))
  await page.recent()
  assert.equal(d.job.id,last)
  await page.submit()
  await page.cancel()
  for (let n=0;d.busy && n<100;n++) await delay(100)
  assert.equal(d.job.state,'cancelled')
  page.onUnload()
  console.log('Page integration passed')
}
run().catch(e => { console.error(e); process.exitCode=1; page.onUnload() })
