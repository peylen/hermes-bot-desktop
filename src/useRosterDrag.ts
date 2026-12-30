import { useLayoutEffect, useRef, useState, type PointerEvent as ReactPointer } from 'react'
import type { RosterDrop, Workspace } from './gateway/model'
import type { Bot } from './types'

type Hit = { dest: RosterDrop; marker?: HTMLElement }

function destination(list: HTMLElement, id: string, x: number, y: number): Hit | undefined {
  const hit = document.elementFromPoint(x, y)
  if (!hit || !list.contains(hit)) return
  const row = hit.closest<HTMLElement>('[data-bot-id]')
  const folder = hit.closest<HTMLElement>('[data-folder]')
  if (row) {
    if (row.dataset.botId === id) return
    const box = row.getBoundingClientRect()
    const pinned = !folder
    const horizontal = pinned && !list.closest('.compactRail')
    return {
      marker: row,
      dest: {
        row: row.dataset.botId,
        section: row.dataset.section!,
        pinned,
        after: horizontal ? x > box.left + box.width / 2 : y > box.top + box.height / 2,
      },
    }
  }
  if (folder) return { dest: { section: folder.dataset.folder!, pinned: false } }
}

export function useRosterDrag(w: Workspace) {
  const [drag, setDrag] = useState<Bot>()
  const [target, setTarget] = useState<string>()
  const [landing, setLanding] = useState<string>()
  useLayoutEffect(() => {
    if (!landing) return
    const timer = window.setTimeout(() => setLanding(undefined), 180)
    return () => clearTimeout(timer)
  }, [landing])
  const ghost = useRef<HTMLDivElement>(null)
  const stop = useRef<(() => void) | null>(null)
  const moved = useRef(false)
  const point = useRef({ x: 0, y: 0 })
  function position() {
    const { x, y } = point.current
    if (ghost.current) ghost.current.style.translate = x + 'px ' + y + 'px'
  }
  useLayoutEffect(position, [drag])
  useLayoutEffect(() => () => stop.current?.(), [w])

  function start(e: ReactPointer<HTMLDivElement>) {
    if (e.button !== 0 || !e.isPrimary || stop.current) return
    moved.current = false
    const button = (e.target as Element).closest('.rosterRow')
    if (!button) return
    const id = button.closest<HTMLElement>('[data-bot-id]')?.dataset.botId
    const bot = w.sidebarBots.find((b) => b.id === id)
    if (!bot) return
    const botId = bot.id
    const list = e.currentTarget
    const { pointerId, clientX, clientY } = e
    const abort = new AbortController()
    const options = { signal: abort.signal, capture: true }
    let frame = 0,
      last = performance.now()
    let marker: HTMLElement | undefined, folder: string | undefined

    function paint(time: number) {
      frame = 0
      const { x, y } = point.current
      const rect = list.getBoundingClientRect()
      // Accelerate only inside the two edge strips, independent of refresh rate.
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
        const edge = Math.min(48, rect.height / 4)
        const speed =
          Math.max(0, 1 - (rect.bottom - y) / edge) ** 2 - Math.max(0, 1 - (y - rect.top) / edge) ** 2
        if (speed) {
          const before = list.scrollTop
          list.scrollTop += speed * Math.min(32, Math.max(1, time - last)) * 0.65
          if (list.scrollTop !== before) frame = requestAnimationFrame(paint)
        }
      }
      last = time
      // Only a change of folder needs React (for expanding a folded section).
      const next = destination(list, botId, x, y)
      if (marker && marker !== next?.marker) delete marker.dataset.insert
      marker = next?.marker
      const edge = next?.dest.after ? 'after' : 'before'
      if (marker && marker.dataset.insert !== edge) marker.dataset.insert = edge
      const section = next?.dest.pinned ? undefined : next?.dest.section
      if (folder !== section) {
        folder = section
        setTarget(section)
      }
      position()
    }
    function schedule() {
      if (moved.current && !frame) frame = requestAnimationFrame(paint)
    }
    function move(event: PointerEvent) {
      if (event.pointerId !== pointerId) return
      const x = event.clientX,
        y = event.clientY
      point.current = { x, y }
      if (!moved.current) {
        if (Math.hypot(x - clientX, y - clientY) < 5) return
        moved.current = true
        if (document.activeElement instanceof HTMLElement && button?.contains(document.activeElement))
          document.activeElement.blur()
        list.setPointerCapture(pointerId)
        setLanding(undefined)
        setDrag(bot)
      }
      schedule()
    }
    function cancel() {
      abort.abort()
      stop.current = null
      cancelAnimationFrame(frame)
      if (marker) delete marker.dataset.insert
      if (list.hasPointerCapture(pointerId)) list.releasePointerCapture(pointerId)
      if (moved.current) {
        setDrag(undefined)
        setTarget(undefined)
      }
    }
    stop.current = cancel
    window.addEventListener('pointermove', move, options)
    window.addEventListener(
      'pointerup',
      (event) => {
        if (event.pointerId !== pointerId) return
        // A quick release can arrive before the scheduled paint.
        const hit = moved.current && destination(list, botId, event.clientX, event.clientY)
        cancel()
        if (hit) {
          setLanding(botId)
          void w.move(botId, hit.dest).catch(w.handle)
        }
      },
      options,
    )
    const lost = (event: PointerEvent) => {
      if (event.pointerId === pointerId) cancel()
    }
    list.addEventListener(
      'lostpointercapture',
      (event) => {
        if (event.target === list && event instanceof PointerEvent) lost(event)
      },
      options,
    )
    list.addEventListener('scroll', schedule, options)
    window.addEventListener('pointercancel', lost, options)
    window.addEventListener('blur', cancel, { signal: abort.signal })
    window.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape' && moved.current) {
          event.preventDefault()
          event.stopPropagation()
          cancel()
        }
      },
      options,
    )
  }
  return {
    drag,
    target,
    landing,
    ghost,
    events: {
      onPointerDown: start,
      onClickCapture(e: React.MouseEvent) {
        if (moved.current && e.detail) {
          e.preventDefault()
          e.stopPropagation()
          moved.current = false
        }
      },
    },
  }
}
