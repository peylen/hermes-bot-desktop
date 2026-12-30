import { LightTheme, paint } from './light'
export { colors } from './light'
import { memo, useContext, useEffect, useRef } from 'react'
import type { Bot } from '../types'
import './avatar.css'
export const roles = [
  '办公助手',
  '程序开发',
  '财务助手',
  '设计助手',
  '运营助手',
  '数据分析',
  '搜索研究',
  '日程管理',
  '邮件助手',
  '服务器运维',
  '客服助手',
  '文件管理',
  '创意助手',
  '综合助手',
]
export type Mood = 'idle' | 'think' | 'work' | 'done' | 'wait' | 'error' | 'offline'
// The eyes and the moving props share the same 64-unit coordinate system in both themes.
const ink = 'var(--face-ink)'
const cut = {
  stroke: ink,
  strokeWidth: 2.5,
  strokeLinejoin: 'round' as const,
  strokeLinecap: 'round' as const,
  fill: 'none',
}
const edge = { ...cut, stroke: 'var(--rim)', strokeWidth: 3, fill: 'currentColor' }
const shine = { ...cut, stroke: '#fff', opacity: 0.42, strokeWidth: 2, className: 'engraving' }
const shadow = { fill: '#241330', opacity: 0.16 }
const art = [
  <>
    <path d="M3 18Q3 14 7 14L30 18H34L54 14Q59 13 59 18V52Q59 56 55 56Q42 54 34 59H28Q17 55 7 56Q3 57 3 53Z" />
    <path {...shadow} d="M3 17H59V52Q45 49 32 56Q15 50 3 53Z" />
    <path {...edge} d="M5 15Q5 12 8 11Q19 8 31 14Q43 8 54 11Q57 12 57 15V49Q43 46 31 53Q18 47 5 50Z" />
    <path {...shadow} d="M31 14Q43 8 54 11Q57 12 57 15V49Q43 46 31 53Z" />
    <path {...shine} d="M10 15Q18 13 26 16" />
    <path {...cut} d="M31 15V20M31 43V52" opacity=".65" />
    <path className="page" fill="var(--rim)" opacity="0" d="M31 14Q44 9 56 13V48Q44 45 31 53Z" />
    <g className="prop">
      <path {...edge} d="M43 34L53 6Q54 2 58 3L60 4Q64 5 62 10L52 37 44 44Z" />
      <path {...cut} d="M52 11L60 14M44 34L51 37" />
      <path {...shine} d="M54 17L49 31" />
      <path fill={ink} d="M43 39L48 41 44 45Z" />
    </g>
  </>,
  <>
    <rect x="3" y="8" width="58" height="48" rx="11" />
    <rect {...shadow} x="6" y="21" width="52" height="32" rx="8" />
    <path {...cut} d="M5 21H59M11 15h.6m5 0h.6m5 0h.6M11 31l5 5-5 5" />
    <path {...shine} d="M32 15H51M10 50H38" />
    <rect className="prop" fill={ink} x="42" y="43" width="11" height="3.5" rx="1.75" />
  </>,
  <>
    <rect x="9" y="3" width="46" height="58" rx="10" />
    <rect {...shadow} x="13" y="7" width="38" height="27" rx="6" />
    <path {...shine} d="M16 15Q16 10 21 10H39" />
    {[0, 1, 2, 3, 4, 5].map((n) => (
      <rect
        className="prop"
        key={n}
        style={{ animationDelay: n * 0.13 + 's' }}
        x={16 + (n % 3) * 11}
        y={38 + Math.floor(n / 3) * 10}
        width="8"
        height="6"
        rx="2.5"
        fill={ink}
        opacity={n === 5 ? 1 : 0.7}
      />
    ))}
  </>,
  <>
    <path d="M33 5C50 4 62 15 59 28C57 39 40 34 42 45C46 62 24 64 11 51C-5 35 6 7 33 5Z" />
    <path {...shine} d="M12 22Q17 12 29 10" />
    {[
      [13, 31],
      [19, 19],
      [32, 14],
      [19, 47],
    ].map(([x, y]) => (
      <circle key={x + y} cx={x} cy={y} r="3.5" fill={ink} opacity=".8" />
    ))}
    <g className="prop">
      <path
        {...edge}
        d="M43 42L57 18Q60 13 62 18Q63 20 61 24L51 46Q52 55 45 58Q41 60 36 58Q41 55 40 51Q39 45 43 42Z"
      />
      <path {...cut} d="M44 42L50 45M47 37L53 40" />
      <path {...shine} d="M46 49Q46 54 43 55" />
    </g>
  </>,
  <>
    <path d="M10 21H17Q29 19 45 8Q51 5 51 13V47Q51 54 45 51L26 43L29 54Q30 59 26 59H21Q18 59 17 55L13 42H10Q3 42 3 35V28Q3 21 10 21Z" />
    <path {...cut} d="M15 23V40M18 41L25 43" opacity=".7" />
    <path {...shine} d="M20 24L39 16M46 17V41" />
    <path
      className="prop"
      d="M56 21Q63 30 56 39"
      stroke="currentColor"
      fill="none"
      strokeWidth="4"
      strokeLinecap="round"
    />
  </>,
  <>
    {[0, 1, 2].map((i) => (
      <g key={i} className="prop" style={{ animationDelay: i * 0.17 + 's' }}>
        <rect x={4 + i * 19} y={31 - i * 13} width="17" height={26 + i * 13} rx="5" />
        <path {...shine} d={'M' + (8 + i * 19) + ' ' + (36 - i * 13) + 'h8'} />
      </g>
    ))}
    <rect x="6" y="32" width="52" height="25" rx="6" />
    <path {...cut} d="M8 52H16M48 52H56" opacity=".42" className="engraving" />
  </>,
  <>
    <path d="M38 44L44 38 59 51Q65 56 59 61Q55 65 50 60Z" />
    <circle cx="26" cy="26" r="23.5" />
    <circle {...shadow} cx="26" cy="26" r="18" />
    <circle {...cut} cx="26" cy="26" r="18.5" />
    <path className="prop" {...cut} d="M14 21Q17 14 24 13" stroke="white" opacity=".85" />
    <path {...shine} d="M47 46L56 54" />
    <path {...cut} d="M43 49L49 43" opacity=".7" />
  </>,
  <>
    <path d="M15 10H49Q59 10 59 20V43L44 58H15Q5 58 5 48V20Q5 10 15 10Z" />
    <path {...cut} d="M6 23H58" />
    <path d="M19 6V16M45 6V16" stroke="currentColor" strokeWidth="8" strokeLinecap="round" />
    <path {...cut} d="M19 10V16M45 10V16" />
    <path {...shine} d="M11 29V45Q11 51 17 51H29" />
    <path className="prop" d="M58 43H49Q44 43 44 48V57Z" fill={ink} opacity=".58" />
  </>,
  <>
    <path d="M5 21L27 6Q32 2 37 6L59 21V42H5Z" />
    <path {...shadow} d="M5 21L27 6Q32 2 37 6L59 21 32 40Z" />
    <g className="prop">
      <rect {...edge} x="11" y="12" width="42" height="27" rx="5" />
      <path {...shine} d="M18 18H44M18 23H32" />
    </g>
    <path d="M3 21Q3 18 7 20L32 33 57 20Q61 18 61 21V47Q61 56 52 56H12Q3 56 3 47Z" />
    <path {...cut} d="M5 20L29 32Q32 34 35 32L59 20M6 52L17 41M58 52L47 41" />
    <path {...shine} d="M16 52H44" />
  </>,
  <>
    {[0, 1, 2].map((i) => (
      <g key={i}>
        <rect x="6" y={4 + i * 19} width="52" height={i === 1 ? 18 : 17} rx="6" />
        {i !== 1 && <path {...cut} opacity=".55" d={'M13 ' + (12.5 + i * 19) + 'h11m5 0h4'} />}
        <circle
          className="prop"
          style={{ animationDelay: i * 0.24 + 's' }}
          cx="50"
          cy={12.5 + i * 19}
          r="2.5"
          fill={ink}
        />
      </g>
    ))}
  </>,
  <>
    <path
      d="M7 36V29C7 15 18 5 32 5S57 15 57 29V42Q57 56 40 56"
      fill="none"
      stroke="currentColor"
      strokeWidth="5"
    />
    <rect x="13" y="15" width="38" height="35" rx="14" />
    <path {...shine} d="M19 25Q21 19 29 19" />
    <g className="prop">
      <rect x="2" y="25" width="9" height="20" rx="4.5" />
      <rect x="53" y="25" width="9" height="20" rx="4.5" />
      <rect x="28" y="52" width="15" height="8" rx="4" />
      <path {...shine} d="M6 30V38M57 30V38" />
    </g>
  </>,
  <>
    <path d="M3 49V15Q3 8 11 8H22Q25 8 29 13L31 15H51Q57 15 57 21V50Z" />
    <path {...shadow} d="M3 49V15Q3 8 11 8H22Q25 8 29 13L31 15H51Q57 15 57 21V50Z" />
    <g className="prop">
      <rect x="10" y="17" width="42" height="30" rx="4" fill="#fff" stroke="#291c392e" strokeWidth="2" />
      <path d="M16 23H39M16 28H31" stroke="#292033" strokeWidth="2" strokeLinecap="round" opacity=".4" />
    </g>
    <path {...edge} d="M3 50L8 28Q9 23 15 23H56Q63 23 61 31L57 50Q56 57 49 57H9Q2 57 3 50Z" />
    <path {...shine} d="M10 43L13 30Q14 28 18 28H30" />
  </>,
  <>
    <path d="M23 48C22 39 11 37 11 24A21 21 0 1 1 53 24C53 37 42 40 41 48Q32 51 23 48Z" />
    <path {...shine} d="M17 19Q20 10 30 9" />
    <path {...cut} d="M27 39L32 43 37 39M32 43V48" opacity=".6" className="engraving" />
    <path d="M24 54H40M28 60H36" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
    <path
      className="prop"
      stroke="currentColor"
      strokeWidth="3.2"
      strokeLinecap="round"
      d="M4 9L8 13M60 9L56 13M2 27H6M58 27H62"
    />
  </>,
  <>
    <g className="prop">
      <path d="M23 20Q13 19 4 13Q1 11 1.5 16C2 24 5 29 12 32L6 31Q3 31 5 35Q9 44 22 45ZM41 20Q51 19 60 13Q63 11 62.5 16C62 24 59 29 52 32L58 31Q61 31 59 35Q55 44 42 45Z" />
      <path {...shine} d="M6 19Q10 23 16 24M58 19Q54 23 48 24" />
      <path {...shadow} d="M6 33Q11 38 20 36L22 45Q9 44 6 33M58 33Q53 38 44 36L42 45Q55 44 58 33" />
    </g>
    <path d="M12 32C12 18 20 10 32 10S52 18 52 32Q52 53 32 55Q12 54 12 32Z" />
    <path {...shadow} d="M13 39Q19 50 32 50T51 39Q49 53 32 55Q17 54 13 39Z" />
    <path {...shine} d="M20 21Q24 15 32 15" />
    <path d="M22 56Q32 59 42 56L34 62Q32 63 30 62Z" />
  </>,
]
const anchors = [
  [28, 32],
  [32, 35],
  [32, 21],
  [30, 32],
  [33, 30],
  [32, 42],
  [26, 27],
  [32, 38],
  [32, 43],
  [29, 32],
  [32, 33],
  [32, 40],
  [32, 26],
  [32, 32],
]
const watched = new Set<HTMLElement>()
let observer: IntersectionObserver | undefined
function listen() {
  observer ??= new IntersectionObserver((entries) =>
    entries.forEach((e) => {
      const el = e.target as HTMLElement
      el.classList.toggle('asleep', !e.isIntersecting)
      if (e.isIntersecting) watched.add(el)
      else watched.delete(el)
    }),
  )
}
let frame = 0
let instances = 0
function gaze(e: PointerEvent) {
  if (frame || e.buttons || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  frame = requestAnimationFrame(() => {
    frame = 0
    const all = Array.from(watched, (el) => {
      const r = el.getBoundingClientRect()
      const x = e.clientX - r.left - r.width / 2,
        y = e.clientY - r.top - r.height / 2
      const d = Math.hypot(x, y)
      return { el, x, y, f: (Math.max(0, 1 - d / 340) * 4.3) / Math.max(d, 32) }
    })
    for (const { el, x, y, f } of all) {
      el.style.setProperty('--lean', (x * f * 2.5).toFixed(1) + 'deg')
      el.style.setProperty('--x', x * f + 'px')
      el.style.setProperty('--y', y * f + 'px')
    }
  })
}
export const Avatar = memo(function Avatar({
  bot,
  size = 40,
  mood = 'idle',
  active = false,
}: {
  bot: Pick<Bot, 'role' | 'color'>
  size?: number
  mood?: Mood
  active?: boolean
}) {
  const ref = useRef<HTMLSpanElement>(null)
  useEffect(() => {
    const el = ref.current!
    listen()
    observer!.observe(el)
    if (++instances === 1) window.addEventListener('pointermove', gaze, { passive: true })
    return () => {
      observer?.unobserve(el)
      watched.delete(el)
      if (--instances === 0) window.removeEventListener('pointermove', gaze)
    }
  }, [])
  const role = art[bot.role] ? bot.role : 13
  const light = useContext(LightTheme)
  const [x, y] = anchors[role]
  const eye = light ? '#fff' : '#151319'
  return (
    <span
      aria-hidden
      data-small={size < 32}
      ref={ref}
      className={'avatar r' + role + ' ' + mood + (active ? ' preview' : '')}
      style={
        {
          '--face-ink': eye,
          width: size,
          height: size,
          color: paint(bot.color),
          '--phase': -(role * 0.457) + 's',
        } as React.CSSProperties
      }
    >
      <svg viewBox="0 0 64 64" fill="currentColor">
        <g className="body">
          {art[role]}
          <g transform={'translate(' + x + ' ' + y + ')'}>
            <g className="look">
              <g className="eyes" fill={eye}>
                {[-6.5, 6.5].map((cx) =>
                  mood === 'done' ? (
                    <path key={cx} d={'M' + (cx - 4) + ' 1q4 -9 8 0'} {...cut} stroke={eye} strokeWidth="4" />
                  ) : light ? (
                    <rect key={cx} x={cx * 1.13 - 3.1} y="-7.6" width="6.2" height="15.2" rx="3.1" />
                  ) : (
                    <rect key={cx} x={cx - 3.2} y="-6.9" width="6.4" height="13.8" rx="3.2" />
                  ),
                )}
              </g>
            </g>
          </g>
        </g>
      </svg>
    </span>
  )
})
