import { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeftRight,
  ArrowUpRight,
  ArrowDownUp,
  Send,
  Plus,
  Wifi,
  Folder,
  FolderOpen,
  Monitor,
  Laptop,
  Link2,
  Settings2,
  ShieldCheck,
  RefreshCw,
  ChevronDown,
  ChevronRight,
  Server,
  Inbox,
  X,
  Check,
  Copy,
  ExternalLink,
  EyeOff,
  Radio,
  LoaderCircle,
  HardDrive,
  Cloud,
} from 'lucide-react'
import { api, Button, Modal, Field, FileList, FolderArt, History, Task, fmt } from './common'
import { ServerPage } from './servers'
import { CloudPage } from './sync'
import { Wallpaper } from './wallpaper'
import './theme.css'

const pages = [
  ['局域网快传', Radio],
  ['服务器文件', Server],
  ['浏览器分享', Link2],
  ['传输任务', ArrowDownUp],
  ['设置', Settings2],
  ['Google Drive', Cloud],
]
const modes = { hidden: '隐身', trusted: '仅可信设备', all: '所有人可见' }
function App() {
  const [s, set] = useState(null),
    [page, pageTo] = useState(0),
    [modal, show] = useState(''),
    [msg, say] = useState(''),
    [busy, wait] = useState(''),
    [saved, focusHost] = useState(null),
    [files, select] = useState([]),
    [chosen, choose] = useState(null)
  const timer = useRef(),
    seq = useRef(0)
  function toast(m) {
    say(m)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => say(''), 4700)
  }
  async function poll() {
    const id = ++seq.current
    const next = await api('state')
    if (id === seq.current) set(next)
  }
  function error(e) {
    let m = e.message.replace(/^Error invoking remote method .+?: (Error: )?/, '')
    if (m.includes('ECONNREFUSED')) m = '连接被拒绝，请确认对方已打开客户端并检查端口'
    if (m.includes('ETIMEDOUT')) m = '连接超时，校园网可能限制设备互访'
    if (m.includes('authentication methods failed')) m = 'SSH 认证失败，请检查账号、密码或密钥'
    toast(m)
  }
  async function run(fn, title = '') {
    if (title) wait(title)
    try {
      await fn()
      await poll()
    } catch (e) {
      error(e)
    } finally {
      if (title) wait('')
    }
  }
  const act = (m, a) => run(() => api(m, a))
  useEffect(() => {
    poll().catch(error)
    const interval = setInterval(() => poll().catch(error), 700)
    return () => clearInterval(interval)
  }, [])
  if (!s)
    return (
      <div className="empty splash">
        <LoaderCircle className="spin" />
        {msg || '正在打开 CampusLink'}
      </div>
    )
  const cfg = s.config,
    active = s.tasks.filter((t) => ['running', 'waiting', 'paused'].includes(t.status))
  function go(i, h = null) {
    pageTo(i)
    show('')
    focusHost(h ? { id: h, stamp: Date.now() } : null)
  }
  const nav = (i) => {
    const [name, Icon] = pages[i]
    return (
      <button
        data-page={i}
        key={name}
        className={'nav ' + (page === i ? 'selected' : '')}
        onClick={() => go(i)}
      >
        <span className="navIcon">
          <Icon />
        </span>
        <span>{name}</span>
        {i === 3 && !!active.length && <i>{active.length}</i>}
      </button>
    )
  }
  const props = { s, go, show, run, act, toast, modal, files, select, chosen, choose, page }
  return (
    <div
      className={'app ' + s.platform}
      onPointerMove={(e) => {
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
        const el = e.target.closest('button:not(.flat),.drop,.cloudSetup')
        if (!el) return
        const box = el.getBoundingClientRect()
        el.style.setProperty('--shine', ((e.clientX - box.left) / box.width) * 100 + '%')
      }}
    >
      <Wallpaper />
      <aside>
        <div className="brand">
          <span className="logo">
            <ArrowLeftRight />
          </span>
          CampusLink
        </div>
        <nav>{[0, 1, 2, 5, 3].map(nav)}</nav>
        <div className="favorites">
          <div className="line">
            <small>常用服务器</small>
            <Button
              icon={Plus}
              style="flat"
              title="添加服务器"
              onClick={() => {
                go(1)
                show('add')
              }}
            />
          </div>
          {cfg.hosts.map((h) => (
            <button className="nav" key={h.id} onClick={() => go(1, h.id)}>
              <HardDrive />
              <span className="cut">{h.name}</span>
              <i className={'dot ' + (s.connected.includes(h.id) ? 'online' : '')} />
            </button>
          ))}
          {!cfg.hosts.length && (
            <button
              className="addServer"
              onClick={() => {
                go(1)
                show('add')
              }}
            >
              <Plus size={15} />
              添加 SSH 服务器
            </button>
          )}
        </div>
        <div className="sidebottom">
          {nav(4)}
          <button className="identity" onClick={() => show('network')}>
            <span className="avatar">
              <Laptop />
            </span>
            <div className="grow">
              <b className="cut">{cfg.name}</b>
              <small>{s.ips[0] || '未连接网络'}</small>
            </div>
            <ChevronRight size={14} />
          </button>
        </div>
      </aside>
      <main>
        <header className="line">
          <h1>{pages[page][0]}</h1>
          <div className="row toolbar">
            {page === 0 && (
              <Button icon={cfg.visibility === 'hidden' ? EyeOff : Wifi} onClick={() => show('network')}>
                <span>
                  {cfg.visibility === 'hidden' ? '隐身 · 开启接收' : modes[cfg.visibility]}
                  {cfg.visibility === 'all'
                    ? ' · ' + Math.max(1, Math.ceil((cfg.until - Date.now()) / 60000)) + ' 分钟'
                    : ''}
                </span>
                <ChevronDown size={14} />
              </Button>
            )}
            <Button icon={Inbox} onClick={() => show('inbox')}>
              收件箱 {!!s.inbox.length && <i>{s.inbox.length}</i>}
            </Button>
          </div>
        </header>
        <div key={page} className="content">
          {(page === 0 || page === 2) && <SendPage {...props} />}
          {page === 1 && <ServerPage {...props} saved={saved} />}
          {page === 5 && <CloudPage {...props} />}
          {page === 3 && <History {...props} tasks={s.tasks} />}
          {page === 4 && <Settings {...props} />}
        </div>
        {(page < 3 || page === 5) && active.length > 0 && (
          <section className="dock glass">
            <div className="line">
              <b>当前传输 · {active.length}</b>
              <Button style="flat" onClick={() => go(3)}>
                全部任务 <ChevronRight size={14} />
              </Button>
            </div>
            <Task task={active[0]} act={act} />
          </section>
        )}
      </main>
      {modal === 'network' && (
        <Modal title="本机与可见性" close={() => show('')}>
          <div className="row">
            <span className="avatar">
              <Laptop />
            </span>
            <div>
              <b>{cfg.name}</b>
              <p>接收端口 {s.port || '不可用'}</p>
            </div>
          </div>
          {s.ips.map((ip) => (
            <div className="line" key={ip}>
              <code>{ip}</code>
              <Button
                icon={Copy}
                onClick={() =>
                  run(async () => {
                    await api('copy', ip)
                    toast('已复制 IP 地址')
                  })
                }
              >
                复制 IP
              </Button>
            </div>
          ))}
          <div className="surface">
            {Object.entries(modes).map(([v, name]) => (
              <button
                className="option line"
                key={v}
                onClick={() =>
                  run(async () => {
                    await api('visibility', v)
                    show('')
                  })
                }
              >
                {name}
                {v === 'all' ? ' · 10 分钟' : ''}
                {cfg.visibility === v && <Check />}
              </button>
            ))}
          </div>
          <p>隐身时可以主动发送。公开 10 分钟后自动转为仅可信设备，每次接收仍需确认。</p>
        </Modal>
      )}
      {modal === 'inbox' && <InboxView {...props} />}
      {busy && (
        <div className="veil">
          <div className="modal row busy">
            <LoaderCircle className="spin" />
            {busy}
          </div>
        </div>
      )}
      {msg && (
        <button className="toast" onClick={() => say('')} role="status">
          {msg}
          <X size={16} />
        </button>
      )}
    </div>
  )
}
function InboxView({ s, run, show, go }) {
  const [trust, setTrust] = useState(false),
    [dir, setDir] = useState(s.config.save)
  const item = s.inbox[0]
  const decide = (yes) =>
    run(async () => {
      await api('decide', { yes, id: item.id, trust, dir })
      show('')
      if (yes) go(3)
    })
  return (
    <Modal title={'收件箱 · ' + s.inbox.length} close={() => show('')}>
      {!item ? (
        <div className="empty">
          <Inbox />
          <h3>暂无接收请求</h3>
          <p>当前为{modes[s.config.visibility]}</p>
          <Button onClick={() => show('network')}>调整可见性</Button>
        </div>
      ) : (
        <>
          <h3>{item.from} 想发送文件</h3>
          <small>{item.host}</small>
          <FileList items={[item]} />
          <Code item={item} trust={trust} set={setTrust} />
          <div className="row">
            <span className="grow cut" title={dir}>
              {dir}
            </span>
            <Button
              icon={Folder}
              onClick={() =>
                run(async () => {
                  const [d] = await api('pick', 'dir')
                  if (d) setDir(d)
                })
              }
            >
              更改
            </Button>
          </div>
          <div className="line">
            <Button onClick={() => decide(false)}>拒绝</Button>
            <Button style="primary" onClick={() => decide(true)}>
              核对并接收
            </Button>
          </div>
        </>
      )}
    </Modal>
  )
}
function Code({ item, trust, set }) {
  return (
    <>
      <div className="pair">
        <small>请核对双方显示的验证码</small>
        <strong>{item.code}</strong>
      </div>
      {item.trusted ? (
        <p className="row">
          <ShieldCheck size={16} />
          已配对设备
        </p>
      ) : (
        <label>
          <input type="checkbox" checked={trust} onChange={(e) => set(e.target.checked)} />
          记住这台设备
        </label>
      )}
    </>
  )
}
function SendPage({ s, page, files, select, modal, show, run, act, toast, chosen, choose, go }) {
  const [over, hover] = useState(false),
    [peer, setPeer] = useState({ host: '', port: 53318 }),
    [offer, pair] = useState(null),
    [trust, setTrust] = useState(false)
  const web = page === 2
  const paths = files.map((f) => f.path)
  async function add(paths) {
    if (!paths.length) return
    const next = await api('files', paths)
    select([...files, ...next.filter((x) => !files.some((f) => f.path === x.path))])
  }
  const pick = (kind) => run(async () => add(await api('pick', kind)))
  const send = (target) => {
    if (!files.length) {
      choose(target)
      toast('已选择 ' + (target.name || target.host) + '，请添加文件')
      show('')
      return
    }
    run(async () => {
      const result = await api('offer', { target, paths })
      pair(result)
      setTrust(false)
      show('confirm')
    }, '正在整理文件并联系接收端…')
  }
  const confirm = (yes) =>
    run(async () => {
      await api('confirm', { id: offer.id, yes, trust })
      pair(null)
      show('')
      if (yes) {
        select([])
        choose(null)
        go(3)
      }
    })
  if (web && s.share) return <ActiveShare s={s} act={act} toast={toast} run={run} />
  return (
    <>
      <section
        className={'drop glass ' + (over ? 'over ' : '') + (files.length ? 'filled' : '')}
        onDragOver={(e) => {
          e.preventDefault()
          hover(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) hover(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          hover(false)
          const paths = window.campus.paths([...e.dataTransfer.files])
          run(() => add(paths))
        }}
      >
        {!files.length ? (
          <>
            <FolderArt />
            <h2>{over ? '松开以添加文件' : '将文件拖放到这里'}</h2>
            <p>{web ? '生成临时链接，对方用浏览器就能下载' : '支持文件与文件夹，选择附近设备即可发送'}</p>
          </>
        ) : (
          <>
            <div className="line">
              <h3>待发送 · {files.length} 项</h3>
              <Button style="flat" onClick={() => select([])}>
                清空
              </Button>
            </div>
            <FileList items={files} remove={(x) => select(files.filter((y) => y !== x))} />
            {(files.length > 1 || files[0]?.dir) && <small>将临时打包成 ZIP，需要本机有足够的可用空间</small>}
          </>
        )}
        <div className="row center">
          <Button style="primary" icon={Plus} onClick={() => pick('files')}>
            选择文件
          </Button>
          <Button icon={Folder} onClick={() => pick('folder')}>
            选择文件夹
          </Button>
        </div>
      </section>
      {web ? (
        <ShareForm {...{ s, paths, run }} />
      ) : (
        <>
          <div className="line">
            <div className="row tight">
              <h2>附近设备</h2>
              {!!s.peers.length && <i>{s.peers.length}</i>}
              <Button
                title="刷新"
                style="flat"
                icon={RefreshCw}
                onClick={() => {
                  act('refresh')
                  toast('正在查找附近设备')
                }}
              />
            </div>
            <Button icon={Plus} onClick={() => show('manual')}>
              手动连接
            </Button>
          </div>
          {chosen && (
            <div className="glass panel line">
              <b>发送到 {chosen.name || chosen.host}</b>
              <div className="row">
                <Button onClick={() => choose(null)}>取消</Button>
                <Button style="primary" disabled={!files.length} onClick={() => send(chosen)}>
                  发起传输
                </Button>
              </div>
            </div>
          )}
          {s.warning && <p className="error">{s.warning}</p>}
          {s.peers.length ? (
            <section className="grid">
              {s.peers.map((p) => (
                <button className="peer glass" key={p.host + ':' + p.port} onClick={() => send(p)}>
                  <span className="avatar">{p.os === 'darwin' ? <Laptop /> : <Monitor />}</span>
                  <div className="grow">
                    <h3 className="cut">{p.name}</h3>
                    <small>
                      {{ win32: 'Windows', darwin: 'macOS', linux: 'Linux' }[p.os] || '电脑'} · {p.host}
                    </small>
                  </div>
                  <ArrowUpRight size={17} />
                </button>
              ))}
            </section>
          ) : (
            <section className="nearby glass">
              <div className="radar">
                <div>
                  <Radio />
                </div>
              </div>
              <div>
                <h3>暂未发现附近设备</h3>
                <p>请在对方电脑上打开 CampusLink，并开启可见性。</p>
              </div>
            </section>
          )}
          <button className="hint row" onClick={() => go(2)}>
            <span className="hintIcon">
              <Link2 size={17} />
            </span>
            对方没有安装应用？<b>使用浏览器分享</b>
            <ChevronRight size={15} />
          </button>
        </>
      )}
      {modal === 'manual' && (
        <Modal title="手动连接" close={() => show('')}>
          <Field
            label="接收端 IPv4 地址"
            autoFocus
            value={peer.host}
            placeholder="例如 10.16.8.24"
            onChange={(e) => setPeer({ ...peer, host: e.target.value.trim() })}
          />
          <Field
            label="接收端端口"
            type="number"
            value={peer.port}
            onChange={(e) => setPeer({ ...peer, port: +e.target.value })}
          />
          <p>在对方客户端左下角点击设备名称，即可查看地址与端口。两台电脑需要能互相访问。</p>
          <Button style="primary" disabled={!peer.host} onClick={() => send(peer)}>
            {files.length ? '连接并请求发送' : '选择此设备'}
          </Button>
        </Modal>
      )}
      {modal === 'confirm' && offer && (
        <Modal title={'发送到 ' + offer.peer} close={() => confirm(false)}>
          <FileList items={[offer]} />
          <Code item={offer} trust={trust} set={setTrust} />
          <p>两端均确认后才会传输。请在两分钟内完成核对。</p>
          <div className="line">
            <Button onClick={() => confirm(false)}>取消</Button>
            <Button style="primary" onClick={() => confirm(true)}>
              核对并发送
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}
function ShareForm({ s, paths, run }) {
  const [minutes, duration] = useState(60),
    [ip, addr] = useState(s.ips[0]),
    [once, single] = useState(true),
    [pin, protect] = useState(true)
  return (
    <section className="glass panel stack">
      <h2>分享选项</h2>
      <div className="columns">
        <Field label="本机地址">
          <select value={ip} onChange={(e) => addr(e.target.value)}>
            {s.ips.map((i) => (
              <option key={i}>{i}</option>
            ))}
          </select>
        </Field>
        <Field label="链接有效期">
          <select value={minutes} onChange={(e) => duration(+e.target.value)}>
            <option value="15">15 分钟</option>
            <option value="60">1 小时</option>
            <option value="1440">24 小时</option>
          </select>
        </Field>
      </div>
      <div className="row">
        <label>
          <input type="checkbox" checked={pin} onChange={(e) => protect(e.target.checked)} />
          需要 6 位提取码
        </label>
        <label>
          <input type="checkbox" checked={once} onChange={(e) => single(e.target.checked)} />
          仅限下载一次
        </label>
      </div>
      <p>
        {s.ips.length
          ? '接收方需要能访问所选地址。使用本机自签名 HTTPS 证书，浏览器可能提示证书未受信任。请先核对指纹。'
          : '暂未找到可用网络，请先连接校园网。'}
      </p>
      <Button
        style="primary self"
        icon={Link2}
        disabled={!paths.length || !s.ips.includes(ip)}
        onClick={() => run(() => api('share', { paths, ip, minutes, once, pin }), '正在准备分享…')}
      >
        生成下载链接
      </Button>
    </section>
  )
}
function ActiveShare({ s, run, toast, act }) {
  const a = s.share
  const copy = (text) =>
    run(async () => {
      await api('copy', text)
      toast('已复制到剪贴板')
    })
  return (
    <section className="glass panel stack">
      <div className="line">
        <h2 className="row">
          <i className="dot online" />
          正在分享
        </h2>
        <Button style="danger" onClick={() => act('stop')}>
          停止分享
        </Button>
      </div>
      <FileList items={[a]} />
      <div className="row">
        <code className="grow">{a.url}</code>
        <Button style="primary" icon={Copy} onClick={() => copy(a.url)}>
          复制链接
        </Button>
      </div>
      {a.pin && (
        <div className="line">
          <h3>提取码　{a.pin}</h3>
          <Button icon={Copy} onClick={() => copy(a.pin)}>
            复制提取码
          </Button>
        </div>
      )}
      <p>
        {new Date(a.expires).toLocaleString()} 到期 · {a.once ? '仅限下载一次' : '不限次数'} ·
        分享期间请保持应用运行
      </p>
      <div className="surface stack">
        <h3>自签名证书 SHA-256 指纹</h3>
        <code>{s.fp}</code>
        <p>请通过可信渠道发给对方核对。预览将打开真实链接，下载会计入次数。</p>
      </div>
      <div className="row">
        <Button icon={ExternalLink} onClick={() => act('preview')}>
          在浏览器中预览
        </Button>
        <Button onClick={() => copy(s.fp)}>复制指纹</Button>
      </div>
    </section>
  )
}
function Settings({ s, run, toast, act, show }) {
  const [cfg, change] = useState(s.config)
  const update = (k, v) => change({ ...cfg, [k]: v })
  return (
    <>
      <section className="glass panel stack">
        <h2>本机与接收</h2>
        <Field
          label="设备名称"
          value={cfg.name}
          maxLength={48}
          onChange={(e) => update('name', e.target.value)}
        />
        <div className="line">
          <span>接收权限</span>
          <Button onClick={() => show('network')}>
            {modes[s.config.visibility]} <ChevronRight size={14} />
          </Button>
        </div>
        <div className="line">
          <div className="grow">
            <h3>默认接收目录</h3>
            <p>{cfg.save}</p>
          </div>
          <Button
            icon={FolderOpen}
            onClick={() =>
              run(async () => {
                const [dir] = await api('pick', 'dir')
                if (dir) update('save', dir)
              })
            }
          >
            更改
          </Button>
        </div>
        <div className="line">
          同名文件
          <select value={cfg.conflict} onChange={(e) => update('conflict', e.target.value)}>
            <option value="copy">保留两份</option>
            <option value="skip">跳过</option>
          </select>
        </div>
        <label>
          <input type="checkbox" checked={cfg.notify} onChange={(e) => update('notify', e.target.checked)} />
          窗口在后台时通知收件请求与传输完成
        </label>
        <div className="stack surface">
          <label>
            <input
              type="checkbox"
              checked={cfg.minimizeOnClose}
              onChange={(e) => update('minimizeOnClose', e.target.checked)}
            />
            点击关闭按钮时最小化到后台
          </label>
          <p>
            {cfg.minimizeOnClose
              ? '传输、接收和浏览器分享会继续运行。可从' +
                (s.platform === 'darwin' ? '程序坞或菜单栏' : '任务栏或系统托盘') +
                '恢复窗口。'
              : '点击关闭按钮将退出应用。'}
          </p>
        </div>
        <div className="line">
          <Button
            style="primary self"
            onClick={() =>
              run(async () => {
                await api('prefs', cfg)
                toast('设置已保存')
              })
            }
          >
            保存设置
          </Button>
          <Button style="flat danger" onClick={() => api('quit')}>
            退出 CampusLink
          </Button>
        </div>
      </section>
      <section className="glass panel stack">
        <h2>可信设备</h2>
        {Object.entries(s.config.trusted).map(([fp, n]) => (
          <div className="line" key={fp}>
            <div className="grow">
              <b>{n}</b>
              <p>{fp}</p>
            </div>
            <Button onClick={() => act('forget', fp)}>取消信任</Button>
          </div>
        ))}
        {!Object.keys(s.config.trusted).length && <p>配对时勾选「记住这台设备」，即可在此管理。</p>}
      </section>
    </>
  )
}
window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('drop', (e) => e.preventDefault())
createRoot(document.getElementById('root')).render(<App />)
