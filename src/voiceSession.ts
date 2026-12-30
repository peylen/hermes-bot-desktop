import { ui } from './i18n/index.ts'
import { visualText } from './gateway/visual'
import { isVoiceStopCommand } from '@/lib/voice-stop-word'
import { microphone, pref } from './desktopPrefs'
import { LiveCall, engineNames, engineKey } from './liveCall'
import {
  parseVoiceLiveStatus,
  isLiveEngineMode,
  type LiveEngineMode,
  type VoiceLiveStatus,
} from '@/lib/voice-live'
import type { Caption, CallNotice } from './types'
import type { Workspace } from './gateway/model'
import type { Bot } from './types'
export type Phase =
  '连接中' | '聆听中' | '转写中' | '等待回复' | '正在朗读' | '已静音' | '正在说话' | '正在听你说'
export type VoiceState = {
  call: boolean
  phase: Phase
  muted: boolean
  start: number
  first: number
  engine?: LiveEngineMode
  status?: VoiceLiveStatus
  captions?: Caption[]
  speaking?: boolean
  user?: boolean
}
export async function checkVoice(profile: string) {
  const result = await window.hermes.live('status', profile, '', {})
  if (result.legacy) return null
  if (!result.ok) throw Error(ui('未能获取实时语音状态'))
  return parseVoiceLiveStatus(result)
}
export const clock = (ms: number) => {
  const sec = Math.floor(Math.max(0, ms) / 1000)
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0')
}
function encode(chunks: Blob[], type: string) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error(ui('录音读取失败')))
    reader.readAsDataURL(new Blob(chunks, { type }))
  })
}
type Hooks = {
  update: (v?: VoiceState) => void
  level: (n: number) => void
  dictate: (v: string) => void
  settings: () => { voice: string; rate: number }
}
// Each session owns exactly one microphone. Invalidate all asynchronous continuations on close.
export class VoiceSession {
  private live?: LiveCall
  private stream?: MediaStream
  private context?: AudioContext
  private meter?: AnalyserNode
  private rec?: MediaRecorder
  private playback?: HTMLAudioElement
  private utterance?: SpeechSynthesisUtterance
  private timer?: number
  private alive = true
  private ticket = 0
  private sid: string
  private off?: () => void
  state: VoiceState
  constructor(
    private w: Workspace,
    private b: Bot,
    call: boolean,
    private hooks: Hooks,
  ) {
    this.sid = w.chat.sid
    this.state = { call, phase: '连接中', muted: false, start: 0, first: w.chat.lines.length }
  }
  private valid(t = this.ticket) {
    return (
      this.alive &&
      this.ticket === t &&
      this.w.active &&
      this.w.selected === this.b.id &&
      this.sid === this.w.chat.sid
    )
  }
  private phase(phase: Phase) {
    if (!this.valid()) return
    this.state = { ...this.state, phase }
    this.hooks.update(this.state)
  }
  private tracks(on: boolean) {
    this.stream?.getAudioTracks().forEach((t) => (t.enabled = on))
  }
  private drop() {
    clearInterval(this.timer)
    this.tracks(false)
    if (this.rec?.state === 'recording') {
      this.rec.onstop = null
      this.rec.stop()
    }
    this.rec = undefined
    this.hooks.level(0)
  }
  close = (summary = true) => {
    if (!this.alive) return
    this.alive = false
    this.ticket++
    this.off?.()
    this.live?.close()
    this.drop()
    this.stream?.getTracks().forEach((t) => t.stop())
    void this.context?.close().catch(() => {})
    this.playback?.pause()
    if (this.utterance) window.speechSynthesis?.cancel()
    this.hooks.update()
    if (
      summary &&
      this.state.call &&
      this.state.start &&
      this.w.active &&
      this.w.chats[this.b.id]?.sid === this.sid
    ) {
      const chat = this.w.chats[this.b.id]
      const endedAt = Date.now()
      const marker: CallNotice = {
        id: crypto.randomUUID(),
        at: endedAt,
        after: chat.lines.length,
        duration: clock(endedAt - this.state.start).padStart(5, '0'),
        anchor: chat.lines.at(-1)?.id,
      }
      this.w.chats[this.b.id] = { ...chat, calls: [...(chat.calls || []), marker] }
      this.w.emit()
    }
  }
  private fail = (e: unknown) => {
    if (!this.alive) return
    this.close()
    this.w.handle(e)
  }
  private livePhase() {
    if (!this.state.start) return
    this.phase(
      this.state.muted
        ? '已静音'
        : this.state.user
          ? '正在听你说'
          : this.state.speaking
            ? '正在说话'
            : '聆听中',
    )
  }
  private liveMeter(stream: MediaStream) {
    this.stream = stream
    stream
      .getAudioTracks()
      .forEach((track) =>
        track.addEventListener('ended', () => this.fail(Error(ui('麦克风已断开'))), { once: true }),
      )
    const ctx = (this.context = new AudioContext())
    const meter = (this.meter = ctx.createAnalyser())
    meter.fftSize = 1024
    ctx.createMediaStreamSource(stream).connect(meter)
    void ctx.resume().catch(() => {})
    const buffer = new Float32Array(meter.fftSize)
    this.timer = window.setInterval(() => {
      meter.getFloatTimeDomainData(buffer)
      let sum = 0
      for (const n of buffer) sum += n * n
      this.hooks.level(this.state.muted ? 0 : Math.min(1, Math.sqrt(sum / buffer.length) * 12))
    }, 45)
  }
  private async tryLive() {
    const choice = localStorage.getItem(engineKey(this.w, this.b)) || pref('engine')
    if (choice === 'chained') return false
    const status = await checkVoice(this.b.id)
    if (!this.valid()) return true
    const engine = isLiveEngineMode(choice) ? choice : status?.mode
    if (!engine || engine === 'chained') return false
    const available = status?.engines[engine]?.available ?? (status?.mode === engine && status.available)
    if (!available)
      throw Error(engineNames[engine] + ui(' 未就绪，请从输入框加号里的通话引擎检查授权或选择分轮语音'))
    this.state = { ...this.state, engine, status: status || undefined, captions: [] }
    this.phase('连接中')
    const call = (this.live = new LiveCall(this.w, this.b, engine, {
      valid: () => this.valid(),
      ready: () => {
        this.state = { ...this.state, start: Date.now() }
        this.livePhase()
      },
      stream: (s) => this.liveMeter(s),
      render: (captions, speaking, user) => {
        this.state = { ...this.state, captions, speaking, user }
        this.livePhase()
      },
      end: (issue) => {
        this.close()
        if (issue) this.w.notify(issue)
      },
    }))
    await call.start()
    return true
  }
  async start() {
    this.phase('连接中')
    this.off = window.hermes.listen((p) => {
      if (p.kind === 'connection' && p.data.status !== 'online') this.close()
    })
    try {
      if (this.state.call && (await this.tryLive())) return
      if (!this.valid()) return
      const stream = await microphone({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      })
      if (!this.valid()) {
        stream.getTracks().forEach((t) => t.stop())
        return
      }
      this.stream = stream
      stream.getAudioTracks().forEach((t) => (t.onended = () => this.fail(Error(ui('麦克风已断开')))))
      const ctx = (this.context = new AudioContext())
      const meter = (this.meter = ctx.createAnalyser())
      meter.fftSize = 2048
      ctx.createMediaStreamSource(stream).connect(meter)
      await ctx.resume()
      if (!this.valid()) return
      this.state = { ...this.state, start: Date.now() }
      this.listen()
    } catch (e) {
      this.fail(
        e instanceof DOMException && e.name === 'NotAllowedError'
          ? Error(ui('未获得麦克风权限，请检查系统隐私设置'))
          : this.state.call
            ? Error(
                e instanceof Error &&
                  /^[\u4e00-\u9fa5]|^(GPT-Live|Grok Voice|Gemini Live|ElevenLabs Realtime) 未/.test(e.message)
                  ? e.message
                  : ui('通话连接失败，请检查语音授权、网络及麦克风'),
              )
            : Error(ui('无法启动录音，请检查麦克风')),
      )
    }
  }
  private listen = () => {
    if (!this.valid() || !this.stream || !this.meter) return
    if (this.state.muted) return this.phase('已静音')
    this.tracks(true)
    const t = ++this.ticket
    try {
      const chunks: Blob[] = []
      const rec = (this.rec = new MediaRecorder(this.stream, { audioBitsPerSecond: 64000 }))
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data)
      }
      rec.onerror = () => {
        if (this.valid(t)) this.fail(Error(ui('录音失败')))
      }
      rec.onstop = () => {
        if (this.valid(t)) void this.transcribe(t, chunks, rec.mimeType)
      }
      const waitMs = Number(pref('pause', '820')) || 820
      rec.start()
      this.phase('聆听中')
      const meter = this.meter,
        buffer = new Float32Array(meter.fftSize),
        started = performance.now()
      let last = 0,
        voiced = 0,
        floor = 0.003
      this.timer = window.setInterval(() => {
        if (!this.valid(t)) return
        meter.getFloatTimeDomainData(buffer)
        let sum = 0
        for (const sample of buffer) sum += sample * sample
        const level = Math.sqrt(sum / buffer.length),
          now = performance.now()
        this.hooks.level(Math.min(1, level * 11))
        if (level > Math.max(0.013, floor * 3)) {
          voiced++
          last = now
        } else floor = floor * 0.96 + Math.min(level, 0.025) * 0.04
        if (this.state.call && voiced >= 5 && now - last >= waitMs) return this.finish()
        if (now - started >= 120000) {
          if (!this.state.call || voiced >= 5) this.finish()
          else {
            this.close()
            this.w.notify(ui('两分钟内未检测到说话声，语音聊天已结束'))
          }
        }
      }, 40)
    } catch {
      this.fail(Error(ui('无法启动录音')))
    }
  }
  finish = () => {
    if (this.state.phase === '连接中') return this.close(false)
    if (this.rec?.state !== 'recording') return
    clearInterval(this.timer)
    this.rec.stop()
    this.rec = undefined
    this.tracks(false)
    if (!this.state.call) this.stream?.getTracks().forEach((t) => t.stop())
    this.phase('转写中')
  }
  mute = () => {
    this.state = { ...this.state, muted: !this.state.muted }
    if (this.live) {
      this.live.mute(this.state.muted)
      this.livePhase()
      return
    }
    if (this.state.phase === '聆听中') {
      this.ticket++
      this.drop()
      this.phase('已静音')
    } else if (this.state.phase === '已静音') this.listen()
    else this.phase(this.state.phase)
  }
  private async transcribe(t: number, chunks: Blob[], mime_type: string) {
    try {
      const data_url = await encode(chunks, mime_type)
      if (!this.valid(t)) return
      const result = await window.hermes.audio('transcribe', this.b.members ? 'default' : this.b.id, {
        data_url,
        mime_type,
      })
      if (!this.valid(t)) return
      const text = String(result.transcript || '').trim()
      if (!text) {
        if (!this.state.call) this.w.notify(ui('没有听到说话声，请重试'))
        return this.state.call ? this.listen() : this.close(false)
      }
      if (!this.state.call) {
        this.hooks.dictate(text)
        return this.close(false)
      }
      if (isVoiceStopCommand(text)) return this.close()
      if (this.w.chat.busy || this.w.chat.loading) {
        this.hooks.dictate(text)
        this.w.notify(ui('会话忙，转写已放入草稿'))
        return this.close()
      }
      this.phase('等待回复')
      const submission = await this.w.send(this.b, text, [])
      if (this.valid(t)) await this.respond(t, submission)
    } catch (e) {
      if (this.valid(t)) this.fail(e)
    }
  }
  // A typed turn in the open call pauses capture and uses the same reply path.
  async typed(send: () => Promise<string | undefined>) {
    if (this.live) return this.live.typed(send)
    const t = ++this.ticket
    this.drop()
    this.phase('等待回复')
    try {
      const id = await send()
      if (this.valid(t)) void this.respond(t, id)
    } catch (e) {
      if (this.valid(t)) this.listen()
      throw e
    }
  }
  private async respond(t: number, id?: string) {
    while (this.valid(t) && this.w.chat.busy) await new Promise((done) => setTimeout(done, 120))
    if (!this.valid(t)) return
    const chat = this.w.chat
    const i = chat.lines.findIndex((l) => l.id === id && l.side === 'user')
    if (i < 0 || chat.stopped || chat.error) return this.listen()
    const newLines = chat.lines.slice(i + 1)
    if (newLines.some((l) => l.side === 'user')) return this.listen()
    const response = newLines
      .filter((l) => l.side === 'bot' && !l.live)
      .map((l) => visualText(l.text))
      .join('\n')
      .trim()
    if (!response) return this.listen()
    await this.play(response, this.hooks.settings().voice)
  }
  private async play(text: string, voice: string) {
    const t = ++this.ticket
    this.phase('正在朗读')
    let ended = false
    const done = () => {
      if (ended || !this.valid(t)) return
      ended = true
      this.playback = undefined
      this.utterance = undefined
      setTimeout(() => {
        if (this.valid(t)) this.listen()
      }, 210)
    }
    const fail = () => {
      if (ended || !this.valid(t)) return
      this.w.notify(ui('无法朗读，请检查 Hermes 语音配置或选择本机声音'))
      done()
    }
    try {
      const selected = window.speechSynthesis?.getVoices().find((v) => v.localService && v.voiceURI === voice)
      if (selected) {
        const utterance = (this.utterance = new SpeechSynthesisUtterance(text))
        utterance.voice = selected
        utterance.lang = selected.lang
        utterance.rate = this.hooks.settings().rate
        utterance.onend = done
        utterance.onerror = fail
        speechSynthesis.speak(utterance)
      } else {
        const speech = await window.hermes.audio('speak', this.b.id, { text })
        if (!this.valid(t)) return
        if (!/^data:audio\//.test(speech.data_url)) throw Error()
        const audio = (this.playback = new Audio(speech.data_url))
        audio.playbackRate = this.hooks.settings().rate
        audio.onended = done
        audio.onerror = fail
        await audio.play()
      }
    } catch {
      fail()
    }
  }
}
