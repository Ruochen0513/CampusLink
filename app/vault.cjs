const fs = require('node:fs')
const path = require('node:path')
const { randomUUID, createHash } = require('node:crypto')

class Vault {
  constructor(dir, storage, platform = process.platform) {
    Object.assign(this, { dir, storage, platform })
  }
  async available() {
    try {
      if (!(await this.storage.isAsyncEncryptionAvailable())) return false
      return (
        this.platform !== 'linux' ||
        ['gnome_libsecret', 'kwallet', 'kwallet5', 'kwallet6'].includes(
          this.storage.getSelectedStorageBackend(),
        )
      )
    } catch {
      return false
    }
  }
  file(key) {
    return path.join(this.dir, createHash('sha256').update(key).digest('hex') + '.bin')
  }
  has(key) {
    return fs.existsSync(this.file(key))
  }
  async get(key) {
    if (!this.has(key)) return null
    if (!(await this.available())) throw Error('系统密钥库不可用，请解锁密钥库后重试')
    try {
      const { result } = await this.storage.decryptStringAsync(fs.readFileSync(this.file(key)))
      const record = JSON.parse(result)
      if (record.key !== key) throw Error()
      return record.value
    } catch {
      throw Error('无法解密已存凭据，请重新输入或移除凭据')
    }
  }
  async put(key, value) {
    if (!(await this.available())) throw Error('系统密钥库不可用，未保存凭据')
    const bytes = await this.storage.encryptStringAsync(JSON.stringify({ key, value }))
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 })
    const temp = path.join(this.dir, randomUUID() + '.tmp')
    try {
      fs.writeFileSync(temp, bytes, { mode: 0o600, flag: 'wx' })
      fs.renameSync(temp, this.file(key))
    } finally {
      fs.rmSync(temp, { force: true })
    }
  }
  remove(key) {
    fs.rmSync(this.file(key), { force: true })
  }
}

const sshKey = (h) => 'ssh:' + h.id
const binding = (h, fp) => JSON.stringify([h.host, h.port, h.user, fp])
async function login(ssh, vault, cfg, h, { secret, remember, useSaved }) {
  const key = sshKey(h)
  const identity = () => binding(h, cfg.keys[h.host + ':' + h.port])
  if (h.auth === 'password' && !secret) {
    const saved = useSaved && (await vault.get(key))
    if (!saved || saved.identity !== identity()) throw Error('请为此主机和用户输入密码')
    secret = saved.password
  }
  const listing = await ssh.connect(h, secret)
  try {
    if (h.auth === 'password' && remember) {
      await vault.put(key, { identity: identity(), password: secret })
    } else vault.remove(key)
    return listing
  } catch {
    ssh.disconnect(h.id)
    throw Error('无法更新系统密钥库，请解锁后重试，或取消勾选保存密码')
  }
}
module.exports = { Vault, sshKey, login }
