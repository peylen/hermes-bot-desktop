import type { Chat, Line } from '../types'
import { wantsVisual } from './visual.ts'

// Older gateways may return neither a turn ID nor a stable row number. Use a
// local display key as a fallback. Never copy message bodies into preferences.
function stamp(text: string) {
  let hash = 2166136261
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619)
  return (hash >>> 0).toString(36)
}

function read(key: string) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || '[]')
    if (Array.isArray(raw))
      return new Map<string, boolean>(
        raw.filter(
          (entry) => Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'boolean',
        ),
      )
  } catch {}
  return new Map<string, boolean>()
}

export function displayHistory(
  scope: string,
  profile: string,
  chat: Chat,
  enabled: boolean,
  from = 0,
  history = true,
) {
  if (
    !chat.lines
      .slice(from)
      .some(
        (l) =>
          l.side === 'bot' &&
          !l.live &&
          (/<h-card\b/i.test(l.text) || (l.text.includes('|') && l.text.includes('--'))),
      )
  )
    return chat
  const key = 'hermesbot.cards.' + stamp(JSON.stringify([scope, profile, chat.sid]))
  let remembered: Map<string, boolean> | undefined,
    changed = false
  let question: Line | undefined
  const counts = new Map<string, number>()
  const group = profile.startsWith('room:')
  for (let i = 0; i < chat.lines.length; i++) {
    const line = chat.lines[i]
    if (line.side === 'user') {
      question = line
      continue
    }
    if (
      line.side !== 'bot' ||
      line.live ||
      line.mail ||
      !(/<h-card\b/i.test(line.text) || (line.text.includes('|') && line.text.includes('--')))
    )
      continue
    const signature = stamp((question?.text ?? '') + '\n' + line.text)
    const n = counts.get(signature) ?? 0
    counts.set(signature, n + 1)
    if (i < from) continue
    remembered ??= read(key)
    const keys = ['text:' + signature + ':' + n]
    if (line.requestId) keys.unshift('request:' + line.requestId + ':' + stamp(line.text))
    if (group) keys.unshift('event:' + line.id)
    else if (line.row != null) keys.unshift('row:' + line.row)
    const saved = keys.map((id) => remembered!.get(id)).find((x) => x !== undefined)
    // Imported h-card markup already represents a visual reply, even if
    // no local preference metadata exists (e.g. upgrade from 0.14).
    line.visual ??=
      saved ??
      question?.visual ??
      ((history && /<h-card\b/i.test(line.text)) ||
        (group ? enabled : wantsVisual(question?.text ?? '', enabled)))
    for (const id of keys)
      if (remembered.get(id) !== line.visual) {
        remembered.set(id, line.visual)
        changed = true
      }
  }
  if (changed && remembered) {
    try {
      localStorage.setItem(key, JSON.stringify([...remembered].slice(-4000)))
    } catch {}
  }
  return chat
}
