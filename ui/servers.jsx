import { useState, useEffect, useRef } from 'react'
import {
  Server,
  Plus,
  ArrowRight,
  ArrowLeft,
  ArrowUp,
  FolderOpen,
  RefreshCw,
  Settings2,
  Unplug,
  Eye,
  EyeOff,
  Trash2,
  Monitor,
  Check,
  ChevronRight,
} from 'lucide-react'
import { api, Button, Modal, Field, FileIcon, fmt } from './common'
const defaults = { name: '', host: '', user: '', path: '.', port: 22, auth: 'agent', key: '' }
export function ServerPage({ s, go, modal, show, run, act, toast, saved }) {
  const cfg = s.config,
    [host, setHost] = useState(''),
    [profile, edit] = useState(defaults),
    [secret, setSecret] = useState('')
  const [local, left] = useState(null),
    [remote, right] = useState(null),
    [selection, select] = useState([[], []]),
    [hidden, toggle] = useState(false)
  const current = cfg.hosts.find((h) => h.id === host)
  const drag = useRef(null)
  const connected = s.connected.includes(host)
  const dismiss = () => {
    show('')
    setSecret('')
  }
  const open = (h) => {
    edit(h || defaults)
    setSecret('')
    show('host')
  }
  const update = (k, v) => edit({ ...profile, [k]: v })
  const init = (h) => {
    if (!h) return
    if (s.connected.includes(h.id))
      run(async () => {
        const list = await api('list', {
          id: h.id,
          dir: h.path === '~' ? '.' : h.path?.replace(/^~\//, '') || '.',
        })
        right(list)
        setHost(h.id)
        select([[], []])
      })
    else open(h)
  }
  useEffect(() => {
    run(async () => left(await api('local')))
  }, [])
  useEffect(() => {
    if (saved) init(cfg.hosts.find((h) => h.id === saved.id))
    else if (!modal) init(cfg.hosts.find((h) => s.connected.includes(h.id)))
  }, [saved])
  useEffect(() => {
    if (modal === 'add') open()
  }, [modal])
  const load = (i, dir) =>
    run(async () => {
      const x = i ? await api('list', { id: host, dir }) : await api('local', dir)
      ;(i ? right : left)(x)
      select((prev) => prev.map((set, k) => (k === i ? [] : set)))
    })
  const complete = s.tasks.filter((t) => t.kind === 'sftp' && t.status === 'done').length
  useEffect(() => {
    if (connected && remote && local) {
      load(0, local.dir)
      load(1, remote.dir)
    }
  }, [complete])
  const connect = () =>
    run(
      async () => {
        const { listing, id } = await api('connect', { profile, secret })
        setHost(id)
        right(listing)
        select([[], []])
        dismiss()
      },
      '正在连接 ' + profile.host + '…',
    )
  const move = (i, paths = selection[i]) =>
    run(async () => {
      if (!paths.length || !connected || !local || !remote) return
      await api('transfer', { id: host, paths, upload: !i, dir: i ? local.dir : remote.dir })
      select([[], []])
      toast('已添加到传输队列')
    })
  const field = (label, key, o = {}) => (
    <Field label={label} value={profile[key]} onChange={(e) => update(key, e.target.value)} {...o} />
  )
  const pane = (i, listing) => {
    const selected = selection[i],
      rows = listing.rows.filter((x) => hidden || !x.name.startsWith('.'))
    return (
      <section
        className="explorer glass"
        onDragOver={(e) => {
          e.preventDefault()
          if (drag.current?.side !== i) e.currentTarget.classList.add('over')
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.classList.remove('over')
        }}
        onDrop={(e) => {
          e.preventDefault()
          e.currentTarget.classList.remove('over')
          const item = drag.current
          drag.current = null
          if (item) {
            if (item.side !== i) move(item.side, item.paths)
          } else if (i) move(0, window.campus.paths([...e.dataTransfer.files]))
        }}
      >
        <div className="line">
          <h3 className="row">
            {i ? <Server size={17} /> : <Monitor size={17} />}
            {i ? '服务器' : '本机'}
          </h3>
          <Button
            icon={i ? ArrowLeft : ArrowRight}
            disabled={!selected.length}
            style={selected.length ? 'primary' : ''}
            onClick={() => move(i)}
          >
            {i ? '下载' : '上传'}
            {selected.length ? ' ' + selected.length : ''}
          </Button>
        </div>
        <div className="row crumb tight">
          <Button style="flat" icon={ArrowUp} title="上级目录" onClick={() => load(i, listing.parent)} />
          <input
            key={listing.dir}
            defaultValue={listing.dir}
            title={listing.dir}
            aria-label={i ? '远程目录' : '本地目录'}
            onKeyDown={(e) => {
              if (e.key === 'Enter') load(i, e.target.value)
            }}
          />
          <Button style="flat" icon={RefreshCw} title="刷新" onClick={() => load(i, listing.dir)} />
        </div>
        <div className="line caption">
          <small>名称</small>
          <small>大小</small>
        </div>
        <div className="entries">
          {rows.map((x, k) => {
            const checked = selected.includes(x.path)
            return (
              <div
                className={'entry row ' + (checked ? 'checked' : '')}
                key={x.path}
                draggable
                onDragStart={(e) => {
                  drag.current = { side: i, paths: checked ? selected : [x.path] }
                  e.dataTransfer.setData('text/plain', x.name)
                  e.dataTransfer.effectAllowed = 'copy'
                }}
                onDragEnd={() => {
                  drag.current = null
                }}
              >
                <button
                  className="row grow"
                  title={x.name}
                  onDoubleClick={() => x.dir && load(i, x.path)}
                  onClick={(e) => {
                    let next
                    if (e.shiftKey && selected.length) {
                      const idx = Math.max(
                        0,
                        rows.findIndex((y) => y.path === selected[0]),
                      )
                      next = rows.slice(Math.min(idx, k), Math.max(idx, k) + 1).map((y) => y.path)
                    } else if (e.metaKey || e.ctrlKey)
                      next = checked ? selected.filter((y) => y !== x.path) : [...selected, x.path]
                    else next = [x.path]
                    select(i ? [[], next] : [next, []])
                  }}
                >
                  <FileIcon item={x} />
                  <span className="cut grow">{x.name}</span>
                  {checked && <Check size={14} />}
                  <small>{x.dir ? '' : fmt(x.size)}</small>
                </button>
                {x.dir && (
                  <Button icon={ChevronRight} style="flat" title="进入目录" onClick={() => load(i, x.path)} />
                )}
              </div>
            )
          })}
          {!rows.length && <p className="empty">文件夹为空</p>}
        </div>
        <small>
          {rows.length} 项 · 已选 {selected.length} 项
        </small>
      </section>
    )
  }
  return (
    <>
      <div className="line">
        <div className="row">
          {current && connected ? (
            <>
              <div className="row">
                <span className="dot online" />
                <b className="cut">{current.name}</b>
                <small className="cut">
                  {current.user}@{current.host}
                </small>
              </div>
              <Button icon={Settings2} style="flat" title="编辑服务器" onClick={() => open(current)} />
              <Button title="断开" icon={Unplug} style="flat" onClick={() => act('disconnect', host)} />
            </>
          ) : (
            <h2>已保存的连接</h2>
          )}
        </div>
        <div className="row">
          {connected && (
            <Button
              title={hidden ? '隐藏点文件' : '显示点文件'}
              icon={hidden ? EyeOff : Eye}
              onClick={() => {
                toggle(!hidden)
                select([[], []])
              }}
            />
          )}
          <Button icon={Plus} onClick={() => open()}>
            添加服务器
          </Button>
        </div>
      </div>
      {connected && local && remote ? (
        <>
          <div className="panes">
            {pane(0, local)}
            {pane(1, remote)}
          </div>
          <small>双击进入目录 · 在路径栏输入路径并按回车 · 支持多选和跨栏拖放</small>
        </>
      ) : (
        <section className="glass panel">
          {!cfg.hosts.length ? (
            <div className="empty">
              <span className="avatar big">
                <Server />
              </span>
              <h2>连接第一台服务器</h2>
              <p>通过 SFTP 浏览远程文件，拖放即可上传或下载。</p>
              <Button style="primary" icon={Plus} onClick={() => open()}>
                添加 SSH 服务器
              </Button>
            </div>
          ) : (
            cfg.hosts.map((h) => (
              <div className="line saved" key={h.id}>
                <span className="avatar">
                  <Server />
                </span>
                <div className="grow">
                  <b>{h.name}</b>
                  <p>
                    {h.user}@{h.host} · {h.port}
                  </p>
                </div>
                <Button onClick={() => init(h)}>连接</Button>
                <Button
                  title="删除连接"
                  icon={Trash2}
                  style="flat"
                  onClick={() => {
                    edit(h)
                    show('delete')
                  }}
                />
              </div>
            ))
          )}
        </section>
      )}
      {modal === 'delete' && (
        <Modal title="移除已保存的连接？" close={dismiss}>
          <p>将移除 {profile.name} 的连接配置，服务器上的文件不受影响。</p>
          <Button
            style="danger"
            onClick={() => {
              act('deleteHost', profile.id)
              dismiss()
            }}
          >
            确认移除
          </Button>
        </Modal>
      )}
      {modal === 'host' && (
        <Modal title={profile.id ? '连接服务器' : '添加 SSH 服务器'} close={dismiss}>
          {field('名称', 'name', { placeholder: '实验室 GPU 01' })}
          <div className="columns">
            {field('主机地址', 'host', { placeholder: 'IP 或域名' })}
            {field('端口', 'port', { type: 'number', min: 1, max: 65535 })}
          </div>
          <div className="columns">
            {field('用户名', 'user')}
            <Field label="认证方式">
              <select
                value={profile.auth}
                onChange={(e) => {
                  setSecret('')
                  update('auth', e.target.value)
                }}
              >
                <option value="agent">SSH Agent</option>
                <option value="key">私钥文件</option>
                <option value="password">密码</option>
              </select>
            </Field>
          </div>
          {profile.auth === 'key' && (
            <div className="row">
              <span className="grow cut">{profile.key || '未选择密钥'}</span>
              <Button
                icon={FolderOpen}
                onClick={() =>
                  run(async () => {
                    const [key] = await api('pick', 'key')
                    if (key) update('key', key)
                  })
                }
              >
                选择私钥
              </Button>
            </div>
          )}
          {profile.auth !== 'agent' && (
            <Field
              label={profile.auth === 'key' ? '密钥口令（可选）' : '密码'}
              type="password"
              autoComplete="off"
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
            />
          )}
          {field('默认远程目录', 'path')}
          <small>首次连接请核对主机指纹。仅成功连接后保存配置，不保存密码和密钥口令。</small>
          <div className="line">
            <Button onClick={dismiss}>取消</Button>
            <Button
              style="primary"
              disabled={!profile.host || !profile.user || (profile.auth === 'key' && !profile.key)}
              onClick={connect}
            >
              连接并保存
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}
