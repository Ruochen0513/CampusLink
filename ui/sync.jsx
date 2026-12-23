import { useEffect, useRef, useState } from 'react'
import {
  Cloud,
  FolderOpen,
  FolderPlus,
  ArrowUp,
  ChevronRight,
  RefreshCw,
  LoaderCircle,
  CloudUpload,
  Folder,
} from 'lucide-react'
import { api, Modal, Button } from './common'
import { Panes, FileTools } from './panes'
import { DrivePage } from './drive'

function useSync() {
  const [state, set] = useState({ roots: [], root: '', busy: true })
  const [listing, show] = useState(null)
  const sequence = useRef(0)
  const load = async (dir, choice) => {
    const n = ++sequence.current
    set((s) => ({ ...s, busy: true, error: '' }))
    let status = state
    try {
      if (!dir) {
        if (choice === 'pick') {
          const picked = await api('syncPick')
          if (!picked) return
        } else if (choice) await api('syncSelect', choice)
        status = await api('syncRoots')
      }
      if (n !== sequence.current) return
      if (!dir) show(null)
      set({ ...status, busy: true, error: '' })
      if (status.root) {
        const files = await api('syncList', { root: status.root, dir: dir || status.root })
        if (n === sequence.current) show(files)
      }
    } catch (e) {
      if (n === sequence.current)
        set((s) => ({ ...s, error: e.message.replace(/^Error invoking remote method .+?: (Error: )?/, '') }))
    } finally {
      if (n === sequence.current) set((s) => ({ ...s, busy: false }))
    }
  }
  useEffect(() => {
    load()
    return () => {
      sequence.current++
    }
  }, [])
  return { ...state, listing, load }
}
function Roots({ sync }) {
  const { load, root, roots, busy } = sync
  return (
    <div className="row syncRoot">
      <Cloud size={18} />
      <select
        disabled={busy}
        className="grow"
        aria-label="Google Drive 同步目录"
        value={root}
        title={root}
        onChange={(e) => load(null, e.target.value)}
      >
        {!root && (
          <option value="" disabled>
            选择 Google Drive 同步目录
          </option>
        )}
        {roots.map((dir) => (
          <option key={dir} value={dir}>
            {dir.replace(/^.*?GoogleDrive-/, '')}
          </option>
        ))}
      </select>
      <Button
        disabled={busy}
        title="手动指定已同步的文件夹"
        icon={FolderOpen}
        onClick={() => load(null, 'pick')}
      >
        选择目录
      </Button>
      <Button
        disabled={busy}
        title="重新检测同步目录"
        icon={busy ? LoaderCircle : RefreshCw}
        onClick={() => load()}
      />
    </div>
  )
}
function Status({ sync }) {
  if (sync.error) return <p className="error">{sync.error}</p>
  if (sync.listing) return null
  if (sync.busy)
    return (
      <p className="row center">
        <LoaderCircle className="spin" size={16} />
        正在读取同步目录
      </p>
    )
  return (
    <div className="empty glass">
      <Cloud size={30} />
      <h3>
        {sync.missing
          ? '之前的同步目录不可用'
          : sync.roots.length
            ? '请选择一个同步目录'
            : '未检测到 Google Drive 同步目录'}
      </h3>
      <p>
        请打开 Google Drive 桌面端，或选择已由它同步的文件夹。
        <br />
        选择普通目录不会自动开启同步。
      </p>
      <Button icon={FolderOpen} onClick={() => sync.load(null, 'pick')}>
        选择同步目录
      </Button>
    </div>
  )
}
export function CloudPage(props) {
  const [apiMode, set] = useState(props.s.platform === 'linux')
  return (
    <>
      <div className="line driveModes">
        <div className="tabs glass">
          <button className={!apiMode ? 'active' : ''} onClick={() => set(false)}>
            桌面同步
          </button>
          <button className={apiMode ? 'active' : ''} onClick={() => set(true)}>
            API 连接
          </button>
        </div>
        <small>{apiMode ? '通过 Google 授权访问云端' : '文件由 Google Drive 桌面端同步'}</small>
      </div>
      {apiMode ? <DrivePage {...props} /> : <DesktopDrive {...props} />}
    </>
  )
}
function DesktopDrive({ s, toast, run }) {
  const sync = useSync()
  const [local, left] = useState(null),
    [selection, select] = useState([[], []])
  const remote = sync.listing
  const load = (i, dir) =>
    run(async () => {
      if (i) await sync.load(dir)
      else left(await api('local', dir))
      select([[], []])
    })
  useEffect(() => {
    load(0)
  }, [])
  useEffect(() => {
    select([[], []])
  }, [remote])
  const complete = s.tasks
    .filter((t) => ['sync', 'localCopy'].includes(t.kind) && t.status === 'done')
    .map((t) => t.id)
    .join(',')
  useEffect(() => {
    if (remote && local) {
      load(0, local.dir)
      load(1, remote.dir)
    }
  }, [complete])
  const move = (i, paths = selection[i]) =>
    run(async () => {
      if (!paths.length || sync.busy) return
      await api('syncTransfer', { paths, dir: i ? local.dir : remote.dir, root: sync.root, upload: !i })
      select([[], []])
      toast(i ? '正在复制到本机' : '已加入队列，写入后由 Google Drive 同步')
    })
  const tools = (i, listing, selected) => (
    <FileTools
      {...{ listing, selected, run, toast }}
      scope={i ? 'Google Drive' : '本机'}
      root={i ? sync.root : undefined}
      disabled={sync.busy}
      refresh={() => load(i, listing.dir)}
    />
  )
  return (
    <>
      <Roots sync={sync} />
      <Status sync={sync} />
      {local && remote && (
        <Panes
          {...{ local, remote, selection, select, load, move, tools }}
          cloud={remote.label}
          locked={sync.busy}
          hidden
        />
      )}
      <div className="line">
        <small>跨栏拖放即可复制。云端进度请在 Google Drive 桌面端查看。</small>
        <Button
          icon={FolderOpen}
          style="flat"
          onClick={() =>
            run(async () => {
              const [dir] = await api('pick', 'dir')
              if (dir) await load(0, dir)
            })
          }
        >
          本机目录
        </Button>
      </div>
    </>
  )
}

