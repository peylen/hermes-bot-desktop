import type { Chat, Dict, Line } from '../types'
import type { RPC } from './protocol.ts'

// A live answer can be followed by several ordinary user bubbles.
// The next delta still uses the original answer's UTF-16 offsets.
export function responseIndex(lines: Line[]) {
  let index = lines.length - 1
  while (
    index >= 0 &&
    ((lines[index].side === 'user' && lines[index].delivery) || lines[index].mail?.kind === 'sent')
  )
    index--
  return index
}

export function steerText(value: string) {
  return (
    value.match(
      /^\s*\[OUT-OF-BAND USER MESSAGE[^\n]*\]\r?\n([\s\S]*?)\r?\n\[\/OUT-OF-BAND USER MESSAGE\]\s*$/,
    )?.[1] ?? value
  )
}

export function startUser(lines: Line[], p: Dict, activeInput?: string, files?: Dict[]) {
  const key = p.user_submission_id
  const text = p.user_text
  let at = key
    ? lines.findLastIndex(
        (l) =>
          l.side === 'user' && (l.id === key || l.submissionId === key || l.submissionIds?.includes(key)),
      )
    : -1
  // Older gateways can echo a prompt without an ID, after later bubbles have appeared.
  if (!key && (text || files?.length)) {
    // A caption alone cannot identify an upload. Check the normalized paths
    // as well, so another window's attachment cannot consume our pending line.
    const matches = (line: Line) => {
      if (!files?.length) return !line.files?.length && line.text === text
      const local = line.files
      return (
        line.text === text &&
        local?.length === files.length &&
        files.every((file, i) => file.path && file.path === local[i].path)
      )
    }
    at = lines.findLastIndex((l) => l.side === 'user' && l.id === activeInput && !l.echoed && matches(l))
    if (at < 0) {
      const head = lines.findIndex(
        (l) => l.side === 'user' && (l.delivery === 'queued' || l.delivery === 'sending'),
      )
      if (
        head >= 0 &&
        (matches(lines[head]) ||
          (!files?.length && !lines[head].files?.length && text.startsWith(lines[head].text + '\n\n')))
      )
        at = head
    }
  }
  if (at < 0) return false
  const confirm = (i: number) => {
    lines[i] = { ...lines[i], delivery: undefined, echoed: true }
  }
  const matched = [at]
  // Only consume the prefix actually joined by the owner, never a later admission.
  if ((p.user_prompt_batch || !key) && typeof text === 'string') {
    let joined = lines[at].text
    for (let i = at + 1; i < lines.length && joined !== text; i++) {
      const line = lines[i]
      if (line.delivery !== 'queued' && line.delivery !== 'sending') continue
      joined += '\n\n' + line.text
      if (joined !== text && !text.startsWith(joined + '\n\n')) break
      matched.push(i)
    }
    if (joined !== text) {
      if (!key) return false
      matched.length = 1
    }
  }
  matched.forEach(confirm)
  return lines[at]
}

type Delivery = { receipt: Dict; steered: boolean }
export async function deliverFollowUp(
  rpc: RPC,
  submit: Dict,
  generation: number | undefined,
  canSteer: boolean,
  valid: () => boolean,
): Promise<Delivery> {
  if (!valid()) return { receipt: { status: 'cancelled' }, steered: false }
  if (canSteer && generation != null) {
    const receipt = await rpc('session.steer', {
      profile: submit.profile,
      session_id: submit.session_id,
      execution_generation: generation,
      text: submit.text,
    })
    if (receipt.status === 'queued' || receipt.status === 'redirected') return { receipt, steered: true }
    // A plain rejection can be an acknowledgement timeout AFTER dispatch.
    // Only a confirmed non-delivery can become another submission.
    if (receipt.status !== 'rejected' || receipt.delivered !== false) return { receipt, steered: true }
  }
  if (!valid()) return { receipt: { status: 'cancelled' }, steered: false }
  return { receipt: await rpc('prompt.submit', { ...submit, queued: true }), steered: false }
}

// During a reconnect the authoritative snapshot can trail an accepted steer.
// Preserve only uncommitted bubbles of this session; never transmit them again.
export function restorePending(chat: Chat, prev: Chat): Chat {
  if (chat.sid !== prev.sid) return chat
  // A single stored row may contain multiple steers. Preserve the original bubbles
  // only when both the ordered IDs and the exact saved text agree.
  if (chat.lines.some((line) => line.submissionIds && line.submissionIds.length > 1)) {
    const byId = new Map(prev.lines.filter((l) => l.side === 'user').map((l) => [l.submissionId || l.id, l]))
    const lines = chat.lines.flatMap((line) => {
      const ids = line.submissionIds
      if (line.side !== 'user' || !Array.isArray(ids) || ids.length < 2 || new Set(ids).size !== ids.length)
        return [line]
      const parts = ids.map((id) => byId.get(id))
      if (!parts.every((l): l is Line => !!l && !l.files?.length && !l.reply)) return [line]
      if (!['\n', '\n\n'].some((joiner) => parts.map((l) => l.text).join(joiner) === line.text)) return [line]
      return parts.map((l) => ({ ...l, row: line.row, echoed: true, delivery: undefined }))
    })
    chat = { ...chat, lines }
  }
  const pending = prev.lines.filter((l) => l.side === 'user' && l.delivery)
  if (!pending.length) return chat
  const present = new Set(
    chat.lines
      .flatMap((l) => [
        l.id,
        l.submissionId,
        l.requestId,
        ...(Array.isArray(l.submissionIds) ? l.submissionIds : []),
      ])
      .filter(Boolean),
  )
  const missing = pending.filter(
    (l) =>
      !present.has(l.id) &&
      (!l.submissionId || !present.has(l.submissionId)) &&
      (l.delivery !== 'steered' || chat.busy),
  )
  if (!missing.length) return chat
  return { ...chat, lines: [...chat.lines, ...missing] }
}
