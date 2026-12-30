import { ui } from './i18n/index.ts'
import { paint } from './characters/light'
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { motion } from 'motion/react'
import { Copy, Hash, Image as ImageIcon, Pencil, Reply, SmilePlus, Square, Volume2 } from 'lucide-react'
import { copyPicture, type ImageSource, type Stroke } from './imageClipboard'
import { Face } from './components'
import type { Workspace } from './gateway/model'
import type { Bot, Line, ReplyTarget, Dict } from './types'

export type Point = { x: number; y: number; bottom?: number }
export function Float({
  anchor,
  children,
  cls,
  close,
  above = false,
}: {
  anchor: Point
  children: ReactNode
  cls: string
  close: () => void
  above?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const panel = ref.current!
    const place = () => {
      const h = panel.offsetHeight,
        width = panel.offsetWidth
      const under = (anchor.bottom ?? anchor.y) + 5
      const preferAbove = above || under + h > innerHeight - 9
      const y = preferAbove && anchor.y - h > 61 ? anchor.y - h - 8 : under
      panel.style.top = Math.max(54, Math.min(y, innerHeight - h - 9)) + 'px'
      panel.style.left = Math.max(9, Math.min(anchor.x, innerWidth - width - 9)) + 'px'
    }
    place()
    const watcher = new ResizeObserver(place)
    watcher.observe(panel)
    return () => watcher.disconnect()
  }, [anchor, above])
  useEffect(() => {
    const outside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        e.preventDefault()
        close()
      }
    }
    document.addEventListener('pointerdown', outside, true)
    // Reflow while the detail pane animates can also fire scroll. Only dismiss on user input.
    document.addEventListener('wheel', outside, { capture: true, passive: true })
    document.addEventListener('touchmove', outside, { capture: true, passive: true })
    window.addEventListener('keydown', key, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      document.removeEventListener('pointerdown', outside, true)
      document.removeEventListener('wheel', outside, true)
      document.removeEventListener('touchmove', outside, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [close])
  return createPortal(
    <motion.div
      ref={ref}
      className={'floatBox ' + cls}
      onContextMenu={(e) => e.preventDefault()}
      initial={{ opacity: 0, scale: 0.95, y: 3 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.14 }}
    >
      {children}
    </motion.div>,
    document.body,
  )
}

