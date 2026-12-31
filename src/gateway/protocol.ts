import { ui, locale } from '../i18n/index.ts'
import { wantsVisual } from './visual.ts'
import { appendMail, dispatches, foldAgentReply, signedMessage, wakeReplies } from './agentMail.ts'
import { visiblePreview, visibleUserText } from './notifications.ts'
import { responseIndex, startUser, steerText } from './followups.ts'
import { sessionInfo } from './picker.ts'
import { receipt, toolJob, withReceipt } from './routines.ts'
import { delivered, finished } from './content.ts'
import { operationOnly, requestedSteps } from './narration.ts'
import { interimPurpose, progress, statusName } from './activity.ts'
import type { Bot, Chat, Dict, Line, Method } from '../types'
export type RPC = (method: Method, params?: Dict) => Promise<Dict>
export const uid = () => crypto.randomUUID()
export const META = 'hermes-bot-desktop'
export const clean = (e: unknown) =>
  ui(
    String(e instanceof Error ? e.message : e).replace(
      /^Error invoking remote method '[^']+': (Error: )?/,
      '',
    ),
  )
export function decodeBot(row: Dict): Bot {
  const meta = row.ui_meta?.[META] ?? {},
    legacy = row.ui_meta?.['hermes-bots'] ?? {},
    c = row.canonical_session
  const n = Array.from(String(row.name)).reduce((n, a) => n + a.charCodeAt(0), 0)
  const role =
    Number.isInteger(meta.role) && meta.role >= 0 && meta.role < 14
      ? meta.role
      : row.name === 'default'
        ? 13
        : n % 14
  const name =
    legacy.title ||
    meta.name ||
    row.title ||
    row.display_name ||
    (row.name === 'default' ? ui('Hermes 助手') : row.name)
  return {
    id: row.name,
    conversationId: c?.id,
    resolvedId: c?.resolved_id,
    defaultProfile: row.is_default || row.name === 'default',
    name: String(name),
    role,
    color: /^#[0-9a-f]{6}$/i.test(meta.color)
      ? meta.color
      : ['#ffa413', '#9866ff', '#2588ff', '#0bc572', '#ff6900', '#ff314c'][
          row.name === 'default' ? 0 : n % 6
        ],
    about: String(meta.about ?? row.description ?? ''),
    section: String(meta.section ?? legacy.sectionName ?? ''),
    preview: visiblePreview(String(c?.preview || '')),
    pinned: meta.pinned ?? legacy.pinned ?? row.name === 'default',
    meta,
    web: legacy,
    webRevision: row.ui_meta_revisions?.['hermes-bots'] ?? 0,
    revision: row.ui_meta_revisions ? (row.ui_meta_revisions[META] ?? 0) : undefined,
    updated: c?.last_active,
  }
}
export function textOf(v: any): string {
  return typeof v === 'string'
    ? v
    : Array.isArray(v)
      ? v.map((x) => textOf(x?.text ?? x?.content ?? x)).join('')
      : ''
}
function parseReply(raw?: Dict) {
  if (!raw || typeof raw.excerpt !== 'string' || !['user', 'assistant'].includes(raw.author)) return
  return {
    author: raw.author,
    excerpt: raw.excerpt,
    message_id: String(raw.message_id || raw.row_id || ''),
    row_id: raw.row_id,
  }
}
export function transcript(rows: Dict[], notices: NonNullable<Chat['routines']> = []): Line[] {
  const calls = new Map<string, Dict>()
  const purposes = new Map<string, string>()
  const lines: Line[] = []
  let steps: Chat['steps'] = []
  let reportSteps = false
  for (const [i, r] of rows.entries()) {
    if (r.role === 'assistant' && Array.isArray(r.tool_calls)) {
      for (const call of r.tool_calls) if (call?.id) calls.set(call.id, call.function ?? call)
      const purpose = r.display_kind !== 'hidden' && interimPurpose(textOf(r.text ?? r.content), true)
      if (purpose && r.tool_calls[0]?.id) purposes.set(r.tool_calls[0].id, purpose)
    }
    if (r.role === 'tool') {
      const sent = dispatches(r, calls.get(r.tool_call_id))
      if (sent.length) {
        appendMail(lines, sent)
        continue
      }
      const job = toolJob(r, calls.get(r.tool_call_id))
      if (job && !notices.some((n) => n.id === job.id)) notices.push(receipt(job, lines))
      if (job || r.display_kind === 'hidden') continue
      const call = calls.get(r.tool_call_id)
      let args = call?.arguments
      if (typeof args === 'string') {
        try {
          args = args.length < 65536 ? JSON.parse(args) : undefined
        } catch {
          args = undefined
        }
      }
      steps = progress(
        steps,
        'tool.complete',
        {
          ...r,
          name: r.name || r.tool_name || call?.name,
          args: r.args ?? args,
          tool_id: r.tool_call_id ?? i,
        },
        purposes.get(r.tool_call_id),
      )
      continue
    }
    if (r.display_kind === 'hidden' || !['user', 'assistant'].includes(r.role)) continue
    const raw = textOf(r.text ?? r.content)
    const visible =
      r.role === 'user' ? visibleUserText(r.display_kind === 'steer' ? steerText(raw) : raw, r) : raw
    if (visible === undefined) {
      if (r.role === 'user') appendMail(lines, wakeReplies(lines, raw, r.timestamp))
      continue
    }
    if (r.role === 'user') {
      reportSteps = requestedSteps(visible)
      steps = []
      calls.clear()
      purposes.clear()
      const incoming = signedMessage(lines, visible, r, String(r.row_id ?? 'history-' + i))
      if (incoming) {
        appendMail(lines, [incoming])
        continue
      }
    }
    const content = delivered(visible, r.attachments ?? r.display_metadata?.attachments, r.attachment_refs)
    if (!content.text && !content.files) continue
    // Only tool-linked history is commentary. A standalone answer can have
    // identical wording and must still survive reconnect and pagination.
    if (
      r.role === 'assistant' && !reportSteps && !content.files?.length &&
      !r.display_metadata?.reply_to && !r.reactions?.length &&
      (r.tool_calls?.length || r.display_kind === 'interim' || rows[i + 1]?.role === 'tool') &&
      operationOnly(content.text)
    ) continue
    lines.push({
      id: String(r.row_id ?? 'history-' + i),
      row: r.row_id,
      submissionId: r.display_metadata?.submission_id || r.submission_id,
      submissionIds: r.display_metadata?.submission_ids,
      requestId: r.request_id || r.display_metadata?.request_id || r.turn_id || r.submission_id,
      reply: parseReply(r.display_metadata?.reply_to),
      reactions: r.reactions,
      side: r.role === 'assistant' ? 'bot' : 'user',
      time: r.timestamp,
      steps: finished(steps),
      ...content,
    })
    if (!r.tool_calls?.length) foldAgentReply(lines, lines.length - 1)
    steps = []
  }
  return lines
}
export const historyPageSize = 50

