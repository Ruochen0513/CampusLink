const { test } = require('node:test')
const assert = require('node:assert/strict')
const os = require('node:os')
const path = require('node:path')
const fs = require('node:fs/promises')
const { Tasks, publish } = require('../app/files.cjs')
const { SyncFolders, desktopRoots, editLocal } = require('../app/sync.cjs')
async function setup(t) {
  const home = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'campus-sync-')))
  t.after(() => fs.rm(home, { force: true, recursive: true }))
  const root = path.join(home, 'Library', 'CloudStorage', 'GoogleDrive-demo@example.com', '我的云端硬盘')
  await fs.mkdir(root, { recursive: true })
  const cfg = { conflict: 'copy' }
  const tasks = new Tasks()
  const sync = new SyncFolders(
    cfg,
    tasks,
    () => {},
    async () => [root],
  )
  await sync.discover()
  return { home, root, cfg, sync, tasks }
}
test('desktop detection, selected account and containment', async (t) => {
  const { home, root, cfg, sync } = await setup(t)
  assert((await desktopRoots(home, 'darwin')).includes(root))
  assert.equal((await sync.list({ root, dir: root })).parent, null)
  await assert.rejects(sync.list({ root, dir: home }))
  await fs.symlink(home, path.join(root, 'link'))
  await assert.rejects(sync.list({ root, dir: path.join(root, 'link') }))
  await sync.select(root)
  assert.equal(cfg.syncRoot, root)
  sync.detect = async () => [home]
  assert.equal((await sync.discover()).root, '')
  await assert.rejects(sync.check(root, root))
})
test('create and trash only selected direct children', async (t) => {
  const { root } = await setup(t)
  await editLocal({ action: 'mkdir', dir: root, name: '科研' })
  await assert.rejects(editLocal({ action: 'mkdir', dir: root, name: '../outside' }))
  const removed = []
  const trash = (p) => removed.push(p)
  await assert.rejects(editLocal({ action: 'trash', dir: root, names: ['科研', '..'] }, trash))
  assert.equal(removed.length, 0)
  await fs.writeFile(path.join(root, 'doc'), 'test')
  await editLocal({ action: 'trash', dir: root, names: ['doc', '科研'] }, trash)
  assert.deepEqual(removed, [path.join(root, 'doc'), path.join(root, '科研')])
})
test('folder copies both ways preserve originals, empty folders, conflicts and disallow recursion', async (t) => {
  const { home, root, cfg, sync, tasks } = await setup(t)
  const src = path.join(home, '实验')
  await fs.mkdir(path.join(src, 'empty'), { recursive: true })
  await fs.writeFile(path.join(src, 'file'), 'test')
  await fs.symlink(home, path.join(src, 'loop'))
  async function copy(upload, dir, file) {
    const finished = new Promise((resolve) => {
      tasks.change = resolve
    })
    await sync.transfer({ root, dir, upload, paths: [file] })
    const job = await finished
    assert.equal(job.status, 'done', job.error)
    return job
  }
  const job = await copy(true, root, src)
  assert.equal(job.kind, 'sync')
  assert.deepEqual((await fs.readdir(job.location)).sort(), ['empty', 'file'])
  assert.equal(await fs.readFile(path.join(src, 'file'), 'utf8'), 'test')
  const download = await copy(false, home, job.location)
  assert.equal(download.location, path.join(home, '实验 (1)'))
  assert.equal(await fs.readFile(path.join(download.location, 'file'), 'utf8'), 'test')
  cfg.conflict = 'skip'
  assert.match((await copy(true, root, src)).route, /跳过/)
  await assert.rejects(sync.transfer({ root, dir: root, upload: true, paths: [home] }), /子目录/)
})
test('virtual disk without hard links preserves existing files', async (t) => {
  const { root } = await setup(t)
  t.mock.method(fs, 'link', async () => {
    throw Object.assign(Error(), { code: 'ENOTSUP' })
  })
  const original = path.join(root, 'doc.txt'),
    tmp = path.join(root, '.part')
  await fs.writeFile(original, 'old')
  await fs.writeFile(tmp, 'new')
  const saved = await publish(tmp, root, 'doc.txt', 'copy')
  assert.equal(await fs.readFile(original, 'utf8'), 'old')
  assert.equal(await fs.readFile(saved, 'utf8'), 'new')
})
