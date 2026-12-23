const { test } = require('node:test'),
  assert = require('node:assert/strict')
const fs = require('node:fs/promises'),
  os = require('node:os'),
  path = require('node:path'),
  https = require('node:https')
const { Share } = require('../app/share.cjs'),
  { identity } = require('../app/lan.cjs')
const { Tasks, validName, prepare } = require('../app/files.cjs')
const { Sftp } = require('../app/sftp.cjs')
const { Server } = require('ssh2')
const { setTimeout: wait } = require('node:timers/promises')
const { spawn } = require('node:child_process')
async function tmp(t) {
  const d = await fs.mkdtemp(path.join(os.tmpdir(), 'cl-test-'))
  t.after(() => fs.rm(d, { recursive: true, force: true }))
  return d
}
test('ZIP and name guards', async (t) => {
  const d = await tmp(t),
    src = path.join(d, '资料')
  await fs.mkdir(src)
  await fs.writeFile(path.join(src, 'abc'), 'data')
  await fs.symlink('/dev/null', path.join(src, 'link'))
  const zip = await prepare([src], d)
  assert.equal(zip.name, '资料.zip')
  const bytes = await fs.readFile(zip.path)
  assert(bytes.includes(Buffer.from('资料/abc')))
  assert(!bytes.includes(Buffer.from('资料/link')))
  for (const v of ['../x', '..', 'CON', 'a:b', 'a\\b']) assert.throws(() => validName(v))
})
test('browser PIN, single use and stop', async (t) => {
  const d = await tmp(t),
    src = path.join(d, '测试.txt')
  await fs.writeFile(src, 'campus link')
  const s = new Share(await identity(d), d, new Tasks())
  t.after(() => s.stop())
  function get(url, body) {
    return new Promise((resolve, reject) => {
      const r = https.request(
        url,
        { method: body ? 'POST' : 'GET', rejectUnauthorized: false, agent: false },
        async (res) => {
          let text = ''
          for await (const x of res) text += x
          resolve([res.statusCode, text])
        },
      )
      r.on('error', reject)
      r.end(body)
    })
  }
  const opts = { paths: [src], ip: '127.0.0.1', minutes: 15, once: true, pin: true, sender: '<name>' }
  const { url, pin } = await s.start(opts)
  assert.equal((await get(url + 'x'))[0], 404)
  assert((await get(url))[1].includes('&lt;name&gt;'))
  assert.equal((await get(url, 'pin=bad'))[0], 403)
  assert.deepEqual(await get(url, 'pin=' + pin), [200, 'campus link'])
  await wait(40)
  assert.equal(s.active, null)
  await assert.rejects(get(url))
  const second = await s.start(opts)
  s.stop()
  await assert.rejects(get(second.url))
})
test(
  'SFTP authentication, recursive upload, download and fingerprint rejection',
  { skip: process.platform !== 'darwin', timeout: 25000 },
  async (t) => {
    const d = await tmp(t),
      local = path.join(d, 'local'),
      remote = path.join(d, 'remote')
    await fs.mkdir(local)
    await fs.mkdir(remote)
    const src = path.join(local, '训练')
    await fs.mkdir(src)
    await fs.writeFile(path.join(src, 'a.dat'), Buffer.alloc(128000, 42))
    const key = require('crypto')
      .generateKeyPairSync('rsa', { modulusLength: 2048 })
      .privateKey.export({ type: 'pkcs1', format: 'pem' })
    const server = new Server({ hostKeys: [key] }, (client) => {
      client.on('error', () => {})
      client.on('authentication', (ctx) =>
        ctx.method === 'password' && ctx.password === 'test' ? ctx.accept() : ctx.reject(),
      )
      client.on('ready', () =>
        client.on('session', (accept) => {
          const sess = accept()
          sess.on('subsystem', (accept) => {
            const stream = accept()
            const p = spawn('/usr/libexec/sftp-server', [], { cwd: remote })
            stream.pipe(p.stdin)
            p.stdout.pipe(stream)
            stream.once('close', () => p.kill())
          })
        }),
      )
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    t.after(() => server.close())
    const tasks = new Tasks()
    let trusted = false
    const api = new Sftp(tasks, { conflict: 'copy' }, async () => trusted)
    t.after(() => api.disconnect('id'))
    const h = {
      host: '127.0.0.1',
      port: server.address().port,
      user: 'test',
      auth: 'password',
      id: 'id',
      name: 'test',
      path: remote,
    }
    await assert.rejects(api.connect(h, 'test'))
    trusted = true
    const { login } = require('../app/vault.cjs')
    const records = new Map()
    const vault = {
      get: (key) => records.get(key),
      put: (key, value) => records.set(key, value),
      remove: (key) => records.delete(key),
    }
    const cfg = { keys: { [h.host + ':' + h.port]: 'test-fingerprint' } }
    await login(api, vault, cfg, h, { secret: 'test', remember: true })
    api.disconnect(h.id)
    const listing = await login(api, vault, cfg, h, { useSaved: true, remember: true })
    assert.equal(listing.dir, await fs.realpath(remote))
    async function transfer(upload, p, dir) {
      api.enqueue('id', upload, [p], dir)
      const task = tasks.items[0]
      for (let i = 0; i < 150 && task.status === 'running'; i++) await wait(50)
      assert.equal(task.status, 'done', task.error)
    }
    await transfer(true, src, remote)
    const { SyncFolders } = require('../app/sync.cjs')
    const root = await fs.realpath(await fs.mkdtemp(path.join(d, 'sync-')))
    const sync = new SyncFolders(
      {},
      tasks,
      () => {},
      async () => [root],
    )
    await sync.discover()
    await fs.writeFile(path.join(remote, '训练', '.hidden'), 'test data')
    const finished = new Promise((resolve) => {
      tasks.change = resolve
    })
    await sync.transfer({ id: h.id, root, paths: [path.join(remote, '训练')], dir: root, upload: true }, api)
    const saved = await finished
    assert.equal(saved.status, 'done', saved.error)
    assert.match(saved.route, /Google Drive 同步目录/)
    assert.deepEqual(await fs.readFile(path.join(root, '训练', 'a.dat')), Buffer.alloc(128000, 42))
    assert.deepEqual(await fs.readdir(path.join(root, '训练')), ['a.dat'])
    assert.match(saved.route, /隐藏项目/)
    const dir = listing.dir
    await api.edit(h.id, { dir, action: 'mkdir', name: '测试空目录' })
    await assert.rejects(api.edit(h.id, { dir, action: 'trash', names: ['训练'] }), /空目录/)
    await assert.rejects(api.edit(h.id, { dir, action: 'trash', names: ['../local'] }))
    await fs.writeFile(path.join(dir, '临时文件'), 'file')
    await api.edit(h.id, { dir, action: 'trash', names: ['临时文件', '测试空目录'] })
    assert.deepEqual(await fs.readdir(dir), ['训练'])
    await transfer(false, path.join(remote, '训练'), local)
    assert.deepEqual(await fs.readFile(path.join(local, '训练 (1)', 'a.dat')), Buffer.alloc(128000, 42))
  },
)
