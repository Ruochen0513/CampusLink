const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { validName } = require('./files.cjs')
const { local, copyTree } = require('./sftp.cjs')

const driveNames = ['我的云端硬盘', 'My Drive', '我的雲端硬碟', '我的云端硬碟', '我的雲端硬盤', '我的云盘']
async function desktopRoots(home = os.homedir(), platform = process.platform) {
  const bases = []
  if (platform === 'darwin') {
    const storage = path.join(home, 'Library', 'CloudStorage')
    for (const name of await fs.readdir(storage).catch(() => [])) {
      if (/^GoogleDrive-/i.test(name)) bases.push(path.join(storage, name))
    }
    bases.push('/Volumes/GoogleDrive', '/Volumes/Google Drive')
  }
  if (platform === 'win32') bases.push('G:\\')
  if (platform === 'darwin' || platform === 'win32') bases.push(path.join(home, 'Google Drive'))
  const roots = []
  for (const base of bases) {
    for (const name of driveNames) {
      const candidate = path.join(base, name)
      const real = await fs.realpath(candidate).catch(() => null)
      if (real && (await fs.stat(real).catch(() => null))?.isDirectory()) {
        roots.push(real)
        break
      }
    }
  }
  return [...new Set(roots)]
}
function inside(root, target) {
  const rel = path.relative(root, target)
  return !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
}
async function directory(dir) {
  if (!path.isAbsolute(dir)) throw Error('请选择有效的绝对路径')
  const real = await fs.realpath(dir)
  if (!(await fs.stat(real)).isDirectory()) throw Error('所选位置不是目录')
  return real
}
class SyncFolders {
  constructor(cfg, tasks, save, detect = desktopRoots) {
    Object.assign(this, { cfg, tasks, save, detect })
    this.roots = []
  }
  async discover() {
    const roots = await this.detect()
    if (this.cfg.manualSyncRoot) {
      const manual = await directory(this.cfg.manualSyncRoot).catch(() => null)
      if (manual === this.cfg.manualSyncRoot && !roots.includes(manual)) roots.push(manual)
    }
    this.roots = roots
    const preferred = this.cfg.syncRoot
    // Never silently switch a missing account to a different user's Drive.
    return {
      roots,
      root: preferred ? (roots.includes(preferred) ? preferred : '') : roots.length === 1 ? roots[0] : '',
      missing: !!preferred && !roots.includes(preferred),
    }
  }
  async select(root, manual = false) {
    const real = await directory(root)
    if (real === path.parse(real).root || real === os.homedir())
      throw Error('请选择 Google Drive 中的同步文件夹')
    if (manual) {
      this.cfg.manualSyncRoot = real
      if (!this.roots.includes(real)) this.roots.push(real)
    } else if (!this.roots.includes(real)) throw Error('请重新选择同步目录')
    this.cfg.syncRoot = real
    this.save()
    return real
  }
  async check(root, dir) {
    if (!this.roots.includes(root)) throw Error('请重新选择 Google Drive 同步目录')
    if ((await directory(root)) !== root) throw Error('同步目录位置已改变，请重新选择')
    const real = await directory(dir)
    if (!inside(root, real)) throw Error('不能在同步目录外操作')
    return real
  }
  async list({ root, dir }) {
    const real = await this.check(root, dir)
    const listing = await local(real)
    return {
      ...listing,
      parent: real === root ? null : listing.parent,
      label: ['Google Drive', path.relative(root, real).split(path.sep).join(' / ')]
        .filter(Boolean)
        .join(' / '),
    }
  }
  async transfer({ root, dir, upload, paths, id, includeHidden = false }, ssh) {
    if (!Array.isArray(paths) || !paths.length) throw Error('请先选择文件')
    if (id && !upload) throw Error('服务器转存需要指定同步目录')
    const validate = async () => {
      if (upload) await this.check(root, dir)
      else for (const src of paths) await this.check(root, path.dirname(src))
      if (!id) {
        const target = await directory(dir)
        for (const src of paths) {
          const real = await fs.realpath(src)
          if (inside(real, target) || path.dirname(real) === target)
            throw Error('请选择不同的目标位置，不能复制到自身或子目录')
        }
      }
    }
    await validate()
    if (id) return ssh.enqueue(id, false, paths, dir, validate, includeHidden)
    return copyTree({
      tasks: this.tasks,
      config: this.cfg,
      paths,
      dir,
      validate,
      route: upload ? '本机 → Google Drive 同步目录' : 'Google Drive 同步目录 → 本机',
      kind: upload ? 'sync' : 'localCopy',
    })
  }
}
async function editLocal({ dir, action, name, names }, trash) {
  const parent = await directory(dir)
  if (action === 'mkdir') {
    const created = path.join(parent, validName(name))
    await fs.mkdir(created)
    return created
  }
  if (action !== 'trash' || !Array.isArray(names) || !names.length) throw Error('请先选择文件')
  const entries = names.map((n) => {
    if (!n || n === '.' || n === '..' || path.basename(n) !== n || n.includes('\0')) throw Error('文件名无效')
    return path.join(parent, n)
  })
  for (const entry of entries) {
    const stat = await fs.lstat(entry)
    if (!stat.isFile() && !stat.isDirectory()) throw Error('不支持此类型的项目')
  }
  for (const entry of entries) await trash(entry)
}
module.exports = { SyncFolders, desktopRoots, editLocal, inside }
