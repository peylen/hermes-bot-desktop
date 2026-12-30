import { ui } from './i18n/index.ts'
import { useLayoutEffect, useRef, useState, type PointerEvent } from 'react'

type Side = 'left' | 'right'
type Preference = { left?: number; right?: number; compact?: boolean }
const storageKey = 'hermesbot.panes.v1'
const rail = 84,
  compactBelow = 190,
  minimumDetail = 300
function readWidths(): Preference {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey) || '{}')
    return {
      left: Number.isFinite(data.left) ? Math.max(compactBelow, Math.min(460, data.left)) : undefined,
      right: Number.isFinite(data.right) ? Math.max(minimumDetail, Math.min(620, data.right)) : undefined,
      compact: data.compact === true,
    }
  } catch {
    return {}
  }
}

function layout(width: number, open: boolean, pref: Preference, drag?: { side: Side; size: number }) {
  // Reserve the editor before sizing either pane. A temporary window constraint
  // never changes the user's preferred widths.
  const leftMax = Math.max(rail, Math.min(460, width - (open ? 340 + minimumDetail : 430)))
  const desired =
    drag?.side === 'left' ? drag.size : pref.compact ? rail : (pref.left ?? (width <= 975 ? 245 : 282))
  const compact = Math.min(desired, leftMax) < compactBelow
  const left = compact && drag?.side !== 'left' ? rail : Math.min(leftMax, Math.max(rail, desired))
  const rightMax = Math.max(minimumDetail, Math.min(620, width - left - 340))
  const right = Math.min(
    rightMax,
    Math.max(
      minimumDetail,
      drag?.side === 'right'
        ? drag.size
        : (pref.right ?? Math.max(334, Math.min(484, Math.round(width * 0.38)))),
    ),
  )
  return { left, right, compact, leftMax, rightMax }
}

type Drag = {
  side: Side
  pointer: number
  startX: number
  startSize: number
  size: number
  frame: number
  handle: HTMLElement
}

