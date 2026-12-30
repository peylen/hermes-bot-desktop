import { ui, locale } from '../i18n/index.ts'
// The wire format is a tiny data-only HTML element. Never parse it into a DOM.
// All content goes through React text nodes. No attributes become DOM props.
export type CardKind = 'bar' | 'line' | 'table' | 'weather' | 'list'
export type Card = {
  kind: CardKind
  title: string
  unit: string
  rows: string[][]
}
export type CardPart = { text: string; card?: Card; pending?: boolean; literal?: boolean }

export const cardGuide =
  '\n\n[可视化消息] 适合时或按要求另起一行写<h-card type="bar" title="标题">甲|3;乙|5</h-card>。bar/line用名称|数值，可加unit。table首行表头。weather用日期|天气|低温|高温(℃)。list用项目|摘要|详情。只用真实数据，勿加围栏。'

// Avoid sending unrelated examples on the most common, unambiguous requests.
export function cardHint(text: string) {
  if (locale === 'en')
    return '\n\n[Visual messages] When useful or requested, add a line like <h-card type="bar" title="Title">A|3;B|5</h-card>. For bar/line use label|number and optional unit. Table starts with headers. Weather uses day|conditions|low|high in Celsius. List uses item|summary|details. Use lowercase types and real data only, no fences. Match the user’s language.'
  if (locale === 'zh-TW')
    return '\n\n[視覺化訊息] 適合時或按要求另起一行寫<h-card type="bar" title="標題">甲|3;乙|5</h-card>。bar/line用名稱|數值，可加unit。table首列為標題。weather用日期|天氣|低溫|高溫(℃)。list用項目|摘要|詳細資料。只用真實資料，勿加程式碼區塊。'
  if (/天气|气温|预报|天氣|氣溫|預報|weather|forecast/i.test(text) && !/表格|对比|折线|柱状/.test(text))
    return '\n\n[可视化消息] 有天气数据时另起一行写<h-card type="weather" title="地点">日期|天气|低温|高温</h-card>，摄氏度，分号隔天。勿编造或加围栏。'
  return cardGuide
}

export function wantsVisual(text: string, enabled: boolean) {
  if (/\b(?:plain text|text only|no (?:charts?|cards?|visuals?))\b/i.test(text)) return false
  text = text
    .replaceAll('視覺化', '可视化')
    .replaceAll('視化', '视化')
    .replaceAll('訊息', '消息')
    .replaceAll('圖', '图')
    .replaceAll('線', '线')
    .replaceAll('氣', '气')
    .replaceAll('純', '纯')
    .replaceAll('顯示', '显示')
    .replaceAll('關閉', '关闭')
  if (/^\s*\/|纯文[本字]|(?:关闭|关掉|禁用|不要|不用|无需|别用|不需要).{0,6}(?:图表|卡片|可视化)/.test(text))
    return false
  if (enabled) return true
  if (
    /\b(?:show|make|create|draw|use|display|render)\b.{0,26}\b(?:visual (?:message|card)|bar (?:chart|graph)|line (?:chart|graph)|weather card|chart card)\b/i.test(
      text,
    )
  )
    return true
  return /可视化(?:展示|显示|呈现|一下)|(?:用|做成|转成|变成|转为|画|生成|制作|显示为|呈现为|给我).{0,8}(?:可视化|柱状图|折线图|天气卡片|数据卡片|图表卡片)|可视化(?:消息|卡片)(?:展示|显示|呈现|[:：])/.test(
    text,
  )
}

export function requestsCard(text: string) {
  return wantsVisual(text, false)
}

