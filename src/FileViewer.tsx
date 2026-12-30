import { ui } from './i18n/index.ts'
import { motion, useIsPresent, useReducedMotion } from 'motion/react'
import { useEffect, useState, useRef, lazy, Suspense } from 'react'
import { Pin, Pencil, Download, X, Undo2, ZoomIn, ZoomOut, Check } from 'lucide-react'
import { MediaControls } from './AttachmentCard'
import { DocIcon, FileName, identity } from './FileIdentity'
import { kind } from './gateway/content'
import { useAttachment, saveBlob, type PreviewFile } from './attachments'
import type { Workspace } from './gateway/model'
import type { Bot } from './types'
import { rasterize, type Stroke } from './imageClipboard'
import { usePictureMenu } from './MessageActions'
const Documents = lazy(() => import('./Documents'))
function Photo({
  menu,
  url,
  scale,
  editing,
  strokes,
  draw,
  fail,
}: {
  menu: (e: React.MouseEvent) => void
  url: string
  scale: number
  editing: boolean
  strokes: Stroke[]
  draw: (v: Stroke[]) => void
  fail: () => void
}) {
  const [aspect, set] = useState(0)
  const [area, resize] = useState({ width: 0, height: 0 })
  const stage = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const ro = new ResizeObserver(([x]) =>
      resize({ width: x.contentRect.width, height: x.contentRect.height }),
    )
    ro.observe(stage.current!)
    return () => ro.disconnect()
  }, [])
  const width = Math.max(1, Math.min(area.width - 32, (area.height - 30) * aspect) * scale)
  function point(e: React.PointerEvent) {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }
  }
  return (
    <div ref={stage} className="photo">
      <div onContextMenu={menu} data-ready={!!aspect && area.width > 0} style={{ width, height: width / (aspect || 1) }}>
        <img
          src={url}
          draggable={false}
          onLoad={(e) => set(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
          alt=""
          onError={fail}
        />
        <svg
          style={{ pointerEvents: editing ? 'auto' : 'none' }}
          onPointerDown={(e) => {
            if (e.button !== 0) return
            e.currentTarget.setPointerCapture(e.pointerId)
            draw([...strokes, [point(e)]])
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId) && strokes.length)
              draw([...strokes.slice(0, -1), [...strokes.at(-1)!, point(e)]])
          }}
        >
          {strokes.map((s, i) => (
            <polyline
              key={i}
              fill="none"
              stroke="#ff3b45"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={width * 0.005}
              points={s.map((p) => p.x * width + ',' + (p.y * width) / aspect).join(' ')}
            />
          ))}
        </svg>
      </div>
    </div>
  )
}
export default function FileViewer({
  w,
  b,
  view,
  close,
}: {
  w: Workspace
  b: Bot
  view: PreviewFile
  close: () => void
}) {
  const { line, file } = view
  const imageMenu = usePictureMenu(w)
  const { url, blob, error, retry } = useAttachment(w, b, file)
  const [scale, zoom] = useState(1),
    [note, describe] = useState(''),
    [editing, edit] = useState(false),
    [strokes, draw] = useState<Stroke[]>([]),
    [broken, fail] = useState(false)
  const k = kind(file),
    image = k === 'image',
    canZoom = image || k === 'pdf'
  const media = image || k === 'video'
  const present = useIsPresent()
  const reduced = useReducedMotion()
  const animate = media && !reduced
  const shell = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!present) shell.current?.querySelector('video')?.pause()
  }, [present])
  const pinned = w.pinnedFiles[b.id]?.file === file
  const download = async () => {
    if (!url || !blob) return
    if (!strokes.length) {
      saveBlob(blob, file.name)
      return
    }
    saveBlob(await rasterize(blob, strokes, 4096), file.name + ui('-标注.png'))
  }
  useEffect(() => {
    if (!present) return
    const esc = (e: KeyboardEvent) => {
      if (
        e.key !== 'Escape' ||
        e.isComposing ||
        document.fullscreenElement ||
        document.querySelector(
          '[role=dialog],.floatBox,.mini[aria-expanded=true],.libraryMenu[data-open],.dropPopup[data-open],.movieVolume:popover-open',
        )
      )
        return
      e.preventDefault()
      e.stopPropagation()
      if (editing) edit(false)
      else close()
    }
    window.addEventListener('keydown', esc, true)
    return () => window.removeEventListener('keydown', esc, true)
  }, [editing, close, present])
  return (
    <motion.section
      ref={shell}
      className={'viewer' + (media ? ' mediaPreview' : '')}
      data-kind={k}
      inert={!present}
      initial={animate ? { opacity: 0 } : false}
      animate={{ opacity: 1 }}
      transition={{ duration: animate ? 0.17 : 0 }}
      exit={
        animate
          ? { opacity: 0, scale: 0.88, transition: { duration: 0.19, ease: [0.33, 0, 0.47, 1] } }
          : { opacity: 0, transition: { duration: 0 } }
      }
      style={{ ...identity(file).style, transformOrigin: view.origin || '50% 55%' }}
    >
      <div className="viewBar">
        <DocIcon file={file} />
        <FileName name={file.title || file.name} />
        <small>{note}</small>
        {canZoom && (
          <>
            <button
              data-tip={ui('缩小')}
              aria-label={ui('缩小')}
              disabled={scale <= 0.5}
              onClick={() => zoom(scale - 0.25)}
            >
              <ZoomOut />
            </button>
            <button data-tip={ui('重置缩放')} aria-label={ui('重置缩放')} onClick={() => zoom(1)}>
              {Math.round(scale * 100)}%
            </button>
            <button
              data-tip={ui('放大')}
              aria-label={ui('放大')}
              disabled={scale >= 3}
              onClick={() => zoom(scale + 0.25)}
            >
              <ZoomIn />
            </button>
          </>
        )}
        {line && (
          <button
            data-tip={pinned ? ui('取消固定') : ui('固定到当前聊天')}
            aria-label={pinned ? ui('取消固定') : ui('固定到当前聊天')}
            aria-pressed={pinned}
            onClick={() => {
              w.pinnedFiles[b.id] = pinned ? undefined : { line: line.id, file }
              w.emit()
            }}
          >
            <Pin />
          </button>
        )}
        {image && (
          <button
            data-tip={editing ? ui('结束标注') : ui('标注图片')}
            aria-label={editing ? ui('结束标注') : ui('标注图片')}
            aria-pressed={editing}
            onClick={() => edit(!editing)}
          >
            {editing ? <Check /> : <Pencil />}
          </button>
        )}
        {image && strokes.length > 0 && (
          <button
            data-tip={ui('撤销标注')}
            aria-label={ui('撤销标注')}
            onClick={() => draw(strokes.slice(0, -1))}
          >
            <Undo2 />
          </button>
        )}
        <button
          data-tip={strokes.length ? ui('保存标注副本') : ui('下载原文件')}
          aria-label={strokes.length ? ui('保存标注副本') : ui('下载原文件')}
          disabled={!blob}
          onClick={() => void download().catch(w.handle)}
        >
          <Download />
        </button>
        <button data-tip={ui('关闭预览')} aria-label={ui('关闭预览')} onClick={close}>
          <X />
        </button>
      </div>
      <div className="viewContent">
        {error ? (
          <div className="viewerError">
            {error}
            <button className="pill" onClick={retry}>
              {ui('重试')}
            </button>
          </div>
        ) : broken ? (
          <p>{ui('无法播放或显示该格式，请下载原文件。')}</p>
        ) : !url || !blob ? (
          <div className="fileLoading">
            <DocIcon file={file} />
            <span>{ui('正在加载…')}</span>
          </div>
        ) : image ? (
          <Photo
            menu={(e) => imageMenu.open(e, blob, strokes)}
            url={url}
            scale={scale}
            editing={editing}
            strokes={strokes}
            draw={draw}
            fail={() => fail(true)}
          />
        ) : k === 'video' || k === 'audio' ? (
          <MediaControls
            file={file}
            src={url}
            video={k === 'video'}
            autoplay={view.autoplay}
            failed={() => fail(true)}
          />
        ) : (
          <Suspense fallback={<p>{ui('正在加载预览…')}</p>}>
            <Documents file={file} w={w} blob={blob} scale={scale} describe={describe} />
          </Suspense>
        )}
      </div>
      {present && imageMenu.popup}
    </motion.section>
  )
}
