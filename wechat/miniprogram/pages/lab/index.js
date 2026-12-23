const { call, origin } = require('../../api')
const { frame } = require('../../view')
const stages = {queued:'排队中', running:'正在求解', cancelling:'正在取消', cancelled:'已取消', done:'已完成', failed:'求解失败'}
const empty = { job:null, result:null, busy:false, error:'', step:0, total:0, playing:false }
function selection(model, modelIndex=0) {
  return { model, modelIndex, engineIndex:0, engine:model.engines[0], draft:model.data ? JSON.stringify(model.data) : '', edit:false }
}
Page({
  data: Object.assign({
    origin, connected:false, waiting:false, models:[], budget:'2000', model:null, engine:null
  }, empty),
  onShow() {
    this.hiddenPage = false
    if (this.data.busy && !this.loading) this.poll()
  },
  onHide() {
    this.hiddenPage = true
    clearTimeout(this.pollTimer)
    this.pause()
  },
  onUnload() {
    this.onHide()
    this.token = ''
    this.seq = (this.seq || 0)+1
  },
  async connect(e) {
    const token = e.detail.value.code.trim()
    if (!token) return this.setData({error:'请输入访问码'})
    this.setData({waiting:true, error:''})
    const seq = this.seq = (this.seq || 0)+1
    try {
      const {models} = await call(token,'catalog')
      if (this.seq !== seq) return
      this.token = token
      this.setData(Object.assign(selection(models[0]), {models, connected:true}))
    } catch (err) {
      if (this.seq === seq) this.setData({error:err.message})
    } finally {
      if (this.seq === seq) this.setData({waiting:false})
    }
  },
  disconnect() {
    clearTimeout(this.pollTimer)
    this.pause()
    this.seq++
    this.token = ''
    this.loading = false
    this.setData(Object.assign({},empty,{connected:false, models:[], model:null, engine:null, draft:'', waiting:false}))
  },
  selectModel(e) {
    this.pause()
    this.setData(Object.assign({},empty,selection(this.data.models[+e.detail.value], +e.detail.value)))
  },
  selectEngine(e) {
    this.pause()
    this.setData(Object.assign({},empty,{engineIndex:+e.detail.value, engine:this.data.model.engines[+e.detail.value]}))
  },
  budget(e) { this.setData({budget:e.detail.value}) },
  toggle() { this.setData({edit:!this.data.edit}) },
  draft(e) { this.setData({draft:e.detail.value}) },
  reset() { this.setData({draft:JSON.stringify(this.data.model.data)}) },
  async submit() {
    if (this.data.busy || this.data.waiting) return
    const {model,engine,draft,budget} = this.data
    const body = {id:model.id, engine:engine.id, budget_ms:Number(budget)}
    if (!/^\d+$/.test(budget) || +budget < 1 || +budget > 60000) {
      return this.setData({error:'限时请输入 1 到 60000 之间的整数毫秒'})
    }
    if (model.data) {
      try { body.data = JSON.parse(draft) }
      catch (_) { return this.setData({error:'请检查数据中的英文引号、逗号和方括号'}) }
    }
    this.pause()
    this.setData(Object.assign({},empty,{waiting:true}))
    await this.fetchJob('jobs','POST',body)
  },
  recent() {
    this.pause()
    this.setData({waiting:true})
    return this.fetchJob('jobs','GET')
  },
  cancel() {
    clearTimeout(this.pollTimer)
    return this.fetchJob('jobs/'+this.data.job.id,'DELETE')
  },
  poll() { return this.fetchJob('jobs/'+this.data.job.id,'GET') },
  async fetchJob(path, method, body) {
    clearTimeout(this.pollTimer)
    const seq = ++this.seq
    this.loading = true
    try {
      const job = await call(this.token,path,method,body)
      if (seq !== this.seq) return
      const busy = ['queued','running','cancelling'].includes(job.state)
      const step = Math.max(0, job.events.length - 1)
      const model = this.data.models.find(m => m.id === job.model)
      this.setData({
        busy, job, stage:stages[job.state], title:model.title, step,
        total:job.events.length, result:job.events.length ? frame(job,step) : null,
        error:job.message || '', waiting:false
      })
      if (busy && !this.hiddenPage) this.pollTimer = setTimeout(() => this.poll(), 750)
    } catch(err) {
      if (seq !== this.seq) return
      if (err.code === 401) this.disconnect()
      this.setData({waiting:false, busy:false, error:err.message + (err.code ? '' : '。可点「最近任务」重新查询')})
    } finally {
      if (seq === this.seq) this.loading = false
    }
  },
  jump(e) {
    this.pause()
    this.showStep(+e.detail.value)
  },
  showStep(step) { this.setData({step, result:frame(this.data.job,step)}) },
  pause() {
    clearInterval(this.animation)
    if (this.data.playing) this.setData({playing:false})
  },
  play() {
    if (this.data.playing) return this.pause()
    if (this.data.step === this.data.total-1) this.showStep(0)
    this.setData({playing:true})
    this.animation = setInterval(() => {
      this.showStep(this.data.step+1)
      if (this.data.step >= this.data.total-1) this.pause()
    }, 850)
  }
})
