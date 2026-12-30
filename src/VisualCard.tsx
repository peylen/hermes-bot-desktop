import { ui, collator, compact, locale } from './i18n/index.ts'
import { useState, type CSSProperties } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChartColumn,
  ChartLine,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSun,
  CloudSnow,
  Sun,
  Wind,
  Table2,
  CloudMoon,
  Check,
  Copy,
} from 'lucide-react'
import { numberValue, type Card } from './gateway/visual'
import { paint } from './characters/light'

const views = {
  bar: [ChartColumn, '柱状图'],
  line: [ChartLine, '折线图'],
  table: [Table2, '数据表'],
} as const
type View = keyof typeof views
function brief(value: string) {
  if (value.length <= 8) return value
  const n = numberValue(value)
  return n == null ? value : Math.abs(n) < 0.001 && n !== 0 ? n.toExponential(1) : compact.format(n)
}

function Plot({ card, mode }: { card: Card; mode: 'bar' | 'line' }) {
  const rows = card.rows
  const points = rows.map((row) => numberValue(row[1])!)
  const max = Math.max(...points),
    min = Math.min(...points)
  const base = mode === 'bar' ? Math.min(0, min) : min - (max - min) * 0.14
  const top = mode === 'bar' ? Math.max(0, max) : max + (max - min) * 0.08
  const y = (n: number) =>
    top === base ? (mode === 'bar' ? 100 : 50) : 100 * (1 - (n - base) / (top - base))
  const zero = y(0)
  const [locked, lock] = useState<number>()
  const [hover, peek] = useState<number>()
  const active = hover ?? locked
  const selected = active != null && active < rows.length ? active : points.indexOf(max)
  const per = 100 / points.length
  const xy = points.map((n, i) => (i + 0.5) * per + ',' + y(n)).join(' ')
  return (
    <>
      <div className="vcPlotScroll">
        <div
          className={'vcPlot plot-' + mode}
          style={{ minWidth: rows.length * 48 }}
          onPointerLeave={() => peek(undefined)}
        >
          <div className="vcAxis" style={{ top: (mode === 'bar' ? zero : 100) + '%' }} />
          {mode === 'line' && (
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <polygon
                points={per / 2 + ',100 ' + xy + ' ' + (100 - per / 2) + ',100'}
                fill="var(--vc-wash)"
              />
              <polyline
                points={xy}
                fill="none"
                stroke="var(--vc-accent)"
                strokeWidth="2.2"
                strokeLinejoin="round"
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          )}
          {rows.map(([label, value], i) => {
            const pos = y(points[i])
            const desc = label + ' · ' + value + card.unit
            return (
              <button
                key={i}
                className="vcPoint"
                data-active={i === selected}
                aria-label={desc}
                aria-pressed={locked === i}
                data-tip={desc}
                onPointerEnter={() => peek(i)}
                onFocus={() => peek(i)}
                onBlur={() => peek(undefined)}
                onClick={() => {
                  lock(i === locked ? undefined : i)
                  peek(undefined)
                }}
              >
                {mode === 'bar' ? (
                  <span
                    className="vcBar"
                    style={{
                      top: Math.min(pos, zero) + '%',
                      height: Math.abs(pos - zero) + '%',
                      transformOrigin: points[i] < 0 ? 'top' : 'bottom',
                    }}
                    data-negative={points[i] < 0}
                  />
                ) : (
                  <span className="vcDot" style={{ top: pos + '%' }} />
                )}
                <span
                  className="vcValue"
                  style={{ top: pos + '%' }}
                  data-negative={mode === 'bar' && points[i] < 0}
                >
                  {brief(value)}
                </span>
                <span className="vcLabel">{label}</span>
              </button>
            )
          })}
        </div>
      </div>
      {locked != null && rows[locked] && (
        <div className="vcDetail" aria-live="polite">
          {rows[locked][0]}
          <strong>
            {rows[locked][1]}
            {card.unit}
          </strong>
        </div>
      )}
    </>
  )
}