const labels: Record<CardKind, string> = {
  bar: '数据对比',
  line: '变化趋势',
  table: '数据表',
  weather: '天气预报',
  list: '一览',
}
const numeric = /^[+-]?(?:\d+(?:\.\d+)?|\.\d+)$/
export function numberValue(s: string) {
  const n = s.replace(/^[+-]?(?:\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/, (m) => m.replaceAll(',', ''))
  return numeric.test(n) && Number.isFinite(+n) && Math.abs(+n) <= Number.MAX_SAFE_INTEGER ? +n : undefined
}
function decode(s: string) {
  return s.replace(
    /&(amp|quot|lt|gt|#39);/g,
    (_, key: string) => ({ amp: '&', quot: '"', lt: '<', gt: '>', '#39': "'" })[key]!,
  )
}
function cells(row: string) {
  return row
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((s) => s.trim())
}
function valid(rows: string[][]) {
  return (
    rows.length > 0 &&
    rows.length <= 61 &&
    rows.every((r) => r.length >= 2 && r.length <= 8 && r.some(Boolean) && r.every((s) => s.length <= 240))
  )
}
export function parseCard(raw: string): Card | undefined {
  if (raw.length > 12000) return
  const tag = /^<h-card\b([^<>]{0,240})>([^<>]+)<\/h-card>$/i.exec(raw)
  if (!tag) return
  const attrs = new Map<string, string>()
  let rest = tag[1]
  while (rest.trim()) {
    const match = /^\s+(type|title|unit)\s*=\s*(?:"([^"]*)"|'([^']*)'|([a-z]+))/i.exec(rest)
    if (!match) return
    const name = match[1].toLowerCase()
    if (attrs.has(name)) return
    attrs.set(name, decode(match[2] ?? match[3] ?? match[4]).trim())
    rest = rest.slice(match[0].length)
  }
  const kind = attrs.get('type')?.toLowerCase() as CardKind
  if (!Object.hasOwn(labels, kind)) return
  const title = attrs.get('title') || ui(labels[kind]),
    unit = attrs.get('unit') || ''
  if (title.length > 72 || unit.length > 12 || /[\r\n]/.test(title + unit)) return
  const rows = decode(tag[2])
    .split(/[;\n；]/)
    .filter((x) => x.trim())
    .map(cells)
  if (!valid(rows)) return
  if (kind === 'bar' || kind === 'line') {
    if (
      rows.length > 24 ||
      !rows.every(
        ([label, n, ...extra]) => label && !extra.length && numberValue(n.replace(/%$/, '')) != null,
      )
    )
      return
    const percent = rows.every((r) => r[1].endsWith('%'))
    if (rows.some((r) => r[1].endsWith('%')) && (!percent || (unit && unit !== '%'))) return
    if (percent) for (const r of rows) r[1] = r[1].slice(0, -1)
    return { kind, title, unit: percent ? '%' : unit, rows }
  }
  if (kind === 'weather') {
    if (unit && !['℃', '°C', 'C', '°'].includes(unit)) return
    if (
      rows.length > 14 ||
      !rows.every(
        (r) =>
          (r.length === 3 || r.length === 4) &&
          r[0] &&
          r[1] &&
          r.slice(2).every((v) => {
            const n = v.replace(/(?:℃|°C|°)$/i, '')
            return numeric.test(n) && Math.abs(+n) <= 150 && n.length <= 6
          }),
      )
    )
      return
    for (const r of rows) {
      for (let i = 2; i < r.length; i++) r[i] = r[i].replace(/(?:℃|°C|°)$/i, '')
      if (r.length === 4 && +r[2] > +r[3]) [r[2], r[3]] = [r[3], r[2]]
    }
  }
  if (kind === 'table' && (rows.length < 2 || rows.some((r) => r.length !== rows[0].length))) return
  if (kind === 'list' && rows.some((r) => r.length > 3 || !r[0])) return
  return { kind, title, unit, rows }
}
export function plainCard(card: Card) {
  return [
    card.title,
    ...card.rows.map((r) => {
      if (card.kind === 'weather') return r[0] + ' · ' + r[1] + '  ' + r.slice(2).join(' ~ ') + '℃'
      return r.join('  ') + (card.kind === 'bar' || card.kind === 'line' ? card.unit : '')
    }),
  ].join('\n')
}

// Simple Markdown tables are a useful fallback for group and older gateways.
// Keep links, code, math, formatting and ragged rows in the full Markdown renderer.
function markdownTable(lines: string[], start: number) {
  const first = lines[start],
    rule = lines[start + 1]
  if (!first?.includes('|') || !rule?.includes('|') || first.length > 2000 || rule.length > 2000) return
  const header = cells(first),
    divider = cells(rule)
  if (header.length !== divider.length || !divider.every((c) => /^:?-{2,}:?$/.test(c))) return
  const rows = [header]
  let end = start + 2
  while (lines[end]?.includes('|')) {
    if (rows.length > 60 || lines[end].length > 2000) return
    rows.push(cells(lines[end++]))
  }
  const body = lines.slice(start, end).join('\n')
  if (
    rows.length < 2 ||
    !valid(rows) ||
    rows.some((r) => r.length !== header.length) ||
    /[\\\x60*<>\[\]$~]|https?:\/\/|@\w/.test(body)
  )
    return
  const card: Card = { kind: 'table', title: ui(labels.table), unit: '', rows }
  if (
    header.length === 4 &&
    /日期|时间|時間|星期|周|週|\b(?:day|date|time)\b/i.test(header[0]) &&
    /天气|天氣|weather|conditions?/i.test(header[1]) &&
    /低|\b(?:low|min)\b/i.test(header[2]) &&
    /高|\b(?:high|max)\b/i.test(header[3])
  ) {
    const weather = parseCard(
      '<h-card type="weather">' +
        rows
          .slice(1)
          .map((r) => r.join('|'))
          .join(';') +
        '</h-card>',
    )
    if (
      !header.join('').includes('℉') &&
      !header.join('').includes('°F') &&
      weather &&
      weather.rows.length === rows.length - 1
    )
      return { card: weather, end }
  }
  return { card, end }
}

// Split only the display copy. Submission IDs, UTF-16 offsets, quoted rows and
// attachment positions stay attached to the original message.
export function cardParts(text: string, live: boolean, enabled: boolean): CardPart[] | undefined {
  if (
    !text ||
    (!/<h-card\b/i.test(text) &&
      !(live && /<h?(?:-(?:c(?:ar?)?)?)?$/i.test(text)) &&
      !(enabled && !live && text.includes('|') && text.includes('--')))
  )
    return
  const rows = text.split(/\r?\n/)
  const out: CardPart[] = []
  let fence = '',
    buffer: string[] = [],
    count = 0
  const flush = () => {
    const body = buffer.join('\n').trimEnd()
    if (body.trim()) out.push({ text: body })
    buffer = []
  }
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]
    const mark = /^ {0,3}(\x60{3,}|~{3,})/.exec(row)?.[1]
    if (fence || mark) {
      if (!fence) fence = mark!
      else if (mark?.startsWith(fence) && row.trim() === mark) fence = ''
      buffer.push(row)
      continue
    }
    if (count >= 8 || /^(?: {4}|\t)/.test(row)) {
      buffer.push(row)
      continue
    }
    if (enabled && !live && row.includes('|')) {
      const table = markdownTable(rows, i)
      if (table) {
        flush()
        out.push({ card: table.card, text: plainCard(table.card) })
        i = table.end - 1
        count++
        continue
      }
    }
    const at = row.search(/<h-card\b/i)
    if (at < 0 || row.slice(0, at).includes('\x60')) {
      if (live && i === rows.length - 1 && !row.includes('\x60')) {
        const tail = row.match(/<h?(?:-(?:c(?:ar?)?)?)?$/i)
        if (tail) {
          buffer.push(row.slice(0, tail.index))
          flush()
          return out
        }
      }
      buffer.push(row)
      continue
    }
    buffer.push(row.slice(0, at))
    flush()
    let raw = row.slice(at)
    let close = raw.search(/<\/h-card>/i)
    while (close < 0 && i + 1 < rows.length && raw.length < 12000) {
      const next = rows[i + 1]
      if (/^\s*(?:<h-card\b|\x60{3}|~{3})/i.test(next)) break
      raw += '\n' + next
      i++
      close = next.search(/<\/h-card>/i)
      if (close >= 0) close += raw.length - next.length
    }
    if (close < 0 && live && i === rows.length - 1 && raw.length < 12000) {
      if (enabled) out.push({ text: '', pending: true })
      return out
    }
    const end = close < 0 ? raw.length : close + 9
    const tag = raw.slice(0, end)
    const card = parseCard(tag)
    if (card) out.push({ text: plainCard(card), card: enabled ? card : undefined, literal: !enabled })
    else {
      // Never feed malformed model output back to Markdown or show a broken HTML frame.
      const body = tag
        .replace(/^<h-card\b[^<>]*>/i, '')
        .replace(/<\/h-card>$/i, '')
        .trim()
      out.push({ text: body || ui('卡片数据不完整'), literal: true })
    }
    count++
    if (raw.slice(end).trim()) {
      rows[i] = raw.slice(end).trimStart()
      i--
    }
  }
  if (!out.length) return
  flush()
  return out
}
export function visualText(text: string) {
  if (!/<h-card\b/i.test(text)) return text
  return (
    cardParts(text, false, false)
      ?.map((p) => p.text)
      .join('\n') ?? text
  )
}
