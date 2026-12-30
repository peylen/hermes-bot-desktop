import { ui } from './i18n/index.ts'
import { visualText } from './gateway/visual'
import { enabled } from './desktopPrefs'
import { Popover } from '@base-ui/react/popover'
import { ChevronDown } from 'lucide-react'
import { Modal } from './components'
import { engineKey, engineNames } from './liveCall'
import { LIVE_ENGINE_MODES, type VoiceLiveStatus } from '@/lib/voice-live'
import { checkVoice } from './voiceSession'
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import {
  AudioLines,
  LoaderCircle,
  Mic,
  MicOff,
  Square,
  Settings,
  MessageCircleMore,
  Phone,
  Check,
  X,
} from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import type { Workspace } from './gateway/model'
import type { Bot } from './types'
import { Avatar } from './characters/Avatar'
import { Face } from './components'
import { Dropdown } from './Dropdown'
import { VoiceSession, clock, type VoiceState } from './voiceSession'
import { voiceKey } from './MessageActions'
import { paint } from './characters/light'
import { WebLinkText } from './WebLink'

function Time({ start }: { start: number }) {
  const [now, tick] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 250)
    return () => clearInterval(timer)
  }, [])
  return <time>{clock(now - start)}</time>
}
function Wave({ meter, small = false }: { meter: RefObject<HTMLSpanElement | null>; small?: boolean }) {
  return (
    <span className="soundWave" ref={meter} aria-hidden="true">
      {Array.from({ length: small ? 5 : 21 }, (_, i) => (
        <i key={i} style={{ animationDelay: -i * 0.138 + 's' }} />
      ))}
    </span>
  )
}
const rates = [0.7, 0.85, 1, 1.15, 1.3, 1.5, 2]
const prefs = (key: string) => ({
  voice: localStorage.getItem(key) || '',
  rate: rates.find((r) => r === Number(localStorage.getItem(key + '.speed'))) || 1,
})
export function SidebarVoice({ w, b }: { w: Workspace; b: Bot }) {
  const key = voiceKey(w, b.id)
  const [open, setOpen] = useState(false),
    [voice, select] = useState(() => prefs(key).voice)
  const name = window.speechSynthesis
    ?.getVoices()
    .find((v) => v.voiceURI === voice)
    ?.name.replace(/^Microsoft (.+?) - .+$/, '$1')
  return (
    <div className="option readVoice">
      <span>{ui('语音')}</span>
      <Popover.Root
        open={open}
        onOpenChange={(v) => {
          setOpen(v)
          if (v) select(prefs(key).voice)
        }}
      >
        <Popover.Trigger className="voicePick" role="combobox" aria-label={ui('朗读声音')}>
          <span>{name || (w.demo ? ui('系统默认') : 'Hermes')}</span>
          <ChevronDown size={15} />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner
            side="top"
            align="end"
            sideOffset={8}
            collisionPadding={{ top: 54, right: 14, left: 12, bottom: 12 }}
            className="voicePosition"
          >
            <Popover.Popup
              className="dropPopup voicePopup"
              style={{ '--talk': paint(b.color) } as React.CSSProperties}
            >
              <VoiceSettings storage={key} bot={b} onSelect={select} demo={w.demo} />
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}
function VoiceSettings({
  storage,
  bot,
  onSelect,
  demo,
}: {
  bot?: Bot
  onSelect?: (id: string) => void
  demo?: boolean
  storage: string
}) {
  const [voices, set] = useState<SpeechSynthesisVoice[]>([]),
    [language, filter] = useState(''),
    [direction, slide] = useState(''),
    [selected, change] = useState(() => prefs(storage))
  useEffect(() => {
    const load = () => set(window.speechSynthesis?.getVoices().filter((v) => v.localService) ?? [])
    load()
    window.speechSynthesis?.addEventListener('voiceschanged', load)
    return () => window.speechSynthesis?.removeEventListener('voiceschanged', load)
  }, [])
  const choices = [
    { id: '', name: demo ? ui('系统默认') : 'Hermes', lang: demo ? ui('本机') : ui('网关默认') },
    ...voices
      .filter((v) => !language || v.lang === language)
      .map((v) => ({ id: v.voiceURI, name: v.name.replace(/^Microsoft (.+?) - .+$/, '$1'), lang: v.lang })),
  ]
  return (
    <div className="voiceSettings" role="dialog" aria-label={ui('通话声音')}>
      <label>
        {ui('速度')}
        <span
          className="rateBar"
          style={{ '--fraction': rates.indexOf(selected.rate) / (rates.length - 1) } as React.CSSProperties}
        >
          <span className="rateFill" />
          <span className="rateDots">
            {rates.map((r) => (
              <i key={r} data-lit={selected.rate >= r} />
            ))}
          </span>
          <input
            type="range"
            min={0}
            max={rates.length - 1}
            step={1}
            value={rates.indexOf(selected.rate)}
            aria-valuetext={selected.rate + ui(' 倍速')}
            aria-label={ui('朗读速度')}
            onChange={(e) => {
              const rate = rates[Number(e.target.value)]
              slide(rate > selected.rate ? 'up' : 'down')
              localStorage.setItem(storage + '.speed', String(rate))
              change({ ...selected, rate })
            }}
          />
        </span>
        <output className="rateValue" aria-live="polite">
          <span key={selected.rate} data-slide={direction}>
            {Number.isInteger(selected.rate) ? selected.rate.toFixed(1) : selected.rate}×
          </span>
        </output>
      </label>
      <div className="voiceChoices">
        {choices.map((v) => (
          <div key={v.id} data-active={selected.voice === v.id}>
            <button
              className="voiceSelect"
              data-tip={v.name}
              aria-pressed={selected.voice === v.id}
              onClick={() => {
                localStorage.setItem(storage, v.id)
                change({ ...selected, voice: v.id })
                onSelect?.(v.id)
              }}
            >
              {selected.voice === v.id ? (
                bot ? (
                  <Avatar bot={bot} size={16} />
                ) : (
                  <Check size={15} />
                )
              ) : (
                <AudioLines size={15} />
              )}
              <strong>{v.name}</strong>
              <small>{v.lang}</small>
            </button>
          </div>
        ))}
      </div>
      <footer>
        {ui('声音语言')}
        <Dropdown
          compact
          label={ui('筛选本机声音')}
          side="top"
          value={language}
          items={[
            { label: ui('全部语言'), value: '' },
            ...Array.from(new Set(voices.map((v) => v.lang))).map((value) => ({ label: value, value })),
          ]}
          onChange={filter}
        />
      </footer>
    </div>
  )
}
function Engines({ w, b, close }: { w: Workspace; b: Bot; close: () => void }) {
  const [info, show] = useState<VoiceLiveStatus | null>(),
    [error, fail] = useState(false)
  const key = engineKey(w, b),
    [choice, set] = useState(
      localStorage.getItem(key) || localStorage.getItem('hermesbot.engine') || 'gateway',
    )
  useEffect(() => {
    let here = true
    void checkVoice(b.id)
      .then((r) => {
        if (here) show(r)
      })
      .catch(() => {
        if (here) fail(true)
      })
    return () => {
      here = false
    }
  }, [b.id])
  return (
    <Modal title={ui('通话引擎')} cls="engineModal" close={close}>
      <p>
        {ui(
          '为 {0} 选择下次通话使用的引擎。实时通话会把音频和最近的对话上下文发送给所选服务，可能产生费用。',
          b.name,
        )}
      </p>
      {(['gateway', ...LIVE_ENGINE_MODES, 'chained'] as const).map((id) => {
        const row = id === 'gateway' || id === 'chained' ? null : info?.engines[id]
        const label = id === 'gateway' ? ui('跟随 Hermes') : ui(engineNames[id])
        const enabled = id === 'gateway' || id === 'chained' || row?.available
        const detail =
          id === 'chained'
            ? ui('说完后转写，再由 Hermes 回复并朗读')
            : error
              ? ui('无法获取网关状态')
              : info === undefined
                ? ui('正在检查…')
                : id === 'gateway'
                  ? ui(engineNames[info?.mode ?? 'chained'])
                  : row?.available
                    ? [row.model, row.voice, row.source].filter(Boolean).join(' · ') || ui('已就绪')
                    : info
                      ? ui('当前 Bot 未配置或未授权')
                      : ui('此网关未提供实时语音')
        return (
          <button
            className="engineRow"
            key={id}
            disabled={!enabled}
            aria-pressed={choice === id}
            onClick={() => {
              localStorage.setItem(key, id)
              set(id)
            }}
          >
            <AudioLines size={18} />
            <span>
              {label}
              <small>{detail}</small>
            </span>
            {choice === id && <Check size={17} />}
          </button>
        )
      })}
      <small>{ui('通话字幕仅在通话中显示。挂断后，聊天中只添加时长提示。')}</small>
    </Modal>
  )
}
function Call({
  w,
  b,
  v,
  session,
  meter,
  storage,
}: {
  w: Workspace
  b: Bot
  v: VoiceState
  session: VoiceSession
  meter: RefObject<HTMLSpanElement | null>
  storage: string
}) {
  const [settings, toggle] = useState(false),
    [log, expand] = useState(false)
  const area = useRef<HTMLDivElement>(null),
    messages = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = area.current
    if (!node || !settings) return
    const size = () =>
      node.style.setProperty('--settings-space', Math.max(140, node.getBoundingClientRect().top - 65) + 'px')
    size()
    const observer = new ResizeObserver(size)
    observer.observe(node.closest('.composeWrap')!)
    window.addEventListener('resize', size)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', size)
    }
  }, [settings])
  useEffect(() => {
    if (!settings) return
    const outside = (e: PointerEvent) => {
      if (
        e.target instanceof Element &&
        !area.current?.contains(e.target) &&
        !e.target.closest('.dropPosition')
      )
        toggle(false)
    }
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') toggle(false)
    }
    document.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      window.removeEventListener('keydown', escape)
    }
  }, [settings])
  useLayoutEffect(() => {
    const el = messages.current
    if (el) el.scrollTop = el.scrollHeight
  }, [log, w.chat.lines, v.captions])
  const text = v.captions ?? w.chat.lines.slice(v.first).filter((l) => l.text && l.side !== 'note')
  const status = w.chat.prompt
    ? ui('等待确认')
    : v.engine && v.start && v.phase === '聆听中'
      ? ui('全双工')
      : v.phase
  return (
    <motion.section
      className="callPanel"
      aria-label={ui('语音聊天')}
      style={{ '--talk': paint(b.color) } as React.CSSProperties}
      initial={{ height: 0, opacity: 0 }}
      animate={{ height: 'auto', opacity: 1 }}
      exit={{ height: 0, opacity: 0 }}
      transition={{ duration: 0.2 }}
    >
      <div
        className="callStrip"
        data-phase={v.phase}
        data-engine={v.engine ?? 'chained'}
        data-tip={v.engine ? ui(engineNames[v.engine]) : ui('分轮语音')}
      >
        <Face w={w} b={b} size={22} />
        {v.start ? (
          <>
            <Wave meter={meter} />
            <Time start={v.start} />
          </>
        ) : (
          <div className="voiceConnecting" />
        )}
        <small role="status">{ui(status)}</small>
        <div className="voiceGear" ref={area}>
          {settings &&
            (v.engine ? (
              <div className="voiceSettings liveInfo" role="dialog" aria-label={ui('实时通话信息')}>
                <strong>
                  <AudioLines size={17} />
                  {ui(engineNames[v.engine])} {ui('· 全双工')}
                </strong>
                <small>
                  {[v.status?.engines[v.engine]?.model, v.status?.engines[v.engine]?.voice]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
                <p>{ui('可以随时插话。当前声音由 Hermes 配置，下一次通话可从输入框加号切换引擎。')}</p>
              </div>
            ) : (
              <VoiceSettings storage={storage} bot={b} demo={w.demo} />
            ))}
          <button
            aria-label={ui('通话设置')}
            data-tip={ui('通话设置')}
            aria-expanded={settings}
            onClick={() => toggle(!settings)}
          >
            <Settings />
          </button>
        </div>
        <button
          data-tip={log ? ui('隐藏字幕') : ui('显示字幕')}
          aria-label={log ? ui('隐藏字幕') : ui('显示字幕')}
          aria-pressed={log}
          onClick={() => expand(!log)}
        >
          <MessageCircleMore />
        </button>
        <button
          data-tip={v.muted ? ui('取消静音') : ui('静音')}
          aria-label={v.muted ? ui('取消静音') : ui('静音')}
          disabled={!v.start}
          aria-pressed={v.muted}
          onClick={session.mute}
        >
          {v.muted ? <MicOff /> : <Mic />}
        </button>
        <button
          className="hangup"
          data-tip={ui('挂断')}
          aria-label={ui('挂断')}
          onClick={() => session.close()}
        >
          <Phone style={{ transform: 'rotate(135deg)' }} />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {log && (
          <motion.div
            className="voiceLog"
            initial={{ height: 0 }}
            animate={{ height: 'min(160px,22vh)' }}
            exit={{ height: 0 }}
            transition={{ duration: 0.2 }}
          >
            <div ref={messages}>
              {text.length ? (
                text.map((l, i) => (
                  <p key={i} data-side={l.side}>
                    <WebLinkText w={w} text={l.side === 'bot' ? visualText(l.text) : l.text} />
                  </p>
                ))
              ) : (
                <small>
                  {v.muted
                    ? ui('已静音，取消静音后继续')
                    : v.engine
                      ? ui('通话中的文字会显示在这里')
                      : ui('开始说话，停顿后自动发送')}
                </small>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  )
}
export function useVoice(
  w: Workspace,
  b: Bot,
  ready: boolean,
  sending: boolean,
  dictate: (s: string) => void,
  stopReader: () => void,
) {
  const [v, set] = useState<VoiceState>(),
    [pref, configure] = useState(false)
  const session = useRef<VoiceSession | null>(null),
    meter = useRef<HTMLSpanElement>(null),
    held = useRef(false)
  const storage = voiceKey(w, b.id)
  const begin = (call: boolean) => {
    if (w.demo) {
      w.notify(ui('请先连接 Hermes 网关再使用语音'))
      return
    }
    if (session.current || !w.chat.sid || w.chat.busy || w.chat.loading || sending) return
    stopReader()
    const instance = new VoiceSession(w, b, call, {
      update(next) {
        if (!next) session.current = null
        set(next)
      },
      settings: () => prefs(storage),
      dictate,
      level(n) {
        const el = meter.current
        if (!el) return
        const bars = el.children
        for (let i = 0; i < bars.length; i++) {
          const bar = bars[i] as HTMLElement
          bar.style.transform =
            i === bars.length - 1
              ? 'scaleY(' + Math.max(0.12, n) + ')'
              : (bars[i + 1] as HTMLElement).style.transform
        }
      },
    })
    session.current = instance
    void instance.start()
  }
  useEffect(
    () => () => {
      held.current = false
      session.current?.close()
    },
    [w, b.id, w.chat.sid],
  )
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && v && !v.call) {
        session.current?.close(false)
        return
      }
      if (
        localStorage.getItem('hermesbot.holdToTalk') === 'off' ||
        e.code !== 'KeyD' ||
        !e.ctrlKey ||
        e.altKey ||
        e.shiftKey ||
        e.metaKey ||
        e.isComposing
      )
        return
      if (
        document.querySelector('.login,[role=dialog],.modal') ||
        (e.target instanceof HTMLElement && e.target.closest('input,textarea'))
      )
        return
      e.preventDefault()
      if (e.repeat || session.current) return
      held.current = true
      begin(false)
    }
    const up = (e: KeyboardEvent) => {
      if (held.current && (e.code === 'KeyD' || e.key === 'Control')) {
        held.current = false
        if (!session.current?.state.call) session.current?.finish()
      }
    }
    const blur = () => {
      if (held.current) {
        held.current = false
        session.current?.close(false)
      }
    }
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', blur)
    }
  })
  const current = session.current
  const blocked = !!v && (!v.call || !v.start || (!v.engine && !['聆听中', '已静音'].includes(v.phase)))
  const panel = (
    <AnimatePresence>
      {v?.call && current && (
        <Call key="active" w={w} b={b} v={v} session={current} storage={storage} meter={meter} />
      )}
    </AnimatePresence>
  )
  const buttons =
    v && current ? (
      v.call ? (
        !ready &&
        !w.chat.busy &&
        (v.engine ? (
          <button
            className="mini callSubmit"
            data-tip={v.muted ? ui('恢复通话麦克风') : ui('关闭通话麦克风')}
            aria-label={v.muted ? ui('恢复通话麦克风') : ui('关闭通话麦克风')}
            disabled={!v.start}
            onClick={current.mute}
          >
            {v.muted ? <MicOff size={16} /> : <Mic size={16} />}
          </button>
        ) : (
          <button
            className="mini callSubmit"
            disabled={v.phase !== '聆听中'}
            aria-label={ui('结束这句话并发送')}
            data-tip={ui('结束这句话并发送')}
            onClick={current.finish}
          >
            <Mic size={16} />
          </button>
        ))
      ) : (
        <div className="dictating">
          {v.phase === '聆听中' ? (
            <button
              aria-label={ui('停止听写并转写到草稿')}
              data-tip={ui('停止听写并转写到草稿')}
              onClick={current.finish}
            >
              <Square size={11} fill="currentColor" />
              <Time start={v.start} />
              <Wave meter={meter} small />
            </button>
          ) : (
            <button
              data-tip={ui(v.phase) + ui('，点击取消')}
              aria-label={ui(v.phase) + ui('，点击取消')}
              onClick={() => current.close(false)}
            >
              <LoaderCircle className="voiceSpin" size={16} />
            </button>
          )}
          <button data-tip={ui('取消听写')} aria-label={ui('取消听写')} onClick={() => current.close(false)}>
            <X size={13} />
          </button>
        </div>
      )
    ) : (
      !w.chat.busy && (
        <>
          <button
            className={'mini dictate' + (b.members && !ready ? ' groupMic' : '')}
            disabled={sending || !!w.chat.loading}
            aria-label={ui('语音输入')}
            data-tip={ui('语音输入')}
            data-keys={enabled('holdToTalk') ? ui('按住 Ctrl D') : undefined}
            aria-keyshortcuts={enabled('holdToTalk') ? 'Control+D' : undefined}
            onClick={() => begin(false)}
          >
            <Mic size={15} />
          </button>
          {!ready && !b.members && (
            <button
              className="mini send"
              disabled={sending || !!w.chat.loading}
              data-tip={ui('语音聊天 · 右键选择通话引擎')}
              onContextMenu={(e) => {
                e.preventDefault()
                if (!w.demo) configure(true)
              }}
              aria-label={ui('语音聊天')}
              onClick={() => begin(true)}
            >
              <AudioLines size={18} />
            </button>
          )}
        </>
      )
    )
  return {
    panel: (
      <>
        {panel}
        {pref && <Engines w={w} b={b} close={() => configure(false)} />}
      </>
    ),
    configure: () => configure(true),
    buttons,
    inCall: !!v?.call,
    blocked,
    send: (submit: () => Promise<string | undefined>) =>
      current?.state.call ? current.typed(submit) : submit(),
  }
}
