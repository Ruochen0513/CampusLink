const { nativeTheme, app, dialog } = require('electron')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const { setTimeout: wait } = require('node:timers/promises')
module.exports = async (win, tray) => {
  const web = win.webContents
  const js = (s) => web.executeJavaScript(s)
  const click = async (s) => {
    await js('document.querySelector(' + JSON.stringify(s) + ').click()')
    await wait(330)
  }
  async function screen(name) {
    await wait(400)
    const stats = await js(
      "Array.from(document.querySelectorAll('main,.app,aside,.content,.modal')).map(x=>[x.className,x.scrollWidth-x.clientWidth,x.scrollHeight-x.clientHeight])",
    )
    console.log(name, stats)
    for (const [, dx] of stats) assert(dx < 4)
    const shot = await web.capturePage()
    assert(!shot.isEmpty())
    fs.writeFileSync('.test-' + name + '.png', shot.resize({ width: win.getBounds().width }).toPNG())
  }
  nativeTheme.themeSource = 'light'
  // Screenshots may be published in the README. Keep the machine name private.
  await js(
    "window.campus.invoke('state').then(({config}) => window.campus.invoke('prefs', {...config, name: 'Campus Mac'}))",
  )
  await web.insertCSS('* { animation: none !important; transition: none !important }')
  await wait(900)
  assert((await js('document.querySelector(".identity").innerText')).includes('Campus Mac'))
  assert((await js('document.body.innerText')).includes('局域网快传'))
  await screen('home')
  await click('header button')
  await screen('visible')
  await click('.modal button')
  await click('[data-page="1"]')
  await click('main .empty button')
  await screen('host')
  assert(await js("document.querySelector('.remember input')?.checked===false"))
  await click('.remember input')
  assert(await js("document.querySelector('.remember input')?.checked===true"))
  await click('.modal button')
  await click('[data-page="2"]')
  await screen('share')
  await click('[data-page="5"]')
  await click('.driveModes .tabs button:last-child')
  await screen('drive')
  assert((await js('document.querySelector("main").innerText')).includes('导入 OAuth'))
  await click('[data-page="3"]')
  await screen('history')
  await click('[data-page="4"]')
  await screen('settings')
  assert(tray && !tray.isDestroyed())
  const originalDialog = dialog.showMessageBoxSync
  let confirmations = 0
  dialog.showMessageBoxSync = () => {
    confirmations++
    return 0
  }
  try {
    const config = await js("window.campus.invoke('state').then(s=>s.config)")
    assert.equal(config.minimizeOnClose, true)
    const share = await js(
      "window.campus.invoke('share'," +
        JSON.stringify({
          ip: '127.0.0.1',
          paths: [require.resolve('../package.json')],
          minutes: 15,
          pin: false,
          once: false,
          sender: 'Test',
        }) +
        ')',
    )
    win.showInactive()
    await wait(300)
    win.close()
    await wait(700)
    assert.equal(confirmations, 0)
    assert(win.isMinimized())
    const bytes = await new Promise((resolve, reject) => {
      const req = require('node:https').request(
        share.url,
        { rejectUnauthorized: false, method: 'POST' },
        async (res) => {
          let text = ''
          for await (const chunk of res) text += chunk
          resolve(text)
        },
      )
      req.on('error', reject)
      req.end()
    })
    assert.equal(bytes, fs.readFileSync(require.resolve('../package.json'), 'utf8'))
    app.emit('second-instance')
    await wait(700)
    assert(win.isVisible() && !win.isMinimized())
    assert((await js('document.querySelector("header h1").textContent')) === '设置')
    app.quit()
    assert.equal(confirmations, 1)
    assert(!win.isDestroyed())
    await js("window.campus.invoke('prefs'," + JSON.stringify({ ...config, minimizeOnClose: false }) + ')')
    win.close()
    await wait(300)
    assert.equal(confirmations, 2)
    assert(!win.isDestroyed() && !win.isMinimized())
    await js("window.campus.invoke('prefs'," + JSON.stringify(config) + ')')
    console.log('Background share, restore, cancelled quit and close preference OK')
  } finally {
    dialog.showMessageBoxSync = originalDialog
    if (!win.isDestroyed()) {
      await js("window.campus.invoke('stop')")
      win.hide()
    }
  }
  nativeTheme.themeSource = 'dark'
  win.setSize(900, 640)
  await click('[data-page="0"]')
  await screen('dark')
  await click('main .content>.line>.btn')
  await screen('manual')
  await click('.modal button')
  // Exercise connected views and both transfer directions without opening a real account.
  const { ipcMain } = require('electron')
  const state = await js("window.campus.invoke('state')")
  state.drive = { connected: true, configured: true, pending: false }
  state.config.hosts = [{ id: 'lab', name: '实验室', user: 'demo', host: 'localhost', path: '.', port: 22 }]
  state.connected = ['lab']
  const root = '/Users/demo/Library/CloudStorage/GoogleDrive-campus@example.com/我的云端硬盘'
  const syncRequests = []

  const sent = []
  const folder = { path: 'folder', name: '研究资料', dir: true }
  const demo = [
    folder,
    { name: '论文', dir: true, path: 'papers' },
    { name: '项目备份', dir: true, path: 'archive' },
    { path: 'readme', name: 'README.md', size: 1840 },
    { path: 'notes', name: '实验记录.pdf', size: 4545530 },
    { path: 'zip', name: '数据集.zip', size: 1430455211 },
  ]
  ipcMain.removeHandler('campus')
  ipcMain.handle('campus', (_, method, arg) => {
    if (method === 'state') return state
    if (method === 'local')
      return {
        dir: '/Users/demo/Downloads',
        parent: '/Users/demo',
        rows: [
          { path: '/demo/photos', name: '照片', dir: true },
          { path: '/demo/docs', name: '文档', dir: true },
          { path: '/demo/model', name: 'model.zip', size: 93837482 },
          { path: '/demo/report', name: '学期报告.pdf', size: 1203821 },
        ],
      }
    if (method === 'syncRoots') return { roots: [root], root }
    if (method === 'syncList')
      return {
        dir: root,
        parent: null,
        label: 'Google Drive',
        rows: demo.map((x) => ({ ...x, path: root + '/' + x.name })),
      }
    if (method === 'list')
      return {
        dir: '/home/demo',
        parent: '/home',
        rows: demo.map((x) => ({ ...x, path: '/home/demo/' + x.name })),
      }
    if (method === 'syncTransfer') return syncRequests.push(arg)
    if (method === 'driveList') return { dir: arg, rows: arg === 'root' ? demo : [] }
    if (method === 'driveAbout')
      return {
        user: { emailAddress: 'campus@example.com' },
        storageQuota: { usage: 4074199276, limit: 16106127360 },
      }
    if (method === 'driveTransfer') return sent.push(arg)
    throw Error('Unexpected call: ' + method)
  })
  await wait(830)
  await click('[data-page="5"]')
  await click('.driveModes .tabs button:last-child')
  await screen('drive-dark')
  await click('.explorer:last-child .entry button[title="进入目录"]')
  assert((await js("document.querySelector('.drivePath').textContent")).includes(folder.name))
  await click('.explorer:last-child button[title="上级目录"]')
  nativeTheme.themeSource = 'light'
  win.setSize(1140, 776)
  await click('.explorer:last-child button[title="实验记录.pdf"]')
  await screen('drive-connected')
  await click('button[title="移到云端回收站"]')
  assert((await js("document.querySelector('.modal').innerText")).includes('实验记录.pdf'))
  await click('.modal button')
  await click('.explorer:last-child .line .btn')
  await click('.explorer:first-child button[title="model.zip"]')
  await click('.explorer:first-child .line .btn')
  assert.deepEqual(sent, [
    { paths: ['notes'], upload: false, dir: '/Users/demo/Downloads' },
    { paths: ['/demo/model'], upload: true, dir: 'root' },
  ])
  await js("document.querySelector('.toast')?.click()")
  await click('.driveModes .tabs button:first-child')
  await click('.explorer:last-child button[title="实验记录.pdf"]')
  await screen('sync')
  await click('button[title="删除 · Google Drive"]')
  assert((await js("document.querySelector('.modal').innerText")).includes('实验记录.pdf'))
  await click('.modal button')
  await click('button[title="新建文件夹 · 本机"]')
  assert(await js("!!document.querySelector('.modal input')"))
  await click('.modal button')
  await click('[data-page="1"]')
  await click('.explorer:last-child button[title="研究资料"]')
  await screen('server')
  await click('button[title="保存选中项目到同步目录"]')
  await screen('save')
  await click('.modal .btn.primary')
  assert.deepEqual(syncRequests, [
    { id: 'lab', paths: ['/home/demo/研究资料'], root, dir: root, upload: true, includeHidden: false },
  ])
}
