const fs = require('node:fs/promises')
const path = require('node:path')
const { randomUUID, createHash } = require('node:crypto')
const { setTimeout: wait } = require('node:timers/promises')
const { validName, renamed, describe, unchanged, publish } = require('./files.cjs')
const { local, pickDir } = require('./sftp.cjs')
const base = 'https://www.googleapis.com/drive/v3/'
const fields = 'id,name,mimeType,size,md5Checksum,version'
const folder = 'application/vnd.google-apps.folder'
const chunk = 8 * 1024 * 1024
const exportsByType = {
  'application/vnd.google-apps.document': [
    '.docx',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ],
  'application/vnd.google-apps.spreadsheet': [
    '.xlsx',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ],
  'application/vnd.google-apps.presentation': [
    '.pptx',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  ],
  'application/vnd.google-apps.drawing': ['.pdf', 'application/pdf'],
}
function id(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(value)) throw Error('无效的云端项目')
  return value
}
function row(file) {
  const dir = file.mimeType === folder
  return {
    path: id(file.id),
    name: file.name,
    dir,
    size: dir || file.size == null ? undefined : Number(file.size),
    mimeType: file.mimeType,
    md5: file.md5Checksum,
    version: file.version,
  }
}
function json(method, data) {
  return {
    method,
    headers: { 'Content-Type': 'application/json; charset=UTF-8' },
    body: JSON.stringify(data),
  }
}
function metadata(name, parent, isFolder = false) {
  if (typeof name !== 'string' || !name.trim() || /[\0/]/.test(name)) throw Error('请填写有效的名称')
  return { name, ...(parent ? { parents: [id(parent)] } : {}), ...(isFolder ? { mimeType: folder } : {}) }
}
function retryable(err) {
  return err.name === 'TimeoutError' || err instanceof TypeError || err.status === 429 || err.status >= 500
}
class Drive {
  constructor(google, tasks, cfg) {
    Object.assign(this, { google, tasks, cfg })
  }
  async call(s, api, query = {}, options = {}) {
    const res = await this.google.send(s, base + api + '?' + new URLSearchParams(query), options)
    return res.json()
  }
  async about() {
    return this.call(this.google.current(), 'about', {
      fields: 'user(displayName,emailAddress),storageQuota(limit,usage)',
    })
  }
  async list(dir = 'root', s = this.google.current(), signal) {
    const rows = []
    let pageToken
    do {
      const shared = dir === ':drives'
      const query = shared
        ? { fields: 'nextPageToken,drives(id,name)', pageSize: '100' }
        : {
            fields: 'nextPageToken,files(' + fields + ')',
            pageSize: '100',
            spaces: 'drive',
            supportsAllDrives: true,
            includeItemsFromAllDrives: true,
            q: (dir === ':shared' ? 'sharedWithMe' : "'" + id(dir) + "' in parents") + ' and trashed = false',
          }
      if (pageToken) query.pageToken = pageToken
      const data = await this.call(s, shared ? 'drives' : 'files', query, { signal })
      if (shared) for (const item of data.drives || []) rows.push(row({ ...item, mimeType: folder }))
      else for (const item of data.files || []) rows.push(row(item))
      pageToken = data.nextPageToken
    } while (pageToken)
    rows.sort(
      (a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name, 'zh-CN', { numeric: true }),
    )
    return { dir, rows }
  }
  async edit({ action, target, name }, s = this.google.current(), signal) {
    const params = { supportsAllDrives: true, fields: 'id' }
    if (action === 'mkdir')
      return this.call(s, 'files', params, { ...json('POST', metadata(name, target, true)), signal })
    if (!['rename', 'trash'].includes(action) || target === 'root') throw Error('无效的操作')
    return this.call(s, 'files/' + id(target), params, {
      ...json('PATCH', action === 'trash' ? { trashed: true } : metadata(name)),
      signal,
    })
  }
  async upload(s, item, parent, t, signal) {
    // Only an in-memory job retains the upload session URL. Reconcile the offset
    // with Drive before sending any bytes again after a failed request.
    const { size, source } = item
    await unchanged(source)
    const file = await fs.open(source.path, 'r')
    const start = t.bytes
    try {
      let offset = 0,
        probe = !!item.session,
        errors = 0
      if (!item.session) {
        const opts = json('POST', metadata(item.name, parent))
        opts.headers['X-Upload-Content-Length'] = String(size)
        opts.headers['X-Upload-Content-Type'] = 'application/octet-stream'
        const response = await this.google.send(
          s,
          'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true',
          { ...opts, signal },
        )
        item.session = response.headers.get('location')
        if (!item.session) throw Error('Google 未返回上传地址')
      }
      do {
        await t.guard()
        await unchanged(source)
        const length = probe ? 0 : Math.min(size - offset, chunk)
        const body = Buffer.alloc(length)
        if (length && (await file.read(body, 0, length, offset)).bytesRead !== length)
          throw Error('读取失败，文件可能已更改')
        const headers = { 'Content-Type': 'application/octet-stream' }
        if (probe || size)
          headers['Content-Range'] = probe
            ? 'bytes */' + size
            : 'bytes ' + offset + '-' + (offset + length - 1) + '/' + size
        let response
        try {
          response = await this.google.send(s, item.session, { method: 'PUT', headers, body, signal })
        } catch (e) {
          if (e.status === 404) item.session = null
          if (!retryable(e) || ++errors > 3) throw e
          await wait(500 * 2 ** errors, undefined, { signal })
          probe = true
          continue
        }
        if (response.status !== 308) {
          await response.body?.cancel()
          t.progress(start + size)
          return
        }
        const range = response.headers.get('range')
        const next = range ? Number(/^bytes=0-(\d+)$/.exec(range)?.[1]) + 1 : 0
        if (!Number.isSafeInteger(next) || next >= size || (!probe && next <= offset))
          throw Error('云端上传进度异常，请重试')
        if (next > offset) errors = 0
        offset = next
        probe = false
        t.progress(start + offset)
      } while (true)
    } finally {
      await file.close()
    }
  }
  async download(s, item, parent, t, signal) {
    const temp = path.join(parent, '.campus-' + randomUUID() + '.part')
    const file = await fs.open(temp, 'wx', 0o600)
    const hash = createHash('md5')
    let offset = 0,
      errors = 0
    const start = t.bytes,
      source = item.source
    const api =
      base +
      'files/' +
      id(source.path) +
      (item.export
        ? '/' + 'export?mimeType=' + encodeURIComponent(item.export)
        : '?alt=media&supportsAllDrives=true')
    try {
      while (true) {
        await t.guard()
        try {
          const res = await this.google.send(s, api, {
            headers: offset ? { Range: 'bytes=' + offset + '-' } : {},
            signal,
          })
          if (
            offset &&
            (res.status !== 206 || !res.headers.get('content-range')?.startsWith('bytes ' + offset + '-'))
          )
            throw Error('无法续传下载，请重试')
          for await (const bytes of res.body) {
            await t.guard()
            if ((await file.write(bytes)).bytesWritten !== bytes.length) throw Error('本地写入失败')
            hash.update(bytes)
            offset += bytes.length
            if (item.export) {
              item.size += bytes.length
              t.size += bytes.length
            }
            t.progress(start + offset)
          }
          if (!item.export && offset !== item.size) throw Error('下载大小与源文件不符，请重试')
          if (source.md5 && hash.digest('hex') !== source.md5) throw Error('文件校验不一致，请重试')
          break
        } catch (e) {
          if (item.export || !retryable(e) || ++errors > 3) throw e
          await wait(500 * 2 ** errors, undefined, { signal })
        }
      }
      await file.close()
      await t.guard()
      return await publish(temp, parent, item.name, this.cfg.conflict)
    } finally {
      await file.close().catch(() => {})
      await fs.unlink(temp).catch(() => {})
    }
  }
  async plan(s, paths, upload, signal) {
    const queue = []
    const add = (source, parent) => {
      const { dir, mimeType } = source,
        format = exportsByType[mimeType]
      if (!dir && mimeType?.startsWith('application/vnd.google-apps.') && !format)
        throw Error('请在 Google Drive 网页中打开此类型的项目：' + source.name)
      if (!dir && !format && !Number.isSafeInteger(source.size)) throw Error('无法读取文件大小，请重试')
      queue.push({
        source,
        dir,
        parent,
        name: validName(source.name + (format?.[0] || '')),
        size: dir || format ? 0 : source.size,
        export: format?.[1],
      })
    }
    for (const p of paths) {
      signal.throwIfAborted()
      add(
        upload
          ? await describe(p)
          : row(await this.call(s, 'files/' + id(p), { fields, supportsAllDrives: true }, { signal })),
      )
    }
    for (const entry of queue) {
      signal.throwIfAborted()
      if (!entry.dir) continue
      const contents = upload
        ? await local(entry.source.path, true)
        : await this.list(entry.source.path, s, signal)
      for (const child of contents.rows) add(child, entry)
    }
    return queue
  }
  enqueue({ paths, upload, dir }) {
    const s = this.google.current()
    if (!Array.isArray(paths) || !paths.length) throw Error('请先选择文件')
    if (upload) id(dir)
    else if (!path.isAbsolute(dir)) throw Error('请选择本机目录')
    const route = upload ? '本机 → Google Drive' : 'Google Drive → 本机'
    let queue
    const job = this.tasks.create(
      { kind: 'drive', name: paths.length + ' 个项目', route, size: 0 },
      async (t) => {
        if (s !== this.google.current()) throw Error('请在当前账号中重新选择文件')
        const controller = new AbortController()
        t.abort = () => controller.abort()
        const signal = AbortSignal.any([s.controller.signal, controller.signal])
        t.progress(0)
        queue ??= await this.plan(s, paths, upload, signal)
        if (paths.length === 1) t.name = queue[0].name
        t.size = queue.reduce((sum, file) => sum + file.size, 0)
        const existing = new Map()
        let skipped = 0
        for (const entry of queue) {
          await t.guard()
          const parent = entry.parent ? entry.parent.target : dir
          if (!entry.done && parent) {
            if (upload && !entry.reserved) {
              if (!existing.has(parent))
                existing.set(parent, new Set((await this.list(parent, s, signal)).rows.map((x) => x.name)))
              const names = existing.get(parent)
              const name = entry.name
              if (names.has(name) && this.cfg.conflict === 'skip') entry.skipped = true
              else {
                for (let i = 1; names.has(entry.name); i++) entry.name = renamed(name, i)
                names.add(entry.name)
              }
              entry.reserved = true
            }
            if (!entry.skipped && entry.dir) {
              entry.target = upload
                ? (await this.edit({ action: 'mkdir', target: parent, name: entry.name }, s, signal)).id
                : await pickDir(parent, entry.name, this.cfg.conflict)
              if (upload) existing.set(entry.target, new Set())
              if (!entry.target) entry.skipped = true
            }
          }
          if (!parent || entry.skipped) skipped++
          if (entry.done || entry.dir || !parent || entry.skipped) t.progress(t.bytes + entry.size)
          else if (upload) await this.upload(s, entry, parent, t, signal)
          else {
            if (entry.export) {
              t.size -= entry.size
              entry.size = 0
            }
            entry.target = await this.download(s, entry, parent, t, signal)
            if (!entry.target) {
              skipped++
              entry.skipped = true
            }
          }
          entry.done = true
        }
        t.route = route + (skipped ? ' · 跳过 ' + skipped + ' 项' : '')
        if (!upload) t.location = paths.length === 1 ? queue[0].target : dir
      },
    )
    job.cleanup = () => {
      job.abort = null
      job.run = null
      queue = null
    }
    void this.tasks.launch(job)
  }
}
module.exports = { Drive }
