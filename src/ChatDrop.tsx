import { ui } from './i18n/index.ts'
import { useEffect, useEffectEvent, useState, type RefObject } from 'react'
import { createPortal } from 'react-dom'

type Props = {
  panel: RefObject<HTMLDivElement | null>
  blocked: string
  add: (files: File[]) => void
  notify: (message: string) => void
}

// File drops are owned by the whole chat pane. Intercept before the editor
// handles the same drop as HTML or pasted text.
export function ChatDrop({ panel, blocked, add, notify }: Props) {
  const [hint, show] = useState('')
  const over = useEffectEvent((data: DataTransfer) => {
    data.dropEffect = blocked ? 'none' : 'copy'
    show(blocked || ui('拖放文件以添加到聊天'))
  })
  const drop = useEffectEvent((data: DataTransfer) => {
    if (blocked) {
      notify(blocked)
      return
    }
    if (
      Array.from(data.items).some((item) => item.kind === 'file' && item.webkitGetAsEntry?.()?.isDirectory)
    ) {
      notify(ui('暂不支持直接添加文件夹，请选择其中的文件或先压缩。'))
      return
    }
    if (data.files.length) add(Array.from(data.files))
  })
  useEffect(() => {
    const main = panel.current!.closest('main')!
    let internal = false
    let target: EventTarget | null = null
    const clear = () => {
      target = null
      show('')
    }
    const start = (event: DragEvent) => {
      internal = !event.defaultPrevented
      clear()
    }
    const end = () => {
      internal = false
      clear()
    }
    const handle = (event: DragEvent) => {
      const data = event.dataTransfer
      if (!data?.types.includes('Files') || internal) return
      event.preventDefault()
      if (
        !(event.target instanceof Node && main.contains(event.target)) ||
        document.querySelector('[role="dialog"]')
      ) {
        data.dropEffect = 'none'
        clear()
        return
      }
      event.stopPropagation()
      if (event.type === 'drop') {
        clear()
        drop(data)
      } else {
        target = event.target
        over(data)
      }
    }
    // Chromium enters a new child before leaving the old one.
    const leave = (event: DragEvent) => {
      if (
        event.target === target &&
        !(event.relatedTarget instanceof Node && main.contains(event.relatedTarget))
      )
        clear()
    }
    const escape = (event: KeyboardEvent) => {
      if (target && event.key === 'Escape') {
        event.stopImmediatePropagation()
        end()
      }
    }
    // External sources don't always send dragend on cancellation. A normal
    // pointer resumes only after native drag-and-drop relinquishes it.
    const resume = (event: PointerEvent) => {
      if (target && (event.type === 'pointerdown' || event.buttons === 0)) end()
    }
    const listeners = new AbortController()
    const capture = { capture: true, signal: listeners.signal }
    window.addEventListener('dragstart', start, { signal: listeners.signal })
    window.addEventListener('dragenter', handle, capture)
    window.addEventListener('dragover', handle, capture)
    window.addEventListener('dragleave', leave, capture)
    window.addEventListener('drop', handle, capture)
    window.addEventListener('dragend', end, capture)
    window.addEventListener('pointermove', resume, capture)
    window.addEventListener('pointerdown', resume, capture)
    window.addEventListener('blur', end, { signal: listeners.signal })
    window.addEventListener('keydown', escape, capture)
    return () => listeners.abort()
  }, [panel])
  const main = hint && panel.current?.closest('main')
  return main
    ? createPortal(
        <div className="fileDrop" data-blocked={!!blocked}>
          <span role="status">{hint}</span>
        </div>,
        main,
      )
    : null
}
