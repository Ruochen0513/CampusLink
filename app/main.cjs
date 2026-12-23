const { Vault, login, sshKey } = require('./vault.cjs')
const { Google } = require('./google.cjs')
const { SyncFolders, editLocal } = require('./sync.cjs')
const { Drive } = require('./drive.cjs')
const {
  app,
  safeStorage,
  BrowserWindow,
  dialog,
  ipcMain,
  shell,
  clipboard,
  Notification,
  Menu,
  Tray,
  nativeImage,
} = require('electron')
const fs = require('node:fs'),
  os = require('node:os'),
  path = require('node:path'),
  { randomUUID } = require('node:crypto')
const { Lan, identity } = require('./lan.cjs'),
  { Share } = require('./share.cjs')
const { Tasks, describe } = require('./files.cjs'),
  { Sftp, local } = require('./sftp.cjs')
const check = process.argv.includes('--check-startup')
const smoke = check || (!app.isPackaged && process.env.CAMPUS_UI_TEST === '1')
if (smoke) app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'campus-ui-')))
let win,
  tray,
  lan,
  web,
  ssh,
  google,
  tmp,
  quitting = false
function restoreWindow() {
  if (!win || win.isDestroyed() || quitting) return
  if (process.platform === 'darwin' && app.isHidden()) app.show()
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}
function installTray() {
  const icon = nativeImage.createFromPath(path.join(__dirname, '../dist/CampusLink.png'))
  if (icon.isEmpty()) throw Error('缺少托盘图标')
  tray = new Tray(icon.resize({ width: process.platform === 'darwin' ? 20 : 32 }))
  tray.setToolTip('CampusLink')
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '显示 CampusLink', click: restoreWindow },
      { type: 'separator' },
      { label: '退出 CampusLink', click: () => app.quit() },
    ]),
  )
  if (process.platform !== 'darwin') tray.on('click', restoreWindow)
}
function ips() {
  if (smoke) return ['127.0.0.1']
  const addresses = Object.entries(os.networkInterfaces()).flatMap(([name, rows]) =>
    rows.filter((i) => i.family === 'IPv4' && !i.internal).map((i) => ({ name, ip: i.address })),
  )
  return addresses
    .sort((a, b) => +/^utun|^tun|^bridge/.test(a.name) - +/^utun|^tun|^bridge/.test(b.name))
    .map((i) => i.ip)
}
async function boot() {
  const data = app.getPath('userData'),
    file = path.join(data, 'settings.json')
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'campuslink-'))
  const cfg = {
    name: os.hostname().replace(/\.local$/, ''),
    save: path.join(app.getPath('downloads'), 'CampusLink'),
    notify: true,
    minimizeOnClose: true,
    conflict: 'copy',
    trusted: {},
    hosts: [],
    keys: {},
    history: [],
    ...(fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}),
  }
  cfg.visibility = 'hidden'
  cfg.until = 0
  const save = () => {
    fs.writeFileSync(file + '.new', JSON.stringify(cfg), { mode: 0o600 })
    fs.renameSync(file + '.new', file)
  }
  const tasks = new Tasks(cfg.history, (t) => {
    cfg.history = tasks
      .list()
      .filter((t) => t.status === 'done')
      .slice(0, 80)
    save()
    if (t?.status === 'done' && cfg.notify && !win?.isFocused() && Notification.isSupported()) {
      const notice = new Notification({
        title: t.kind === 'sync' ? '同步目录写入完成，请在 Google Drive 查看同步状态' : '传输完成',
        body: t.name,
      })
      notice.on('click', restoreWindow)
      notice.show()
    }
  })
  const pair = await identity(data)
  lan = new Lan(pair, cfg, tasks, tmp, save)
  lan.onInvite = () => {
    if (cfg.notify && !win?.isFocused() && Notification.isSupported()) {
      const notice = new Notification({ title: 'CampusLink', body: '收到文件请求，请打开收件箱确认。' })
      notice.on('click', restoreWindow)
      notice.show()
    }
  }
  web = new Share(pair, tmp, tasks)
  await lan
    .open(smoke ? '127.0.0.1' : '0.0.0.0', smoke ? 0 : 53318, !smoke)
    .catch((e) => (lan.warning = '快传服务不可用 · ' + e.message))
  ssh = new Sftp(tasks, cfg, async (h, fp) => {
    const addr = h.host + ':' + h.port
    if (cfg.keys[addr]) {
      if (cfg.keys[addr] !== fp) throw Error('服务器指纹已改变，已取消连接。请向管理员核实。')
      return true
    }
    const { response } = await dialog.showMessageBox(win, {
      type: 'question',
      message: '确认 SSH 主机指纹',
      detail: addr + '\n' + fp + '\n请与服务器管理员核对，确认无误后再连接。',
      buttons: ['取消', '信任并连接'],
      defaultId: 0,
      cancelId: 0,
    })
    if (response !== 1) return false
    cfg.keys[addr] = fp
    save()
    return true
  })
  const vault = new Vault(path.join(data, 'vault'), safeStorage)
  google = new Google(vault, (url) => shell.openExternal(url))
  const drive = new Drive(google, tasks, cfg)
  const sync = new SyncFolders(cfg, tasks, save, smoke ? async () => [] : undefined)
  const api = {
    syncRoots: () => sync.discover(),
    syncSelect: (root) => sync.select(root),
    syncPick: async () => {
      const { filePaths } = await dialog.showOpenDialog(win, {
        title: '选择 Google Drive 桌面端已同步的文件夹',
        properties: ['openDirectory'],
      })
      if (!filePaths.length) return null
      return sync.select(filePaths[0], true)
    },
    syncList: (opts) => sync.list(opts),
    syncTransfer: (opts) => sync.transfer(opts, ssh),
    fileEdit: async (opts) => {
      if (opts.id) return ssh.edit(opts.id, opts)
      if (opts.root) await sync.check(opts.root, opts.dir)
      return editLocal(opts, (file) => shell.trashItem(file))
    },
    driveConfig: async () => {
      const { filePaths } = await dialog.showOpenDialog(win, {
        title: '导入 Google 桌面应用 OAuth 配置',
        properties: ['openFile'],
        filters: [{ name: '桌面 OAuth 客户端', extensions: ['json'] }],
      })
      if (!filePaths.length) return false
      const file = filePaths[0]
      if (fs.statSync(file).size > 65536) throw Error('文件过大，请选择桌面 OAuth 配置')
      await google.configure(fs.readFileSync(file, 'utf8'))
      return true
    },
    driveGuide: () =>
      shell.openExternal('https://console.cloud.google.com/apis/library/drive.googleapis.com'),
    driveClients: () => shell.openExternal('https://console.cloud.google.com/auth/clients'),
    driveConnect: () => google.connect(),
    driveCancel: () => google.cancel(),
    driveLogout: (forget) => {
      if (tasks.items.some((t) => t.kind === 'drive' && ['running', 'paused', 'waiting'].includes(t.status)))
        throw Error('请先完成或取消 Google Drive 传输')
      google.logout()
      if (forget) vault.remove('google-client')
    },
    driveAbout: () => drive.about(),
    driveList: (dir) => drive.list(dir),
    driveTransfer: (request) => drive.enqueue(request),
    driveEdit: (request) => drive.edit(request),
    forgetPassword: (id) => vault.remove(sshKey({ id })),

    state: () => ({
      platform: process.platform,
      drive: google.state(),
      config: {
        name: cfg.name,
        save: cfg.save,
        notify: cfg.notify,
        minimizeOnClose: cfg.minimizeOnClose,
        conflict: cfg.conflict,
        visibility: cfg.visibility,
        until: cfg.until,
        trusted: cfg.trusted,
        hosts: cfg.hosts.map((h) => ({ ...h, hasPassword: h.auth === 'password' && vault.has(sshKey(h)) })),
      },
      ips: ips(),
      port: lan.port,
      warning: lan.warning,
      peers: [...lan.peers.values()],
      inbox: lan.inbox(),
      share: web.active,
      fp: pair.fp,
      connected: [...ssh.connections.keys()],
      tasks: tasks.list(),
    }),
    refresh: () => {
      lan.browser?.update()
    },
    prefs: ({ name, save: dir, conflict, notify, minimizeOnClose = cfg.minimizeOnClose }) => {
      if (!name.trim() || !path.isAbsolute(dir)) throw Error('请检查设备名与保存目录')
      Object.assign(cfg, { name: name.trim().slice(0, 48), save: dir, conflict, notify, minimizeOnClose })
      save()
      lan.advertise()
    },
    quit: () => app.quit(),
    visibility: (mode) => {
      cfg.visibility = mode
      cfg.until = Date.now() + 600000
      lan.advertise()
    },
    forget: (fp) => {
      delete cfg.trusted[fp]
      save()
    },
    pick: async (kind) => {
      const properties =
        kind === 'dir'
          ? ['openDirectory', 'createDirectory']
          : kind === 'folder'
            ? ['openDirectory', 'multiSelections']
            : kind === 'key'
              ? ['openFile']
              : ['openFile', 'multiSelections']
      const { filePaths } = await dialog.showOpenDialog(win, { properties })
      return filePaths
    },
    files: (paths) => Promise.all(paths.map(describe)),
    offer: ({ target, paths }) => lan.offer(target, paths),
    confirm: ({ id, yes, trust }) => {
      lan.confirm(id, yes, trust)
    },
    decide: ({ id, yes, trust, dir }) => lan.decide(id, yes, trust, dir),
    share: (opts) => {
      if (!ips().includes(opts.ip)) throw Error('请选择有效网卡')
      return web.start({ ...opts, sender: cfg.name })
    },
    stop: () => web.stop(),
    copy: (text) => clipboard.writeText(text),
    preview: () => {
      if (web.active) return shell.openExternal(web.active.url)
    },
    task: ({ id, action }) => tasks.act(id, action),
    reveal: (id) => {
      const t = tasks.items.find((x) => x.id === id)
      if (t?.location) shell.showItemInFolder(t.location)
    },
    clean: () => {
      tasks.items = tasks.items.filter((t) => !['done', 'cancelled'].includes(t.status))
      tasks.change()
    },
    local: (dir) => local(dir || app.getPath('downloads')),
    list: ({ id, dir }) => ssh.list(id, dir),
    transfer: ({ id, upload, paths, dir }) => ssh.enqueue(id, upload, paths, dir),
    disconnect: (id) => ssh.disconnect(id),
    deleteHost: (id) => {
      ssh.disconnect(id)
      vault.remove(sshKey({ id }))
      cfg.hosts = cfg.hosts.filter((h) => h.id !== id)
      save()
    },
    connect: async ({ profile, secret, remember, useSaved }) => {
      const { host, name, user, path: dir, key, auth, id } = profile,
        port = Number(profile.port)
      if (!host?.trim() || !user?.trim() || !Number.isInteger(port) || port < 1 || port > 65535)
        throw Error('请填写正确的主机、用户名与端口')
      const h = {
        host: host.trim(),
        name: name?.trim() || host,
        user: user.trim(),
        path: dir,
        key,
        auth,
        id: id || randomUUID(),
        port,
      }
      const listing = await login(ssh, vault, cfg, h, { secret, remember, useSaved })
      cfg.hosts = [h, ...cfg.hosts.filter((x) => x.id !== h.id)]
      save()
      return { id: h.id, listing }
    },
  }
  ipcMain.handle('campus', async (event, method, arg) => {
    if (
      event.sender !== win.webContents ||
      event.senderFrame !== win.webContents.mainFrame ||
      !Object.hasOwn(api, method)
    )
      throw Error('无效操作')
    return api[method](arg)
  })
  const mac = process.platform === 'darwin'
  win = new BrowserWindow({
    width: 1140,
    height: 776,
    minWidth: 890,
    minHeight: 630,
    show: false,
    title: 'CampusLink',
    ...(mac
      ? {
          titleBarStyle: 'hiddenInset',
          trafficLightPosition: { x: 24, y: 23 },
          vibrancy: 'sidebar',
          visualEffectState: 'active',
          backgroundColor: '#00000000',
        }
      : { backgroundColor: '#edf2fc', autoHideMenuBar: true }),
    webPreferences: {
      backgroundThrottling: !smoke,
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  })
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (e) => e.preventDefault())
  win.webContents.on('will-attach-webview', (e) => e.preventDefault())
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(mac
        ? [{ role: 'appMenu' }]
        : [
            {
              label: '文件',
              submenu: [{ label: '退出 CampusLink', accelerator: 'Ctrl+Q', click: () => app.quit() }],
            },
          ]),
      { role: 'editMenu' },
      { role: 'windowMenu' },
    ]),
  )
  if (!check) {
    try {
      installTray()
    } catch (e) {
      // Some Linux desktops have no tray. A minimized window remains in the taskbar.
      console.warn('系统托盘不可用', e.message)
    }
  }
  app.on('activate', restoreWindow)
  win.on('session-end', () => {
    quitting = true
  })
  app.on('before-quit', (e) => {
    if (quitting) return
    if (
      web.active ||
      web.preparing ||
      tasks.items.some((t) => ['running', 'paused', 'waiting'].includes(t.status))
    ) {
      restoreWindow()
      if (
        dialog.showMessageBoxSync(win, {
          type: 'warning',
          message: '退出将中断传输和分享',
          detail: '如需继续传输，请选择「取消」并最小化窗口。',
          buttons: ['取消', '退出'],
          defaultId: 0,
          cancelId: 0,
        }) !== 1
      ) {
        e.preventDefault()
        return
      }
    }
    quitting = true
  })
  win.on('close', (e) => {
    if (quitting) return
    e.preventDefault()
    if (!cfg.minimizeOnClose) {
      // Start a normal quit after the current native close event has finished.
      setImmediate(() => app.quit())
    } else if (mac && win.isFullScreen()) {
      app.hide()
    } else {
      win.minimize()
    }
  })

  await win.loadFile(path.join(__dirname, '../dist/index.html'))
  if (check) {
    await new Promise((resolve) => setTimeout(resolve, 900))
    if (
      !lan.port ||
      !(await win.webContents.executeJavaScript(
        "document.querySelector('header h1')?.textContent==='局域网快传'",
      ))
    )
      throw Error('启动检查失败')
    console.log('CampusLink startup OK')
    app.quit()
  } else if (smoke) {
    await require('../scripts/smoke.cjs')(win, tray)
    app.quit()
  } else win.show()
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', restoreWindow)
  app
    .whenReady()
    .then(boot)
    .catch((e) => {
      console.error(e)
      if (!smoke) dialog.showErrorBox('CampusLink 启动失败', e.message)
      app.exit(1)
    })
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => {
    tray?.destroy()
    google?.cancel()
    lan?.close()
    web?.stop()
    if (ssh) for (const id of ssh.connections.keys()) ssh.disconnect(id)
    if (tmp) fs.rmSync(tmp, { force: true, recursive: true })
  })
}
