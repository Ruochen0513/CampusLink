import { useState, useRef, useEffect } from 'react'
import {
  Cloud,
  CloudUpload,
  FolderPlus,
  LogOut,
  RefreshCw,
  Trash2,
  Pencil,
  LoaderCircle,
  FileKey2,
  ExternalLink,
  FolderOpen,
  ShieldCheck,
} from 'lucide-react'
import { Button, Field, Modal, api, fmt } from './common'
import { Panes, FileTools } from './panes'

function Setup({ s, run, act, toast }) {
  const { configured, pending } = s.drive
  const [working, set] = useState(false)
  function connect() {
    set(true)
    run(async () => {
      await api('driveConnect')
      toast('Google Drive 已连接')
    }).finally(() => set(false))
  }
  const configure = () =>
    run(async () => {
      if (await api('driveConfig')) toast('配置已导入，可连接 Google Drive')
    })
  return (
    <section className="glass cloudSetup">
      <div className="cloudIntro">
        <span className="glassCloud">
          <CloudUpload />
        </span>
        <h2>连接 Google Drive</h2>
        <p>在本机和云端之间拖放文件，保留文件夹结构。</p>
        {pending || working ? (
          <div className="row center">
            <LoaderCircle className="spin" size={18} />
            请在浏览器中授权<Button onClick={() => act('driveCancel')}>取消</Button>
          </div>
        ) : configured ? (
          <Button icon={Cloud} style="primary" onClick={connect}>
            在浏览器中登录 Google
          </Button>
        ) : (
          <Button icon={FileKey2} style="primary" onClick={configure}>
            导入 OAuth 配置文件
          </Button>
        )}
      </div>
      <div className="cloudGuide stack">
        {!configured ? (
          <>
            <h3>首次连接</h3>
            <div className="line">
              <div>
                <b>1　启用 Google Drive API</b>
                <p>在 Google Cloud 选择或创建项目，启用云盘服务。</p>
              </div>
              <Button icon={ExternalLink} onClick={() => act('driveGuide')}>
                打开控制台
              </Button>
            </div>
            <div className="line">
              <div>
                <b>2　创建桌面应用凭据</b>
                <p>配置 OAuth 同意页面。测试模式下，将自己的邮箱加入测试用户，下载桌面客户端 JSON。</p>
              </div>
              <Button icon={ExternalLink} onClick={() => act('driveClients')}>
                创建客户端
              </Button>
            </div>
          </>
        ) : (
          <div className="line">
            <div>
              <h3>已配置桌面客户端</h3>
              <p>此设备使用系统密钥库加密保存授权。</p>
            </div>
            {!pending && (
              <div className="row">
                <Button onClick={configure}>更换配置</Button>
                <Button onClick={() => act('driveLogout', true)}>移除</Button>
              </div>
            )}
          </div>
        )}
        <div className="row">
          <ShieldCheck size={19} />
          <p>连接后可查看、编辑和删除整个云盘中的文件。只在系统浏览器登录，CampusLink 不接触 Google 密码。</p>
        </div>
      </div>
    </section>
  )
}
const roots = { root: '我的云端硬盘', ':shared': '与我共享', ':drives': '共享云端硬盘' }
export function DrivePage(props) {
  const { s, act, modal, show, toast, run } = props
  const { connected } = s.drive
  const [about, info] = useState(null),
    [local, left] = useState(null),
    [remote, right] = useState(null)
  const [selection, select] = useState([[], []]),
    [trail, navigate] = useState([])
  const [busy, setBusy] = useState(false),
    [failure, failed] = useState(''),
    [name, rename] = useState(''),
    [editing, edit] = useState(null)
  const serial = useRef(0)
  const complete = s.tasks
    .filter((t) => t.kind === 'drive' && t.status === 'done')
    .map((t) => t.id)
    .join(',')
  const root = (key = 'root') => [{ path: key, name: roots[key] }]
  const virtual = remote?.dir.startsWith(':')
  const selected = remote?.rows.filter((row) => selection[1].includes(row.path)) || []
  async function loadRemote(next, refresh = false) {
    const num = ++serial.current
    setBusy(true)
    failed('')
    try {
      const listing = await api('driveList', next.at(-1).path)
      if (num !== serial.current) return
      right({ ...listing, parent: next.at(-2)?.path })
      navigate(next)
      select([[], []])
      if (refresh) {
        const meta = await api('driveAbout')
        if (num === serial.current) info(meta)
      }
    } catch (e) {
      if (num === serial.current)
        failed(e.message.replace(/^Error invoking remote method .+?: (Error: )?/, ''))
    } finally {
      if (num === serial.current) setBusy(false)
    }
  }
  const load = (i, dir) => {
    if (!i)
      return run(async () => {
        left(await api('local', dir))
        select([[], []])
      })
    if (dir === remote.dir) return loadRemote(trail, true)
    if (dir === remote.parent) return loadRemote(trail.slice(0, -1))
    const child = remote.rows.find((x) => x.path === dir)
    if (child) return loadRemote([...trail, child])
  }
  useEffect(() => {
    if (connected) {
      load(0, local?.dir)
      loadRemote(trail.length ? trail : root(), true)
    } else {
      serial.current++
      info(null)
      right(null)
      navigate([])
      failed('')
      select([[], []])
    }
    return () => {
      serial.current++
    }
  }, [connected, complete])
  if (!connected) return <Setup {...props} />
  const move = (i, paths = selection[i]) =>
    run(async () => {
      if (!paths.length || busy || (!i && virtual) || remote.dir === ':drives') return
      await api('driveTransfer', { paths, upload: !i, dir: i ? local.dir : remote.dir })
      select([[], []])
      toast('已添加到传输任务')
    })
  const begin = (action) => {
    edit(action === 'mkdir' ? { path: remote.dir } : selected[0])
    rename(action === 'rename' ? selected[0].name : '')
    show(action)
  }
  const submit = () =>
    run(async () => {
      const target = editing.path
      await api('driveEdit', { action: modal, target, name: name.trim() })
      show('')
      await loadRemote(trail, true)
    }, '正在更新 Google Drive…')
  const q = about?.storageQuota
  return (
    <>
      <div className="line cloudTop">
        <div className="row grow">
          <select
            aria-label="云端位置"
            value={trail[0]?.path || 'root'}
            disabled={busy}
            onChange={(e) => loadRemote(root(e.target.value), true)}
          >
            {Object.entries(roots).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
          {busy ? (
            <LoaderCircle className="spin" size={18} />
          ) : (
            <div className="grow">
              <b className="cut" title={about?.user?.emailAddress}>
                {about?.user?.emailAddress || 'Google Drive'}
              </b>
              {q && (
                <small className="cut">
                  已用 {fmt(Number(q.usage))}
                  {q.limit ? ' / ' + fmt(Number(q.limit)) : ''}
                </small>
              )}
            </div>
          )}
        </div>
        <div className="row tight">
          <Button
            title="新建云端文件夹"
            icon={FolderPlus}
            disabled={busy || !remote || virtual}
            onClick={() => begin('mkdir')}
          />
          <Button
            title="重命名云端项目"
            icon={Pencil}
            disabled={busy || selected.length !== 1 || remote.dir === ':drives'}
            onClick={() => begin('rename')}
          />
          <Button
            title="移到云端回收站"
            icon={Trash2}
            disabled={busy || selected.length !== 1 || remote.dir === ':drives'}
            onClick={() => begin('trash')}
          />
          <Button title="退出 Google Drive" icon={LogOut} onClick={() => show('logout')} />
        </div>
      </div>
      {failure && (
        <div className="line glass panel">
          <span className="error">{failure}</span>
          <Button icon={RefreshCw} onClick={() => loadRemote(trail.length ? trail : root(), true)}>
            重试
          </Button>
        </div>
      )}
      {local && remote ? (
        <>
          <Panes
            {...{ local, remote, load, move, selection, select }}
            hidden
            cloud={trail.map((t) => t.name).join(' / ')}
            locked={busy || remote.dir === ':drives'}
            noUpload={virtual}
            tools={(i, listing, selected) =>
              !i && (
                <FileTools
                  {...{ listing, selected, run, toast }}
                  scope="本机"
                  refresh={() => load(0, listing.dir)}
                />
              )
            }
          />
          <div className="line">
            <small>
              {virtual
                ? '进入目标文件夹后即可上传'
                : '双击进入文件夹 · 跨栏拖放或多选传输 · Google 文档将导出为本地格式'}
            </small>
            <Button
              icon={FolderOpen}
              style="flat"
              onClick={() =>
                run(async () => {
                  const [d] = await api('pick', 'dir')
                  if (d) load(0, d)
                })
              }
            >
              本机目录
            </Button>
          </div>
        </>
      ) : busy ? (
        <div className="empty">
          <LoaderCircle className="spin" />
          正在读取云端目录
        </div>
      ) : null}
      {['mkdir', 'rename', 'trash'].includes(modal) && (
        <Modal
          title={
            { mkdir: '新建云端文件夹', rename: '重命名云端项目', trash: '移到 Google Drive 回收站？' }[modal]
          }
          close={() => show('')}
        >
          {modal === 'trash' ? (
            <p>
              「{editing.name}」{editing.dir ? '及其中的内容' : ''}
              将移到云端回收站，其他已同步的设备也会受到影响。
            </p>
          ) : (
            <Field label="名称" autoFocus value={name} onChange={(e) => rename(e.target.value)} />
          )}
          <div className="line">
            <Button onClick={() => show('')}>取消</Button>
            <Button
              disabled={modal !== 'trash' && !name.trim()}
              style={modal === 'trash' ? 'danger' : 'primary'}
              onClick={submit}
            >
              {modal === 'trash' ? '移到回收站' : '保存'}
            </Button>
          </div>
        </Modal>
      )}
      {modal === 'logout' && (
        <Modal title="退出 Google Drive？" close={() => show('')}>
          <p>清除此设备上的登录凭据，保留桌面客户端配置。若要撤销应用权限，请前往 Google 账号安全设置。</p>
          <Button
            onClick={() =>
              run(async () => {
                await api('driveLogout', false)
                show('')
              })
            }
          >
            退出登录
          </Button>
        </Modal>
      )}
    </>
  )
}
