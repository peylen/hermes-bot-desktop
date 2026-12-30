import { ui } from './i18n/index.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Play, X } from 'lucide-react'
import { DocIcon, FileLabel, identity } from './FileIdentity'
import { kind } from './gateway/content'
import { usePictureMenu } from './MessageActions'
import type { Workspace } from './gateway/model'

const ids = new WeakMap<File, number>()
let id = 0
export function draftKey(file: File) {
  if (!ids.has(file)) ids.set(file, ++id)
  return ids.get(file)!
}
type Actions = {
  inspect: (file: File, source: HTMLElement) => void
  remove: (file: File) => void
  sending: boolean
}
function DraftFile({ file, inspect, remove, sending, imageMenu }: Actions & {
  file: File
  imageMenu: (event: React.MouseEvent, file: File) => void
}) {
  const info = { name: file.name, mime: file.type, size: file.size }
  const k = kind(info)
  const visual = k === 'image' || k === 'video'
  const canOpen = k !== 'archive' && k !== 'file'
  const [url, set] = useState('')
  useEffect(() => {
    if (!visual) return
    const src = URL.createObjectURL(file)
    set(src)
    return () => URL.revokeObjectURL(src)
  }, [file, visual])
  const content =
    visual && url ? (
      k === 'image' ? (
        <img src={url} onError={() => set('')} alt="" draggable={false} />
      ) : (
        <>
          <video muted preload="metadata" src={url + '#t=0.1'} onError={() => set('')} />
          <Play className="draftPlay" fill="currentColor" size={16} />
        </>
      )
    ) : (
      <>
        <DocIcon file={info} />
        {!visual && <FileLabel file={info} />}
      </>
    )
  return (
    <div className={'draftFile' + (visual ? ' draftMedia' : '')} style={identity(info).style}>
      {canOpen ? (
        <button
          type="button"
          className="draftOpen"
          data-tip={file.name}
          aria-label={ui('预览附件 ') + file.name}
          onClick={(e) => inspect(file, e.currentTarget)}
          onContextMenu={k === 'image' && url ? (e) => imageMenu(e, file) : undefined}
        >
          {content}
        </button>
      ) : (
        <div className="draftOpen" data-tip={file.name}>
          {content}
        </div>
      )}
      <button
        type="button"
        className="draftRemove"
        aria-label={ui('移除附件 ') + file.name}
        data-tip={ui('移除附件')}
        disabled={sending}
        onClick={() => remove(file)}
      >
        <X size={visual ? 13 : 17} />
      </button>
    </div>
  )
}

export function DraftTray({ w, files, ...actions }: Actions & { w: Workspace; files: File[] }) {
  const menu = usePictureMenu(w)
  const tray = useRef<HTMLDivElement>(null)
  const previousCount = useRef(files.length)
  useLayoutEffect(() => {
    const el = tray.current!
    if (files.length > previousCount.current) {
      el.scrollTo({
        left: el.scrollWidth,
        behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      })
    }
    previousCount.current = files.length
  }, [files.length])
  useEffect(() => {
    const el = tray.current!
    const scroll = (event: WheelEvent) => {
      if (
        event.ctrlKey ||
        event.shiftKey ||
        Math.abs(event.deltaX) >= Math.abs(event.deltaY) ||
        el.scrollWidth <= el.clientWidth
      )
        return
      event.preventDefault()
      el.scrollLeft += event.deltaY * (event.deltaMode === 1 ? 24 : 1)
    }
    el.addEventListener('wheel', scroll, { passive: false })
    return () => el.removeEventListener('wheel', scroll)
  }, [])
  return (
    <div className="attached" ref={tray} role="group" aria-label={ui('待发送附件')}>
      {files.map((file) => (
        <DraftFile key={draftKey(file)} file={file} {...actions} imageMenu={menu.open} />
      ))}
      {menu.popup}
    </div>
  )
}
