// Coordinates in rpx, in a fixed 598 x 328 chart on the 750 rpx page.
const colors = ['#087c75', '#cc6c30', '#4362a5', '#925795', '#157597']
function fmt(x) {
  if (!Number.isFinite(x)) return '—'
  if (x && Math.abs(x) < 0.0001) return x.toExponential(3)
  return String(Number(x.toFixed(4)))
}
function line(a, b, color) {
  const x = b[0] - a[0], y = b[1] - a[1]
  return 'left:' + a[0] + 'rpx;top:' + a[1] + 'rpx;width:' +
    Math.sqrt(x*x+y*y) + 'rpx;transform:rotate(' + Math.atan2(y,x) + 'rad);background:' + color
}
function drawMap(points, routes) {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1])
  const xmin = Math.min(...xs), ymin = Math.min(...ys)
  const scale = Math.min(548 / (Math.max(...xs)-xmin || 1), 278 / (Math.max(...ys)-ymin || 1))
  const left = (598 - scale*(Math.max(...xs)-xmin))/2
  const top = (328 - scale*(Math.max(...ys)-ymin))/2
  const xy = points.map(([x,y]) => [left + scale*(x-xmin), 328-top-scale*(y-ymin)])
  const lines = [], nodes = xy.map(([x,y],i) => ({ id:i, style:'left:'+x+'rpx;top:'+y+'rpx' }))
  routes.forEach((route, i) => route.slice(1).forEach((to, j) => {
    lines.push(line(xy[route[j]], xy[to], colors[i%colors.length]))
  }))
  return { lines, nodes, routes:routes.map((r,i) => ({color:colors[i%colors.length], text:r.join(' → ')})) }
}
function frame(job, index) {
  const e = job.events[index] || {}
  const x = e.x || []
  const max = Math.max(1, ...x.map(Math.abs))
  const rows = x.map((v,i) => ({
    id:i, name:(job.names || [])[i] || 'x'+(i+1), value:fmt(v), width:Math.abs(v)*100/max
  }))
  const out = {
    tag:e.tag, objective:fmt(e.v), bound:fmt(e.b), lp:fmt(e.lp),
    time:fmt(e.t == null ? null : e.t*1000),
    rows:rows.filter(r => r.width > 0), total:rows.length,
    visible:rows.length <= 30 ? rows : rows.filter(r => r.width > 0)
  }
  if (job.points && e.routes) out.map = drawMap(job.points, e.routes)
  if (job.model === 'queens' && x.length) {
    out.board = x.map((_,r) => x.map((col,c) => ({ queen:Math.round(col) === r, dark:(r+c)%2 })))
  }
  if (job.tasks && x.length) {
    const end = Math.max(...job.tasks.map(([i,m,d]) => x[i]+d))
    const machines = []
    job.tasks.forEach(([i,m,d,j]) => {
      if (!machines[m]) machines[m] = []
      machines[m].push({ job:j+1, style:'left:'+100*x[i]/end+'%;width:'+100*d/end+'%;background:'+colors[j%colors.length] })
    })
    out.machines = machines
    out.end = end
  }
  return out
}
module.exports = { frame }
