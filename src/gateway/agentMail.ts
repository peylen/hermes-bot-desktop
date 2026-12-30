import type { AgentMail, Bot, Dict, Line } from '../types'

function object(value: unknown): Dict | undefined {
  if (typeof value === 'string') {
    if (value.length > 2_000_000) return
    try {
      value = JSON.parse(value)
    } catch {
      return
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) return value
}

const word = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const peerName = (value: unknown) =>
  word(value)
    .replace(/^@/, '')
    .split(/[\r\n]/)[0]
    .slice(0, 160)

export function mailBot(bots: Bot[], mail: AgentMail) {
  const key = mail.peer.toLowerCase()
  const match = bots.find((b) => !b.members && b.id.toLowerCase() === key)
  if (match) return match
  if (key === 'hermes') return bots.find((b) => b.id === 'default')
  const named = bots.filter((b) => !b.members && b.name.toLowerCase() === key)
  return named.length === 1 ? named[0] : undefined
}

export function mailCaption(mail: AgentMail) {
  return mail.kind === 'sent' || mail.kind === 'reply' ? '已发消息给' : '消息来自'
}

// A receipt carries one direction and one owner-assigned identity. Never derive
// success from @ text, a tool start or the assistant's description of its work.
export function dispatches(p: Dict, call?: Dict): Line[] {
  if ((p.name || p.tool_name || call?.name) !== 'message_agent' || p.error || p.is_error) return []
  const result = object(p.result ?? p.result_text ?? p.content ?? p.text)
  const args = object(p.args ?? call?.arguments)
  if (!result || result.error || args?.cancel) return []
  const fan = Array.isArray(result.fan_out)
  const out: Line[] = []
  for (const entry of fan ? result.fan_out : [result]) {
    const ack = object(entry)
    if (!ack || ack.error || !['queued', 'claimed', 'settled'].includes(ack.status)) continue
    const peer = peerName(ack.to || (!fan && args?.target))
    const deliveryId = word(ack.delivery_id)
    const processId = word(ack.process_id || result.process_id)
    const key = deliveryId || processId || word(p.tool_id || p.tool_call_id)
    if (!peer || !key) continue
    out.push({
      id: 'sent:' + key + ':' + peer,
      side: 'note',
      time: p.timestamp || ack.queued_at,
      text: word(args?.message),
      mail: { kind: 'sent', peer, deliveryId, processId },
    })
  }
  return out
}

function replies(lines: Line[], data: Dict, processId: string, fromRunner: boolean, time?: number) {
  const notes: Line[] = []
  for (const entry of Array.isArray(data.replies) ? data.replies : [data]) {
    if (entry?.status !== 'settled' || entry.error || !word(entry.reply)) continue
    const deliveryId = word(entry.delivery_id)
    const prior = lines.findLast(
      (l) =>
        l.mail?.kind === 'sent' &&
        (deliveryId && l.mail.deliveryId
          ? l.mail.deliveryId === deliveryId
          : !!processId &&
            l.mail.processId === processId &&
            (!entry.to || peerName(entry.to) === l.mail.peer)),
    )
    if (!prior && !fromRunner) continue
    const target = word(entry.outcome).match(/^@([a-zA-Z0-9_-]+) answered\.$/)?.[1]
    const peer = prior?.mail?.peer || peerName(entry.to || target)
    const key = deliveryId || processId
    if (!key || !peer) continue
    notes.push({
      id: 'received:' + key + ':' + peer,
      side: 'note',
      time,
      text: word(entry.reply),
      mail: { kind: 'received', peer, deliveryId, processId },
    })
  }
  return notes
}

// The wake is a user-role process envelope. Read just the typed JSON output,
// never render the shell command, prompt footer, or free-form process output.
export function wakeReplies(lines: Line[], raw: string, time?: number): Line[] {
  if (!raw.includes('Background process ') || !raw.includes('Output:')) return []
  const found: Line[] = []
  for (const part of raw.replaceAll('\r\n', '\n').split(/\n\n(?=\[IMPORTANT: Background process )/)) {
    const header = part.match(
      /^\s*(?:\[[^\]\n]+\]\s*)?\[IMPORTANT: Background process (\S+) [^\n]*\(exit code [^)]+\)\./,
    )
    if (!header) continue
    const at = part.indexOf('\nOutput:\n')
    if (at < 0) continue
    const runner = /\bdm_delivery\.py['"]?\s+--(?:run-delivery|wait-reply|fan-out)\b/.test(part.slice(0, at))
    const body = part
      .slice(at + 9)
      .split('\n\n[INTERNAL NOTIFICATION')[0]
      .trim()
      .replace(/\]$/, '')
      .trim()
    const result = object(body)
    if (result) found.push(...replies(lines, result, header[1], runner, time))
  }
  return found
}

export function appendMail(lines: Line[], notes: Line[]) {
  for (const note of notes) if (!lines.some((l) => l.id === note.id)) lines.push(note)
}

// Only the signed Hermes teammate envelope can start an inbound exchange.
// A report following a return delivery is still addressed to the human.
export function signedMessage(lines: Line[], raw: string, row: Dict, id: string): Line | undefined {
  // A recipient's canonical automation admission is "bot:<delivery id>".
  // A real user may paste the same text, including the sender signature.
  const submission = row.submission_id || row.user_submission_id || row.display_metadata?.submission_id
  if (
    row.display_kind === 'hidden' ||
    row.display_kind === 'steer' ||
    (submission && !String(submission).startsWith('bot:')) ||
    (row.display_metadata?.presentation === 'user' &&
      row.display_kind !== 'internal_notification' &&
      !submission)
  )
    return
  const match = raw.match(/^Message from 🤖\s+([^\n]{1,128}?) \(@([\w-]+(?:@[\w-]+)?)\):\s*([\s\S]+)$/u)
  if (!match) return
  const [, label, peer, body] = match
  const prior = lines.findLast((l) => l.side === 'user' || l.mail?.peer === peer)
  const request = prior?.mail?.kind !== 'sent' && !/^\[no reply needed\]/i.test(body)
  return {
    id: submission ? 'inbound:' + submission : id,
    side: 'note',
    text: body.replace(/^\[no reply needed\]\s*/i, ''),
    time: row.timestamp,
    mail: { kind: request ? 'request' : 'received', peer, label },
  }
}

export function foldAgentReply(lines: Line[], index: number) {
  const prev = lines[index - 1]?.mail
  const line = lines[index]
  if (prev?.kind !== 'request' || line?.side !== 'bot' || line.live || line.files?.length || !line.text)
    return
  lines[index] = { ...line, side: 'note', mail: { ...prev, kind: 'reply' } }
}

// Some automation starts carry only a turn id. At settle take only the notices
// attached to the exact same answer. Never replace a live or newly posted line.
export function hydrateMail(lines: Line[], stored: Line[]) {
  const last = lines.at(-1)
  const saved = stored.at(-1)
  if (
    !last ||
    last.live ||
    last.side !== 'bot' ||
    !last.text ||
    saved?.text !== last.text ||
    (saved.side !== 'bot' && saved.mail?.kind !== 'reply')
  )
    return lines
  let i = stored.length - 1
  if (saved.mail?.kind === 'reply') {
    if (stored[i - 1]?.mail?.kind !== 'request') return lines
    i--
  } else {
    while (i > 0 && stored[i - 1].mail?.kind === 'received') i--
  }
  if (i === stored.length - 1) return lines
  const missing = stored.slice(i, -1).filter((s) => !lines.some((l) => l.id === s.id))
  if (!missing.length) return lines
  const result = [...lines.slice(0, -1), ...missing, last]
  if (saved.mail?.kind === 'reply') foldAgentReply(result, result.length - 1)
  return result
}
