import type { LiveTranscriptFragment as Fragment } from '@/lib/voice-live'
import type { Caption } from './types'
type Row = Caption & { key?: string; end: number }
export class Captions {
  private rows: Row[] = []
  private partial = ''
  constructor(private opened: number) {}
  hearing(text: string) {
    this.partial = text
  }
  add(f: Fragment) {
    if (f.speaker === 'user') this.partial = ''
    if (!f.text) return
    const side = f.speaker === 'user' ? 'user' : 'bot'
    const relative = (t: number) => Math.max(0, t > 1e11 ? t - this.opened : t || Date.now() - this.opened)
    const ms = relative(f.startMs),
      end = relative(f.endMs)
    const key = f.item ? side + ':' + f.item : f.utterance != null ? 'utterance:' + f.utterance : undefined
    const last = this.rows.at(-1)
    const row = key
      ? this.rows.findLast((r) => r.key === key)
      : last?.side === side && !last.key && ms - last.end < 1400
        ? last
        : undefined
    if (row) {
      row.text += f.text
      row.end = end
    } else {
      this.rows.push({ ms, end, side, key, text: f.text })
      if (last && ms < last.ms) this.rows.sort((a, b) => a.ms - b.ms)
    }
  }
  cut(item: string, heard: string) {
    const row = this.rows.findLast((r) => r.key === 'bot:' + item)
    if (row) row.text = heard
  }
  view(interim = false): Caption[] {
    const out = this.rows
      .filter((r) => r.text.trim())
      .map(({ side, text, ms }) => ({ side, text: text.trim(), ms }))
    if (interim && this.partial) out.push({ side: 'user', text: this.partial, ms: Date.now() - this.opened })
    return out
  }
}
export function lastUtterance(context: Fragment[], utterance?: number) {
  const user = context.findLast((f) => f.speaker === 'user')
  if (!user) return ''
  const id = utterance ?? user.utterance
  if (id != null)
    return context
      .filter((f) => f.speaker === 'user' && f.utterance === id)
      .map((f) => f.text)
      .join('')
      .trim()
  if (user.item)
    return context
      .filter((f) => f.speaker === 'user' && f.item === user.item)
      .map((f) => f.text)
      .join('')
      .trim()
  return context
    .slice(0, context.lastIndexOf(user) + 1)
    .reverse()
    .reduce<{ done: boolean; text: string }>(
      (o, f) =>
        o.done || f.speaker !== 'user' ? { ...o, done: true } : { done: false, text: f.text + o.text },
      { done: false, text: '' },
    )
    .text.trim()
}
