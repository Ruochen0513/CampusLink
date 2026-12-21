const { Client } = require('ssh2')
const { createHash, randomUUID } = require('node:crypto')
const fs = require('node:fs'),
  f = fs.promises,
  path = require('node:path'),
  posix = path.posix
const { promisify } = require('node:util')
const { pipeline } = require('node:stream/promises')
const { Transform } = require('node:stream')
const { validName, renamed, publish, describe } = require('./files.cjs')
const call = (s, fn, ...args) => promisify(s[fn].bind(s))(...args)
const order = (a, b) =>
  Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, 'zh-CN', { numeric: true })
const fingerprint = (key) => 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, '')
async function local(dir) {
  const entries = await f.readdir(dir, { withFileTypes: true })
  const rows = []
  for (const e of entries) {
    if (!e.isFile() && !e.isDirectory()) continue
    try {
      rows.push(await describe(path.join(dir, e.name)))
    } catch {}
  }
  return { dir, parent: path.dirname(dir), rows: rows.sort(order) }
}
async function remote(s, dir) {
  dir = await call(s, 'realpath', dir)
  const rows = (await call(s, 'readdir', dir))
    .filter(
      (e) =>
        !/[\/\0]/.test(e.filename) &&
        !['.', '..'].includes(e.filename) &&
        (e.attrs.isDirectory() || e.attrs.isFile()),
    )
    .map((e) => ({
      name: e.filename,
      dir: e.attrs.isDirectory(),
      size: e.attrs.size,
      path: posix.join(dir, e.filename),
    }))
  return { dir, parent: posix.dirname(dir), rows: rows.sort(order) }
}
async function pickRemote(s, dir, name, conflict) {
  for (let k = 0; k < 1000; k++) {
    const p = posix.join(dir, renamed(name, k))
    try {
      await call(s, 'lstat', p)
    } catch (e) {
      if (e.code === 2) return p
      throw e
    }
    if (conflict === 'skip') return null
  }
  throw Error('同名文件过多')
}
async function pickDir(dir, name, conflict) {
  for (let k = 0; k < 1000; k++) {
    const p = path.join(dir, renamed(name, k))
    try {
      await f.mkdir(p)
      return p
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
      if (conflict === 'skip') return null
    }
  }
  throw Error('同名目录过多')
}
class Sftp {
  constructor(tasks, config, verify) {
    Object.assign(this, { tasks, config, verify })
    this.connections = new Map()
  }
  async connect(h, secret) {
    const c = new Client()
    let error
    const auth =
      h.auth === 'password'
        ? { password: secret }
        : h.auth === 'key'
          ? { privateKey: await f.readFile(h.key), passphrase: secret || undefined }
          : { agent: process.env.SSH_AUTH_SOCK || 'pageant' }
    const conn = { c, h }
    await new Promise((resolve, reject) => {
      c.on('error', (e) => reject(error || e))
      c.on('close', () => {
        if (this.connections.get(h.id) === conn) this.connections.delete(h.id)
        reject(error || Error('SSH 连接已关闭'))
      })
      c.once('ready', () =>
        c.sftp((e, s) => {
          if (e) {
            c.end()
            return reject(e)
          }
          conn.s = s
          resolve()
        }),
      )
      c.connect({
        host: h.host,
        port: h.port,
        username: h.user,
        readyTimeout: 35000,
        keepaliveInterval: 15000,
        ...auth,
        hostVerifier: (key, cb) => {
          this.verify(h, fingerprint(key)).then(
            (ok) => {
              if (!ok) error = Error('主机指纹未确认')
              cb(ok)
            },
            (e) => {
              error = e
              cb(false)
            },
          )
        },
      })
    })
    try {
      const home = await call(conn.s, 'realpath', '.')
      const dir = (h.path || '.').replace(/^~(?=\/|$)/, home)
      const listing = await remote(conn.s, dir)
      this.disconnect(h.id)
      this.connections.set(h.id, conn)
      return listing
    } catch (e) {
      c.end()
      throw e
    }
  }
  disconnect(id) {
    const old = this.connections.get(id)
    this.connections.delete(id)
    old?.c.end()
  }
  session(id) {
    const conn = this.connections.get(id)
    if (!conn) throw Error('请先连接服务器')
    return conn.s
  }
  async list(id, dir) {
    return remote(this.session(id), dir)
  }
  enqueue(id, upload, paths, dir) {
    const conn = this.connections.get(id)
    if (!conn) throw Error('请先连接服务器')
    const label = conn.h.name
    const job = this.tasks.create(
      {
        name: paths.length > 1 ? paths.length + ' 个项目' : (upload ? path : posix).basename(paths[0]),
        size: 0,
        kind: 'sftp',
        route: upload ? '本机 → ' + label : label + ' → 本机',
      },
      async (t) => {
        const s = this.session(id)
        const queue = []
        t.bytes = 0
        t.size = 0
        async function walk(src, parent, depth) {
          if (depth > 64) throw Error('目录层级过深')
          await t.guard()
          const st = upload ? await f.lstat(src) : await call(s, 'lstat', src)
          if (st.isSymbolicLink() || !(st.isDirectory() || st.isFile())) return
          const name = validName((upload ? path : posix).basename(src))
          const row = { src, parent, name, dir: st.isDirectory(), size: st.size }
          queue.push(row)
          if (row.dir) {
            const { rows } = upload ? await local(src) : await remote(s, src)
            for (const child of rows) await walk(child.path, row, depth + 1)
          } else t.size += row.size
        }
        for (const src of paths) await walk(src, { target: dir }, 0)
        let skipped = 0
        for (const row of queue) {
          await t.guard()
          const { name, src, parent } = row
          const conflict = this.config.conflict
          if (!parent.target) {
            if (!row.dir) t.progress(t.bytes + row.size)
            continue
          }
          if (upload) row.target = await pickRemote(s, parent.target, name, conflict)
          else if (row.dir) row.target = await pickDir(parent.target, name, conflict)
          if ((upload || row.dir) && !row.target) {
            skipped++
            if (!row.dir) t.progress(t.bytes + row.size)
            continue
          }
          if (row.dir) {
            if (upload) await call(s, 'mkdir', row.target)
            continue
          }
          const temp = (upload ? posix : path).join(parent.target, '.campus-' + randomUUID() + '.part')
          const input = upload ? fs.createReadStream(src) : s.createReadStream(src)
          const output = (upload ? s : fs).createWriteStream(temp, { flags: 'wx', mode: 0o600 })
          const initial = t.bytes
          t.abort = () => input.destroy(Error('已取消'))
          const meter = new Transform({
            transform(buf, _, cb) {
              t.guard().then(() => {
                t.progress(t.bytes + buf.length)
                cb(null, buf)
              }, cb)
            },
          })
          try {
            await pipeline(input, meter, output)
            await t.guard()
            if (t.bytes - initial !== row.size) throw Error('文件大小变化，请重新传输')
            if (upload) await call(s, 'rename', temp, row.target)
            else {
              row.target = await publish(temp, parent.target, name, conflict)
              if (!row.target) skipped++
            }
          } catch (e) {
            await (upload ? call(s, 'unlink', temp) : f.unlink(temp)).catch(() => {})
            throw e
          }
        }
        if (!upload) t.location = paths.length === 1 ? queue[0]?.target : dir
        t.route =
          (upload ? '本机 → ' + label : label + ' → 本机') + (skipped ? ' · 跳过 ' + skipped + ' 项' : '')
      },
    )
    void this.tasks.launch(job)
    return job.id
  }
}
module.exports = { Sftp, local }
