const fs = require('node:fs'),
  https = require('node:https')
const { randomBytes, randomInt } = require('node:crypto')
const { pipeline } = require('node:stream/promises')
const { Transform } = require('node:stream')
const { listen, read } = require('./lan.cjs')
const { prepare, unchanged, release } = require('./files.cjs')
const escape = (x) =>
  String(x).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;')
function landing(s, error = '') {
  return (
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>CampusLink · 收取文件</title><style>' +
    'body{color-scheme:light dark;background:radial-gradient(ellipse at 12% 5%,#84cbff7a,transparent 54%),radial-gradient(ellipse at 95% 86%,#b498ff78,transparent 50%),light-dark(#eef2ff,#0c1428);font:15px/1.6 system-ui;color:light-dark(#203450,#eff5ff);display:grid;place-items:center;min-height:100svh;margin:0}main{max-width:400px;width:82vw;box-sizing:border-box;padding:34px 24px;border:1px solid #fff9;border-radius:32px;background:light-dark(#ffffffad,#16233ac9);box-shadow:0 24px 68px #314e9826;text-align:center;overflow-wrap:anywhere}b{font-size:17px}h1{font-size:22px}svg{display:block;margin:30px auto 12px}small{opacity:.75}button,input{font:inherit;box-sizing:border-box;width:100%;padding:12px;border-radius:18px}button{border:0;color:white;background:linear-gradient(135deg,#4088ff,#5558e9);cursor:pointer;margin:16px 0}input{text-align:center;background:#ffffff24;border:1px solid #8795b8;margin-top:14px}p{color:#d14c55}</style>' +
    '<main><b>CampusLink</b><svg width="86" height="78" viewBox="0 0 86 78"><rect x="5" y="9" width="74" height="57" rx="13" fill="#97b8ff" transform="rotate(-10 43 39)"/><rect x="13" y="10" width="60" height="52" rx="9" fill="#e7edff"/><rect x="3" y="24" width="80" height="50" rx="13" fill="#5177fa"/><path d="M43 37V60M33 50L43 60L53 50" stroke="white" stroke-width="4" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
    '<div>' +
    escape(s.sender) +
    ' 分享了文件</div><h1>' +
    escape(s.pin ? '需要提取码' : s.name) +
    '</h1><small>' +
    Math.ceil(s.size / 1024).toLocaleString('zh-CN') +
    ' KB · ' +
    new Date(s.expires).toLocaleString('zh-CN') +
    ' 前有效</small>' +
    '<form method="post">' +
    (s.pin
      ? '<input type="text" name="pin" placeholder="输入 6 位提取码" inputmode="numeric" required maxlength="6" pattern="[0-9]{6}" autocomplete="off">'
      : '') +
    (error ? '<p>' + escape(error) + '</p>' : '') +
    '<button>下载文件</button></form><small>校园网直连 · ' +
    (s.once ? '仅限下载一次' : '有效期内可重复下载') +
    '</small></main></html>'
  )
}
class Share {
  constructor(pair, tmp, tasks) {
    Object.assign(this, { pair, tmp, tasks })
  }
  async start({ paths, ip, minutes, once, pin, sender }) {
    if (this.active || this.preparing) throw Error('请先停止当前分享')
    if (![15, 60, 1440].includes(minutes)) throw Error('请选择有效期')
    this.preparing = true
    let file
    try {
      file = await prepare(paths, this.tmp)
      const urlPath = '/s/' + randomBytes(24).toString('base64url')
      const s = {
        name: file.name,
        size: file.size,
        sender,
        once,
        pin: pin ? String(randomInt(100000, 1000000)) : '',
        expires: Date.now() + minutes * 60000,
      }
      const server = https.createServer(
        { ...this.pair, minVersion: 'TLSv1.2', requestTimeout: 20000 },
        (req, res) => {
          this.handle(req, res, s, file, urlPath).catch(() => {
            if (res.headersSent) res.destroy()
            else {
              res.writeHead(409)
              res.end('File unavailable')
            }
          })
        },
      )
      server.maxConnections = 20
      const port = await listen(server, ip, 0)
      s.url = 'https://' + ip + ':' + port + urlPath
      this.active = s
      this.file = file
      this.server = server
      this.attempts = 0
      this.busy = false
      this.timer = setTimeout(() => this.stop(), minutes * 60000)
      this.timer.unref()
      return s
    } catch (e) {
      release(file)
      throw e
    } finally {
      this.preparing = false
    }
  }
  async handle(req, res, s, file, urlPath) {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
    )
    res.setHeader('X-Content-Type-Options', 'nosniff')
    const page = (code, body) => {
      res.writeHead(code, { 'content-type': 'text/html;charset=utf-8' })
      res.end(body)
    }
    if (req.url !== urlPath || s !== this.active || s.expires < Date.now()) return page(404, 'Link expired')
    if (req.method === 'GET') return page(200, landing(s))
    if (req.method !== 'POST') return page(405, 'Method not allowed')
    const body = new URLSearchParams((await read(req, 1024)).toString())
    if (this.attempts >= 8) return page(429, 'Too many attempts')
    if (s.pin && s.pin !== body.get('pin')) {
      this.attempts++
      return page(403, landing(s, '提取码不正确'))
    }
    await unchanged(file)
    if (this.busy || s !== this.active) return page(409, 'Download unavailable')
    this.busy = true
    const task = this.tasks.create({
      kind: 'browser',
      name: s.name,
      size: s.size,
      route: '本机 → 浏览器 · ' + req.socket.remoteAddress,
      status: 'running',
    })
    task.abort = () => res.destroy()
    try {
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': s.size,
        'Content-Disposition':
          "attachment; filename*=UTF-8''" +
          encodeURIComponent(file.name).replace(/['()*]/g, (c) => '%' + c.charCodeAt(0).toString(16)),
      })
      const meter = new Transform({
        transform(buf, _, cb) {
          task.guard().then(() => {
            task.progress(task.bytes + buf.length)
            cb(null, buf)
          }, cb)
        },
      })
      await pipeline(fs.createReadStream(file.path), meter, res)
      task.end('done')
      if (s.once && s === this.active) this.stop(false)
    } catch (e) {
      if (task.status !== 'cancelled') task.end('failed', '浏览器已中断下载')
    } finally {
      if (this.active === s) this.busy = false
    }
  }
  stop(force = true) {
    if (!this.active) return
    clearTimeout(this.timer)
    this.active = null
    this.server.close()
    if (force) this.server.closeAllConnections()
    release(this.file)
  }
}
module.exports = { Share, landing }
