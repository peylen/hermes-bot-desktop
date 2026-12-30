import { ui } from './i18n/index.ts'
import { VoiceFloor, ProgressCadence } from '@/lib/voice-live-floor'
import { SpokenLedger, replyHandOff } from '@/lib/voice-live-reply'
import { capSpokenReply } from '@/lib/voice-reply-length'
import {
  toLiveHistory,
  type VoiceLiveTransport,
  type LiveTranscriptFragment,
  type VoiceLiveDelegationOptions,
  type LiveEngineMode,
} from '@/lib/voice-live'
import { Captions, lastUtterance } from './captions'
import type { Workspace } from './gateway/model'
import type { Bot, Caption } from './types'

export const engineNames = {
  'gpt-live': 'GPT-Live',
  'grok-live': 'Grok Voice',
  'gemini-live': 'Gemini Live',
  'elevenlabs-live': 'ElevenLabs Realtime',
  chained: '分轮语音',
}
export const engineKey = (w: Workspace, b: Bot) =>
  'hermesbot.engine.' + JSON.stringify([w.url, w.username, b.id])
type Hooks = {
  valid: () => boolean
  stream: (s: MediaStream) => void
  render: (lines: Caption[], speaking: boolean, user: boolean) => void
  ready: () => void
  end: (issue?: string) => void
}
const pause = (n: number) => new Promise((r) => setTimeout(r, n))
function speech(text: string) {
  return text
    .replace(/\x60{3}[\s\S]*?\x60{3}/g, ui('（代码见聊天）'))
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/gi, ui('链接见聊天'))
    .replace(/[*#\x60]+/g, '')
    .trim()
}
export class LiveCall {
  private readonly log = new Captions(Date.now())
  private transport!: VoiceLiveTransport
  private floor = new VoiceFloor()
  private cuts = new Map<string, string>()
  private warm?: number
  private id = crypto.randomUUID()
  private closed = false
  private speaking = false
  private user = false
  private frame = 0

  private current?: { delegation: string; submission?: string; cancelled?: boolean }
  private connectTimer?: number
  private muted = false
  private sid: string
  private seen = new Set<string>()

  constructor(
    private w: Workspace,
    private bot: Bot,
    private engine: LiveEngineMode,
    private hooks: Hooks,
  ) {
    this.sid = w.chat.sid
  }
  private async mount() {
    const { LIVE_ENGINES } = await import('@/lib/voice-live-engines')
    if (!this.ok()) return
    const { hooks, bot, w } = this
    this.transport = LIVE_ENGINES[this.engine].create(
      {
        onMicStream: (stream) => {
          if (this.ok()) hooks.stream(stream)
          else stream.getTracks().forEach((t) => t.stop())
        },
        onTranscript: (f) => {
          if (!this.ok()) return
          if (f.speaker === 'user') {
            this.floor.userHeard(Date.now())
            if (this.engine === 'gpt-live') {
              this.user = true
              clearTimeout(this.warm)
              this.warm = window.setTimeout(() => {
                this.user = false
                this.paint()
              }, 800)
            }
          }
          if (f.speaker === 'assistant' && f.item && this.cuts.has(f.item)) return
          this.log.add(f)
          this.paint()
        },
        onUserHearing: (text) => {
          this.log.hearing(text)
          this.paint()
        },
        onTranscriptCut: (id, heard) => {
          this.cuts.set(id, heard)
          this.log.cut(id, heard)
          this.paint()
        },
        onSpeakingChange: (v) => {
          this.floor.mouthSpeakingChange(v, Date.now())
          this.speaking = v
          this.paint()
        },
        onUserSpeaking: (v) => {
          this.floor.userSpeakingChange(v, Date.now())
          this.user = v
          this.paint()
        },
        onAuthFallback: () => {
          if (this.ok()) w.notify(ui('原授权不可用，Hermes 已切换通话授权，请留意计费方式'))
        },
        onError: (_, fatal) => {
          if (!this.ok()) return
          if (fatal) hooks.end(ui('实时通话已断开，请检查网络或服务授权'))
          else w.notify(ui('实时语音服务返回错误，请检查模型配置或额度'))
        },
        onClosed: (reason) => {
          if (this.ok()) hooks.end(reason === 'connection_lost' ? ui('实时语音连接中断') : undefined)
        },
        onSpeechUnheard: () => {
          if (this.ok()) w.notify(ui('语音未能播出，任务结果可在聊天里查看'))
        },
        onDelegation: (id, context, options) =>
          this.delegate(id, context, options).catch(() => this.problem(id)),
      },
      { profile: bot.id, call: this.id },
    )
  }
  private ok() {
    return !this.closed && this.hooks.valid()
  }
  private paint() {
    if (this.frame || !this.ok()) return
    this.frame = requestAnimationFrame(() => {
      this.frame = 0
      if (this.ok()) this.hooks.render(this.log.view(true), this.speaking, this.user && !this.muted)
    })
  }
  async start() {
    this.connectTimer = window.setTimeout(() => {
      if (this.ok()) this.hooks.end(ui('实时语音连接超时'))
    }, 55000)
    const turns = this.w.chat.lines
      .slice(-48)
      .flatMap((l) =>
        l.side === 'note'
          ? []
          : [{ role: l.side === 'bot' ? ('assistant' as const) : ('user' as const), text: l.text }],
      )
    await this.mount()
    if (!this.ok()) return
    await this.transport.start(toLiveHistory(turns))
    while (this.ok() && !this.transport.connected) await pause(60)
    if (!this.ok()) return
    clearTimeout(this.connectTimer)
    this.hooks.ready()
    this.paint()
  }
  mute(value: boolean) {
    this.muted = value
    this.transport.setMuted(value)
    if (value) {
      this.user = false
      this.floor.userSpeakingChange(false, Date.now())
      this.log.hearing('')
    }
    this.paint()
  }
  close() {
    if (this.closed) return
    this.closed = true
    clearTimeout(this.connectTimer)
    cancelAnimationFrame(this.frame)
    try {
      clearTimeout(this.warm)
      this.transport?.close()
    } finally {
      void window.hermes.live('close', this.bot.id, this.id, {}).catch(() => {})
    }
  }
  private problem(id: string) {
    if (!this.ok()) return
    this.w.notify(ui('语音任务未能确认，请查看聊天记录后再试'))
    this.transport.think(id, 'The task was not confirmed. Do not claim success.')
  }
  private async delegate(
    id: string,
    context: LiveTranscriptFragment[],
    options: VoiceLiveDelegationOptions = {},
  ) {
    if (!this.ok()) return
    const action = options.action ?? 'ask'
    const key = JSON.stringify([id, action, options.utterance, options.request])
    if (this.seen.has(key)) return
    this.seen.add(key)
    let task = this.current
    if (task && task.submission && !this.w.chat.busy && action === 'ask') {
      task.cancelled = true
      this.transport.dropQueuedSpeech?.()
      this.current = task = undefined
    }
    const chat = this.w.chat
    if (action === 'cancel') {
      this.transport.dropQueuedSpeech?.()
      if (task && chat.busy && this.owns(task)) {
        task.cancelled = true
        await this.w.stop(this.bot)
      }
      return
    }
    const spoken = lastUtterance(context, options.utterance)
    const input = options.request?.trim()
    const text =
      (action === 'ask' && this.transport.userWordsSettled?.() !== false ? spoken : '') || input || spoken
    if (!text || !this.ok()) return
    if (chat.prompt || this.w.vaultFor(this.bot.id)) {
      this.transport.speak(id, ui('请先在聊天中处理当前确认请求。'))
      return
    }
    if (task || chat.busy) {
      if (!task || !this.owns(task) || !chat.busy || chat.generation == null || chat.loading)
        return this.problem(id)
      const ack = await this.w.rpc('session.steer', {
        profile: this.bot.id,
        session_id: this.sid,
        execution_generation: chat.generation,
        text,
        voice_aside: { spoken: true, mode: 'live' },
      })
      if (!this.ok()) return
      if (ack.voice_stopped) return this.hooks.end()
      if (!['queued', 'redirected'].includes(ack.status)) return this.problem(id)
      this.transport.think(id, 'The correction has been passed to Hermes.')
      return
    }
    if (action === 'aside' || action === 'steer') return
    if (!spoken && !input) return
    const history = new Captions(Date.now())
    context.forEach((f) => history.add(f))
    this.cuts.forEach((heard, item) => history.cut(item, heard))
    const note =
      history
        .view()
        .map((l) => (l.side === 'user' ? 'User: ' : 'Assistant: ') + l.text)
        .join('\n') + (input && input !== text ? '\nVoice handoff: ' + input : '')
    await this.run(id, () => this.w.send(this.bot, text, [], undefined, note))
  }
  private owns(task: { submission?: string }) {
    const lines = this.w.chat.lines
    const pos = lines.findIndex((l) => l.id === task.submission && l.side === 'user')
    return pos >= 0 && !lines.slice(pos + 1).some((l) => l.side === 'user' && !l.choices)
  }
  async typed(send: () => Promise<string | undefined>) {
    if (!this.ok() || this.current) throw Error(ui('请等待当前任务结束'))
    return this.run('', send)
  }
  private async run(delegation: string, send: () => Promise<string | undefined>) {
    const task: NonNullable<LiveCall['current']> = { delegation }
    this.floor.touch(Date.now())
    this.current = task
    try {
      task.submission = await send()
      if (!this.ok() || !this.owns(task)) {
        this.current = undefined
        return
      }
      void this.follow(task)
        .catch(() => this.problem(delegation))
        .finally(() => {
          if (this.current === task) this.current = undefined
        })
    } catch (err) {
      this.current = undefined
      throw err
    }
  }
  private async follow(task: NonNullable<LiveCall['current']>) {
    const id = task.delegation || null
    let prompt = '',
      note = ''
    const ledger = new SpokenLedger(),
      progress = new ProgressCadence()
    let raw = '',
      alreadyCut = false
    while (this.ok() && !task.cancelled) {
      const chat = this.w.chat
      if (chat.stopped || chat.error) {
        this.transport.dropQueuedSpeech?.()
        this.transport.think(id, 'The task stopped.')
        return
      }
      const pos = chat.lines.findIndex((l) => l.id === task.submission)
      if (pos < 0) return
      const rows = chat.lines.slice(pos + 1)
      if (!this.owns(task)) return
      const now = Date.now()
      if (!this.floor.free(now)) {
        await pause(100)
        continue
      }
      const needs = chat.prompt
      if (needs && prompt !== JSON.stringify(needs)) {
        prompt = JSON.stringify(needs)
        this.transport.speak(
          id,
          needs.kind === 'clarify'
            ? ui('需要补充信息，请看聊天中的问题。')
            : ui('这一步需要你的确认，请在聊天里选择是否允许。'),
        )
      }
      if (!needs) prompt = ''
      if (chat.tool && chat.tool !== note) {
        note = chat.tool
        this.transport.think(id, 'Hermes is working: ' + note)
      }
      const answer = rows
        .filter((l) => l.side === 'bot')
        .map((l) => l.text || (!l.live && l.files?.length ? ui('附件已发到聊天里。') : ''))
        .join('\n\n')
      const finished = !chat.busy
      if (!needs && (raw !== answer || finished)) {
        raw = answer
        const cap = capSpokenReply(raw, { streaming: !finished })
        // East Asian sentences often have no whitespace after terminal punctuation.
        const prose = speech(cap.text).replace(/([。！？])(?=[^\s”’」])/g, '$1 ')
        const ready = replyHandOff(prose, { final: finished, sealed: finished }, finished)
        const fresh = ledger.unsaid(ready)
        if (fresh.length && !alreadyCut) {
          const next = fresh.join(' ')
          const clipped = next.length > 680
          this.transport.speak(id, clipped ? next.slice(0, 680) : next)
          alreadyCut = clipped
          ledger.mark(fresh)
        }
        if (finished && (cap.cut || alreadyCut))
          this.transport.wrapUp(id, raw.slice(0, 5000), cap.remainingItems)
      }
      if (finished) {
        if (!raw) this.transport.think(id, 'No spoken result is available. Check the chat.')
        return
      }
      if (!needs && ledger.empty && progress.due(now, this.floor.quietFor(now), note || null)) {
        this.transport.progress(id, note || null)
        progress.said(now, note || null)
      }
      await pause(140)
    }
  }
}