export function usePanes(open: boolean, hideDetail: () => void) {
  const shell = useRef<HTMLDivElement>(null)
  const preferences = useRef<Preference | null>(null)
  const pref = preferences.current ?? (preferences.current = readWidths())
  const [compact, setCompact] = useState(() => layout(innerWidth, open, pref).compact)
  const dragging = useRef<Drag | null>(null)
  const elements = useRef<{
    left: HTMLElement
    right: HTMLElement | null
    leftBar: HTMLElement
    rightBar: HTMLElement | null
  } | null>(null)
  const width = useRef(innerWidth)
  const sizes = useRef(layout(width.current, open, pref))
  const paint = (drag?: Drag) => {
    const els = elements.current
    if (!els) return
    const next = layout(width.current, open, pref, drag)
    if (next.compact !== sizes.current.compact) setCompact(next.compact)
    sizes.current = next
    els.left.style.width = next.left + 'px'
    els.leftBar.setAttribute('aria-valuenow', String(next.left))
    els.leftBar.setAttribute('aria-valuemax', String(next.leftMax))
    if (open) {
      els.right?.style.setProperty('--panel-width', next.right + 'px')
      els.rightBar?.setAttribute('aria-valuenow', String(next.right))
      els.rightBar?.setAttribute('aria-valuemax', String(next.rightMax))
    }
  }
  const save = () => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(pref))
    } catch {}
    paint()
  }
  function toggleLeft() {
    if (sizes.current.compact && sizes.current.leftMax < compactBelow) hideDetail()
    pref.compact = !sizes.current.compact
    save()
  }
  useLayoutEffect(() => {
    const change = (e: Event) => {
      if ((e as CustomEvent).detail === 'reset') {
        delete pref.left
        delete pref.right
        delete pref.compact
        save()
      } else toggleLeft()
    }
    window.addEventListener('change-panes', change)
    return () => window.removeEventListener('change-panes', change)
  })
  function finish(commit: boolean) {
    const drag = dragging.current
    if (!drag) return
    dragging.current = null
    cancelAnimationFrame(drag.frame)
    if (drag.handle.hasPointerCapture(drag.pointer)) drag.handle.releasePointerCapture(drag.pointer)
    delete shell.current?.dataset.resizing
    delete shell.current?.dataset.closing
    if (!commit || Math.abs(drag.startSize - drag.size) < 2) {
      paint()
      return
    }
    if (drag.side === 'right' && drag.size < minimumDetail - 72) {
      hideDetail()
      return
    }
    if (drag.side === 'left' && sizes.current.leftMax < compactBelow && drag.size >= compactBelow) {
      // The expanded list and the inspector no longer fit together.
      pref.left = layout(width.current, false, pref, drag).left
      pref.compact = false
      hideDetail()
      save()
      return
    }
    const next = layout(width.current, open, pref, drag)
    if (drag.side === 'left') {
      pref.compact = next.compact
      if (!next.compact) pref.left = next.left
    } else pref.right = next.right
    save()
  }
  useLayoutEffect(() => {
    const root = shell.current!
    elements.current = {
      left: root.querySelector('.left')!,
      right: root.querySelector('.right'),
      leftBar: root.querySelector('.leftDivider')!,
      rightBar: root.querySelector('.rightDivider'),
    }
    let resizeTimer = 0
    const resize = () => {
      const current = root.clientWidth
      if (width.current !== current) {
        root.dataset.fitting = ''
        clearTimeout(resizeTimer)
        resizeTimer = window.setTimeout(() => delete root.dataset.fitting, 120)
      }
      width.current = current
      paint(dragging.current ?? undefined)
    }
    const cancel = () => finish(false)
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && dragging.current) {
        event.preventDefault()
        event.stopImmediatePropagation()
        cancel()
      }
    }
    resize()
    window.addEventListener('resize', resize)
    window.addEventListener('blur', cancel)
    window.addEventListener('keydown', escape, true)
    return () => {
      clearTimeout(resizeTimer)
      delete root.dataset.fitting
      window.removeEventListener('resize', resize)
      window.removeEventListener('blur', cancel)
      window.removeEventListener('keydown', escape, true)
      cancel()
    }
  }, [open])
  const move = (event: PointerEvent<HTMLDivElement>, up = false) => {
    const drag = dragging.current
    if (!drag || drag.pointer !== event.pointerId) return
    drag.size = Math.round(drag.startSize + (drag.side === 'left' ? 1 : -1) * (event.clientX - drag.startX))
    if (up) {
      finish(true)
      return
    }
    if (!drag.frame)
      drag.frame = requestAnimationFrame(() => {
        drag.frame = 0
        if (drag.side === 'right') shell.current!.dataset.closing = String(drag.size < minimumDetail - 72)
        paint(drag)
      })
  }
  const divider = (side: Side) => {
    const left = side === 'left'
    const reset = () => {
      delete pref[side]
      if (left) pref.compact = false
      save()
    }
    return (
      <div
        className={'paneDivider ' + side + 'Divider'}
        role="separator"
        aria-orientation="vertical"
        tabIndex={0}
        aria-label={left ? ui('调整会话列表宽度') : ui('调整详情栏宽度')}
        aria-valuemin={left ? rail : minimumDetail}
        data-tip={ui('拖动调整宽度，双击恢复默认')}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0 || dragging.current) return
          e.preventDefault()
          const handle = e.currentTarget
          handle.setPointerCapture(e.pointerId)
          const startSize = Math.round(
            (left ? elements.current!.left : elements.current!.right!).getBoundingClientRect().width,
          )
          dragging.current = {
            side,
            handle,
            startSize,
            size: startSize,
            pointer: e.pointerId,
            startX: e.clientX,
            frame: 0,
          }
          shell.current!.dataset.resizing = side
        }}
        onPointerMove={(e) => move(e)}
        onPointerUp={(e) => move(e, true)}
        onPointerCancel={() => finish(false)}
        onLostPointerCapture={() => finish(false)}
        onDoubleClick={reset}
        onKeyDown={(e) => {
          if (dragging.current) return
          if (e.key === 'Enter') {
            e.preventDefault()
            left ? toggleLeft() : hideDetail()
            return
          }
          if (e.key === 'Home') {
            e.preventDefault()
            reset()
            return
          }
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
          e.preventDefault()
          const delta = (e.shiftKey ? 32 : 12) * (e.key === 'ArrowLeft' ? -1 : 1)
          const current = sizes.current
          if (left) {
            if (current.compact) {
              if (delta > 0) toggleLeft()
              return
            }
            if (current.left + delta < compactBelow) {
              toggleLeft()
              return
            }
            pref.left = Math.min(current.leftMax, current.left + delta)
          } else pref.right = Math.min(current.rightMax, Math.max(minimumDetail, current.right - delta))
          save()
        }}
      />
    )
  }
  return { shell, compact, toggleLeft, divider }
}
