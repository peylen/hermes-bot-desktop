import type { Chat, Dict, Line, RoutineReceipt } from '../types'

function record(value: unknown): Dict | undefined {
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return
    }
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) return value
}
function label(value: unknown) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
}
const botTag = /^\[bot:([a-z0-9][a-z0-9_-]*)\]\s*/i
export function jobName(name: unknown) {
  return typeof name === 'string' ? name.replace(botTag, '') : ''
}
export function scopedJobs(data: Dict, profile: string): Dict[] {
  if (!Array.isArray(data.jobs) || (data.scoped && data.scoped !== profile)) return []
  return data.jobs.filter(
    (j: Dict) =>
      j &&
      (j.job_id || j.id) &&
      (data.scoped === profile || (String(j.name || '').match(botTag)?.[1] || 'default') === profile),
  )
}
export function jobIdentity(job: Dict) {
  const id = label(job?.job_id ?? job?.id)
  if (!id) return
  return { id, name: label(jobName(job.name)) || id, schedule: label(job.schedule) }
}
// A successful list/pause/edit is not a create. Never infer a receipt from assistant prose.
export function createdJob(raw: unknown, params?: unknown) {
  const result = record(raw)
  if (!result || result.success !== true || result.error || result.removed_job || result.jobs) return
  const args = record(params)
  const action = args?.action ?? result.action
  if (action && !['create', 'add'].includes(action)) return
  const saved = record(result.saved_without_card ?? result.undo)
  const job = record(result.job)
  if (!action && !saved && !(result.job_id && result.name && result.schedule && job)) return
  return jobIdentity({
    job_id: result.job_id ?? job?.job_id ?? job?.id ?? saved?.job_id,
    name: result.name ?? job?.name ?? args?.name,
    schedule: result.schedule ?? job?.schedule ?? args?.schedule,
  })
}
export function toolJob(payload: Dict, call?: Dict) {
  const name = payload.tool_name || payload.name || call?.name
  if (!['cronjob', 'cronjob_manage'].includes(name) || payload.error || payload.is_error) return
  return createdJob(
    payload.result ?? payload.result_text ?? payload.content ?? payload.text,
    payload.args ?? call?.arguments,
  )
}
export function receipt(job: NonNullable<ReturnType<typeof jobIdentity>>, lines: Line[]): RoutineReceipt {
  return { ...job, after: lines.length, anchor: lines.at(-1)?.id }
}
export function withReceipt(chat: Chat, note: RoutineReceipt) {
  if (chat.routines?.some((r) => r.id === note.id)) return chat
  return { ...chat, routines: [...(chat.routines ?? []), note] }
}
export function mergeReceipts(chat: Chat, previous: Chat) {
  if (!chat.sid || chat.sid !== previous.sid) return chat
  if (previous.calls)
    chat = {
      ...chat,
      calls: previous.calls.map((call) => {
        const i = chat.lines.findIndex((l) => l.id === call.anchor)
        return { ...call, after: i >= 0 ? i + 1 : Math.min(call.after, chat.lines.length) }
      }),
    }
  for (const note of previous.routines ?? []) {
    const index = chat.lines.findIndex((line) => line.id === note.anchor)
    chat = withReceipt(chat, { ...note, after: index >= 0 ? index + 1 : Math.min(note.after, chat.lines.length) })
  }
  return chat
}
// Only named creations can be correlated on servers that omit tool.complete.
export function approvedNames(body: Dict, include?: number[]): string[] {
  if (body.approval_kind === 'schedule' && Array.isArray(body.jobs) && include)
    return body.jobs
      .filter((job: Dict) => include.includes(job.index))
      .map((job: Dict) => label(job.name))
      .filter(Boolean)
  const name = String(body.command ?? '').match(/^<cronjob(?:_manage)?>\s*\(schedule\s+"([^"]+)"\)/i)?.[1]
  return name ? [label(name)] : []
}
