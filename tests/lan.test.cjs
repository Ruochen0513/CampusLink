const { test } = require('node:test')
const assert = require('node:assert/strict')
const { Lan, identity } = require('../app/lan.cjs')
const { Tasks } = require('../app/files.cjs')
const fs = require('node:fs/promises'),
  os = require('node:os'),
  path = require('node:path')
const { setTimeout: wait } = require('node:timers/promises')
test('HTTPS client pairing, reject, pause, lost response, resume and duplicate names', async (t) => {
  const clients = []
  for (const name of ['发送', '接收']) {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'cl-test-'))
    t.after(() => fs.rm(dir, { recursive: true, force: true }))
    const client = new Lan(
      await identity(dir),
      { name, visibility: 'all', until: Date.now() + 60000, trusted: {}, save: dir },
      new Tasks(),
      dir,
    )
    t.after(() => client.close())
    await client.open('127.0.0.1', 0, false)
    clients.push(client)
  }
  const [a, b] = clients,
    peer = { host: '127.0.0.1', port: b.port }
  const src = path.join(a.tmp, '样本.bin'),
    dest = path.join(b.tmp, '样本.bin')
  const data = require('crypto').randomBytes(9000000)
  await fs.writeFile(src, data)
  const refused = await a.offer(peer, [src])
  assert.equal(b.inbox()[0].code, refused.code)
  await b.decide(refused.id, false)
  a.confirm(refused.id, false)
  await assert.rejects(fs.stat(dest))
  const swapped = await a.offer(peer, [src])
  a.outgoing.get(swapped.id).peer.fp = 'changed'
  const blocked = a.confirm(swapped.id, true, false)
  for (let i = 0; i < 30 && blocked.status !== 'failed'; i++) await wait(50)
  assert.equal(blocked.status, 'failed')
  assert.match(blocked.error, /身份已改变/)
  await b.decide(swapped.id, false)
  await fs.writeFile(dest, 'keep')
  const x = await a.offer(peer, [src])
  await b.decide(x.id, true, true)
  b.config.visibility = 'trusted'
  const r = b.tasks.items[0]
  b.tasks.act(r.id, 'pause')
  let lost = false
  let interrupted = false
  const orig = b.receive.bind(b)
  b.receive = async (req) => {
    if (req.url.startsWith('/chunk/') && !interrupted) {
      interrupted = true
      req.once('data', () => req.socket.destroy())
    }
    const answer = await orig(req)
    if (req.url.startsWith('/chunk/') && !lost) {
      lost = true
      req.socket.destroy()
    }
    return answer
  }
  const s = a.confirm(x.id, true, true)
  await wait(200)
  assert.equal(r.bytes, 0)
  b.tasks.act(r.id, 'resume')
  for (let i = 0; i < 160 && !['done', 'failed'].includes(s.status); i++) await wait(100)
  assert.equal(s.status, 'done', s.error)
  assert(lost)
  assert(interrupted)
  assert.equal(r.status, 'done')
  assert.equal(await fs.readFile(dest, 'utf8'), 'keep')
  assert.deepEqual(await fs.readFile(r.location), data)
  b.config.visibility = 'hidden'
  await assert.rejects(a.offer(peer, [src]))
})
