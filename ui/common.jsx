import { useEffect, useState } from 'react'
import {
  X,
  ArrowUpRight,
  ArrowDownLeft,
  ArrowLeftRight,
  FileText,
  FileArchive,
  Folder,
  FileImage,
  FileCode2,
  Pause,
  Play,
  RotateCw,
  FolderOpen,
} from 'lucide-react'
export const api = window.campus.invoke
export const fmt = (n) => {
  if (n == null) return ''
  const i = Math.min(4, Math.floor(Math.log(Math.max(n, 1)) / Math.log(1024)))
  return +(n / 1024 ** i).toFixed(1) + ' ' + ['B', 'KB', 'MB', 'GB', 'TB'][i]
}
export function Button({ icon: I, children, style = '', ...props }) {
  return (
    <button type="button" className={'btn ' + style + (!children ? ' icon' : '')} {...props}>
      {I && <I size={17} />}
      {children}
    </button>
  )
}
export function Modal({ title, close, children }) {
  useEffect(() => {
    const key = (e) => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [close])
  return (
    <div
      className="veil"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <section role="dialog" aria-modal="true" aria-label={title} className="modal glass stack">
        <div className="line">
          <h2>{title}</h2>
          <Button title="关闭" icon={X} onClick={close} />
        </div>
        {children}
      </section>
    </div>
  )
}
export function Field({ label, children, ...rest }) {
  return (
    <label className="field">
      {label}
      {children || <input {...rest} />}
    </label>
  )
}
export function FileIcon({ item }) {
  const I = item.dir
    ? Folder
    : /\.(zip|7z|tar|gz)$/i.test(item.name)
      ? FileArchive
      : /\.(png|jpg|jpeg|webp)$/i.test(item.name)
        ? FileImage
        : /\.(py|json|js|cpp)$/i.test(item.name)
          ? FileCode2
          : FileText
  return <I size={19} className={item.dir ? 'folderIcon' : 'fileIcon'} />
}
export function FileList({ items, remove }) {
  return (
    <div className="filelist">
      {items.map((x) => (
        <div key={x.path || x.name} className="row">
          <FileIcon item={x} />
          <span className="grow cut" title={x.path}>
            {x.name}
          </span>
          <small>{x.dir ? '文件夹' : fmt(x.size)}</small>
          {remove && <Button icon={X} title="移除" style="flat" onClick={() => remove(x)} />}
        </div>
      ))}
    </div>
  )
}
export function FolderArt() {
  return (
    <svg aria-hidden="true" className="folderArt" viewBox="0 0 220 148" fill="none">
      <defs>
        <linearGradient id="back" x1="0" x2=".2" y2="1">
          <stop stopColor="#92dfff" />
          <stop offset=".62" stopColor="#3989fb" />
          <stop offset="1" stopColor="#2162df" />
        </linearGradient>
        <linearGradient id="face" x2=".18" y2="1">
          <stop stopColor="#baf4ff" stopOpacity=".72" />
          <stop offset=".42" stopColor="#5fb3ff" stopOpacity=".60" />
          <stop offset="1" stopColor="#146afe" stopOpacity=".94" />
        </linearGradient>
        <linearGradient id="rim" x2=".5" y2="1">
          <stop stopColor="#fff" />
          <stop offset="1" stopColor="#fff" stopOpacity=".42" />
        </linearGradient>
        <linearGradient id="paper" x2=".6" y2="1">
          <stop stopColor="#fff" />
          <stop offset="1" stopColor="#ddeaff" />
        </linearGradient>
        <linearGradient id="badge" x1="0" x2=".35" y2="1">
          <stop stopColor="#82dfff" />
          <stop offset="1" stopColor="#1248f3" />
        </linearGradient>
        <filter id="shadow" x="-70%" y="-70%" width="240%" height="250%">
          <feDropShadow dx="0" dy="7" stdDeviation="7" floodColor="#1852d7" floodOpacity=".29" />
        </filter>
      </defs>
      <g filter="url(#shadow)">
        <path
          d="M39 48Q38 35 51 35H84Q89 35 95 41L102 48H165Q179 48 178 63L173 115Q172 127 158 127H60Q46 127 45 115Z"
          fill="url(#back)"
          stroke="#ffffffaa"
        />
        <g transform="rotate(-13 98 70)">
          <rect x="69" y="19" width="65" height="84" rx="9" fill="url(#paper)" stroke="#abbffc" />
          <path d="M80 33H116M80 43H108M80 53H119" stroke="#adc7f8" strokeWidth="4" strokeLinecap="round" />
        </g>
        <g transform="rotate(11 135 70)">
          <rect x="102" y="27" width="58" height="69" rx="8" fill="url(#paper)" stroke="#bacbff" />
          <rect x="109" y="34" width="44" height="42" rx="5" fill="#b5dcff" />
          <circle cx="139" cy="44" r="5" fill="#ffcd76" />
          <path d="M109 65L125 48L139 62L147 55L153 63V76H109" fill="#6d94f1" />
        </g>
        <path
          d="M35 73Q33 61 47 61H173Q187 61 185 74L177 116Q175 129 161 129H59Q45 129 43 116Z"
          fill="url(#face)"
          stroke="url(#rim)"
          strokeWidth="2"
        />
        <path d="M39 75Q37 65 48 65H172" stroke="#fff" opacity=".52" strokeLinecap="round" />
        <path
          d="M41 101Q99 62 181 84L177 116Q175 129 161 129H59Q45 129 43 116Z"
          fill="url(#rim)"
          opacity=".21"
        />
        <path d="M48 119Q50 125 62 125H156Q171 125 173 115" stroke="#c3eeff" strokeWidth="2" opacity=".7" />
      </g>
      <g filter="url(#shadow)">
        <circle cx="167" cy="111" r="23" fill="url(#badge)" stroke="url(#rim)" strokeWidth="2" />
        <path
          d="M167 122V100M158 109L167 100L176 109"
          stroke="white"
          strokeWidth="3.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
      <path
        d="M33 13Q34 24 44 25Q34 26 33 37Q32 26 22 25Q32 24 33 13M192 36Q193 44 201 45Q193 46 192 54Q191 46 183 45Q191 44 192 36"
        fill="#79a7ff"
      />
      <circle cx="24" cy="93" r="4" fill="#87c8ff" />
      <circle cx="177" cy="23" r="3" fill="#a196ff" />
    </svg>
  )
}
const statuses = {
  waiting: '等待对方',
  running: '传输中',
  paused: '已暂停',
  done: '已完成',
  failed: '失败',
  cancelled: '已取消',
}
export function Task({ task: t, act }) {
  const pct = t.status === 'done' ? 100 : Math.min(100, Math.floor((t.bytes * 100) / Math.max(1, t.size)))
  const Icon =
    t.kind === 'receive'
      ? ArrowDownLeft
      : ['drive', 'sftp', 'sync', 'localCopy'].includes(t.kind)
        ? ArrowLeftRight
        : ArrowUpRight
  const active = ['running', 'waiting', 'paused'].includes(t.status)
  const button = (action, icon, title) => (
    <Button style="flat" icon={icon} title={title} onClick={() => act('task', { id: t.id, action })} />
  )
  return (
    <div className="row task">
      <span className="avatar">
        <Icon />
      </span>
      <div className="grow">
        <div className="line">
          <b className="cut" title={t.name}>
            {t.name}
          </b>
          <small className={'status ' + t.status}>
            {t.kind === 'sync' && t.status === 'done' ? '已写入同步目录' : statuses[t.status]}{' '}
            {active ? pct + '%' : ''}
          </small>
        </div>
        {active && <progress value={pct} max={100} />}
        <div className="line">
          <small className="cut" title={t.route}>
            {t.route}
          </small>
          <small>
            {fmt(t.size)}
            {t.status === 'running' && t.speed > 0
              ? ' · ' + fmt(t.speed) + '/s · ' + Math.ceil((t.size - t.bytes) / t.speed) + ' 秒'
              : ''}
          </small>
        </div>
        {t.error && <small className="error">{t.error}</small>}
      </div>
      <div className="row tight">
        {t.status === 'running' && button('pause', Pause, '暂停')}
        {t.status === 'paused' && button('resume', Play, '继续')}
        {t.status === 'failed' && t.canRetry && button('retry', RotateCw, '重试')}
        {t.location && (
          <Button style="flat" title="在文件夹中显示" icon={FolderOpen} onClick={() => act('reveal', t.id)} />
        )}
        {button(active ? 'cancel' : 'remove', X, active ? '取消传输' : '移除记录')}
      </div>
    </div>
  )
}
export function History({ tasks, act }) {
  const [tab, set] = useState('')
  const rows = tasks.filter((t) => !tab || t.status === tab)
  return (
    <>
      <div className="line">
        <div className="tabs glass">
          {Object.entries({ '': '全部', ...statuses }).map(([id, n]) => (
            <button className={tab === id ? 'active' : ''} key={id} onClick={() => set(id)}>
              {n}
            </button>
          ))}
        </div>
        <Button style="flat" onClick={() => act('clean')}>
          清理已完成
        </Button>
      </div>
      <section className="glass panel">
        {rows.map((t) => (
          <Task key={t.id} task={t} act={act} />
        ))}
        {!rows.length && (
          <div className="empty">
            <ArrowLeftRight />
            <h3>暂无{statuses[tab]}任务</h3>
            <small>快传、浏览器分享、Google Drive 和 SFTP 的传输进度会在这里显示</small>
          </div>
        )}
      </section>
    </>
  )
}
