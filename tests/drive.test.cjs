const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')
const { Google, desktopClient, authorize } = require('../app/google.cjs')
const { Drive } = require('../app/drive.cjs')
const { Tasks } = require('../app/files.cjs')
const { Vault, login, sshKey } = require('../app/vault.cjs')
const { setTimeout: delay } = require('node:timers/promises')
const folder = 'application/vnd.google-apps.folder'
const client = { client_id: 'unit.apps.googleusercontent.com', client_secret: 'local-test' }
const clientFile = JSON.stringify({ installed: { ...client, token_uri: 'https://example.org' } })
async function temp(t) {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'campus-test-drive-'))
  t.after(() => fs.rm(d, { recursive: true, force: true }))
  return d
}
function mockStorage(backend = 'gnome_libsecret') {
  // Opaque test handles stand in for OS key storage.
  const store = new Map()
  return {
    isAsyncEncryptionAvailable: async () => true,
    getSelectedStorageBackend: () => backend,
    encryptStringAsync: async (x) => {
      const handle = crypto.randomUUID()
      store.set(handle, x)
      return Buffer.from(handle)
    },
    decryptStringAsync: async (b) => ({ result: store.get(b.toString()) }),
  }
}
test('saved passwords require successful login and match host, port, username and verified key', async (t) => {
  const d = await temp(t),
    h = { host: 'lab', port: 22, user: 'user', auth: 'password', id: 'a' },
    key = sshKey(h)
  const vault = new Vault(d, mockStorage(), 'linux'),
    cfg = { keys: { 'lab:22': 'fp' } }
  const calls = []
  const ssh = {
    connect: async (h, secret) => {
      calls.push(secret)
      if (secret !== 'good') throw Error('denied')
      return 'ok'
    },
  }
  await assert.rejects(login(ssh, vault, cfg, h, { secret: 'bad', remember: true }))
  assert(!vault.has(key))
  await login(ssh, vault, cfg, h, { secret: 'good', remember: true })
  assert(!(await fs.readFile(vault.file(key), 'utf8')).includes('good'))
  const saved = { useSaved: true, remember: true }
  await assert.rejects(login(ssh, vault, cfg, h, { secret: 'bad', remember: true }))
  assert.equal(await login(ssh, vault, cfg, h, saved), 'ok')
  for (const changed of [{ host: 'elsewhere' }, { port: 23 }, { user: 'other' }]) {
    await assert.rejects(login(ssh, vault, cfg, { ...h, ...changed }, saved), /输入密码/)
  }
  cfg.keys['lab:22'] = 'changed'
  await assert.rejects(login(ssh, vault, cfg, h, saved), /输入密码/)
  assert.deepEqual(calls, ['bad', 'good', 'bad', 'good'])
  cfg.keys['lab:22'] = 'fp'
  await login(ssh, vault, cfg, h, { useSaved: true, remember: false })
  assert(!vault.has(key))
  await assert.rejects(new Vault(d, mockStorage('basic_text'), 'linux').put('a', 'bad'), /系统密钥库/)
})
test('desktop OAuth checks state and PKCE, isolates tokens, refreshes once and disconnects', async (t) => {
  const d = await temp(t),
    vault = new Vault(d, mockStorage(), 'darwin')
  let challenge,
    refreshes = 0
  assert.deepEqual(desktopClient(clientFile), client)
  assert.throws(() => desktopClient(JSON.stringify({ web: client })))
  const g = new Google(
    vault,
    async (url) => {
      const u = new URL(url),
        q = u.searchParams
      assert.equal(u.origin, 'https://accounts.google.com')
      assert.equal(q.get('scope'), 'https://www.googleapis.com/auth/drive')
      challenge = q.get('code_challenge')
      const local = q.get('redirect_uri')
      assert(local.startsWith('http://127.0.0.1:'))
      assert.equal((await fetch(local + '?state=wrong&code=no')).status, 400)
      await fetch(local + '?state=' + q.get('state') + '&code=ok')
    },
    async (url, opts) => {
      if (url === 'https://oauth2.googleapis.com/token') {
        if (opts.body.get('grant_type') === 'authorization_code') {
          assert.equal(opts.body.get('code'), 'ok')
          assert.equal(
            crypto.createHash('sha256').update(opts.body.get('code_verifier')).digest('base64url'),
            challenge,
          )
          return Response.json({ access_token: 'initial', refresh_token: 'longer' })
        }
        assert.equal(opts.body.get('refresh_token'), 'longer')
        refreshes++
        return Response.json({ access_token: 'renewed' })
      }
      if (opts.headers.Authorization === 'Bearer initial') return new Response(null, { status: 401 })
      assert.equal(opts.headers.Authorization, 'Bearer renewed')
      return Response.json({ files: [] })
    },
  )
  await g.configure(clientFile)
  await g.connect()
  assert.deepEqual(g.state(), { configured: true, connected: true, pending: false })
  const session = g.current()
  const drive = new Drive(g, new Tasks(), {})
  await Promise.all([drive.list(), drive.list()])
  assert.equal(refreshes, 1)
  await assert.rejects(g.send(session, 'https://example.org/upload/drive/v3/files'))
  g.logout()
  assert(!vault.has('google-refresh'))
  assert(!g.state().connected)
  await assert.rejects(drive.list())
  const abort = new AbortController()
  await assert.rejects(
    authorize(client, () => abort.abort(), abort.signal),
    /已取消/,
  )
})
function fixture(request, conflict = 'copy') {
  const g = new Google({ has: () => true }, null, (url, opts) => request(new URL(url), opts))
  g.session = { controller: new AbortController(), access: 'unit', expires: Date.now() + 300000 }
  return new Drive(g, new Tasks(), { conflict })
}
async function finish(d) {
  const task = d.tasks.items[0]
  for (let i = 0; i < 500 && task.status === 'running'; i++) await delay(10)
  assert.equal(task.status, 'done', task.error)
  return task
}
test('paginated listing, folder ordering, shared drives, rename and trash', async () => {
  const calls = []
  const d = fixture((url, opts) => {
    if (opts.method === 'PATCH') {
      calls.push(JSON.parse(opts.body))
      return Response.json({ id: 'f' })
    }
    if (url.pathname.endsWith('/drives')) return Response.json({ drives: [{ id: 'driveA', name: 'group' }] })
    if (url.searchParams.has('pageToken'))
      return Response.json({ files: [{ id: 'dir', name: 'docs', mimeType: folder }] })
    return Response.json({ nextPageToken: 'next', files: [{ id: 'f', name: 'file.txt', size: '12' }] })
  })
  assert.deepEqual(
    (await d.list()).rows.map((x) => x.path),
    ['dir', 'f'],
  )
  assert.equal((await d.list(':drives')).rows[0].dir, true)
  await d.edit({ action: 'rename', name: 'report', target: 'f' })
  await d.edit({ action: 'trash', target: 'f' })
  assert.deepEqual(calls, [{ name: 'report' }, { trashed: true }])
  await assert.rejects(d.list("a' or 'b"))
  await assert.rejects(d.edit({ action: 'trash', target: 'root' }))
})
test('resumable folder upload queries committed bytes after outage and avoids conflicts', async (t) => {
  const dir = await temp(t),
    src = path.join(dir, 'sub')
  await fs.mkdir(src)
  const size = 8388608 + 11
  await fs.writeFile(path.join(src, 'test.dat'), Buffer.alloc(size, 11))
  const ranges = []
  const d = fixture((u, opts) => {
    if (!opts.method) return Response.json({ files: [{ id: 'old', name: 'sub', mimeType: folder }] })
    if (opts.method === 'POST' && !u.pathname.startsWith('/upload/')) {
      assert.equal(JSON.parse(opts.body).name, 'sub (1)')
      return Response.json({ id: 'newFolder' })
    }
    if (opts.method === 'POST') {
      assert.deepEqual(JSON.parse(opts.body).parents, ['newFolder'])
      return new Response(null, {
        headers: { location: 'https://www.googleapis.com/upload/drive/v3/files?upload_id=fake' },
      })
    }
    ranges.push(opts.headers['Content-Range'])
    if (ranges.length === 1) return new Response(null, { status: 308, headers: { range: 'bytes=0-8388607' } })
    if (ranges.length === 2) return new Response(null, { status: 503 })
    if (ranges.length === 3) return new Response(null, { status: 308, headers: { range: 'bytes=0-8388610' } })
    assert.equal(opts.body.length, 8)
    return Response.json({ id: 'stored' })
  })
  d.enqueue({ paths: [src], upload: true, dir: 'root' })
  const job = await finish(d)
  assert.equal(job.bytes, size)
  assert.deepEqual(ranges, [
    'bytes 0-8388607/' + size,
    'bytes 8388608-8388618/' + size,
    'bytes */' + size,
    'bytes 8388611-8388618/' + size,
  ])
  assert(!JSON.stringify(d.tasks.list()).includes('upload_id'))
})
test('folder download, Google document export, local name conflicts and path guard', async (t) => {
  const dir = await temp(t)
  await fs.mkdir(path.join(dir, 'docs'))
  const d = fixture((u) => {
    if (u.pathname.endsWith('/files/a')) return Response.json({ id: 'a', name: 'docs', mimeType: folder })
    if (u.pathname.endsWith('/files/b')) return new Response('abc')
    if (u.pathname.endsWith('/files/c/export')) return new Response('docx')
    if (u.pathname.endsWith('/files/d')) return Response.json({ id: 'd', name: '../invalid', size: '0' })
    return Response.json({
      files: [
        {
          id: 'b',
          name: 'file.txt',
          size: '3',
          md5Checksum: crypto.createHash('md5').update('abc').digest('hex'),
        },
        { id: 'c', name: '稿', mimeType: 'application/vnd.google-apps.document' },
      ],
    })
  })
  d.enqueue({ paths: ['a'], upload: false, dir })
  const job = await finish(d)
  assert.equal(job.bytes, 7)
  assert.equal(await fs.readFile(path.join(dir, 'docs (1)', '稿.docx'), 'utf8'), 'docx')
  assert.equal(await fs.readFile(path.join(dir, 'docs (1)', 'file.txt'), 'utf8'), 'abc')
  await assert.rejects(d.plan(d.google.current(), ['d'], false, new AbortController().signal), /文件名/)
})
test('same-name skip does not open an upload session or replace local files', async (t) => {
  const dir = await temp(t)
  const file = path.join(dir, 'report')
  await fs.writeFile(file, 'original')
  let uploads = 0
  const item = { id: 'f', name: 'report', size: '5' }
  const d = fixture((url, opts) => {
    if (opts.method) uploads++
    if (url.searchParams.get('alt') === 'media') return new Response('cloud')
    return Response.json(url.pathname.endsWith('/f') ? item : { files: [item] })
  }, 'skip')
  d.enqueue({ upload: true, paths: [file], dir: 'root' })
  assert.match((await finish(d)).route, /跳过 1 项/)
  assert.equal(uploads, 0)
  d.enqueue({ upload: false, paths: ['f'], dir })
  assert.match((await finish(d)).route, /跳过 1 项/)
  assert.equal(await fs.readFile(file, 'utf8'), 'original')
  assert.deepEqual(await fs.readdir(dir), ['report'])
})
test('cancelling a paused Drive download clears incomplete files', async (t) => {
  const dir = await temp(t)
  const d = fixture((url) => {
    if (!url.searchParams.has('alt')) return Response.json({ id: 'f', name: 'download.txt', size: '7' })
    d.tasks.act(d.tasks.items[0].id, 'pause')
    return new Response('content')
  })
  d.enqueue({ upload: false, paths: ['f'], dir })
  const job = d.tasks.items[0]
  for (let i = 0; i < 100 && !job.wake; i++) await delay(10)
  assert.equal(job.status, 'paused')
  d.tasks.act(job.id, 'cancel')
  for (let i = 0; i < 100 && (await fs.readdir(dir)).length; i++) await delay(10)
  assert.equal(job.status, 'cancelled')
  assert.deepEqual(await fs.readdir(dir), [])
})