export function MemberCard({
  w,
  bot,
  size = 23,
  inline = false,
}: {
  w: Workspace
  bot: Bot
  size?: number
  inline?: boolean
}) {
  const [at, place] = useState<Point>()
  const timer = useRef(0)
  const cancel = () => clearTimeout(timer.current)
  const leave = () => {
    cancel()
    timer.current = window.setTimeout(() => place(undefined), 200)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  const open = (el: HTMLElement, ms: number) => {
    cancel()
    const r = el.getBoundingClientRect()
    if (!at) timer.current = window.setTimeout(() => place({ x: r.left, y: r.top, bottom: r.bottom }), ms)
  }
  const visit = (details: boolean) => {
    cancel()
    place(undefined)
    w.inspect?.(bot, details)
  }
  return (
    <>
      <button
        className={inline ? 'mention' : 'speakerFace'}
        style={{ '--member': paint(bot.color) } as React.CSSProperties}
        aria-label={bot.name + ui('的资料')}
        onPointerEnter={(e) => open(e.currentTarget, 230)}
        onPointerLeave={leave}
        onClick={(e) => open(e.currentTarget, 0)}
      >
        <Face w={w} b={bot} size={size} />
        {inline && <span className="mentionName">{bot.name}</span>}
      </button>
      {at && (
        <Float anchor={at} cls="memberFloat" close={() => place(undefined)} above>
          <div onPointerEnter={cancel} onPointerLeave={leave}>
            <strong>
              <Face w={w} b={bot} size={36} />
              {bot.name}
            </strong>
            <div>
              <button onClick={() => visit(false)}>{ui('打开聊天')}</button>
              <button onClick={() => visit(true)}>{ui('编辑资料')}</button>
            </div>
          </div>
        </Float>
      )}
    </>
  )
}
export function quoteFor(line: Line): ReplyTarget {
  const text = line.text.replace(/\s+/g, ' ').trim() || line.files?.[0]?.name || ui('附件')
  return {
    author: line.side === 'user' ? 'user' : 'assistant',
    excerpt: text.length > 240 ? text.slice(0, 239) + '…' : text,
    message_id: line.id,
    row_id: line.row,
    thread: line.thread,
    actor: line.actor,
    name: line.name,
  }
}
const favourites = ['👍', '👎', '❤️', '😂', '🎉']
const extra = [
  '👏',
  '💡',
  '🔥',
  '🥳',
  '😮',
  '🤔',
  '😢',
  '😅',
  '🤝',
  '🚀',
  '✅',
  '👀',
  '💯',
  '🙏',
  '💪',
  '😍',
  '🫡',
  '✨',
]
export function usePictureMenu(w: Workspace) {
  const [menu, show] = useState<{ anchor: Point; blob: Blob; strokes?: Stroke[] }>()
  const close = useCallback(() => show(undefined), [])
  const open = (event: React.MouseEvent, blob: Blob, strokes?: Stroke[]) => {
    event.preventDefault()
    event.stopPropagation()
    show({ anchor: { x: event.clientX, y: event.clientY }, blob, strokes })
  }
  const copy = (strokes?: Stroke[]) => {
    if (!menu) return
    close()
    void copyPicture(w, async () => menu.blob, strokes).catch(w.handle)
  }
  const popup = menu && (
    <Float anchor={menu.anchor} cls="copyOptions msgCommands imageCommands" close={close}>
      <button onClick={() => copy()}>
        <ImageIcon />
        {ui('复制图片')}
      </button>
      {!!menu.strokes?.length && (
        <button onClick={() => copy(menu.strokes)}>
          <Pencil />
          {ui('复制带标注的图片')}
        </button>
      )}
    </Float>
  )
  return { open, popup }
}

export type MenuTarget = { mode: 'context' | 'more' | 'emoji'; anchor: Point; image?: {source: ImageSource; name: string} }
export function MessageMenu({
  w,
  b,
  line,
  menu,
  close,
  reply,
  speak,
  reading,
}: {
  w: Workspace
  b: Bot
  line: Line
  menu: MenuTarget
  close: () => void
  reply: () => void
  speak: () => void
  reading: boolean
}) {
  const [expanded, expand] = useState(false)
  const image = menu.image
  const act = (fn: () => unknown) => {
    close()
    Promise.resolve().then(fn).catch(w.handle)
  }
  const copy = (s: string) => window.hermes.copyText(s).then(() => w.notify(ui('已复制')))
  const code = line.requestId || (!w.demo && b.members ? line.id : undefined)
  const label = line.requestId ? ui('复制请求 ID') : b.members ? ui('复制事件 ID') : ui('复制消息 ID')
  const fallback = line.row != null ? String(line.row) : undefined
  const emoji = (symbol: string) => (
    <button
      key={symbol}
      aria-label={ui('回应 ') + symbol}
      aria-pressed={!!line.reactions?.some((v) => v.author === 'user' && v.emoji === symbol)}
      onClick={() => act(() => w.roster.react(b, line, symbol))}
    >
      {symbol}
    </button>
  )
  return (
    <Float anchor={menu.anchor} above={menu.mode === 'emoji'} cls="messageMenu" close={close}>
      {!b.members && menu.mode !== 'more' && !line.live && (
        <div className="emojiBar">
          {favourites.map(emoji)}
          <button data-tip={ui('更多表情')} aria-label={ui('更多表情')} onClick={() => expand(!expanded)}>
            <SmilePlus size={17} />
          </button>
          {expanded && extra.map(emoji)}
        </div>
      )}
      {menu.mode !== 'emoji' && (
        <div className="msgCommands">
          {menu.mode === 'context' && (
            <button onClick={() => act(reply)}>
              <Reply />
              {ui('回复')}
            </button>
          )}
          {image && (
            <button onClick={() => act(() => copyPicture(w, image.source))}>
              <ImageIcon />
              {ui('复制图片')}
            </button>
          )}
          <button
            onClick={() => act(() => copy(line.text || image?.name || line.files?.map((f) => f.name).join('\n') || ''))}
          >
            <Copy />
            {image && !line.text ? ui('复制文件名') : ui('复制')}
          </button>
          <button
            disabled={!code && !fallback}
            data-tip={!code && !fallback ? ui('没有可用的远程标识') : code || fallback}
            onClick={() => act(() => copy(code || fallback!))}
          >
            <Hash />
            {code ? label : fallback ? ui('复制消息 ID') : ui('复制请求 ID')}
          </button>
          <button disabled={!line.text} onClick={() => act(speak)}>
            {reading ? <Square /> : <Volume2 />}
            {reading ? ui('停止朗读') : ui('朗读')}
          </button>
        </div>
      )}
    </Float>
  )
}
export const voiceKey = (w: Workspace, id: string) =>
  'hermesbot.readVoice.' + JSON.stringify([w.url, w.username, id])
export function useReader(w: Workspace, b: Bot) {
  const [reading, set] = useState(''),
    audio = useRef<HTMLAudioElement | null>(null),
    counter = useRef(0)
  const stop = useCallback(() => {
    counter.current++
    audio.current?.pause()
    audio.current = null
    if (window.speechSynthesis?.speaking) window.speechSynthesis.cancel()
    set('')
  }, [])
  useEffect(() => stop, [b.id, stop])
  const speak = useCallback(
    async (line: Line, preview?: string) => {
      stop()
      if (line.id === reading) return
      set(line.id)
      const n = counter.current
      const finish = () => {
        if (n === counter.current) stop()
      }
      const fail = () => {
        if (n === counter.current) {
          stop()
          w.notify(ui('朗读失败，请检查当前语音设置'))
        }
      }
      const profile = b.members ? (b.members.includes(line.actor || '') ? line.actor! : 'default') : b.id
      const voice = preview ?? localStorage.getItem(voiceKey(w, profile))
      const speed = Number(localStorage.getItem(voiceKey(w, profile) + '.speed')) || 1
      try {
        if (w.demo || voice) {
          const voices = window.speechSynthesis?.getVoices().filter((v) => v.localService) ?? []
          const selected =
            voices.find((v) => v.voiceURI === voice) ||
            voices.find((v) => v.lang.startsWith('zh')) ||
            voices[0]
          if (!selected) throw Error(ui('未找到本机语音'))
          const speech = new SpeechSynthesisUtterance(line.text)
          speech.rate = speed
          speech.voice = selected
          speech.onend = finish
          speech.onerror = fail
          speechSynthesis.speak(speech)
          return
        }
        const r = await window.hermes.audio('speak', profile, { text: line.text })
        if (n !== counter.current) return
        if (!/^data:audio\//.test(r.data_url)) throw Error(ui('无可用音频'))
        const player = (audio.current = new Audio(r.data_url))
        player.playbackRate = speed
        player.onended = finish
        player.onerror = fail
        await player.play()
      } catch (e) {
        if (n === counter.current) {
          stop()
          w.handle(e)
        }
      }
    },
    [w, b, reading, stop],
  )
  return { reading, speak, stop }
}
