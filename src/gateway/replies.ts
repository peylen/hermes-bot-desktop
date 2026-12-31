import { cardParts, type CardPart } from './visual.ts'
import { kind, pendingMarker } from './content.ts'
import type { Line } from '../types'

// Only the model receives this preference. The transcript and submission identity stay intact.
const guidance =
  '\n\n[单聊表达偏好，用户本次要求优先] 用用户的语言，像平时跟上级聊工作一样自然、简短。直接说你发现了什么、建议怎么做，有必要再用一两句解释原因。不套用“结论”“依据”等小标题，不刻意称呼对方，不寒暄、不复述任务。工具操作默认静默执行，不预告计划或逐步播报。同一问题的查证、比较和建议放在一起说一次。只有取得能单独使用的已核实成果、需要用户介入或有重大变化时才中途发消息，每个阶段最多一条。说过的内容不重复，交付时直接给新内容或更正。区分事实和估计，不编造数据，不模拟等待，不为分段额外调用工具。独立消息空两行。真实成果的 MEDIA: 路径和网页预览指令各占一行。按要求保留长文、代码、公式和指定格式。'
export function conversationalText(text: string) {
  if (!text.trim() || /^\s*\//.test(text) || text.length + guidance.length > 1_000_000) return {}
  return { api_text: text + guidance }
}

// Preserve the shape of a connected answer. An acknowledgement, a standalone
// table and an attachment each have their own place in the conversation.
function paragraphs(text: string) {
  const out: string[] = []
  let block: string[] = [],
    fence = '',
    math = false,
    gap = 0,
    structured = false,
    table = false
  const push = () => {
    const body = block.join('\n').trimEnd()
    if (body) out.push(body)
    block = []
    gap = 0
    structured = table = false
  }
  const rows = text.split(/\r?\n/)
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i],
      trim = row.trim()
    const mark = row.match(/^ {0,3}(\x60{3,}|~{3,})/)?.[1]
    if (fence || math) {
      block.push(row)
      if (fence && mark?.startsWith(fence) && trim === mark) fence = ''
      else if (math && trim === '$$') math = false
      continue
    }
    if (!trim) {
      gap++
      continue
    }
    const pipe = /^ {0,3}\|/.test(row)
    const tableHeader = pipe || (!table && row.includes('|') && /^ *:?-+ *\|/.test(rows[i + 1] ?? ''))
    if (table && (gap || !row.includes('|'))) push()
    if (!table && tableHeader) {
      push()
      table = true
    }
    if (table) {
      block.push(row)
      continue
    }
    if (/^ {0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(row)) {
      push()
      continue
    }

    const title = /^ {0,3}(?:#{1,6}\s+|[一二三四五六七八九十百]+、|【[^】]+】|\*\*[^*]+\*\*[：:]?\s*$)/.test(
      row,
    )
    const list = /^(?:\s*(?:[>]|[-*+]\s|\d+[.)]\s)| {4}|\t)/.test(row)
    const previous = block.at(-1)?.trimEnd() ?? ''
    const separate = /^(?:好[的呀]?|收到|没问题|明白了?|可以|行)[，。！,]/.test(previous)
    // Blank lines inside an explanation or a list are paragraph spacing. A
    // brief conversational lead-in or an explicit extra break ends a message.
    const question = /[?？]$/.test(trim)
    const finished = /[。！？…!?]$/.test(previous)
    if (
      block.length &&
      (gap >= 2 || (!structured && finished && gap && (separate || (title && previous.length <= 36 && !/[。！？!?]/.test(previous.slice(0, -1))) || (question && !list && !mark))))
    )
      push()
    if (gap && block.length) block.push('')
    gap = 0
    structured ||= title || list || !!mark || trim === '$$'
    if (mark) fence = mark
    else if (trim === '$$') math = true
    block.push(row)
  }
  push()
  return out
}

// A display-only split keeps the gateway row and quote IDs intact.
export type DisplayLine = Line & CardPart & { continuation?: boolean }
export function replyPieces(line: Line, natural: boolean, visual = false): DisplayLine[] {
  if (line.side !== 'bot') return [line]
  if (!line.text && !line.files?.length) return []
  const split = natural && !line.name && !line.reply
  const parts: DisplayLine[] = []
  let special = false
  const text = (s: string, tail = false) => {
    if (!s) return
    const blocks = cardParts(s, !!line.live && tail, visual)
    special ||= !!blocks
    const push = (block: CardPart) =>
      parts.push({ ...line, ...block, files: undefined, live: false, reactions: undefined })
    for (const block of blocks ?? [{ text: s }]) {
      if (block.card || block.literal || block.pending || !split) push(block)
      else for (const body of paragraphs(block.text)) push({ text: body })
    }
  }
  if (!split && !/<h-card\b/i.test(line.text) && !line.live && !(visual && line.text.includes('|')))
    return [line]
  let pos = 0
  for (const file of line.files ?? []) {
    const offset = file.afterText ?? line.text.length
    if (offset > pos) {
      text(line.text.slice(pos, offset).trim())
      pos = offset
    }
    const prev = parts.at(-1)
    if (prev?.files?.length === 1 && [prev.files[0], file].every((f) => ['image', 'video'].includes(kind(f))))
      prev.files.push(file)
    else parts.push({ ...line, files: [file], text: '', live: false, reactions: undefined })
  }
  text(pos ? line.text.slice(pos).trim() : line.text, true)
  if (!split && !special) return [line]
  if (!parts.length) return []
  const waitingFile =
    line.wireText != null && pendingMarker(line.wireText.slice(line.wireText.lastIndexOf('\n') + 1))
  if (!special && !waitingFile && parts.length === 1 && parts[0].text === line.text && !line.files?.length)
    return [line]
  const tail = parts.at(-1)!
  tail.live =
    !!line.live && !tail.files?.length && !waitingFile && !tail.card && !tail.pending && !tail.literal
  if (special)
    for (let i = 1; i < parts.length; i++) {
      parts[i].reply = undefined
      if (line.name) parts[i].continuation = true
    }
  tail.reactions = line.reactions
  return parts
}
