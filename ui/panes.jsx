import { createPortal } from 'react-dom'
import { useRef, useState } from 'react'
import {
  FolderPlus,
  Trash2,
  Server,
  Cloud,
  Monitor,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  RefreshCw,
  Check,
  ChevronRight,
} from 'lucide-react'
import { api, Button, FileIcon, Field, Modal, fmt } from './common'
export function Panes({
  local,
  remote,
  selection,
  select,
  hidden,
  load,
  move,
  cloud,
  locked = false,
  noUpload = false,
  tools,
}) {
  const drag = useRef(null)
  const pane = (i, listing) => {
    const selected = selection[i],
      rows = listing.rows.filter((x) => hidden || !x.name.startsWith('.'))
    return (
      <section
        className="explorer glass"
        onDragOver={(e) => {
          e.preventDefault()
          if (!locked && !(i && noUpload) && drag.current?.side !== i) e.currentTarget.classList.add('over')
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.classList.remove('over')
        }}
        onDrop={(e) => {
          e.preventDefault()
          e.currentTarget.classList.remove('over')
          const item = drag.current
          drag.current = null
          if (locked || (i && noUpload)) return
          if (item) {
            if (item.side !== i) move(item.side, item.paths)
          } else if (i) move(0, window.campus.paths([...e.dataTransfer.files]))
        }}
      >
        <div className="line">
          <h3 className="row">
            {i && cloud ? <Cloud size={17} /> : i ? <Server size={17} /> : <Monitor size={17} />}
            {i && cloud ? 'Google Drive' : i ? '服务器' : '本机'}
          </h3>
          <Button
            icon={i ? ArrowLeft : ArrowRight}
            disabled={!selected.length || locked || (!i && noUpload)}
            style={selected.length ? 'primary' : ''}
            onClick={() => move(i)}
          >
            {i ? '下载' : '上传'}
            {selected.length ? ' ' + selected.length : ''}
          </Button>
        </div>
        <div className="row crumb tight">
          <Button
            style="flat"
            icon={ArrowUp}
            title="上级目录"
            disabled={!listing.parent}
            onClick={() => load(i, listing.parent)}
          />
          {i && cloud ? (
            <div className="grow cut drivePath" title={cloud}>
              {cloud}
            </div>
          ) : (
            <input
              key={listing.dir}
              defaultValue={listing.dir}
              title={listing.dir}
              aria-label={i ? '远程目录' : '本地目录'}
              onKeyDown={(e) => {
                if (e.key === 'Enter') load(i, e.target.value)
              }}
            />
          )}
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
          {!rows.length && (
            <p className="empty">
              {i && cloud && !locked && !noUpload ? '文件夹为空，可拖入文件上传' : '文件夹为空'}
            </p>
          )}
        </div>
        <div className="line paneFoot">
          <small>
            {rows.length} 项 · 已选 {selected.length} 项
          </small>
          {tools?.(i, listing, selected)}
        </div>
      </section>
    )
  }
  return (
    <div className="panes">
      {pane(0, local)}
      {pane(1, remote)}
    </div>
  )
}

// Record both the directory and the selection when opening the confirmation.
// A background refresh must not retarget a pending edit.
export function FileTools({ listing, selected, scope, id, root, run, toast, refresh, disabled }) {
  const [edit, set] = useState(null),
    [name, change] = useState('')
  function open(action) {
    const names = listing.rows.filter((row) => selected.includes(row.path)).map((row) => row.name)
    set({ action, dir: listing.dir, names, id, root })
    change('')
  }
  const remove = edit?.action === 'trash'
  const dismiss = () => set(null)
  const submit = () =>
    run(async () => {
      if (edit.dir !== listing.dir || id !== edit.id || root !== edit.root)
        throw Error('当前目录已改变，请重新选择')
      try {
        await api('fileEdit', { ...edit, name: name.trim() })
        toast(remove ? (id ? '已从服务器删除' : '已移到系统回收站') : '已新建文件夹')
      } finally {
        if (remove) dismiss()
        await refresh()
      }
      dismiss()
    })
  return (
    <>
      <div className="row tight">
        <Button
          style="flat"
          title={'新建文件夹 · ' + scope}
          icon={FolderPlus}
          disabled={disabled}
          onClick={() => open('mkdir')}
        />
        <Button
          style="flat"
          title={'删除 · ' + scope}
          icon={Trash2}
          disabled={disabled || !selected.length}
          onClick={() => open('trash')}
        />
      </div>
      {edit &&
        createPortal(
          <Modal title={(remove ? '删除选中项目' : '新建文件夹') + ' · ' + scope} close={dismiss}>
            <code>{edit.dir}</code>
            {remove ? (
              <>
                <div className="surface deleteList">
                  {edit.names.map((n) => (
                    <div key={n}>{n}</div>
                  ))}
                </div>
                <p>
                  {id
                    ? '服务器没有回收站，将永久删除以上文件或空目录。'
                    : root
                      ? '项目将移到系统回收站。Google Drive 也会同步删除，影响其他设备。'
                      : '项目将移到系统回收站。如果位于同步文件夹，删除也会同步。'}
                </p>
              </>
            ) : (
              <Field
                autoFocus
                label="文件夹名称"
                value={name}
                onChange={(e) => change(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && name.trim()) submit()
                }}
              />
            )}
            <div className="line">
              <Button onClick={dismiss}>取消</Button>
              <Button
                style={remove ? 'danger' : 'primary'}
                disabled={!remove && !name.trim()}
                onClick={submit}
              >
                {remove ? (id ? '永久删除' : '移到回收站') : '新建'}
              </Button>
            </div>
          </Modal>,
          document.querySelector('.app'),
        )}
    </>
  )
}
