import { useVirtualizer } from '@tanstack/react-virtual'
import { useLanguage } from './LanguagePicker'
import { ui, locale } from './i18n/index.ts'
import { VisualCard, PendingCard } from './VisualCard'
import { lazy, Suspense } from 'react'
import { CompanionPrompt } from './CompanionSetup'
import { VaultPrompt } from './VaultPrompt'
import { mailBot, mailCaption } from './gateway/agentMail'
import { shortcut, enabled, savePref } from './desktopPrefs'
import { referencePreview } from './gateway/references'
import { SessionPicker } from './SessionPicker'
import { replyPieces, type DisplayLine } from './gateway/replies'
import { ChatSync, SyncBadge } from './ChatSync'
import { AttachmentCard, ViewerContext } from './AttachmentCard'
import { ChatDrop } from './ChatDrop'
import { DraftTray, draftKey } from './DraftTray'
import { kind, questions } from './gateway/content'
import { isWriting } from './gateway/activity'
import { DocIcon, FileName } from './FileIdentity'
import { previewOrigin, type OpenFile, type PreviewFile } from './attachments'
import { RichMessage } from './RichMessage'
import { Activity, Question, Answer } from './TaskStatus'
import FileViewer from './FileViewer'
import { ChevronUp, ChevronDown, ChevronRight, Pin, Clock3 } from 'lucide-react'
import { paint } from './characters/light'
import { quoteFor, useReader, MemberCard, MessageMenu, type MenuTarget } from './MessageActions'
import { useCallback, Fragment, useRef, useState, useLayoutEffect, useEffect, useMemo, memo } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import {
  ChartColumn,
  CircleAlert,
  SmilePlus,
  Ellipsis,
  MessageCircleMore,
  ArrowUp,
  ArrowDown,
  Plus,
  Mic,
  AudioLines,
  Share,
  Square,
  Copy,
  Paperclip,
  X,
  Users,
  Check,
  RefreshCw,
  Reply,
  FileText,
} from 'lucide-react'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import { WebLinkText } from './WebLink'
import { useVoice } from './Voice'
import { Mentions, mentionNode } from './Mentions'
import { handle } from './gateway/mentions'
import { Face, type Show } from './components'
import type { Bot, Line, Prompt, Dict, ReplyTarget } from './types'
import type { Workspace } from './gateway/model'
const ChatSettings = lazy(() => import('./ChatSettings'))
function Approval({ w, b, p }: { w: Workspace; b: Bot; p: Prompt }) {
  const [busy, setBusy] = useState(false)
  const a = p.body.approval || p.body
  const [selected, setSelected] = useState<number[]>([])
  const jobs: Dict[] = Array.isArray(a.jobs) ? a.jobs : []
  const include = jobs.filter((job) => selected.includes(job.index)).map((job) => job.index)
  const locked = busy || !!w.chats[b.id]?.loading
  const reviewable =
    a.command &&
    (!/^<[^>]+> \(/.test(a.command) || a.description) &&
    (!a.request_id || !p.body.request_id || a.request_id === p.body.request_id) &&
    (!a.prompt_id || !p.body.request_id || a.prompt_id === p.body.request_id)
  const act = (choice: string) => {
    setBusy(true)
    w.respond(b, choice, undefined, choice === 'once' && jobs.length ? include : undefined)
      .catch(w.handle)
      .finally(() => setBusy(false))
  }
  if (p.kind === 'clarify') return <Question w={w} b={b} body={p.body} />
  return (
    <div className="approval promptGlow">
      <b>{ui('需要你的确认')}</b>
      <p>
        <WebLinkText w={w} text={a.description || ui('远程操作请求')} />
      </p>
      {a.command && <pre>{a.command}</pre>}
      {jobs.length > 0 && p.kind === 'approval' && (
        <fieldset className="scheduleJobs">
          <legend>{ui('选择要保存的提醒（已选 {0} / {1}）', include.length, jobs.length)}</legend>
          {jobs.map((job) => (
            <label key={job.index}>
              <input
                type="checkbox"
                disabled={locked}
                checked={selected.includes(job.index)}
                onChange={(e) =>
                  setSelected(
                    e.target.checked ? [...selected, job.index] : selected.filter((i) => i !== job.index),
                  )
                }
              />
              <span>
                <b>{job.name}</b>
                {job.summary}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {(a.choices || ['deny']).includes('deny') && (
        <button className="pill" disabled={locked} onClick={() => act('deny')}>
          {ui('拒绝')}
        </button>
      )}
      {reviewable && a.choices?.includes('once') && (
        <button
          className="pill"
          disabled={locked || (jobs.length > 0 && !include.length)}
          onClick={() => act('once')}
        >
          {ui('允许一次')}
        </button>
      )}
    </div>
  )
}
function separator(value?: number, previous?: number, first = false) {
  if (!value) return first ? ui('今天') : ''
  const asDate = (t: number) => new Date(t < 1e12 ? t * 1000 : t)
  const d = asDate(value)
  if (!Number.isFinite(+d)) return ''
  if (
    previous &&
    d.toDateString() === asDate(previous).toDateString() &&
    +d - +asDate(previous) < 30 * 60 * 1000
  )
    return ''
  const now = new Date(),
    yesterday = new Date()
  yesterday.setDate(now.getDate() - 1)
  const date =
    d.toDateString() === now.toDateString()
      ? ui('今天')
      : d.toDateString() === yesterday.toDateString()
        ? ui('昨天')
        : d.toLocaleDateString(locale)
  return date + ' ' + d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hour12: false })
}
function withMentions(value: React.ReactNode, b: Bot, w: Workspace) {
  if (typeof value === 'string' && !value.includes('@')) return value
  if (Array.isArray(value)) return value.map((v, i) => <Fragment key={i}>{withMentions(v, b, w)}</Fragment>)
  if (typeof value !== 'string') return value
  const members = new Map<string, Bot>()
  for (const id of b.members ?? w.bots.filter((x) => !x.members).map((x) => x.id)) {
    const bot = w.bots.find((x) => x.id === id)
    if (bot) {
      if (b.members) members.set(bot.name, bot)
      members.set(handle(b, bot, w.bots), bot)
    }
  }
  const tokens = [...members.keys()]
    .sort((a, b) => b.length - a.length)
    .map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  if (!tokens.length) return value
  return value
    .split(new RegExp('(?<![\\w@./-])(@(?:' + tokens.join('|') + '))(?![\\w:-])', 'g'))
    .map((t, i) => {
      const m = t.startsWith('@') ? members.get(t.slice(1)) : undefined
      return m ? <MemberCard key={i} w={w} bot={m} inline size={17} /> : t
    })
}
function AgentNotice({ w, line }: { w: Workspace; line: Line }) {
  const note = line.mail!
  const bot = mailBot(w.bots, note)
  const name = bot?.name || note.label || note.peer
  const [open, setOpen] = useState(false)
  const caption = ui(mailCaption(note))
  const toggle = line.text && (
    <button
      type="button"
      aria-expanded={open}
      aria-label={caption + ' ' + name + '，' + (open ? ui('收起原文') : ui('查看原文'))}
      data-tip={open ? ui('收起原文') : ui('查看原文')}
      onClick={() => setOpen(!open)}
    >
      {caption}
    </button>
  )
  return (
    <div className="agentNotice" data-line={line.id} data-mail={note.kind}>
      <div className="mailHeading">
        {toggle || <span>{caption}</span>}
        {bot ? (
          <button
            type="button"
            className="mailPeer"
            data-tip={ui('打开 {0} 的聊天', name)}
            onClick={() => w.inspect?.(bot, false)}
          >
            <Face w={w} b={bot} size={17} />
            <span>{name}</span>
          </button>
        ) : (
          <span className="mailPeer">
            <span>{name}</span>
          </span>
        )}
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            className="mailDetails"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{
              duration:
                document.documentElement.dataset.motion === 'reduce' ||
                matchMedia('(prefers-reduced-motion: reduce)').matches
                  ? 0
                  : 0.18,
              ease: 'easeOut',
            }}
          >
            <div>
              <WebLinkText text={line.text} w={w} />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
const ReplyBubbles = memo(function ReplyBubbles({
  natural,
  visual,
  ...props
}: React.ComponentProps<typeof Bubble> & { natural: boolean; visual: boolean }) {
  const { line } = props
  const language = useLanguage()
  const parts = useMemo(() => replyPieces(line, natural, visual), [line, natural, visual, language])
  // Show history at once. Pace new packets as they arrive, including a burst in a single frame.
  const recent = !!line.arrivedAt && (line.live || Date.now() - line.arrivedAt < 3000)
  const pace =
    natural &&
    recent &&
    !line.streamPaused &&
    !document.hidden &&
    !matchMedia('(prefers-reduced-motion: reduce)').matches
  const [count, reveal] = useState(pace ? 1 : Math.max(1, parts.length))
  const pending = pace && count < parts.length
  const delay = parts.length - count > 4 ? 85 : parts[count - 1]?.files?.length ? 170 : 270
  useEffect(() => {
    if (!pending) return
    const timer = window.setTimeout(() => reveal((n) => n + 1), delay)
    return () => clearTimeout(timer)
  }, [count, pending, delay])
  return (
    <>
      {parts.slice(0, pace ? count : parts.length).map((piece, i) => (
        <Packet key={i} {...props} line={piece} natural={natural} />
      ))}
    </>
  )
})
// Wait for a complete thought or a short pause before opening a new bubble.
// The time limit also gives a long unpunctuated answer a responsive first paint.
const Packet = memo(
  function Packet({ natural, ...props }: React.ComponentProps<typeof Bubble> & { natural: boolean }) {
    const { line } = props
    const [ready, show] = useState(false)
    const wait =
      natural &&
      line.live &&
      !line.streamPaused &&
      !ready &&
      !/[。！？!?…]$/.test(line.text) &&
      line.text.length < 140
    useEffect(() => {
      if (!wait) {
        if (line.live && !ready) show(true)
        return
      }
      const timer = window.setTimeout(() => show(true), 1200)
      return () => clearTimeout(timer)
    }, [wait, line.live, ready])
    useEffect(() => {
      if (!wait) return
      const timer = window.setTimeout(() => show(true), 240)
      return () => clearTimeout(timer)
    }, [wait, line.text])
    return wait ? null : <Bubble {...props} />
  },
  (a, b) => {
    // A delta changes only the tail. Do not re-render every sealed Markdown block/attachment.
    if (
      a.natural !== b.natural ||
      a.b !== b.b ||
      a.w !== b.w ||
      a.reading !== b.reading ||
      a.reply !== b.reply ||
      a.speak !== b.speak
    )
      return false
    const x = a.line,
      y = b.line
    if (x === y) return true
    if (!a.natural || x.side !== 'bot' || y.side !== 'bot' || x.name || y.name || x.reply || y.reply)
      return false
    return (
      x.id === y.id &&
      x.row === y.row &&
      x.requestId === y.requestId &&
      x.text === y.text &&
      x.card?.kind === y.card?.kind &&
      x.pending === y.pending &&
      x.literal === y.literal &&
      x.live === y.live &&
      x.streamPaused === y.streamPaused &&
      x.reactions === y.reactions &&
      x.files?.length === y.files?.length &&
      (!x.files || x.files.every((f, i) => f === y.files?.[i]))
    )
  },
)
const Bubble = memo(function Bubble({
  line,
  w,
  b,
  reply,
  speak,
  reading,
}: {
  line: DisplayLine
  w: Workspace
  b: Bot
  reply: (s: ReplyTarget) => void
  speak: (l: Line) => void
  reading: boolean
}) {
  useLanguage()
  const speaker =
    b.members && line.side === 'bot'
      ? w.bots.find((x) => x.id === line.actor || x.name === line.name)
      : undefined
  const mention = useCallback((value: React.ReactNode) => withMentions(value, b, w), [b, w])
  const [menu, open] = useState<MenuTarget>()
  const popup = (mode: MenuTarget['mode'], el: HTMLElement) => {
    const rect = el.getBoundingClientRect()
    open({
      mode,
      anchor: { x: mode === 'emoji' ? rect.left - 85 : rect.left, y: rect.top, bottom: rect.bottom },
    })
  }
  const respond = () => reply(quoteFor(line))
  return (
    <motion.div
      data-line={line.id}
      className={
        'line ' +
        line.side +
        (line.live && !line.streamPaused ? ' streaming' : '') +
        (line.name ? ' attributed' : '') +
        (line.continuation ? ' cardContinuation' : '') +
        (line.card || line.pending ? ' visualLine' : '') +
        (menu ? ' tooling' : '')
      }
      initial={
        line.arrivedAt && Date.now() - line.arrivedAt < 1000 ? { opacity: 0, y: 7, scale: 0.985 } : false
      }
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.18 }}
    >
      {line.continuation ? (
        <span className="vcGutter" aria-hidden="true" />
      ) : speaker ? (
        <MemberCard w={w} bot={speaker} />
      ) : line.name ? (
        <span className="formerBot">{line.name[0]}</span>
      ) : null}
      <div
        className={
          'bubble' +
          (line.card || line.pending ? ' visualBubble' : '') +
          (line.files?.length ? ' withFiles' : '') +
          (line.side === 'bot' &&
          line.files?.length === 2 &&
          line.files.every((f) => ['image', 'video'].includes(kind(f)))
            ? ' pairedMedia'
            : '')
        }
        onContextMenu={(e) => {
          if (window.getSelection()?.toString()) return
          e.preventDefault()
          open({ mode: 'context', anchor: { x: e.clientX, y: e.clientY } })
        }}
      >
        {line.name && !line.continuation && (
          <button
            className="sender"
            style={{ '--member': speaker ? paint(speaker.color) : 'var(--quiet)' } as React.CSSProperties}
            disabled={!speaker}
            onClick={() => speaker && w.inspect?.(speaker, false)}
          >
            {speaker?.name || line.name}
          </button>
        )}
        {line.reply && (
          <button
            className="quotedText"
            onClick={() => {
              const item = w.chat.lines.find(
                (l) =>
                  l.id === line.reply?.message_id ||
                  (line.reply?.row_id != null && l.row === line.reply.row_id),
              )
              if (item) {
                w.focusLine = { bot: b.id, line: item.id }
                w.emit()
              } else if (w.chat.older && line.reply) {
                w.focusLine = { bot: b.id, line: String(line.reply.row_id ?? line.reply.message_id) }
                w.emit()
              } else w.notify(ui('原消息未加载'))
            }}
          >
            <Reply size={14} />
            {referencePreview(line.reply.excerpt)}
          </button>
        )}
        {line.card ? (
          <VisualCard
            key={line.card.kind + line.card.title}
            card={line.card}
            color={speaker?.color || b.color}
          />
        ) : line.pending ? (
          <PendingCard />
        ) : line.literal ? (
          <div className="visualPlain">{line.text}</div>
        ) : (
          !!line.text && (
            <RichMessage line={line} w={w} mention={mention} quote={quoteFor(line)} reply={reply} />
          )
        )}
        {line.files?.map((file, i) => (
          <AttachmentCard
            key={i}
            line={line}
            file={file}
            w={w}
            b={b}
            imageMenu={(e, source) => {
              e.preventDefault()
              e.stopPropagation()
              open({ mode: 'context', anchor: { x: e.clientX, y: e.clientY }, image: { source, name: file.name } })
            }}
          />
        ))}
      </div>
      {(line.delivery === 'uncertain' || line.delivery === 'failed') && (
        <button
          className="sendIssue"
          aria-label={ui('复制未确认的消息')}
          data-tip={
            (line.delivery === 'failed' ? ui('消息未发送') : ui('送达状态未确认，请先核对聊天记录')) +
            ui('，点击复制原文')
          }
          onClick={() =>
            void window.hermes
              .copyText(line.text)
              .then(() => w.notify(ui('已复制')))
              .catch(w.handle)
          }
        >
          <CircleAlert size={15} />
        </button>
      )}
      {!b.members && !!line.reactions?.length && (
        <div className="reactions">
          {line.reactions.map((r, i) => (
            <button
              key={i}
              disabled={r.author !== 'user'}
              onClick={() => w.roster.react(b, line, r.emoji).catch(w.handle)}
            >
              {r.emoji}
            </button>
          ))}
        </div>
      )}
      {!line.pending && (
        <div className="bubbleTools">
          {!b.members && !line.live && (
            <button
              aria-label={ui('添加回应')}
              data-tip={ui('表情回应')}
              onClick={(e) => popup('emoji', e.currentTarget)}
            >
              <SmilePlus />
            </button>
          )}
          <button
            aria-label={ui('回复')}
            data-tip={speaker ? ui('回复 ') + speaker.name : ui('回复')}
            onClick={respond}
          >
            <Reply />
          </button>
          <button
            aria-label={ui('更多消息操作')}
            data-tip={ui('更多消息操作')}
            onClick={(e) => popup('more', e.currentTarget)}
          >
            <Ellipsis />
          </button>
        </div>
      )}
      {menu && (
        <MessageMenu
          w={w}
          b={b}
          menu={menu}
          line={line}
          close={() => open(undefined)}
          reply={respond}
          reading={reading}
          speak={() => speak(line)}
        />
      )}
    </motion.div>
  )
})
function Composer({
  stopReader,
  inspect,
  removePreview,
  fileContext,
  onSent,
  w,
  b,
  quote,
  onClear,
  show,
}: {
  w: Workspace
  b: Bot
  quote?: ReplyTarget
  stopReader: () => void
  inspect: (file: File, source: HTMLElement) => void
  removePreview: (file: File) => void
  fileContext?: Dict
  onSent: () => void
  onClear: () => void
  show: Show
}) {
  const [files, setFiles] = useState<File[]>(w.files[b.id] || []),
    [menu, setMenu] = useState(false),
    [text, setText] = useState(w.drafts[b.id] || ''),
    [sending, setSending] = useState(false)
  const input = useRef<HTMLInputElement>(null),
    sendRef = useRef(() => {}),
    panel = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const node = field.current!
    const content = node.querySelector<HTMLElement>('.editorContent')!
    const size = () => {
      const height = content.getBoundingClientRect().height
      if (height > 0) node.style.height = height + 'px'
    }
    size()
    const observer = new ResizeObserver(size)
    observer.observe(content)
    return () => observer.disconnect()
  }, [])
  const atKeys = useRef<(e: KeyboardEvent) => boolean>(() => false)
  const saved = w.draftDocs[b.id]
  const spell = localStorage.getItem('hermesbot.spell') !== 'off'
  const editor = useEditor({
    extensions: [
      mentionNode(w),
      StarterKit.configure({
        link: false,
        heading: false,
        codeBlock: false,
        bulletList: false,
        orderedList: false,
        blockquote: false,
        bold: false,
        italic: false,
        strike: false,
        code: false,
        horizontalRule: false,
      }),
    ],
    content:
      saved?.text === text
        ? saved.doc
        : {
            type: 'doc',
            content: text
              .split('\n')
              .map((t) => ({ type: 'paragraph', content: t ? [{ type: 'text', text: t }] : [] })),
          },
    editorProps: {
      attributes: { 'aria-label': ui('输入消息') },
      handleKeyDown: (v, e) => {
        if (!v.composing && !e.isComposing && e.keyCode !== 229 && atKeys.current(e)) {
          e.preventDefault()
          return true
        }
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !v.composing && e.keyCode !== 229) {
          if (localStorage.getItem('hermesbot.ctrl') === 'on' && !e.ctrlKey) return false
          e.preventDefault()
          sendRef.current()
          return true
        }
        return false
      },
    },
    onUpdate: ({ editor }) => {
      const value = editor.getText({ blockSeparator: '\n' })
      setText(value)
      w.drafts[b.id] = value
      if (value.includes('@')) w.draftDocs[b.id] = { text: value, doc: editor.getJSON() }
      else delete w.draftDocs[b.id]
    },
  })
  useEffect(() => {
    if (editor && !editor.isDestroyed) {
      editor.view.dom.spellcheck = spell
      editor.view.dom.setAttribute('aria-label', ui('输入消息'))
    }
  }, [spell, editor, locale])
  useEffect(() => {
    if (quote) editor?.commands.focus('end')
  }, [quote, editor])
  useEffect(() => {
    if (!menu) return
    const hide = (e: PointerEvent) => {
      if (!(e.target instanceof Element && e.target.closest('.addmenu,.mini[aria-expanded]'))) setMenu(false)
    }
    const closeMenu = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return
      e.preventDefault()
      e.stopPropagation()
      setMenu(false)
      panel.current?.querySelector<HTMLButtonElement>('.mini[aria-expanded]')?.focus()
    }
    window.addEventListener('pointerdown', hide)
    window.addEventListener('keydown', closeMenu, true)
    return () => {
      window.removeEventListener('pointerdown', hide)
      window.removeEventListener('keydown', closeMenu, true)
    }
  }, [menu])
  const add = (items: File[]) => {
    if (sending || !items.length || !canUpload) return
    const next = [...(w.files[b.id] ?? []), ...items]
    if (next.length > 8 || next.some((f) => f.size > 20 * 1024 * 1024)) {
      w.notify(ui('最多 8 个附件，每个不超过 20 MiB'))
      return
    }
    w.files[b.id] = next
    setFiles(next)
    setMenu(false)
    editor?.commands.focus('end')
  }
  const ready = !!(text.trim() || files.length),
    c = w.chat
  const voice = useVoice(
    w,
    b,
    ready,
    sending,
    (value) => {
      if (editor && !editor.isDestroyed)
        editor.chain().focus().insertContent({ type: 'text', text: value }).run()
    },
    stopReader,
  )
  const continuous = !voice.inCall && (!b.members || w.demo || w.can('groups.send'))
  const clarify = continuous && !b.members && !w.vaultFor(b.id) && c.prompt?.kind === 'clarify'
    ? questions(c.prompt.body)
    : undefined
  const cardOnly = clarify && (clarify.length !== 1 || clarify[0].multi_select)
  const answering = !!clarify && w.isResponding(b.id)
  const canSend = ready && (!c.busy || continuous)
  const stopping = !!b.members && !w.demo && !w.can('groups.stop')
  const send = async () => {
    if (w.switching.has(b.id) || voice.blocked || !canSend || sending || !c.sid || c.loading) return
    setSending(true)
    editor?.setEditable(false, false)
    try {
      // A clarification blocks this turn. A queued follow-up cannot release its waiter.
      if (clarify) {
        if (w.chats[b.id]?.prompt !== c.prompt || w.vaultFor(b.id))
          throw Error(ui('会话状态已变化，请核对后发送'))
        if (cardOnly) throw Error(ui('请在上方卡片完成选择，草稿已保留'))
        if (files.length || quote) throw Error(ui('回答只支持纯文本，请先移除附件或引用'))
        const answer = text.trim()
        if (!answer || !(await w.respond(b, answer, { [clarify[0].qid]: answer }))) return
      } else {
        await voice.send(() => w.send(b, text, files, quote, undefined, continuous))
      }
      onSent()
      if (w.drafts[b.id] !== undefined && w.drafts[b.id] !== text) return
      w.drafts[b.id] = ''
      w.files[b.id] = []
      setFiles([])
      setText('')
      onClear()
      if (!editor?.isDestroyed) editor?.commands.clearContent()
    } catch (e) {
      w.handle(e)
    } finally {
      setSending(false)
      if (editor && !editor.isDestroyed) {
        editor.setEditable(true, false)
        editor.commands.focus()
      }
    }
  }
  sendRef.current = () => void send()
  const canUpload = !b.members || w.can('groups.attachment.upload')

  return (
    <div
      className={'composeWrap' + (quote ? ' replying' : '') + (files.length ? ' hasDrafts' : '')}
      ref={panel}
      onPaste={(e) => {
        if (canUpload && e.clipboardData.files.length) {
          e.preventDefault()
          add(Array.from(e.clipboardData.files))
        }
      }}
    >
      <ChatDrop
        panel={panel}
        blocked={
          !canUpload
            ? ui('当前群聊不支持上传附件')
            : sending
              ? ui('请等待当前消息发送完成')
              : files.length >= 8
                ? ui('最多添加 8 个附件')
                : ''
        }
        add={add}
        notify={(message) => w.notify(message)}
      />
      {voice.panel}
      <Mentions w={w} b={b} editor={editor} keys={atKeys} />
      {quote && (
        <div className="quote">
          {fileContext ? <DocIcon file={fileContext} /> : <MessageCircleMore size={14} />}
          <span data-tip={referencePreview(quote.excerpt)}>
            {fileContext ? (
              <FileName name={fileContext.title || fileContext.name} />
            ) : (
              '“' + referencePreview(quote.excerpt) + '”'
            )}
          </span>
          <button
            aria-label={ui('取消回复')}
            onClick={() => {
              onClear()
              editor?.commands.focus('end')
            }}
          >
            <X size={16} />
          </button>
        </div>
      )}
      {!!files.length && (
        <DraftTray
          w={w}
          files={files}
          sending={sending}
          inspect={inspect}
          remove={(file) => {
            const next = files.filter((f) => f !== file)
            w.files[b.id] = next
            setFiles(next)
            removePreview(file)
          }}
        />
      )}
      <div className="composer">
        <input
          hidden
          ref={input}
          type="file"
          multiple
          onChange={(e) => {
            add(Array.from(e.target.files || []))
            e.target.value = ''
          }}
        />
        <button
          className={'mini' + (w.visual ? ' visualOn' : '')}
          aria-label={ui('更多操作')}
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
        >
          <Plus size={20} />
        </button>
        {menu && (
          <div className="context addmenu">
            <button
              className="visualToggle"
              role="switch"
              aria-checked={w.visual}
              onClick={() => {
                savePref('visual', w.visual ? 'off' : 'on')
                setMenu(false)
              }}
            >
              <ChartColumn />
              {ui('可视化消息模式')}
              <i className={'switch' + (w.visual ? ' on' : '')} />
            </button>
            {!b.members && !w.demo && (
              <button
                onClick={() => {
                  setMenu(false)
                  voice.configure()
                }}
              >
                <AudioLines />
                {ui('通话引擎')}
              </button>
            )}
            <button
              disabled={!canUpload}
              onClick={() => {
                input.current?.click()
                setMenu(false)
              }}
            >
              <Paperclip />
              {ui('添加附件')}
            </button>
            <button
              onClick={() => {
                show('group')
                setMenu(false)
              }}
            >
              <Users />
              {ui('新建群聊')}
            </button>
          </div>
        )}
        <div className="write" ref={field} onClick={() => editor?.commands.focus()}>
          {!text && (
            <span className="placeholder">
              {clarify
                ? cardOnly ? ui('请在上方卡片完成选择') : ui('回答上方问题…')
                : files.length
                ? ui('输入消息，或直接发送')
                : fileContext
                  ? ui('关于“') + (fileContext.title || fileContext.name) + ui('”的消息')
                  : quote
                    ? ui('回复…')
                    : c.busy && continuous
                      ? ui('继续发消息…')
                      : ui('给 {0} 发消息', b.name)}
            </span>
          )}
          <EditorContent className="editorContent" editor={editor} />
        </div>
        {!b.members && !w.demo && c.sid && (
          <SessionPicker key={b.id + ':' + c.sid} w={w} b={b} chat={c} disabled={sending || voice.blocked} />
        )}
        {voice.buttons}
        {c.busy && (
          <button
            className={'mini ' + (canSend ? 'stopCurrent' : 'send')}
            aria-label={ui('停止')}
            data-tip={ui('停止当前任务')}
            disabled={c.loading || stopping}
            onClick={() => void w.stop(b).catch(w.handle)}
          >
            <Square size={12} fill="currentColor" />
          </button>
        )}
        {canSend && (
          <button
            className="mini send"
            aria-label={ui('发送')}
            data-tip={clarify ? ui('提交回答') : c.busy ? ui('继续发送') : ui('发送')}
            data-keys={enabled('ctrl', false) ? 'Ctrl Enter' : 'Enter'}
            disabled={sending || answering || voice.blocked || w.switching.has(b.id) || c.loading}
            onClick={() => void send()}
          >
            <ArrowUp size={19} />
          </button>
        )}
      </div>
    </div>
  )
}
export function ChatPane({
  w,
  b,
  show,
  detail,
  toggle,
}: {
  w: Workspace
  b: Bot
  show: Show
  detail: boolean
  toggle: () => void
}) {
  const c = w.chat,
    scroller = useRef<HTMLDivElement>(null),
    follow = useRef(true)
  const reader = useReader(w, b)
  // The visible slice alone owns Markdown, players and attachment observers.
  // Keep keys stable across deltas. A prepend is anchored to the same first
  // visible message by the virtualizer, including late height corrections.
  const windowed = !!c.paged || c.lines.length > 80
  const topInset = c.older ? 125 : 83
  const bottomInset = 65
  const rows = useRef(c.lines)
  rows.current = c.lines
  const keyFor = useCallback((i: number) => rows.current[i]?.id ?? i, [])
  const timeline = useVirtualizer<HTMLDivElement, HTMLDivElement>({
    enabled: windowed,
    count: windowed ? c.lines.length : 0,
    getScrollElement: () => scroller.current,
    getItemKey: keyFor,
    estimateSize: () => 74,
    overscan: 10,
    gap: 4,
    anchorTo: 'end',
    initialRect: { width: 720, height: 820 },
    initialOffset: () => Math.max(0, rows.current.length * 78 - 820),
    paddingStart: topInset,
    paddingEnd: bottomInset,
    scrollEndThreshold: 0,
  })
  const visible = timeline.getVirtualItems()
  const totalSize = timeline.getTotalSize()
  const first = visible[0],
    last = visible.at(-1)
  const start = windowed ? (first?.index ?? Math.max(0, c.lines.length - 25)) : 0
  const stop = windowed && last ? last.index + 1 : c.lines.length
  const loadingOlder = w.loadingOlder(b.id)
  const earlier = () => {
    if (!loadingOlder && !c.loading && c.older) void w.older(b.id)
  }
  const previousTop = useRef(0)
  // The first date label and adjacent sender spacing may change on prepend.
  // Anchor the actual bubble as well as the virtual row, without fighting user input.
  const pendingAnchor = useRef<{ node: HTMLElement; y: number } | undefined>(undefined)
  useLayoutEffect(() => {
    const el = scroller.current!
    const cancel = () => {
      pendingAnchor.current = undefined
    }
    w.beforePrepend = (id) => {
      if (b.id !== id || follow.current) return
      const top = el.getBoundingClientRect().top + 80
      const node = Array.from(el.querySelectorAll<HTMLElement>('.historyRow [data-line]')).find(
        (child) => child.getBoundingClientRect().bottom > top,
      )
      if (node) pendingAnchor.current = { node, y: node.getBoundingClientRect().top }
    }
    el.addEventListener('wheel', cancel, { passive: true })
    el.addEventListener('pointerdown', cancel)
    return () => {
      w.beforePrepend = undefined
      el.removeEventListener('wheel', cancel)
      el.removeEventListener('pointerdown', cancel)
    }
  }, [w, b.id])
  useLayoutEffect(() => {
    const anchor = pendingAnchor.current
    if (!anchor) return
    const el = scroller.current!
    let frame = 0,
      count = 0
    const restore = () => {
      if (anchor !== pendingAnchor.current || !anchor.node.isConnected || follow.current) {
        pendingAnchor.current = undefined
        return
      }
      const delta = anchor.node.getBoundingClientRect().top - anchor.y
      if (Math.abs(delta) > 0.5) el.scrollTop += delta
      if (++count < 4) frame = requestAnimationFrame(restore)
      else pendingAnchor.current = undefined
    }
    restore()
    return () => cancelAnimationFrame(frame)
  }, [c.lines])
  // Keep the open list when a live turn becomes a completed message.
  const expandedRun = useRef<string | undefined>(undefined)
  const [view, preview] = useState<PreviewFile>(),
    [raised, raise] = useState(false)
  const pin = w.pinnedFiles[b.id]
  const [fileQuote, fileReply] = useState<ReplyTarget>()
  const launch = useCallback((next: OpenFile) => {
    preview(next)
    raise(false)
    fileReply({ ...quoteFor(next.line), excerpt: String(next.file.title || next.file.name).slice(0, 240) })
  }, [])
  useEffect(() => {
    w.previewAttachment = launch
    return () => {
      w.previewAttachment = undefined
    }
  }, [w, launch])
  const close = useCallback(() => {
    preview(undefined)
    fileReply(undefined)
    raise(false)
  }, [])
  const { notices, callTimes } = useMemo(() => {
    const callTimes = new Map<number, number>()
    const slots = new Map<number, React.ReactNode[]>()
    for (const note of c.routines ?? []) {
      const rows = slots.get(note.after) ?? []
      rows.push(
        <div key={note.id} className="routineNotice" role="status">
          <span>{ui('已创建 例行任务')}</span>
          <button
            data-tip={[note.name, note.schedule].filter(Boolean).join(' · ')}
            onClick={() => w.showRoutine?.(note.id)}
          >
            <Clock3 size={13} />
            <span>{note.name}</span>
          </button>
        </div>,
      )
      slots.set(note.after, rows)
    }
    for (const call of c.calls || []) {
      const index = call.after
      const rows = slots.get(index) || []
      const prev = callTimes.get(index) ?? c.lines[index - 1]?.time
      const date = prev || index === 0 ? separator(call.at, prev, index === 0) : ''
      callTimes.set(index, call.at)
      rows.push(
        <Fragment key={call.id}>
          {date && <div className="date">{date}</div>}
          <div className="callReceipt" role="status">
            <AudioLines aria-hidden="true" size={15} strokeWidth={1.65} />
            <span>
              {ui('语音聊天 ·')} {call.duration}
            </span>
          </div>
        </Fragment>,
      )
      slots.set(index, rows)
    }
    return { notices: slots, callTimes }
  }, [c.routines, c.calls, c.lines, w])
  const latest = c.lines.at(-1)
  const settings = w.settings.card(b.id)
  const showSettings = (at: number) =>
    settings &&
    Math.min(settings.after, c.lines.length) === at && (
      <Suspense fallback={<div className="date">{ui('正在打开设置…')}</div>}>
        <ChatSettings key={settings.id} w={w} bot={b} card={settings} show={show} />
      </Suspense>
    )
  const vault = w.vaultFor(b.id)
  const initialSync = c.loading && !c.lines.length && !c.prompt && !c.busy
  const previousScroll = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    if (view && previousScroll.current == null) previousScroll.current = scroller.current?.scrollTop
    if (!view && previousScroll.current != null) {
      if (scroller.current && !follow.current) scroller.current.scrollTop = previousScroll.current
      previousScroll.current = undefined
    }
  }, [view])
  useEffect(() => {
    if (view && (vault || c.prompt)) raise(true)
  }, [view, c.prompt, vault])
  const [quote, update] = useState<ReplyTarget | undefined>(w.quotes[b.id]),
    [away, setAway] = useState(false)
  const setQuote = useCallback(
    (target?: ReplyTarget) => {
      w.quotes[b.id] = target
      update(target)
    },
    [b.id, w],
  )
  const scrollFrame = useRef(0)
  const scrollTarget = useRef<number | undefined>(undefined)
  const writing = !vault && isWriting(c)
  const bottom = () => {
    const el = scroller.current
    if (el) {
      el.scrollTop = el.scrollHeight
      scrollTarget.current = el.scrollTop
    }
  }
  useLayoutEffect(() => {
    const target = w.focusLine
    if (target?.bot === b.id && !c.loading) {
      if (view && !raised) {
        close()
        return
      }
      let index = target.line ? c.lines.findIndex((l) => l.id === target.line) : -1
      if (index < 0 && target.query && (!target.line || !c.older)) {
        const query = target.query.toLocaleLowerCase()
        index = c.lines.findLastIndex((l) => l.text.toLocaleLowerCase().includes(query))
      }
      const wanted = c.lines[index]
      if (wanted) {
        if (windowed && (index < start || index >= stop)) {
          follow.current = false
          scrollTarget.current = undefined
          timeline.scrollToIndex(index, { align: 'center' })
          return
        }
        const el = scroller.current?.querySelector('[data-line="' + CSS.escape(wanted.id) + '"]')
        if (el) {
          w.focusLine = undefined
          follow.current = false
          el.scrollIntoView({ block: 'center' })
          el.classList.remove('found')
          requestAnimationFrame(() => el.classList.add('found'))
          return
        }
      }
      if (!wanted && c.older) {
        if (!loadingOlder) void w.older(b.id, 500)
        return
      }
      if (!wanted && c.sid) {
        w.focusLine = undefined
        w.notify(ui('已打开对话，匹配内容可能位于较早的历史记录。'))
      }
    }
    if (follow.current && !writing) {
      bottom()
      if (windowed) {
        const frame = requestAnimationFrame(() => {
          if (follow.current) bottom()
        })
        return () => cancelAnimationFrame(frame)
      }
    }
  }, [
    writing,
    settings?.id,
    vault?.token,
    c.lines,
    c.routines,
    c.calls,
    c.loading,
    c.busy,
    c.prompt,
    quote,
    w.focusLine,
    w.focusLine ? start : null,
    w.focusLine ? stop : null,
    raised,
    view,
  ])
  useEffect(() => {
    const el = scroller.current!
    let previous = 0
    const glide = (now: number) => {
      const dt = previous ? now - previous : 16
      previous = now
      scrollFrame.current = 0
      if (!follow.current) return
      const target = el.scrollHeight - el.clientHeight
      const gap = target - el.scrollTop
      if (gap < 1.5 || gap > 100 || dt > 100) {
        bottom()
        previous = 0
        return
      }
      el.scrollTop += Math.max(1.2, gap * (1 - Math.exp(-dt / 43)))
      scrollTarget.current = el.scrollTop
      scrollFrame.current = requestAnimationFrame(glide)
    }
    const ro = new ResizeObserver(() => {
      if (!follow.current) return
      if (
        !writing ||
        el.scrollHeight - el.clientHeight - el.scrollTop > 100 ||
        document.hidden ||
        matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        bottom()
        return
      }
      if (!scrollFrame.current) scrollFrame.current = requestAnimationFrame(glide)
    })
    ro.observe(scroller.current!)
    ro.observe(scroller.current!.firstElementChild!)
    return () => {
      ro.disconnect()
      cancelAnimationFrame(scrollFrame.current)
      scrollFrame.current = 0
    }
  }, [writing])
  return (
    <ViewerContext.Provider value={launch}>
      <main className={(b.members ? 'groupChat ' : '') + (view ? 'viewing' : '')}>
        <AnimatePresence initial={false}>
          {view && (
            <FileViewer
              key={
                view.line
                  ? JSON.stringify([view.line.id, view.file.name, view.line.files?.indexOf(view.file)])
                  : 'draft-' + draftKey(view.file.local)
              }
              w={w}
              b={b}
              view={view}
              close={close}
            />
          )}
        </AnimatePresence>
        {!view && (
          <header>
            <button
              className="nameplate"
              aria-busy={!!c.loading}
              aria-expanded={detail}
              data-tip={c.loading ? ui('正在同步消息') : detail ? ui('收起 Bot 详情') : ui('Bot 详情')}
              data-keys={c.loading ? undefined : shortcut('details').replaceAll('+', ' ')}
              onClick={toggle}
            >
              <Face b={b} w={w} size={24} />
              <b>{b.name}</b>
              {c.loading && !initialSync && <SyncBadge />}
              {!detail && (
                <ChevronRight className="nameplateArrow" size={14} strokeWidth={1.8} aria-hidden="true" />
              )}
            </button>
            {!b.members && (
              <button
                className={'share ' + (detail ? 'compact' : '')}
                onClick={() => show('share', b)}
                aria-label={ui('分享')}
              >
                {detail ? <Share size={16} /> : ui('分享')}
              </button>
            )}
          </header>
        )}
        {!view && pin && (
          <div className="pinnedDoc">
            <button
              onClick={() =>
                launch({
                  line: c.lines.find((l) => l.id === pin.line) ?? { id: pin.line, text: '', side: 'bot' },
                  file: pin.file,
                })
              }
            >
              <Pin size={13} />
              <DocIcon file={pin.file} />
              <FileName name={pin.file.name} />
            </button>
            <button
              data-tip={ui('取消固定')}
              aria-label={ui('取消固定')}
              onClick={() => {
                delete w.pinnedFiles[b.id]
                w.emit()
              }}
            >
              <X size={14} />
            </button>
          </div>
        )}
        <div className={'chatStack' + (raised ? ' raised' : '')}>
          {view && (
            <button
              className="peekChat"
              onClick={() => raise(!raised)}
              aria-expanded={raised}
              data-tip={raised ? ui('收起聊天') : ui('展开聊天')}
              aria-label={raised ? ui('收起聊天') : ui('展开聊天')}
            >
              <Face w={w} b={b} size={23} />
              <span className="peekTitle">
                {raised ? b.name : latest?.text || latest?.files?.[0]?.name || b.name}
              </span>
              {raised ? <ChevronDown /> : <ChevronUp />}
            </button>
          )}
          <div
            className="scroll"
            style={{ overflowAnchor: away && !windowed ? 'auto' : 'none' }}
            ref={scroller}
            onClickCapture={(e) => {
              if ((e.target as HTMLElement).closest('.expandText')) {
                follow.current = false
                setAway(true)
              }
            }}
            onWheel={(e) => {
              if (e.deltaY < 0) {
                if (e.currentTarget.scrollTop <= 1 && !w.focusLine) earlier()
                follow.current = false
                scrollTarget.current = undefined
                setAway(true)
              }
            }}
            onScrollCapture={(e) => {
              if (e.target !== e.currentTarget || (view && !raised)) return
              const el = e.currentTarget
              const up = el.scrollTop < previousTop.current
              previousTop.current = el.scrollTop
              if (
                scrollTarget.current != null &&
                Math.abs(Math.min(scrollTarget.current, el.scrollHeight - el.clientHeight) - el.scrollTop) < 1
              )
                return
              scrollTarget.current = undefined
              follow.current = el.scrollHeight - el.clientHeight - el.scrollTop < (writing ? 4 : 64)
              setAway(!follow.current)
              if (up && el.scrollTop < 420 && !follow.current && !w.focusLine) earlier()
            }}
          >
            <div className="thread">
              {!!c.older && (
                <button className="historyMore" disabled={loadingOlder || c.loading} onClick={earlier}>
                  {loadingOlder ? ui('正在加载更早的消息…') : ui('加载更早的消息')}
                </button>
              )}
              {notices.get(0)}
              {showSettings(0)}
              {!settings &&
                !c.lines.length &&
                !c.older &&
                !c.routines?.length &&
                !c.calls?.length &&
                !c.busy &&
                !c.loading &&
                !c.error && (
                  <div className="empty">
                    <Face b={b} w={w} size={94} />
                    <h2>{b.name}</h2>
                    <p>{b.about || ui('发送消息，开始对话')}</p>
                  </div>
                )}
              {windowed && first && first.index > 0 && (
                <div
                  aria-hidden="true"
                  className="historySpace"
                  style={{ height: first.start - topInset - 4 }}
                />
              )}
              {c.lines.slice(start, stop).map((line, offset) => {
                const i = start + offset
                // A teammate reply is confirmed only at completion. Keep its draft out of the human thread.
                if (line.live && c.lines[i - 1]?.mail?.kind === 'request' && !line.files?.length)
                  return windowed ? <div key={line.id} data-index={i} ref={timeline.measureElement} /> : null
                const date = separator(
                  line.time,
                  callTimes.get(i) ?? c.lines[i - 1]?.time,
                  i === 0 && !callTimes.has(i),
                )
                const body = (
                  <Fragment key={line.id}>
                    {date && <div className="date">{date}</div>}
                    {!line.mail && !!line.steps?.length && (
                      <Activity
                        steps={line.steps}
                        w={w}
                        b={b}
                        initiallyOpen={!!line.requestId && expandedRun.current === line.requestId}
                      />
                    )}
                    {line.mail ? (
                      <AgentNotice w={w} line={line} />
                    ) : line.choices ? (
                      <Answer w={w} line={line} />
                    ) : (
                      <ReplyBubbles
                        natural={!b.members && w.natural}
                        visual={line.visual ?? (line.side === 'bot' && /<h-card\b/i.test(line.text))}
                        w={w}
                        b={b}
                        line={line}
                        reply={view?.line ? fileReply : setQuote}
                        speak={reader.speak}
                        reading={line.id === reader.reading}
                      />
                    )}
                    {notices.get(i + 1)}
                    {showSettings(i + 1)}
                  </Fragment>
                )
                return windowed ? (
                  <div
                    key={line.id}
                    className="historyRow"
                    data-index={i}
                    data-change={(i > 0 && !date && c.lines[i - 1].side !== line.side) || undefined}
                    ref={timeline.measureElement}
                  >
                    {body}
                  </div>
                ) : (
                  body
                )
              })}
              {windowed && last && stop < c.lines.length && (
                <div
                  aria-hidden="true"
                  className="historySpace"
                  style={{ height: Math.max(0, totalSize - bottomInset - last.end - 4) }}
                />
              )}
              {initialSync && <ChatSync w={w} b={b} />}
              {!vault && c.busy && !c.prompt && (!writing || !!c.tool || w.natural) && (
                <Activity
                  busy
                  key={c.turnId}
                  initiallyOpen={!!c.turnId && expandedRun.current === c.turnId}
                  onToggle={(open) => {
                    expandedRun.current = open ? c.turnId : undefined
                  }}
                  steps={c.steps}
                  w={w}
                  b={b}
                />
              )}
              {!vault && c.prompt && (
                <Approval
                  w={w}
                  b={b}
                  p={c.prompt}
                  key={JSON.stringify([
                    c.sid,
                    c.generation,
                    c.prompt.body.request_id || c.prompt.body.prompt_id,
                    c.prompt.body.jobs,
                  ])}
                />
              )}
              {!vault && c.vaultUnavailable && (
                <div className="vaultFallback" role="status">
                  {ui('当前会话无法弹出凭据表单。请勿把密码或验证码发到聊天里。')}
                  <button onClick={() => show('vault', b)}>{ui('打开保险库')}</button>
                </div>
              )}
              {c.error && (
                <div className="error">
                  {c.error}
                  <button className="pill" onClick={() => w.select(b, true)}>
                    <RefreshCw size={14} /> {ui('重试')}
                  </button>
                </div>
              )}
            </div>
          </div>
          <AnimatePresence>
            {away && (
              <motion.button
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="down circle"
                aria-label={ui('回到最新消息')}
                onClick={() => {
                  follow.current = true
                  bottom()
                  setAway(false)
                }}
              >
                <ArrowDown size={18} />
              </motion.button>
            )}
          </AnimatePresence>
          {reader.reading && (
            <button className="speechStop" onClick={reader.stop}>
              <AudioLines size={15} />
              {ui('停止朗读')}
            </button>
          )}
          {vault && !c.loading && <VaultPrompt w={w} b={b} card={vault} key={vault.token} />}
          {!view && !vault && !c.prompt && w.companion && (
            <CompanionPrompt key={b.id} plugin={w.companion} name={b.name} />
          )}
          <Composer
            stopReader={reader.stop}
            w={w}
            b={b}
            inspect={(file, source) => {
              const info = { name: file.name, size: file.size, mime: file.type, local: file }
              preview({ file: info, autoplay: kind(info) === 'video', origin: previewOrigin(source) })
              fileReply(undefined)
              raise(false)
            }}
            removePreview={(file) => {
              if (view && !view.line && view.file.local === file) close()
            }}
            fileContext={
              view?.line &&
              fileQuote?.message_id === view.line.id &&
              fileQuote?.excerpt === String(view.file.title || view.file.name).slice(0, 240)
                ? view.file
                : undefined
            }
            onSent={() => {
              follow.current = true
              setAway(false)
              if (view?.line) raise(true)
              else if (view) close()
              requestAnimationFrame(bottom)
            }}
            quote={view?.line ? fileQuote : quote}
            onClear={() => (view?.line ? fileReply(undefined) : setQuote())}
            show={show}
          />
        </div>
      </main>
    </ViewerContext.Provider>
  )
}
