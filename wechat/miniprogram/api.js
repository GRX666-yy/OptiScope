const { origin } = require('./config')

function call(token, path, method = 'GET', data) {
  return new Promise((resolve, reject) => {
    if (!/^https:\/\//.test(origin) &&
        !(origin === 'http://127.0.0.1:8787' && wx.getDeviceInfo().platform === 'devtools')) {
      return reject(new Error('真机需要部署 HTTPS 服务并配置域名'))
    }
    wx.request({
      url: origin + '/v1/' + path, method, data, timeout: 12000,
      header: { Authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300 && res.data && typeof res.data === 'object') {
          resolve(res.data)
        } else {
          const err = new Error((res.data && res.data.message) || '服务响应异常，请检查域名和网络')
          err.code = res.statusCode
          reject(err)
        }
      },
      fail() { reject(new Error('连接失败，请检查服务和微信的合法域名设置')) }
    })
  })
}
module.exports = { call, origin }
