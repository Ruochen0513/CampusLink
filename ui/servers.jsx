import { useState, useEffect } from 'react'
import { CloudUpload, Server, Plus, FolderOpen, Settings2, Unplug, Eye, EyeOff, Trash2 } from 'lucide-react'
import { SaveToDrive } from './sync'
import { Panes, FileTools } from './panes'
import { api, Button, Modal, Field } from './common'
const defaults = { name: '', host: '', user: '', path: '.', port: 22, auth: 'password', key: '' }
export function ServerPage({ s, go, modal, show, run, act, toast, saved }) {
  const [source, setSource] = useState(null)
  const cfg = s.config,
    [host, setHost] = useState(''),
    [profile, edit] = useState(defaults),
    [secret, setSecret] = useState(''),
    [remember, setRemember] = useState(false)
  const [local, left] = useState(null),
    [remote, right] = useState(null),
    [selection, select] = useState([[], []]),
    [hidden, toggle] = useState(false)
  const current = cfg.hosts.find((h) => h.id === host)
  const previous = cfg.hosts.find((h) => h.id === profile.id)
  const savedPassword =
    previous?.hasPassword &&
    profile.auth === 'password' &&
    profile.host.trim() === previous.host &&
    Number(profile.port) === previous.port &&
    profile.user.trim() === previous.user
  const connected = s.connected.includes(host)
  const dismiss = () => {
    show('')
    setSecret('')
  }
  const open = (h) => {
    edit(h || defaults)
    setRemember(!!h?.hasPassword)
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
    else if (h.hasPassword) connect(h)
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
  const complete = s.tasks
    .filter((t) => ['sftp', 'sync'].includes(t.kind) && t.status === 'done')
    .map((t) => t.id)
    .join(',')
  useEffect(() => {
    if (connected && remote && local) {
      load(0, local.dir)
      load(1, remote.dir)
    }
  }, [complete])
  const connect = (quick) =>
    run(
      async () => {
        const { listing, id } = await api(
          'connect',
          quick
            ? { profile: quick, secret: '', useSaved: true, remember: true }
            : { profile, secret, remember, useSaved: !!savedPassword },
        ).catch((e) => {
          if (quick) open(quick)
          throw e
        })
        setHost(id)
        right(listing)
        select([[], []])
        dismiss()
      },
      '正在连接 ' + (quick || profile).host + '…',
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
          {connected && remote && (
            <Button
              style={selection[1].length ? 'primary' : ''}
              icon={CloudUpload}
              disabled={!selection[1].length && remote.dir === '/'}
              title={selection[1].length ? '保存选中项目到同步目录' : '保存当前服务器目录到同步目录'}
              onClick={() => {
                setSource({
                  id: host,
                  server: current.name,
                  hasFolder:
                    !selection[1].length || remote.rows.some((x) => x.dir && selection[1].includes(x.path)),
                  paths: selection[1].length ? selection[1] : [remote.dir],
                })
                show('saveDrive')
              }}
            >
              存入云盘{selection[1].length ? ' · ' + selection[1].length : ''}
            </Button>
          )}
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
          <Panes
            {...{ local, remote, selection, select, hidden, load, move }}
            tools={(i, listing, selected) => (
              <FileTools
                {...{ listing, selected, run, toast }}
                scope={i ? '服务器 · ' + current.name : '本机'}
                id={i ? host : undefined}
                refresh={() => load(i, listing.dir)}
              />
            )}
          />
          {modal === 'saveDrive' && source && (
            <SaveToDrive
              {...{ source, run, toast }}
              close={dismiss}
              done={() => {
                select([[], []])
                dismiss()
              }}
            />
          )}
          <small>选中服务器文件或目录后可存入云盘。未选中时，保存当前服务器目录。</small>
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
                {h.hasPassword && <small>密码已保存</small>}
                <Button title="编辑服务器" icon={Settings2} style="flat" onClick={() => open(h)} />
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
          <p>将移除 {profile.name} 的连接配置，同时清除已保存的密码。服务器上的文件不受影响。</p>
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
                <option value="agent">密钥代理 (SSH Agent)</option>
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
              placeholder={
                savedPassword
                  ? '已保存，留空沿用原密码'
                  : '请输入' + (profile.auth === 'key' ? '密钥口令（可选）' : '密码')
              }
              onKeyDown={(e) => {
                if (
                  e.key === 'Enter' &&
                  profile.host &&
                  profile.user &&
                  (secret || savedPassword || profile.auth === 'key')
                )
                  connect()
              }}
              value={secret}
              onChange={(e) => setSecret(e.target.value)}
            />
          )}
          {profile.auth === 'password' && (
            <div className="line remember">
              <label>
                <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
                在此设备上保存密码
              </label>
              {previous?.hasPassword && (
                <Button
                  style="flat danger"
                  onClick={() =>
                    run(async () => {
                      await api('forgetPassword', profile.id)
                      setRemember(false)
                      toast('已清除保存的密码')
                    })
                  }
                >
                  忘记密码
                </Button>
              )}
            </div>
          )}
          {profile.auth === 'agent' && (
            <p>
              SSH Agent 是本机的密钥代理。它用已加载的私钥完成登录。如果平时输入服务器密码，请选择「密码」。
            </p>
          )}
          {field('默认远程目录', 'path')}
          <small>
            首次连接请核对主机指纹。
            {profile.auth === 'password'
              ? remember
                ? '登录成功后使用系统密钥库加密保存密码。'
                : previous?.hasPassword
                  ? '连接成功后会清除已保存的密码。'
                  : '密码仅用于本次连接。'
              : '密钥口令不会保存。'}
          </small>
          <div className="line">
            <Button onClick={dismiss}>取消</Button>
            <Button
              style="primary"
              disabled={
                !profile.host ||
                !profile.user ||
                (profile.auth === 'password' && !secret && !savedPassword) ||
                (profile.auth === 'key' && !profile.key)
              }
              onClick={() => connect()}
            >
              连接并保存
            </Button>
          </div>
        </Modal>
      )}
    </>
  )
}
