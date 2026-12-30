import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import './stream.css'

const motion = matchMedia('(prefers-reduced-motion: reduce)')
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

// Keep the gateway transcript authoritative. Only pace the visible tail of a live answer.
export function useStreamText(text: string, live: boolean) {
  const [shown, show] = useState(() =>
    live && !(motion.matches || document.documentElement.dataset.motion === 'reduce')
      ? prefix(text, Math.max(1, text.length - 18))
      : text,
  )
  const latest = useRef(text),
    cursor = useRef(shown),
    frame = useRef(0),
    last = useRef(0)
  useLayoutEffect(() => {
    latest.current = text
    if (!live) {
      if (cursor.current !== text) {
        cursor.current = text
        show(text)
      }
      return
    }
    const paint = (now: number) => {
      frame.current = 0
      const target = latest.current
      const previous = cursor.current
      if (target === previous) return
      const dt = now - last.current
      const instant =
        motion.matches ||
        document.documentElement.dataset.motion === 'reduce' ||
        document.hidden ||
        !target.startsWith(previous)
      if (!instant && dt < 25) {
        frame.current = requestAnimationFrame(paint)
        return
      }
      const gap = target.length - previous.length
      const amount = Math.max(1, gap - 96, Math.ceil(gap * (1 - Math.exp(-Math.min(dt, 42) / 72))))
      const next = instant ? target : prefix(target, previous.length + amount)
      cursor.current = next
      last.current = now
      show(next)
      if (next !== target) frame.current = requestAnimationFrame(paint)
    }
    if (!frame.current && cursor.current !== text) frame.current = requestAnimationFrame(paint)
  }, [text, live])
  useLayoutEffect(
    () => () => {
      cancelAnimationFrame(frame.current)
      frame.current = 0
    },
    [live],
  )
  return live && !(motion.matches || document.documentElement.dataset.motion === 'reduce') ? shown : text
}
function prefix(text: string, end: number) {
  if (end >= text.length) return text
  const start = Math.max(0, end - 48)
  const part = graphemes.segment(text.slice(start, end + 64)).containing(end - start - 1)
  return text.slice(0, part ? start + part.index + part.segment.length : end)
}

// Paint the last few graphemes using ranges. This leaves Markdown and the user's selection intact.
const bands = ['inkEdge', 'inkLight', 'inkWarm', 'inkSoft']
function findTail(box: HTMLElement) {
  const walker = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
  let end: Node = box
  while (end.lastChild) end = end.lastChild
  walker.currentNode = end
  do {
    const node = walker.currentNode
    if (
      node.nodeType === Node.TEXT_NODE &&
      node.textContent?.trim() &&
      !node.parentElement?.closest('button,.katex-mathml,[aria-hidden=true]')
    )
      return node as Text
  } while (walker.previousNode())
}
type EdgeProps = { box: RefObject<HTMLDivElement | null>; text: string }

// A turn can stay open while Hermes thinks or runs a tool. Track the displayed
// text, not the turn lifetime. Remove the whole effect on the punctuation frame.
export function StreamHead({ box, text }: EdgeProps) {
  const [idleText, expire] = useState<string>()
  const ended = !text || /[。！？.!?…][”’」』）】》"'*~_)\]\x60]*\s*$|[\r\n]\s*$/.test(text)
  useLayoutEffect(() => {
    if (ended) return
    // Allow the gap between tokens, but never leave a light on an idle fragment.
    const timer = window.setTimeout(() => expire(text), 110)
    return () => clearTimeout(timer)
  }, [ended, text])
  return ended || text === idleText ? null : <WritingEdge box={box} text={text} />
}

function WritingEdge({ box, text }: EdgeProps) {
  const ref = useRef<HTMLSpanElement>(null)
  const previous = useRef<{ x: number; y: number } | undefined>(undefined)
  useLayoutEffect(() => {
    const body = box.current!,
      head = ref.current!
    const registry = CSS.highlights
    const clear = () => bands.forEach((k) => registry.delete(k))
    if (motion.matches) return
    const node = findTail(body)
    if (!node) {
      head.hidden = true
      return
    }
    const end = node.data.trimEnd().length
    const start = Math.max(0, end - 48)
    const offsets = Array.from(graphemes.segment(node.data.slice(start, end)), (s) => s.index + start).reverse()
    const range = (lo: number, hi: number) => {
      const r = document.createRange()
      r.setStart(node, lo)
      r.setEnd(node, hi)
      return r
    }
    const tip = range(offsets[0], end)
    const place = () => {
      if (!body.contains(node)) return
      const rect = tip.getBoundingClientRect(),
        bounds = body.getBoundingClientRect()
      if (!rect.height || !bounds.width) {
        head.hidden = true
        return
      }
      head.hidden = false
      const x = Math.min(bounds.width + 6, rect.right - bounds.left + 6),
        y = rect.top - bounds.top + rect.height / 2
      const from = previous.current
      if (from?.x === x && from.y === y) return
      head.style.transitionDuration =
        from && Math.abs(from.y - y) < 5 && x - from.x > 0 && x - from.x <= 20 ? '32ms' : '0ms'
      head.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)'
      previous.current = { x, y }
    }
    place()
    const ro = new ResizeObserver(place)
    ro.observe(body)
    let shift = 0
    const paint = () => {
      clear()
      const lengths = [1, 2, 3, 5]
      let right = end,
        used = 0
      for (let i = shift; i < bands.length && used < offsets.length; i++) {
        used = Math.min(offsets.length, used + lengths[i])
        const left = offsets[used - 1]
        registry.set(bands[i], new Highlight(range(left, right)))
        right = left
      }
    }
    paint()
    const timers = [86, 155, 225, 315].map((ms) =>
      window.setTimeout(() => {
        shift++
        paint()
      }, ms),
    )
    return () => {
      timers.forEach((t) => clearTimeout(t))
      clear()
      ro.disconnect()
    }
  }, [text, box])
  return (
    <span className="streamHead" ref={ref} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  )
}