export async function historyPage(
  rpc: RPC,
  profile: string,
  sid: string,
  cursor?: string,
  limit = historyPageSize,
) {
  const page = await rpc('session.transcript', {
    profile,
    session_id: sid,
    order: 'latest',
    limit,
    inline_images: false,
    ...(cursor ? { cursor } : {}),
  })
  if (
    !Array.isArray(page.rows) ||
    (page.session_id && page.session_id !== sid) ||
    (page.next_cursor != null &&
      (typeof page.next_cursor !== 'string' || !page.next_cursor || page.next_cursor === cursor))
  )
    throw Error(ui('历史消息分页异常'))
  return { rows: page.rows as Dict[], older: page.next_cursor as string | null, reset: !!page.reset }
}

// Attach first to keep approvals and sequence fences current. Older gateways may
// return a complete snapshot, reject omit_messages or lack the page reader.
export async function resumeSession(rpc: RPC, profile: string, session_id: string) {
  const params = { profile, session_id }
  const full = () => rpc('session.resume', params)
  let snapshot: Dict
  try {
    snapshot = await rpc('session.resume', { ...params, source: 'desktop', omit_messages: true })
  } catch (err) {
    if (/omit_messages/.test(clean(err))) return full()
    throw err
  }
  if (!snapshot.messages_omitted) return snapshot
  const sid = snapshot.session_id
  if (!sid) throw Error(ui('无法恢复会话'))
  try {
    const page = await historyPage(rpc, profile, sid)
    return {
      ...snapshot,
      messages: page.rows,
      historyId: sid,
      older: page.older ?? undefined,
      messages_omitted: false,
    } as Dict
  } catch (err) {
    if (
      /unknown[_ ]method|not supported|method[_ ]not[_ ]found|unsupported|不支持的操作/i.test(clean(err)) ||
      clean(err) === ui('历史消息分页异常')
    )
      return full()
    throw err
  }
}
export async function openSession(rpc: RPC, profile: string, hasHistory = false): Promise<Chat> {
  const title = 'Bot Chat'
  const lookup = async () => {
    const list = await rpc('session.list', { profile, title, include_hidden: true, limit: 100 })
    if (!Array.isArray(list.sessions)) throw Error(ui('无法读取 Bot 会话'))
    return list.sessions.find((r: Dict) => r.title === title || r.root_title === title)
  }
  const resume = (row: Dict) => resumeSession(rpc, profile, row.resolved_id || row.id || row.session_id)
  let row = await lookup(),
    data: Dict
  if (row) data = await resume(row)
  else {
    if (hasHistory) throw Error(ui('历史会话暂不可用，请刷新重试'))
    row = await lookup()
    if (row) data = await resume(row)
    else
      try {
        data = await rpc('session.create', {
          profile,
          title,
          hidden: true,
          source: 'desktop',
          follow_profile_config: true,
        })
        if (!data.session_id) throw Error(ui('网关没有返回会话标识'))
        await rpc('session.title', { profile, session_id: data.session_id, title })
      } catch (e) {
        row = await lookup()
        if (!row) throw e
        data = await resume(row)
      }
  }
  return chatFromSnapshot(data)
}
export function chatFromSnapshot(data: Dict): Chat {
  if (!data.session_id) throw Error(ui('无法恢复会话'))
  const routines: NonNullable<Chat['routines']> = []
  const prompts: NonNullable<Chat['prompts']> = (data.prompts ?? [])
    .filter((p: Dict) => ['approval', 'clarify'].includes(p.kind))
    .map((body: Dict) => ({ kind: body.kind, body }))
  const pending = data.pending_approval || data.pending_clarify
  if (!prompts.length && pending)
    prompts.push({ kind: data.pending_approval ? 'approval' : 'clarify', body: pending })
  const lines = transcript(data.messages ?? [], routines)
  const waiting = data.pending_submissions ?? data.info?.pending_submissions
  if (Array.isArray(waiting)) {
    const known = new Set(
      lines.flatMap((l) => [
        l.id,
        l.submissionId,
        l.requestId,
        ...(Array.isArray(l.submissionIds) ? l.submissionIds : []),
      ]),
    )
    for (const row of waiting) {
      const key = row?.input_id || row?.submission_id
      if (
        !key ||
        known.has(key) ||
        row.status !== 'queued' ||
        row.display_kind === 'hidden' ||
        row.automation ||
        typeof row.text !== 'string'
      )
        continue
      const text = visibleUserText(row.text, row)
      if (text === undefined) continue
      known.add(key)
      lines.push({ id: key, side: 'user', requestId: key, delivery: 'queued', ...delivered(text) })
    }
  }
  return {
    sid: data.session_id,
    historyId: data.historyId,
    older: data.older,
    paged: !!data.older,
    ...sessionInfo(data),
    ...sessionInfo(data.info ?? {}),
    lines,
    routines,
    reportSteps: requestedSteps(lines.findLast(l => l.side === 'user')?.text ?? ''),
    busy: !!(prompts.length || data.running || data.info?.running),
    generation: data.execution_generation ?? data.info?.execution_generation,
    replayEpoch: data.replay_epoch,
    sequence: data.last_sequence,
    prompt: prompts.shift(),
    prompts,
  }
}
// Project each frame before notifying any consumer. Keep the same attachment objects
// across deltas so a later paragraph cannot restart a download or a playing video.
function projectReply(line: Line, p: Dict, live: boolean, previous?: Line): Line {
  const wire = line.text
  const shown = delivered(wire, p.attachments, p.attachment_refs, live)
  const prior = previous?.files
  if (prior?.length) {
    if (!shown.files?.length && shown.text === previous?.text) shown.files = prior
    else
      shown.files = shown.files?.map((file) => {
        const old = prior.find((f) => (file.path ? f.path === file.path : f.name === file.name))
        if (!old) return file
        if (file.afterText == null && shown.text === previous?.text) file.afterText = old.afterText
        return old.afterText === file.afterText &&
          (!file.size || file.size === old.size) &&
          (!file.thumb || file.thumb === old.thumb) &&
          file.name === old.name
          ? old
          : file
      })
  }
  return {
    ...line,
    ...shown,
    streamPaused: live && (!!line.streamPaused || /[\r\n][ \t]*$/.test(wire)),
    wireText: live && wire !== shown.text ? wire : undefined,
  }
}
export function closeStream(chat: Chat): Chat {
  const index = responseIndex(chat.lines)
  const last = chat.lines[index]
  if (!last?.live) return chat
  const lines = chat.lines.slice()
  lines[index] = { ...last, live: false, wireText: undefined }
  return { ...chat, lines }
}
export function endTurn(chat: Chat): Chat {
  return {
    ...closeStream(chat),
    interimId: undefined,
    progressDraft: undefined,
    reportSteps: undefined,
    pendingPurpose: undefined,
    busy: false,
    prompt: undefined,
    prompts: undefined,
    steps: undefined,
    tool: undefined,
  }
}
export const promptId = (p: Chat['prompt']) => p?.body.prompt_id ?? p?.body.request_id
export function settle(chat: Chat, kind: string, id: string): Chat {
  const match = (p: Chat['prompt']) => p?.kind === kind && id != null && promptId(p) === id
  if (match(chat.prompt)) return { ...chat, prompt: chat.prompts?.[0], prompts: chat.prompts?.slice(1) }
  if (chat.prompts?.some(match)) return { ...chat, prompts: chat.prompts.filter((p) => !match(p)) }
  return chat
}
export function eventChat(chat: Chat, event: Dict, visual = false): Chat {
  const p = event.payload ?? {},
    type = event.type
  const gen = event.execution_generation ?? p.execution_generation
  const wasIdle = !chat.busy
  if (event.replay_epoch && chat.replayEpoch && event.replay_epoch !== chat.replayEpoch) return chat
  if (gen != null && gen < (chat.generation ?? -1)) return chat
  if (event.seq != null && event.replay_epoch && event.seq <= (chat.sequence ?? -1)) return chat
  if (gen != null && gen !== chat.generation) {
    chat = { ...endTurn(chat), generation: gen, turnId: undefined, stopped: false }
  }
  if (event.replay_epoch && event.seq != null)
    chat = { ...chat, replayEpoch: event.replay_epoch, sequence: event.seq }
  const completed = type === 'tool.complete' || type === 'tool.end'
  const created = completed ? toolJob(p) : undefined
  const sent = completed ? dispatches(p) : []
  if (sent.length) {
    const next = chat.lines.slice()
    appendMail(
      next,
      sent.map((l) => ({ ...l, time: l.time ?? Date.now() })),
    )
    chat = { ...chat, lines: next }
  }
  if (created) chat = withReceipt(chat, receipt(created, chat.lines))
  if (
    chat.stopped &&
    /^(message\.(delta|interim|complete)|reasoning\.|thinking\.|tool\.|approval\.request|clarify\.request)/.test(
      type,
    )
  )
    return chat
  if (type === 'message.start' && chat.stopped && gen != null && gen === chat.generation) return chat
  if (type === 'message.start') {
    const pending = chat.pendingPick
    chat = { ...endTurn(chat), stopped: false }
    // Some gateways acknowledge a queued change without another session.info until after the turn.
    if (pending)
      chat = {
        ...chat,
        pendingPick: undefined,
        ...(pending.key === 'model'
          ? { model: pending.model, provider: pending.provider }
          : { effort: pending.value }),
      }
  }
  const lines = chat.lines.slice()
  let at = responseIndex(lines)
  let last: Line | undefined = lines[at]
  const base = { ...chat, lines }
  // Keep the original text for the next UTF-16 offset, but stop painting its tail.
  // Only a fresh, non-duplicate message.delta can resume it.
  if (
    last?.live &&
    !last.streamPaused &&
    /^(?:reasoning\.|thinking\.|tool\.|approval\.request$|clarify\.request$)/.test(type)
  ) {
    lines[at] = { ...last, streamPaused: true }
    chat = base
  }
  switch (type) {
    case 'session.info':
      if (p.model || p.provider || p.reasoning_effort != null || p.reasoning_effort_wire) {
        chat = { ...chat, ...sessionInfo(p) }
        const pending = chat.pendingPick
        if (
          pending &&
          (pending.key === 'model'
            ? chat.model === pending.model && chat.provider === pending.provider
            : chat.effort === pending.value)
        )
          chat.pendingPick = undefined
      }
      if (p.running === false) return endTurn(chat)
      return p.running === true && !chat.stopped ? { ...chat, busy: true } : chat
    case 'message.reaction':
      return {
        ...chat,
        lines: lines.map((line) => (line.row === p.row_id ? { ...line, reactions: p.reactions } : line)),
      }
    case 'message.start': {
      let submittedVisual: boolean | undefined
      const raw = textOf(p.user_text) || textOf(p.text)
      const text = visibleUserText(textOf(p.user_text), p)
      const incoming = raw.startsWith('Message from ') && signedMessage(lines, raw, p, p.turn_id || uid())
      if (incoming) appendMail(lines, [{ ...incoming, time: Date.now() }])
      else if (p.display_kind !== 'hidden' && visibleUserText(raw, p) === undefined)
        appendMail(lines, wakeReplies(lines, raw, Date.now()))
      else if (text !== undefined) {
        const shown = delivered(text, undefined, p.user_attachment_refs)
        const matched = startUser(lines, { ...p, user_text: shown.text }, chat.activeInput, shown.files)
        if (matched) submittedVisual = matched.visual
        else if (shown.text || shown.files?.length)
          lines.push({
            id: p.user_submission_id || uid(),
            side: 'user',
            ...shown,
            requestId: p.user_submission_id || p.turn_id,
            time: Date.now(),
          })
      }
      const input = p.user_submission_id ?? (!raw ? chat.activeInput : undefined)
      const author =
        input && lines.findLast((l) => l.side === 'user' && (l.id === input || l.submissionId === input))
      return {
        ...base,
        visualTurn: submittedVisual ?? author?.visual ?? wantsVisual(text ?? '', visual),
        reportSteps: requestedSteps(text || author?.text || ''),
        busy: true,
        steps: undefined,
        turnId: p.request_id || p.turn_id || p.user_submission_id,
        vaultUnavailable: false,
        activeInput: p.user_submission_id,
        checkMail:
          wasIdle &&
          !raw &&
          !p.user_attachment_refs?.length &&
          !p.user_submission_id &&
          !!p.turn_id &&
          gen != null,
        error: undefined,
        tool: undefined,
      }
    }
    case 'message.interim':
    case 'message.delta':
    case 'message.complete': {
      const done = type === 'message.complete',
        live = type === 'message.delta'
      // Preserve segment/offset identity outside the visible transcript while
      // a short prefix could still be either an action or a substantive reply.
      const draft = chat.progressDraft
      if (draft) {
        last = draft
        at = lines.length
        base.progressDraft = undefined
      }
      // Some gateways send a null delta before tools instead of an interim.
      // Pause immediately, but let a trailing seal/final correct this same block.
      if (live && p.text === null) {
        if (!last?.live || last.streamBoundary || (p.turn_id && last.streamTurn && p.turn_id !== last.streamTurn))
          return chat
        const paused = { ...last, streamPaused: true, streamBoundary: true }
        if (draft) return { ...chat, progressDraft: paused }
        lines[at] = paused
        return base
      }
      const chunk = textOf(p.text)
      if (done && draft?.streamBoundary && !chunk && !p.attachments?.length && !p.attachment_refs?.length)
        return { ...endTurn(chat), error: p.error || p.failure_reason }
      if (live && !chunk) return chat
      const segment = Number.isSafeInteger(p.segment) ? p.segment : undefined
      if (segment != null && p.turn_id && last && last.streamTurn === p.turn_id && last.segment != null) {
        if (segment < last.segment || (segment === last.segment && !last.live && !done)) return chat
        if (segment > last.segment && last.live) {
          if (!draft) lines[at] = { ...last, live: false, wireText: undefined }
          last = undefined
        }
      }
      if (
        !live &&
        p.already_streamed &&
        !(draft && done) &&
        last?.side === 'bot' &&
        !last.live &&
        last.text === chunk &&
        !p.attachments?.length
      )
        return done ? endTurn(chat) : chat
      const requestId = p.request_id || p.turn_id || chat.turnId
      // Hermes can finish a tool turn with an already displayed answer, or
      // replace its preview after running a transform hook. Equal text alone
      // does not identify a duplicate, and a missed preview must still render.
      const finalizesInterim =
        done &&
        last?.side === 'bot' &&
        last.id === chat.interimId &&
        !!chunk &&
        (p.response_transformed ||
          ((p.response_previewed || p.response_reused) && delivered(chunk).text === last.text))
      let extra = chunk
      let streamBase = 0
      if (last?.live) {
        const current = last.wireText ?? last.text
        const end = (last.streamBase ?? 0) + current.length
        if (live && typeof p.offset === 'number') {
          extra = chunk.slice(Math.max(0, end - p.offset))
          if (!extra) return chat
        }
        // A null delta doesn't increment the segment counter. Preserve its
        // cumulative UTF-16 cursor so replayed bytes can't become a new bubble.
        if (
          last.streamBoundary &&
          (live || (done && chunk && !p.response_transformed && !p.response_reused && !chunk.startsWith(current)))
        ) {
          if (!draft) lines[at] = projectReply({ ...last, text: current, live: false }, {}, false, last)
          streamBase = end
          last = undefined
        }
      }
      if (last && (last.live || finalizesInterim)) {
        const current = last.wireText ?? last.text
        lines[at] = {
          ...last,
          segment: segment ?? last.segment,
          streamTurn: p.turn_id ?? last.streamTurn,
          requestId: requestId || last.requestId,
          text: live
            ? current + extra
            : done && p.response_reused && !p.response_transformed && current.endsWith(chunk)
              ? current
              : chunk || current,
          live,
          streamBoundary: undefined,
          streamPaused: live && !!chat.prompt,
        }
      } else if (chunk || p.attachments?.length || p.attachment_refs?.length) {
        at = lines.length
        lines.push({
          id: uid(),
          segment,
          streamTurn: p.turn_id,
          arrivedAt: Date.now(),
          visual: chat.visualTurn ?? visual,
          text: live ? extra : chunk,
          streamBase: live && streamBase ? streamBase : undefined,
          side: 'bot',
          live,
          streamPaused: live && !!chat.prompt,
          requestId,
          time: Date.now(),
        })
      }
      const current = lines[at]
      if (
        current?.side === 'bot' &&
        (chunk || last?.live || p.attachments?.length || p.attachment_refs?.length)
      ) {
        lines[at] = {
          ...projectReply(
            current,
            p,
            live,
            last?.live || (finalizesInterim && !p.response_transformed) ? last : undefined,
          ),
          steps: done ? (finished(chat.steps) ?? current.steps) : undefined,
        }
        const shown = lines[at]
        if (
          !done && !chat.reportSteps && !shown.files?.length && !shown.reply && !shown.reactions?.length &&
          !p.error && !p.failure_reason && !chat.checkMail && operationOnly(shown.text, live)
        ) {
          base.progressDraft = shown
          lines.splice(at, 1)
        } else if (done && !p.error && !p.failure_reason) foldAgentReply(lines, at)
      }
      return {
        ...base,
        interimId:
          type === 'message.interim' && current?.side === 'bot' && (chunk || last?.live)
            ? current.id
            : undefined,
        pendingPurpose:
          type === 'message.interim' ? interimPurpose(chunk || current?.text || '', true) : undefined,
        // A new public segment ends the analysis indicator, but not concurrent tools.
        steps: done
          ? undefined
          : chat.steps?.some((step) => step.id === 'thinking' && !step.done)
            ? chat.steps.map((step) => (step.id === 'thinking' ? { ...step, done: true } : step))
            : chat.steps,
        busy: !done,
        visualTurn: done ? undefined : chat.visualTurn,
        checkMail: !done && chat.checkMail,
        tool: undefined,
        prompt: done ? undefined : chat.prompt,
        prompts: done ? undefined : chat.prompts,
        error: p.error || p.failure_reason,
      }
    }
    case 'reasoning.delta':
    case 'reasoning.available':
    case 'thinking.delta':
      if (chat.steps?.some((s) => s.id === 'thinking' && !s.done)) return chat
      return { ...chat, busy: true, steps: progress(chat.steps, type, p) }
    case 'tool.generating': {
      const task = statusName(p)
      return {
        ...chat,
        busy: true,
        tool: task === '处理任务' ? '准备操作' : ui('准备') + (locale === 'en' ? ' · ' : '') + ui(task),
      }
    }
    case 'tool.start':
    case 'tool.progress':
    case 'tool.end':
    case 'tool.complete': {
      if (completed && (p.name || p.tool_name) === 'browser_vault') {
        let result = p.result ?? p.result_text
        if (typeof result === 'string' && result.length < 65536) {
          try {
            result = JSON.parse(result)
          } catch {
            result = undefined
          }
        }
        if (result?.error_type === 'prompt_unavailable' || result?.success === true)
          chat = { ...chat, vaultUnavailable: result.error_type === 'prompt_unavailable' }
      }
      if (!chat.busy && type !== 'tool.start') return chat
      // The creation receipt itself represents this tool; keep any other steps.
      const steps =
        created || sent.length
          ? (chat.steps ?? []).filter((step) => step.id !== String(p.tool_id || p.name || 'task'))
          : progress(chat.steps, type, p, type === 'tool.start' ? chat.pendingPurpose : undefined)
      const running = steps.findLast((x) => !x.done)
      return {
        ...chat,
        steps,
        busy: true,
        progressDraft: chat.progressDraft?.live && type === 'tool.start'
          ? { ...chat.progressDraft, streamPaused: true, streamBoundary: true }
          : chat.progressDraft,
        pendingPurpose: type === 'tool.start' ? undefined : chat.pendingPurpose,
        tool: running?.id === 'thinking' ? undefined : running?.title,
      }
    }
    case 'approval.request':
    case 'clarify.request': {
      const kind = type === 'approval.request' ? 'approval' : 'clarify'
      const id = p.prompt_id ?? p.request_id
      if (id == null) return chat
      const prompt: NonNullable<Chat['prompt']> = { kind, body: p }
      if (!chat.prompt || (chat.prompt.kind === kind && promptId(chat.prompt) === id))
        return { ...chat, prompt, busy: true }
      return {
        ...chat,
        prompts: [...(chat.prompts ?? []).filter((q) => promptId(q) !== id || q.kind !== kind), prompt],
        busy: true,
      }
    }
    case 'approval.settled':
    case 'clarify.settled':
    case 'approval.cancelled':
    case 'clarify.cancelled':
      return settle(chat, type.split('.')[0], p.prompt_id ?? p.request_id)
    case 'error':
    case 'session.error':
      return { ...endTurn(chat), error: p.message || p.error || ui('远程任务失败') }
    default:
      return chat
  }
}
export async function roomLog(
  rpc: RPC,
  room_id: string,
  previous: Chat | undefined,
  methods: string[],
  limit = 100,
  latest = 0,
  before?: number,
): Promise<Chat> {
  // A room cursor is forward-only. Fetch the tail by sequence and keep a
  // separate lower bound, so scrolling back never rewinds the live poll.
  const start = (end: number) => (Number.isSafeInteger(end) ? Math.max(0, end - historyPageSize) : 0)
  let older = before != null ? start(before) : previous?.cursor != null ? previous.older : start(latest)
  let cursor = previous?.cursor ?? Number(older || 0)
  let lines = previous?.lines ?? []
  for (;;) {
    const count = Math.min(
      previous?.cursor == null ? historyPageSize : 100,
      limit || 100,
      before == null ? 100 : before - cursor,
    )
    if (count <= 0) break
    const page = await rpc('groups.log', { room_id, since_seq: cursor, limit: count })
    if (
      !Array.isArray(page.events) ||
      !Number.isSafeInteger(page.cursor) ||
      page.cursor < cursor ||
      (page.has_more && page.cursor === cursor)
    )
      throw Error(ui('群聊记录游标异常'))
    if (
      before == null &&
      previous?.cursor == null &&
      !cursor &&
      page.has_more &&
      start(page.latest_seq) > 0
    ) {
      older = cursor = start(page.latest_seq)
      continue
    }
    for (const e of page.events) {
      if (before != null && e.seq > before) break
      if (!['message.user', 'message.member'].includes(e.kind)) continue
      const user = e.kind === 'message.user' && e.actor?.id === 'desktop'
      const raw = textOf(e.payload.text || e.payload.content)
      const text = e.kind === 'message.user' ? visibleUserText(raw, e.payload) : raw
      if (text === undefined) continue
      // A no-op room poll must not copy every message or invalidate the library.
      if (lines === previous?.lines) lines = lines.slice()
      lines.push({
        id: e.event_id,
        arrivedAt: previous?.cursor != null ? Date.now() : undefined,
        requestId: e.payload.request_id || e.payload.turn_id,
        thread: e.payload.thread_id,
        actor: e.actor?.profile || e.payload.member_id || e.actor?.id,
        time: e.created_at,
        text,
        side: user ? 'user' : 'bot',
        name: user ? undefined : e.actor?.display_name || e.actor?.profile || e.actor?.id,
        files: e.payload.attachments?.map((a: Dict) => ({
          ...a,
          thumb: a.thumbnail_data_url,
          event_id: e.event_id,
        })),
      })
    }
    cursor = page.cursor
    if (!page.has_more || (before != null && cursor >= before)) break
  }
  const state = methods.includes('groups.state') ? await rpc('groups.state', { room_id }) : null
  const status = state?.driver_status
  const action = status?.pending_actions?.find((a: Dict) => a.kind === 'approval')
  return {
    sid: room_id,
    room: state?.room,
    lines,
    cursor,
    older: older || undefined,
    paged: !!(older || previous?.paged),
    busy: !!(action || status?.working),
    steps: status?.member_activity?.map((a: Dict) => ({
      id: a.task_id,
      brief: a.tool ? statusName({ name: a.tool }) : a.status === 'queued' ? '等待调度' : '处理任务',
      title:
        a.member_id +
        ' · ' +
        ui(a.tool ? statusName({ name: a.tool }) : a.status === 'queued' ? '等待中' : '处理任务'),
    })),
    error: status?.last_error,
    prompt: action ? { kind: 'group', body: action } : undefined,
  }
}
export async function upload(rpc: RPC, bot: Bot, sid: string, file: File) {
  if (file.size > 20 * 1024 * 1024) throw Error(ui('单个附件不能超过 20 MiB'))
  const data = await new Promise<string>((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result))
    r.onerror = () => reject(Error(ui('无法读取文件')))
    r.readAsDataURL(file)
  })
  if (bot.members) {
    const mime = file.type || 'application/octet-stream'
    const r = await rpc('groups.attachment.upload', {
      room_id: sid,
      upload_id: uid(),
      kind: mime.startsWith('image/') ? 'image' : mime === 'application/pdf' ? 'pdf' : 'file',
      name: file.name,
      mime,
      data_base64: data.split(',')[1],
    })
    const { attachment_id, kind, name, size } = r
    return { attachment_id, kind, name, size, mime }
  }
  return rpc('file.attach', { session_id: sid, profile: bot.id, data_url: data, name: file.name })
}