export function SaveToDrive({ source, close, run, toast, done }) {
  const sync = useSync()
  const [includeHidden, setHidden] = useState(false)
  const [name, rename] = useState(''),
    [adding, setAdding] = useState(false),
    [saving, setSaving] = useState(false)
  const { root, listing, busy, load } = sync
  const folders = listing?.rows.filter((x) => x.dir && !x.name.startsWith('.')) || []
  const save = () =>
    run(async () => {
      setSaving(true)
      try {
        await api('syncTransfer', {
          id: source.id,
          includeHidden,
          paths: source.paths,
          dir: listing.dir,
          upload: true,
          root,
        })
        done()
        toast('已加入传输任务，写入后由 Google Drive 同步')
      } finally {
        setSaving(false)
      }
    })
  const create = () =>
    run(async () => {
      setSaving(true)
      try {
        const created = await api('fileEdit', { root, action: 'mkdir', dir: listing.dir, name: name.trim() })
        await load(created)
        setAdding(false)
        rename('')
      } finally {
        setSaving(false)
      }
    })
  return (
    <Modal title="存入 Google Drive" close={close}>
      <div className="surface">
        <b>
          {source.server} · {source.paths.length} 项
        </b>
        <div className="deleteList">
          {source.paths.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      </div>
      <Roots sync={sync} />
      <Status sync={sync} />
      {listing && (
        <>
          <div className="row tight">
            <Button
              title="上级目录"
              icon={ArrowUp}
              disabled={busy || !listing.parent}
              onClick={() => load(listing.parent)}
            />
            <b className="cut grow" title={listing.dir}>
              {listing.label}
            </b>
            <Button
              title="新建目标文件夹"
              icon={FolderPlus}
              disabled={busy}
              onClick={() => setAdding(!adding)}
            />
          </div>
          {adding && (
            <div className="row">
              <input
                className="grow"
                aria-label="新文件夹名称"
                placeholder="新文件夹名称"
                autoFocus
                value={name}
                onChange={(e) => rename(e.target.value)}
              />
              <Button disabled={!name.trim() || saving || busy} onClick={create}>
                新建
              </Button>
            </div>
          )}
          <div className="destinations surface">
            {folders.map((x) => (
              <button
                disabled={busy || saving}
                className="option row"
                key={x.path}
                onClick={() => load(x.path)}
              >
                <Folder className="folderIcon" />
                <span className="cut grow">{x.name}</span>
                <ChevronRight />
              </button>
            ))}
            {!folders.length && <small>没有子文件夹，可以直接保存到这里。</small>}
          </div>
        </>
      )}
      {source.hasFolder && (
        <label>
          <input type="checkbox" checked={includeHidden} onChange={(e) => setHidden(e.target.checked)} />
          包含目录内的隐藏项目（如 .ssh）
        </label>
      )}
      <p>经本机复制，保留目录结构和服务器原件。请保持电脑唤醒、SSH 连接和 Google Drive 运行。</p>
      <div className="line">
        <Button onClick={close}>取消</Button>
        <Button
          style="primary"
          icon={CloudUpload}
          disabled={busy || saving || !listing || !!sync.error || adding}
          onClick={save}
        >
          保存到这里
        </Button>
      </div>
    </Modal>
  )
}
