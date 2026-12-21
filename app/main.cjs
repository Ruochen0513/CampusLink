const { app, BrowserWindow, dialog, ipcMain, shell, clipboard, Notification, Menu } = require('electron')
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
  lan,
  web,
  ssh,
  tmp,
  quitting = false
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
    if (t?.status === 'done' && cfg.notify && !win?.isFocused() && Notification.isSupported())
      new Notification({ title: '传输完成', body: t.name }).show()
  })
  const pair = await identity(data)
  lan = new Lan(pair, cfg, tasks, tmp, save)
  lan.onInvite = () => {
    if (cfg.notify && !win?.isFocused() && Notification.isSupported()) {
      const notice = new Notification({ title: 'CampusLink', body: '收到文件请求，请打开收件箱确认。' })
      notice.on('click', () => win?.show())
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
  const api = {
    state: () => ({
      platform: process.platform,
      config: {
        name: cfg.name,
        save: cfg.save,
        notify: cfg.notify,
        conflict: cfg.conflict,
        visibility: cfg.visibility,
        until: cfg.until,
        trusted: cfg.trusted,
        hosts: cfg.hosts,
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
    prefs: ({ name, save: dir, conflict, notify }) => {
      if (!name.trim() || !path.isAbsolute(dir)) throw Error('请检查设备名与保存目录')
      Object.assign(cfg, { name: name.trim().slice(0, 48), save: dir, conflict, notify })
      save()
      lan.advertise()
    },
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
      cfg.hosts = cfg.hosts.filter((h) => h.id !== id)
      save()
    },
    connect: async ({ profile, secret }) => {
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
      const listing = await ssh.connect(h, secret)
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
      ...(mac ? [{ role: 'appMenu' }] : []),
      { role: 'editMenu' },
      { role: 'windowMenu' },
    ]),
  )
  win.on('close', (e) => {
    if (
      !smoke &&
      !quitting &&
      (web.active || tasks.items.some((t) => ['running', 'paused', 'waiting'].includes(t.status)))
    ) {
      if (
        dialog.showMessageBoxSync(win, {
          type: 'warning',
          message: '关闭将中断传输和分享',
          buttons: ['继续使用', '退出'],
          cancelId: 0,
        }) === 0
      )
        e.preventDefault()
      else quitting = true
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
    await require('../scripts/smoke.cjs')(win)
    app.quit()
  } else win.show()
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    win?.show()
    win?.focus()
  })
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
    lan?.close()
    web?.stop()
    if (ssh) for (const id of ssh.connections.keys()) ssh.disconnect(id)
    if (tmp) fs.rmSync(tmp, { force: true, recursive: true })
  })
}