const pageSize = 6
function DataTable({ rows }: { rows: string[][] }) {
  const [sort, order] = useState<{ column: number; dir: 1 | -1 }>()
  const [page, go] = useState(0)
  const [copy, status] = useState('')
  const data = rows.slice(1)
  const numeric = rows[0].map((_, i) => data.every((row) => numberValue(row[i].replace(/%$/, '')) != null))
  if (sort) {
    const { column: i, dir } = sort
    data.sort(
      (a, b) =>
        dir *
        (numeric[i]
          ? numberValue(a[i].replace(/%$/, ''))! - numberValue(b[i].replace(/%$/, ''))!
          : collator.compare(a[i], b[i])),
    )
  }
  const pages = Math.ceil(data.length / pageSize)
  const current = Math.min(page, pages - 1)
  async function copyRows() {
    try {
      await window.hermes.copyText(
        [rows[0], ...data]
          .map((row) =>
            row
              .map((cell) => {
                const safe = cell.replaceAll('\t', ' ')
                return /^[=+@-]/.test(safe) && numberValue(safe) == null ? "'" + safe : safe
              })
              .join('\t'),
          )
          .join('\n'),
      )
      status('已复制')
    } catch {
      status('复制失败')
    }
    window.setTimeout(() => status(''), 1600)
  }
  return (
    <>
      <div className="vcData" role="region" aria-label={ui('数据明细')} tabIndex={0}>
        <table>
          <thead>
            <tr>
              {rows[0].map((name, i) => {
                const dir = sort?.column === i ? sort.dir : undefined
                const Icon = dir === 1 ? ArrowUp : dir === -1 ? ArrowDown : ArrowUpDown
                return (
                  <th
                    key={i}
                    data-numeric={numeric[i]}
                    aria-sort={dir === 1 ? 'ascending' : dir === -1 ? 'descending' : 'none'}
                  >
                    <button
                      onClick={() => {
                        order(dir === -1 ? undefined : { column: i, dir: dir === 1 ? -1 : 1 })
                        go(0)
                      }}
                      data-tip={locale === 'en' ? ui('排序依据') + name : '按' + name + ui('排序')}
                    >
                      {name}
                      <Icon size={12} />
                    </button>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {data.slice(current * pageSize, (current + 1) * pageSize).map((row, i) => (
              <tr key={i}>
                {row.map((value, j) => (
                  <td key={j} data-numeric={numeric[j]}>
                    {value}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="vcFoot">
        <button
          className="vcCopy"
          onClick={() => void copyRows()}
          data-tip={ui('复制全部行')}
          aria-label={ui('复制表格')}
        >
          {copy === '已复制' ? <Check size={13} /> : <Copy size={13} />}
          {ui(copy || '复制表格')}
        </button>
        <span>
          {data.length} {ui('行')}
        </span>
        {pages > 1 && (
          <div className="vcPages">
            <button disabled={!current} onClick={() => go(current - 1)} aria-label={ui('上一页')}>
              <ChevronLeft />
            </button>
            {current + 1} / {pages}
            <button
              disabled={current === pages - 1}
              onClick={() => go(current + 1)}
              aria-label={ui('下一页')}
            >
              <ChevronRight />
            </button>
          </div>
        )}
      </div>
    </>
  )
}
function Series({ card }: { card: Card }) {
  const [view, change] = useState<View>(card.kind as View)
  const tabular = card.kind === 'table'
  const convertible =
    !tabular ||
    (card.rows.length <= 25 &&
      card.rows[0].length === 2 &&
      card.rows.slice(1).every((r) => r[0] && numberValue(r[1]) != null))
  const rows = tabular
    ? card.rows
    : [[ui('项目'), card.unit ? ui('数值（') + card.unit + ui('）') : ui('数值')], ...card.rows]
  return (
    <>
      <div className="vcHeader">
        <strong data-tip={card.title.length > 24 ? card.title : undefined}>
          {tabular && view !== 'table' ? rows[0][1] : card.title}
          {card.unit && !card.title.includes(card.unit) && <small>（{card.unit}）</small>}
        </strong>
        {convertible && (
          <div className="vcViews" role="group" aria-label={ui('显示方式')}>
            {(Object.keys(views) as View[]).map((k) => {
              const [Icon, label] = views[k]
              return (
                <button
                  key={k}
                  aria-pressed={k === view}
                  aria-label={ui(label)}
                  data-tip={ui(label)}
                  onClick={() => change(k)}
                >
                  <Icon size={15} />
                </button>
              )
            })}
          </div>
        )}
      </div>
      {view === 'table' || !convertible ? (
        <DataTable rows={rows} />
      ) : (
        <Plot card={tabular ? { ...card, rows: rows.slice(1) } : card} mode={view} />
      )}
    </>
  )
}
function Sky({ text, size }: { text: string; size: number }) {
  const Icon = /雷|thunder/i.test(text)
    ? CloudLightning
    : /雪|snow/i.test(text)
      ? CloudSnow
      : /雨|rain|shower/i.test(text)
        ? CloudRain
        : /雾|霧|霾|fog|haze/i.test(text)
          ? CloudFog
          : /风|風|wind/i.test(text)
            ? Wind
            : /夜|night/i.test(text)
              ? CloudMoon
              : /多云|多雲|partly/i.test(text)
                ? CloudSun
                : /晴|sunny|clear/i.test(text)
                  ? Sun
                  : Cloud
  return (
    <Icon
      aria-hidden="true"
      size={size}
      strokeWidth={size > 30 ? 1.55 : 1.8}
      className={'vcSky ' + (Icon === Sun ? 'sun' : Icon === CloudSun ? 'partly' : '')}
    />
  )
}
function Weather({ card }: { card: Card }) {
  const [day, select] = useState(0)
  const [fahrenheit, setUnit] = useState(false)
  const index = Math.min(day, card.rows.length - 1)
  const [name, condition, low, high] = card.rows[index]
  const temp = (n: string) => (fahrenheit ? String(Math.round(+n * 1.8 + 32)) : n)
  const range = (lo: string, hi?: string) => temp(lo) + '°' + (hi ? ' – ' + temp(hi) + '°' : '')
  return (
    <>
      <div className="vcHeader">
        <strong>{card.title}</strong>
        <button
          className="vcUnit"
          aria-label={fahrenheit ? ui('切换到摄氏度') : ui('切换到华氏度')}
          data-tip={fahrenheit ? ui('切换到摄氏度') : ui('切换到华氏度')}
          onClick={() => setUnit(!fahrenheit)}
        >
          {fahrenheit ? '°F' : '°C'}
        </button>
      </div>
      <div className="vcForecast" key={index} aria-live="polite">
        <div>
          <strong>{range(low, high)}</strong>
          <span>
            {name} · {condition}
          </span>
        </div>
        <Sky text={condition} size={48} />
      </div>
      {card.rows.length > 1 && (
        <div className="vcDays">
          {card.rows.map(([d, sky, lo, hi], i) => (
            <button
              aria-pressed={i === index}
              key={i}
              onClick={() => select(i)}
              data-tip={d + ' · ' + sky + ' ' + range(lo, hi)}
              aria-label={d + ' ' + sky + ' ' + range(lo, hi)}
            >
              <span>{d}</span>
              <Sky text={sky} size={21} />
              <span>
                {hi && <small>{temp(lo)}° </small>}
                {temp(hi || lo)}°
              </span>
            </button>
          ))}
        </div>
      )}
    </>
  )
}
function CardsList({ card }: { card: Card }) {
  const [expanded, show] = useState<number>()
  return (
    <>
      <div className="vcHeader">
        <strong>{card.title}</strong>
      </div>
      <div className="vcList">
        {card.rows.map(([label, value, detail], i) => {
          const body = (
            <>
              <strong>{label}</strong>
              <span>{value}</span>
            </>
          )
          return (
            <div key={i}>
              {detail ? (
                <>
                  <button aria-expanded={expanded === i} onClick={() => show(expanded === i ? undefined : i)}>
                    {body}
                    <ChevronDown size={14} />
                  </button>
                  <div className="vcMore" aria-hidden={expanded !== i}>
                    <div>{detail}</div>
                  </div>
                </>
              ) : (
                <div className="vcPair">{body}</div>
              )}
            </div>
          )
        })}
      </div>
    </>
  )
}
export function VisualCard({ card, color }: { card: Card; color: string }) {
  return (
    <section
      className={'messageViz vc-' + card.kind}
      aria-label={card.title}
      style={{ '--vc-color': paint(color) } as CSSProperties}
    >
      {card.kind === 'weather' ? (
        <Weather card={card} />
      ) : card.kind === 'list' ? (
        <CardsList card={card} />
      ) : (
        <Series card={card} />
      )}
    </section>
  )
}
export function PendingCard() {
  return (
    <div className="vcPending" role="status">
      <ChartColumn size={16} />
      {ui('正在整理卡片')}
    </div>
  )
}
