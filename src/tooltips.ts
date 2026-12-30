import './tooltips.css'

// One host per window, including controls rendered into portals and fullscreen.
// Only text is copied from the target, never markup from a message or filename.
export function installTooltips() {
  const tip = document.createElement('div')
  tip.className = 'appTip'
  tip.id = 'hermes-hover-tip'
  tip.setAttribute('role', 'tooltip')
  tip.popover = 'manual'
  const label = document.createElement('span')
  const keys = document.createElement('kbd')
  tip.append(label, keys)
  document.body.append(tip)
  let anchor: HTMLElement | null = null
  let timer = 0
  let keyboard = false
  let lastShown = -Infinity
  const abort = new AbortController()
  const events = { capture: true, signal: abort.signal }
  const watched = new ResizeObserver(() => {
    if (!anchor?.isConnected || !anchor.getClientRects().length) hide()
    else if (tip.matches(':popover-open')) place(anchor)
  })

  function place(el: HTMLElement) {
    const r = el.getBoundingClientRect()
    const w = tip.offsetWidth,
      h = tip.offsetHeight
    const margin = 8,
      gap = 7
    let x = r.left + (r.width - w) / 2,
      y = r.top - h - gap
    let side = 'top'
    if (el.closest('.compactRail') && r.right + w + gap <= innerWidth - margin) {
      x = r.right + gap
      y = r.top + (r.height - h) / 2
      side = 'right'
    } else if (y < margin + 48 || el.closest('header,.leftTools,.detailTools,.viewBar')) {
      y = r.bottom + gap
      side = 'bottom'
      if (y + h > innerHeight - margin && r.top > h + gap + margin) {
        y = r.top - h - gap
        side = 'top'
      }
    }
    tip.dataset.side = side
    tip.style.left = Math.round(Math.max(margin, Math.min(x, innerWidth - w - margin))) + 'px'
    tip.style.top = Math.round(Math.max(margin, Math.min(y, innerHeight - h - margin))) + 'px'
  }
  function hide() {
    clearTimeout(timer)
    watched.disconnect()
    if (tip.matches(':popover-open')) {
      lastShown = performance.now()
      tip.hidePopover()
      label.textContent = keys.textContent = ''
    }
    if (anchor?.getAttribute('aria-describedby') === tip.id) anchor.removeAttribute('aria-describedby')
    anchor = null
  }
  function target(node: EventTarget | null) {
    if (!(node instanceof Element)) return null
    const el = node.closest<HTMLElement>('[data-tip],button[aria-label]')
    if (
      !el ||
      el.closest('[inert],.personalMenu,.foot .user,.speakerFace,.mention,.repoCard,.filePeek') ||
      el.matches('[data-popup-open]')
    )
      return null
    // A text button is its own label. Icon buttons can reuse their accessible name.
    if (!el.dataset.tip && el.textContent?.trim()) return null
    return el
  }
  function queue(el: HTMLElement | null, viaKeys = false) {
    if (el === anchor) return
    hide()
    if (!el) return
    anchor = el
    timer = window.setTimeout(
      () => {
        if (
          !el.isConnected ||
          !el.getClientRects().length ||
          el.matches('[data-popup-open]') ||
          el.closest('[inert]') ||
          (viaKeys ? !el.matches(':focus-visible') : !el.matches(':hover'))
        )
          return hide()
        const text = el.dataset.tip || el.getAttribute('aria-label')
        if (!text) return hide()
        label.textContent = text
        keys.textContent = el.dataset.keys || ''
        if (!el.hasAttribute('aria-describedby') && el.getAttribute('aria-label') !== text)
          el.setAttribute('aria-describedby', tip.id)
        tip.showPopover()
        place(el)
        watched.observe(el)
      },
      viaKeys ? 150 : performance.now() - lastShown < 320 ? 80 : 360,
    )
  }
  document.addEventListener(
    'pointerover',
    (e) => {
      if (e.pointerType === 'touch' || e.buttons) return
      queue(target(e.target))
    },
    events,
  )
  document.addEventListener(
    'pointerout',
    (e) => {
      if (anchor && (!(e.relatedTarget instanceof Node) || !anchor.contains(e.relatedTarget))) hide()
    },
    events,
  )
  document.addEventListener(
    'pointerdown',
    () => {
      keyboard = false
      hide()
    },
    events,
  )
  document.addEventListener(
    'keydown',
    (e) => {
      keyboard = e.key === 'Tab' || e.key.startsWith('Arrow')
      hide()
    },
    events,
  )
  document.addEventListener(
    'focusin',
    (e) => {
      if (keyboard) queue(target(e.target), true)
    },
    events,
  )
  document.addEventListener('focusout', hide, events)
  for (const type of ['pointercancel', 'dragstart', 'contextmenu', 'fullscreenchange', 'visibilitychange'])
    document.addEventListener(type, hide, events)
  document.addEventListener(
    'scroll',
    (e) => {
      if (e.target === document || (anchor && e.target instanceof Element && e.target.contains(anchor))) hide()
    },
    events,
  )
  window.addEventListener('blur', hide, { signal: abort.signal })
  window.addEventListener('resize', hide, { signal: abort.signal })
  return () => {
    abort.abort()
    hide()
    tip.remove()
  }
}
