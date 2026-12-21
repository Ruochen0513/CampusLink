const fs = require('node:fs'),
  f = fs.promises,
  path = require('node:path'),
  https = require('node:https')
const { randomUUID, X509Certificate, createHash } = require('node:crypto')
const { isIPv4 } = require('node:net')
const tls = require('node:tls')
const { setTimeout: wait } = require('node:timers/promises')
const { Bonjour } = require('bonjour-service')
const { prepare, unchanged, release, publish, validName } = require('./files.cjs')
const chunk = 4 * 1024 * 1024
const hash = (data) => createHash('sha256').update(data).digest('hex')
async function identity(dir) {
  const file = path.join(dir, 'device.json')
  let pair
  try {
    pair = JSON.parse(await f.readFile(file, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  if (!pair || Date.parse(new X509Certificate(pair.cert).validTo) < Date.now() + 86400000) {
    const { cert, private: key } = await require('selfsigned').generate(
      [{ name: 'commonName', value: 'CampusLink' }],
      {
        algorithm: 'sha256',
        notAfterDate: new Date(Date.now() + 365 * 86400000),
        extensions: [
          { name: 'basicConstraints', cA: false },
          { name: 'keyUsage', digitalSignature: true, keyEncipherment: true },
          { name: 'extKeyUsage', serverAuth: true, clientAuth: true },
        ],
      },
    )
    pair = { cert, key }
    await f.writeFile(file, JSON.stringify(pair), { mode: 0o600 })
  }
  return { ...pair, fp: new X509Certificate(pair.cert).fingerprint256 }
}
async function read(stream, max) {
  const parts = []
  let len = 0
  for await (const block of stream) {
    if ((len += block.length) > max) throw Error('请求过大')
    parts.push(block)
  }
  return Buffer.concat(parts)
}
function listen(server, host, port) {
  return new Promise((resolve, reject) => {
    const fail = (e) => reject(e)
    server.once('error', fail)
    server.listen(port, host, () => {
      server.off('error', fail)
      resolve(server.address().port)
    })
  })
}
function request(pair, peer, route, data, offset) {
  if (!isIPv4(peer.host) || !Number.isInteger(peer.port) || peer.port < 1 || peer.port > 65535)
    throw Error('请填写有效的 IPv4 地址与端口')
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data ? JSON.stringify(data) : '')
  // Only /hello may run before a peer has presented its device certificate.
  if (!peer.cert && route !== '/hello') throw Error('请先配对')
  return new Promise((resolve, reject) => {
    // These are self-signed device identities, not public CA chains. Only give
    // HTTP the authenticated TLS socket once its pin has been checked.
    const agent = new https.Agent({ keepAlive: false, maxCachedSessions: 0 })
    agent.createConnection = (_, ready) => {
      const socket = tls.connect({
        host: peer.host,
        port: peer.port,
        key: pair.key,
        cert: pair.cert,
        rejectUnauthorized: false,
        minVersion: 'TLSv1.2',
      })
      const fail = (e) => ready(e)
      socket.once('error', fail)
      socket.setTimeout(12000, () => socket.destroy(Error('设备连接超时')))
      socket.once('secureConnect', () => {
        const actual = socket.getPeerCertificate()?.fingerprint256
        if (!actual || (route !== '/hello' && actual !== peer.fp)) {
          socket.destroy(Object.assign(Error('设备身份已改变，请重新配对'), { fatal: true }))
          return
        }
        socket.off('error', fail)
        ready(null, socket)
      })
    }
    const req = https.request(
      {
        host: peer.host,
        port: peer.port,
        path: route,
        method: 'POST',
        agent,
        headers: {
          'content-length': buf.length,
          ...(offset == null ? {} : { 'x-offset': offset, 'x-sha256': hash(buf) }),
        },
      },
      async (res) => {
        try {
          const x = new X509Certificate(res.socket.getPeerCertificate().raw)
          const info = JSON.parse((await read(res, 8192)).toString())
          if (res.statusCode !== 200)
            throw Object.assign(Error(info.error || '对方拒绝了请求'), { fatal: true })
          resolve({ ...info, fp: x.fingerprint256, cert: x.toString() })
        } catch (e) {
          reject(e)
        }
      },
    )
    req.setTimeout(12000, () => req.destroy(Error('设备连接超时')))
    req.on('error', reject)
    req.end(buf)
  })
}
function codeFor(id, from, to) {
  return String(parseInt(hash([id, from, to].join('/')).slice(0, 10), 16) % 1000000).padStart(6, '0')
}
const type = 'campuslink'
class Lan {
  constructor(pair, config, tasks, tmp, save = () => {}) {
    Object.assign(this, { pair, config, tasks, tmp, save })
    this.peers = new Map()
    this.offers = new Map()
    this.outgoing = new Map()
    this.server = https.createServer(
      { ...pair, requestCert: true, rejectUnauthorized: false, minVersion: 'TLSv1.2', requestTimeout: 30000 },
      (req, res) => {
        const send = (status, data) => {
          res.writeHead(status, { 'content-type': 'application/json' })
          res.end(JSON.stringify(data))
        }
        this.receive(req).then(
          (r) => send(200, r),
          (e) => send(400, { error: e.code ? '接收端读写失败，请检查目录和剩余空间' : e.message }),
        )
      },
    )
    this.server.maxConnections = 48
  }
  async open(host = '0.0.0.0', port = 53318, discover = true) {
    this.port = await listen(this.server, host, port).catch((e) => {
      if (e.code === 'EADDRINUSE') return listen(this.server, host, 0)
      throw e
    })
    this.timer = setInterval(() => this.sweep(), 5000)
    this.timer.unref()
    if (discover) {
      const warn = () => (this.warning = '附近设备发现不可用，可使用手动连接')
      try {
        this.mdns = new Bonjour({}, warn)
        this.mdns.server.mdns.on('error', warn)
        const found = (s) => {
          const host = s.referer?.address
          if (!isIPv4(host) || s.txt?.id === this.pair.fp || !s.txt?.name || this.peers.size >= 100) return
          this.peers.set(s.fqdn, {
            host,
            port: s.port,
            name: String(s.txt.name).slice(0, 60),
            os: String(s.txt.os || ''),
          })
        }
        this.browser = this.mdns.find({ type }, found)
        this.browser.on('txt-update', found)
        this.browser.on('srv-update', found)
        this.browser.on('down', (s) => this.peers.delete(s.fqdn))
        this.advertise()
      } catch {
        warn()
      }
    }
  }
  advertise() {
    this.ad?.stop()
    this.ad = null
    if (this.mdns && this.config.visibility !== 'hidden') {
      this.ad = this.mdns.publish({
        name: 'CampusLink-' + hash(this.pair.fp).slice(0, 12),
        type,
        port: this.port,
        txt: { name: this.config.name, id: this.pair.fp, os: process.platform },
        disableIPv6: true,
        probe: false,
      })
      this.ad.on('error', () => (this.warning = '无法广播本机，请使用手动连接'))
    }
  }
  close() {
    clearInterval(this.timer)
    this.browser?.stop()
    this.mdns?.unpublishAll(() => this.mdns.destroy())
    this.server.close()
    this.server.closeAllConnections()
    for (const o of this.offers.values()) if (o.tmp) f.unlink(o.tmp).catch(() => {})
  }
  sweep() {
    this.browser?.expire()
    if (this.config.visibility === 'all' && Date.now() > this.config.until) {
      this.config.visibility = 'trusted'
      this.advertise()
      this.save()
    }
    for (const [id, o] of this.offers) {
      if (o.status === 'pending' && Date.now() - o.last > 120000) o.status = 'rejected'
      if (Date.now() - o.last > 3600000 && !o.busy) {
        if (o.task && !['done', 'cancelled'].includes(o.task.status)) o.task.end('cancelled')
        this.offers.delete(id)
      }
    }
    for (const [id, o] of this.outgoing) {
      if (Date.now() - o.time > 120000) this.confirm(id, false, false)
    }
  }
  inbox() {
    return [...this.offers.values()]
      .filter((o) => o.status === 'pending')
      .map(({ id, name, size, from, fp, code, host }) => ({
        id,
        name,
        size,
        from,
        code,
        host,
        trusted: !!this.config.trusted[fp],
      }))
  }
  async receive(req) {
    const fp = req.socket.getPeerCertificate()?.fingerprint256
    if (!fp || req.method !== 'POST') throw Error('需要客户端证书')
    const allowed =
      this.config.visibility !== 'hidden' &&
      (this.config.trusted[fp] || (this.config.visibility === 'all' && Date.now() < this.config.until))
    if (req.url === '/hello') {
      if (!allowed) throw Error('对方未开启可见性或仅接收可信设备')
      return { name: this.config.name, os: process.platform }
    }
    if (req.url === '/offer') {
      if (!allowed) throw Error('对方已停止接收')
      const { size, name, from } = JSON.parse((await read(req, 4096)).toString())
      validName(name)
      if (!Number.isSafeInteger(size) || size < 0 || typeof from !== 'string') throw Error('文件信息无效')
      if (this.inbox().length >= 8 || this.offers.size >= 200) throw Error('接收端繁忙')
      const id = randomUUID()
      this.offers.set(id, {
        id,
        size,
        name,
        from: from.slice(0, 60),
        host: req.socket.remoteAddress,
        fp,
        code: codeFor(id, fp, this.pair.fp),
        status: 'pending',
        offset: 0,
        last: Date.now(),
      })
      this.onInvite?.()
      return { id }
    }
    const [, verb, id] = req.url.split('/'),
      o = this.offers.get(id)
    if (!o || fp !== o.fp) throw Error('接收请求已失效')
    if (o.status !== 'pending') o.last = Date.now()
    if (verb === 'cancel') {
      if (o.task && o.task.status !== 'done') o.task.end('cancelled')
      o.status = 'rejected'
      return {}
    }
    if (verb === 'status') return { state: o.task?.status || o.status, offset: o.offset }
    if (verb === 'chunk' && o.task?.status === 'paused') {
      req.resume()
      return { offset: o.offset, state: 'paused' }
    }
    if (verb !== 'chunk' || o.busy || !o.task || o.task.status !== 'running') throw Error('接收端尚未就绪')
    o.busy = true
    try {
      const buf = await read(req, chunk)
      if (
        +req.headers['x-offset'] !== o.offset ||
        o.offset + buf.length > o.size ||
        hash(buf) !== req.headers['x-sha256']
      )
        throw Error('分块校验失败')
      if (o.task.status !== 'running') return { offset: o.offset, state: o.task.status }
      await f.appendFile(o.tmp, buf)
      o.offset += buf.length
      o.task.progress(o.offset)
      if (o.offset === o.size) {
        o.task.location = await publish(o.tmp, o.dir, o.name, this.config.conflict)
        if (!o.task.location) o.task.route += ' · 跳过同名'
        o.task.end('done')
      }
      return { offset: o.offset, state: o.task.status }
    } catch (e) {
      // Incomplete requests have not reached appendFile. Keep the last committed
      // offset so the sender can retry the same chunk on a new TLS connection.
      if (req.complete && o.task.status !== 'cancelled') o.task.end('failed', e.message)
      throw e
    } finally {
      o.busy = false
    }
  }
  async decide(id, yes, trust, dir = this.config.save) {
    const o = this.offers.get(id)
    if (o?.status !== 'pending') throw Error('请求已失效')
    if (!yes) {
      o.status = 'rejected'
      return
    }
    o.status = 'accepting'
    try {
      await f.mkdir(dir, { recursive: true })
      o.dir = dir
      o.tmp = path.join(dir, '.campus-' + randomUUID() + '.part')
      await f.writeFile(o.tmp, '', { flag: 'wx', mode: 0o600 })
    } catch (e) {
      o.status = 'pending'
      throw e
    }
    if (o.status !== 'accepting') {
      await f.unlink(o.tmp).catch(() => {})
      throw Error('对方已取消')
    }
    if (trust) {
      this.config.trusted[o.fp] = o.from
      this.save()
    }
    o.task = this.tasks.create({
      kind: 'receive',
      name: o.name,
      size: o.size,
      route: o.from + ' → 本机',
      status: 'running',
    })
    o.task.cleanup = () => f.unlink(o.tmp).catch(() => {})
  }
  async offer(target, paths) {
    const peer = { host: target.host, port: +target.port }
    const hello = await request(this.pair, peer, '/hello')
    if (typeof hello.name !== 'string') throw Error('对方不是 CampusLink 设备')
    Object.assign(peer, { name: hello.name.slice(0, 60), fp: hello.fp, cert: hello.cert })
    if (peer.fp === this.pair.fp) throw Error('不能发送给本机')
    const file = await prepare(paths, this.tmp)
    try {
      validName(file.name)
      const { id } = await request(this.pair, peer, '/offer', {
        from: this.config.name,
        name: file.name,
        size: file.size,
      })
      if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) throw Error('无效的接收请求')
      const code = codeFor(id, this.pair.fp, peer.fp)
      this.outgoing.set(id, { peer, file, code, time: Date.now() })
      return {
        id,
        code,
        peer: peer.name,
        name: file.name,
        size: file.size,
        trusted: !!this.config.trusted[peer.fp],
      }
    } catch (e) {
      release(file)
      throw e
    }
  }
  confirm(id, yes, trust) {
    const pending = this.outgoing.get(id)
    if (!pending) {
      if (!yes) return
      throw Error('请求已过期，请取消并重新发起')
    }
    this.outgoing.delete(id)
    const { peer, file } = pending
    const cancel = () => request(this.pair, peer, '/cancel/' + id).catch(() => {})
    if (!yes) {
      release(file)
      void cancel()
      return
    }
    if (trust) {
      this.config.trusted[peer.fp] = peer.name
      this.save()
    }
    const task = this.tasks.create(
      { kind: 'send', name: file.name, size: file.size, route: '本机 → ' + peer.name },
      async (t) => {
        const fd = await f.open(file.path, 'r')
        try {
          let retries = 0
          while (true) {
            await t.guard()
            try {
              const { state, offset } = await request(this.pair, peer, '/status/' + id)
              if (state === 'done') {
                t.progress(file.size)
                return
              }
              if (['rejected', 'cancelled', 'failed'].includes(state))
                throw Object.assign(Error('对方拒绝、取消或接收失败'), { fatal: true })
              if (state !== 'running') {
                if (t.status === 'running') t.status = 'waiting'
                await wait(700)
                continue
              }
              await t.guard()
              t.status = 'running'
              if (!Number.isSafeInteger(offset) || offset < 0 || offset > file.size || offset < t.bytes)
                throw Error('进度信息无效')
              await unchanged(file)
              const block = Buffer.alloc(Math.min(chunk, file.size - offset))
              const { bytesRead } = await fd.read(block, 0, block.length, offset)
              if (bytesRead !== block.length) throw Error('源文件已变化')
              const result = await request(this.pair, peer, '/chunk/' + id, block, offset)
              t.progress(result.offset)
              retries = 0
              if (result.state === 'done') return
            } catch (e) {
              if (e.fatal || ++retries > 3) throw e
              await wait(retries * 800)
            }
          }
        } finally {
          await fd.close()
        }
      },
    )
    task.abort = cancel
    task.cleanup = () => release(file)
    void this.tasks.launch(task)
    return task
  }
}
module.exports = { Lan, identity, listen, read }
