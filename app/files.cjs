const fs = require('node:fs')
const f = fs.promises
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { pipeline } = require('node:stream/promises')
const { ZipFile } = require('yazl')

function validName(n) {
  if (
    typeof n !== 'string' ||
    !n ||
    n.length > 240 ||
    /[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/.test(n) ||
    /[. ]$/.test(n) ||
    /^(con|aux|nul|prn|com\d|lpt\d)(\.|$)/i.test(n)
  )
    throw Error('文件名不兼容，请重命名后重试')
  return n
}
function renamed(n, i) {
  const ext = path.extname(n)
  return i ? n.slice(0, n.length - ext.length) + ' (' + i + ')' + ext : n
}
async function publish(tmp, dir, name, conflict) {
  for (let i = 0; i < 1000; i++) {
    const target = path.join(dir, renamed(validName(name), i))
    try {
      // Drive File Provider and virtual disks may not support hard links.
      try {
        await f.link(tmp, target)
      } catch (e) {
        if (!['EPERM', 'EXDEV', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS', 'EINVAL'].includes(e.code)) throw e
        await f.copyFile(tmp, target, fs.constants.COPYFILE_EXCL)
      }
    } catch (e) {
      if (e.code !== 'EEXIST') throw e
      if (conflict === 'skip') {
        await f.unlink(tmp)
        return null
      }
      continue
    }
    await f.unlink(tmp)
    return target
  }
  throw Error('同名文件过多')
}
async function describe(p) {
  const s = await f.lstat(p)
  if (!s.isDirectory() && !s.isFile()) throw Error('仅支持普通文件和目录，不跟随符号链接')
  return { path: p, name: path.basename(p), dir: s.isDirectory(), size: s.size, mtime: s.mtimeMs, ino: s.ino }
}
async function unchanged(item) {
  const now = await describe(item.path)
  if (now.dir || now.size !== item.size || now.mtime !== item.mtime || now.ino !== item.ino)
    throw Error('文件已变更，请重新选择')
}
async function prepare(paths, tmp) {
  if (!Array.isArray(paths) || !paths.length) throw Error('请选择文件')
  const items = await Promise.all(paths.map(describe))
  if (items.length === 1 && !items[0].dir) return items[0]
  const zip = new ZipFile(),
    output = path.join(tmp, randomUUID() + '.zip')
  const stream = fs.createWriteStream(output, { flags: 'wx', mode: 0o600 })
  zip.on('error', (e) => zip.outputStream.destroy(e))
  const done = pipeline(zip.outputStream, stream)
  done.catch(() => {})
  async function add(item, key) {
    if (item.dir) {
      zip.addEmptyDirectory(key)
      for (const n of await f.readdir(item.path)) {
        const p = path.join(item.path, n)
        if (p === tmp || (await f.lstat(p)).isSymbolicLink()) continue
        await add(await describe(p), key + '/' + validName(n))
      }
    } else zip.addFile(item.path, key, { compress: false })
  }
  try {
    const used = new Set()
    for (const item of items) {
      let key = validName(item.name),
        i = 0
      while (used.has(key.toLowerCase())) key = renamed(item.name, ++i)
      used.add(key.toLowerCase())
      await add(item, key)
    }
    zip.end()
    await done
    return {
      ...(await describe(output)),
      name: (items.length === 1 ? items[0].name : 'CampusLink-' + items.length + '项') + '.zip',
      temporary: true,
    }
  } catch (e) {
    zip.outputStream.destroy(e)
    await done.catch(() => {})
    await f.unlink(output).catch(() => {})
    throw e
  }
}
function release(file) {
  if (file?.temporary) f.unlink(file.path).catch(() => {})
}
function snapshot(t) {
  const { id, name, size, bytes, route, status, error, speed, time, location, kind, code } = t
  return { id, name, size, bytes, route, status, error, speed, time, location, kind, code, canRetry: !!t.run }
}
class Tasks {
  constructor(history = [], onChange = () => {}) {
    this.items = history
    this.change = onChange
  }
  list() {
    return this.items.map(snapshot)
  }
  create(meta, run) {
    const t = { id: randomUUID(), time: Date.now(), bytes: 0, status: 'waiting', speed: 0, ...meta, run }
    t.progress = (bytes) => {
      const now = Date.now()
      if (now - (t.baseTime || 0) >= 500) {
        t.speed = t.baseTime ? Math.max(0, ((bytes - t.base) * 1000) / (now - t.baseTime)) : 0
        t.base = bytes
        t.baseTime = now
      }
      t.bytes = bytes
    }
    t.guard = async () => {
      while (t.status === 'paused') await new Promise((resolve) => (t.wake = resolve))
      if (t.status === 'cancelled') throw Error('已取消')
    }
    t.end = (status, error = '') => {
      t.status = status
      t.error = error
      t.speed = 0
      t.wake?.()
      if (status === 'done' || status === 'cancelled') t.cleanup?.()
      this.change(t)
    }
    this.items.unshift(t)
    return t
  }
  async launch(t) {
    t.status = 'running'
    t.error = ''
    t.baseTime = 0
    try {
      await t.run(t)
      if (t.status !== 'cancelled') t.end('done')
    } catch (e) {
      if (t.status !== 'cancelled') t.end('failed', e.message)
    }
  }
  act(id, a) {
    const t = this.items.find((x) => x.id === id)
    if (!t) return
    if (a === 'pause' && t.status === 'running') t.status = 'paused'
    if (a === 'resume' && t.status === 'paused') {
      t.status = 'running'
      t.baseTime = 0
      t.wake?.()
    }
    if (a === 'retry' && t.status === 'failed' && t.run) void this.launch(t)
    if (a === 'cancel' && !['cancelled', 'done'].includes(t.status)) {
      t.abort?.()
      t.end('cancelled')
    }
    if (a === 'remove' && ['done', 'cancelled', 'failed'].includes(t.status)) {
      t.cleanup?.()
      this.items = this.items.filter((x) => x !== t)
      this.change()
    }
  }
}
module.exports = { Tasks, describe, prepare, unchanged, release, validName, publish, renamed }
