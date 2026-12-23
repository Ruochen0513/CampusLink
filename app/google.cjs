const http = require('node:http')
const { randomBytes, createHash } = require('node:crypto')
const { once } = require('node:events')
const scope = 'https://www.googleapis.com/auth/drive'
const random = () => randomBytes(32).toString('base64url')

function desktopClient(raw) {
  let client
  try {
    client = JSON.parse(raw).installed
  } catch {}
  if (
    !/^[\w.-]+\.apps\.googleusercontent\.com$/.test(client?.client_id) ||
    typeof client?.client_secret !== 'string' ||
    !client.client_secret
  )
    throw Error('请选择 Google Cloud 下载的「桌面应用」OAuth 客户端 JSON')
  return { client_id: client.client_id, client_secret: client.client_secret }
}

async function authorize(client, open, signal) {
  const state = random(),
    verifier = random()
  const server = http.createServer()
  const { promise, resolve, reject } = Promise.withResolvers()
  const stop = () => reject(Error('已取消 Google 授权或授权超时'))
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const redirect_uri = 'http://127.0.0.1:' + server.address().port + '/'
    server.on('request', (req, res) => {
      let url
      try {
        url = new URL(req.url, redirect_uri)
      } catch {}
      if (
        req.method !== 'GET' ||
        url?.href.split('?')[0] !== redirect_uri ||
        url.searchParams.get('state') !== state ||
        req.headers.host !== new URL(redirect_uri).host
      ) {
        res.writeHead(400).end()
        return
      }
      const code = url.searchParams.get('code')
      res.writeHead(200, {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        Connection: 'close',
      })
      res.end(code ? '请返回 CampusLink 查看 Google Drive 连接结果。' : '授权未完成，请返回 CampusLink。')
      if (!code) reject(Error('未获得 Google Drive 授权'))
      else resolve({ code, code_verifier: verifier, redirect_uri, grant_type: 'authorization_code' })
    })
    signal.throwIfAborted()
    signal.addEventListener('abort', stop, { once: true })
    const query = new URLSearchParams({
      client_id: client.client_id,
      redirect_uri,
      response_type: 'code',
      scope,
      access_type: 'offline',
      prompt: 'consent select_account',
      state,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    })
    Promise.resolve(open('https://accounts.google.com/o/oauth2/v2/auth?' + query)).catch(reject)
    return await promise
  } finally {
    signal.removeEventListener('abort', stop)
    server.close()
    server.closeAllConnections()
  }
}

class Google {
  constructor(vault, open, request = fetch) {
    Object.assign(this, { vault, open, request })
    this.session = null
    this.pending = null
  }
  state() {
    return {
      configured: this.vault.has('google-client'),
      connected: !!this.session || this.vault.has('google-refresh'),
      pending: !!this.pending,
    }
  }
  async configure(json) {
    if (this.pending || this.state().connected) throw Error('请先取消授权或退出账号')
    await this.vault.put('google-client', desktopClient(json))
  }
  async token(client, params, signal) {
    const response = await this.request('https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({ ...client, ...params }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      redirect: 'error',
    })
    const data = await response.json()
    if (!response.ok || !data.access_token) {
      if (data.error === 'invalid_grant' && params.refresh_token && !signal.aborted) this.logout()
      throw Error(
        data.error === 'invalid_client'
          ? 'Google 客户端无效，请重新导入配置'
          : 'Google 授权无效或已过期，请重新连接',
      )
    }
    if (data.scope && !data.scope.split(' ').includes(scope))
      throw Error('需要 Google Drive 完整访问权限，请重新授权')
    return {
      access: data.access_token,
      expires: Date.now() + Number(data.expires_in || 3600) * 1000,
      refresh: data.refresh_token,
    }
  }
  async connect() {
    if (this.pending || this.state().connected) throw Error('已连接或正在授权')
    const controller = (this.pending = new AbortController())
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(180000)])
    try {
      const client = await this.vault.get('google-client')
      if (!client) throw Error('请先导入桌面 OAuth 配置')
      const params = await authorize(client, this.open, signal)
      const token = await this.token(client, params, signal)
      signal.throwIfAborted()
      if (!token.refresh) throw Error('未取得离线访问权限，请重新授权')
      await this.vault.put('google-refresh', token.refresh)
      if (signal.aborted) {
        this.vault.remove('google-refresh')
        return
      }
      this.session = { controller: new AbortController(), ...token }
    } finally {
      this.pending = null
    }
  }
  cancel() {
    this.pending?.abort()
  }
  logout() {
    this.cancel()
    if (this.session) {
      this.session.controller.abort()
      delete this.session.access
      delete this.session.refresh
    }
    this.session = null
    this.vault.remove('google-refresh')
  }
  current() {
    if (!this.session && this.state().connected) this.session = { controller: new AbortController() }
    if (!this.session) throw Error('请先连接 Google Drive')
    return this.session
  }
  async refresh(s) {
    const config = await this.vault.get('google-client'),
      refresh = await this.vault.get('google-refresh')
    if (!config || !refresh) throw Error('请重新授权 Google Drive')
    Object.assign(
      s,
      await this.token(config, { refresh_token: refresh, grant_type: 'refresh_token' }, s.controller.signal),
    )
  }
  async send(s, url, opts = {}) {
    const target = new URL(url)
    if (target.origin !== 'https://www.googleapis.com' || !/^\/(upload\/)?drive\/v3\//.test(target.pathname))
      throw Error('无效的 Google Drive 地址')
    for (let i = 0; i < 2; i++) {
      if (s !== this.session) throw Error('Google 账号已退出，请重新选择文件')
      if (!s.access || s.expires < Date.now() + 60000) {
        s.refreshing ??= this.refresh(s).finally(() => {
          s.refreshing = null
        })
        await s.refreshing
      }
      const access = s.access
      const signal = AbortSignal.any([
        s.controller.signal,
        AbortSignal.timeout(180000),
        ...(opts.signal ? [opts.signal] : []),
      ])
      const r = await this.request(url, {
        ...opts,
        headers: { ...opts.headers, Authorization: 'Bearer ' + access },
        redirect: 'manual',
        signal,
      })
      if (r.status === 401 && i === 0) {
        if (s.access === access) s.access = null
        continue
      }
      if (r.ok || (r.status === 308 && opts.method === 'PUT')) return r
      const reason = (await r.json().catch(() => ({})))?.error?.errors?.[0]?.reason
      const msg = {
        accessNotConfigured: '请在 Google Cloud 项目中启用 Google Drive API',
        storageQuotaExceeded: 'Google 存储空间不足',
        exportSizeLimitExceeded: '此 Google 文档超过导出大小限制',
      }
      throw Object.assign(
        Error(
          msg[reason] ||
            {
              401: '请重新登录 Google Drive',
              403: '无权限或已超过 Google API 配额',
              404: '云端项目不存在或上传会话已过期',
              429: '请求过于频繁，请稍后重试',
            }[r.status] ||
            'Google Drive 请求失败 · ' + r.status,
        ),
        { status: r.status },
      )
    }
  }
}
module.exports = { Google, desktopClient, authorize }
