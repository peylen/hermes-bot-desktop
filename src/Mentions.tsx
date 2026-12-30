import { ui } from './i18n/index.ts'
import { useState, useRef, useEffect, useLayoutEffect, type MutableRefObject } from 'react'
import { createPortal } from 'react-dom'
import { Node, type Editor } from '@tiptap/core'
import { NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react'
import {
  FileText,
  FolderOpen,
  Clock3,
  Users,
  Blocks,
  Globe,
  Image,
  GitBranch,
  Wrench,
  Sparkles,
} from 'lucide-react'
import type { Workspace } from './gateway/model'
import { jobIdentity, scopedJobs } from './gateway/routines'
import { integrations } from './gateway/catalog'
import { handle } from './gateway/mentions'
import type { Bot, Dict } from './types'
import { Face } from './components'
import { paint } from './characters/light'

const defaults: Record<string, string> = {
  '@file:': '文件',
  '@folder:': '文件夹',
  '@url:': '网页',
  '@image:': '图片',
  '@tool:': '工具',
  '@git:': '提交记录',
  '@diff': '工作区差异',
  '@staged': '暂存的更改',
}
type Row = { raw: string; label: string; kind: string; hint?: string; bot?: Bot; more?: boolean }
function SymbolIcon({ kind, size }: { kind: string; size: number }) {
  const Icon =
    (
      {
        文件: FileText,
        文件夹: FolderOpen,
        网页: Globe,
        图片: Image,
        工具: Wrench,
        Git: GitBranch,
        群组: Users,
        例行任务: Clock3,
        技能: Sparkles,
      } as Record<string, typeof Users>
    )[kind] || Blocks
  return <Icon size={size} />
}
export function mentionNode(w: Workspace) {
  return Node.create({
    name: 'mentionToken',
    group: 'inline',
    inline: true,
    atom: true,
    selectable: false,
    addAttributes() {
      return { raw: { default: '' }, label: { default: '' }, kind: { default: '' }, id: { default: '' } }
    },
    renderHTML({ node }) {
      return ['span', {}, node.attrs.raw]
    },
    renderText({ node }) {
      return node.attrs.raw
    },
    addNodeView() {
      return ReactNodeViewRenderer(
        ({ node }) => {
          const { raw, id, label, kind } = node.attrs
          const bot = id && w.bots.find((x) => x.id === id)
          return (
            <NodeViewWrapper
              as="span"
              contentEditable={false}
              className="mentionChip"
              data-kind={kind}
              data-tip={kind === '技能' ? ui(kind) + ' · ' + label : raw}
              style={{ color: bot ? paint(bot.color) : 'var(--blue)' }}
            >
              {bot ? <Face w={w} b={bot} size={15} /> : <SymbolIcon kind={kind} size={14} />}
              <span>{bot?.name || label}</span>
            </NodeViewWrapper>
          )
        },
        { as: 'span' },
      )
    },
  })
}
function gatewayRow(it: Dict): Row[] {
  const raw = it?.text
  if (typeof raw !== 'string' || !/^@[^\r\n]{1,4096}$/.test(raw)) return []
  const prefix = raw.match(/^@[^:]+:/)?.[0] || raw
  const kind = /^@(diff|staged|git:)/.test(raw) ? 'Git' : defaults[prefix] || '插件'
  const label = ui(defaults[raw]) || (typeof it.display === 'string' && it.display) || raw
  return [
    {
      raw,
      label,
      kind,
      hint: defaults[raw] ? raw : typeof it.meta === 'string' && it.meta !== 'dir' ? it.meta : '',
      more: /^@[^:\s]+:$/.test(raw),
    },
  ]
}
function reference(kind: string, label: string, id: string, hint?: string): Row {
  return {
    kind,
    label,
    raw: '@「' + kind + ' · ' + label + (id && id !== label ? ' (' + id + ')' : '') + '」',
    hint: hint || ui('引用'),
  }
}
type Target = { word: string; from: number; to: number }
export function Mentions({
  w,
  b,
  editor,
  keys,
}: {
  w: Workspace
  b: Bot
  editor: Editor | null
  keys: MutableRefObject<(e: KeyboardEvent) => boolean>
}) {
  const [at, show] = useState<Target>(),
    [index, select] = useState(0),
    [extras, fill] = useState<Row[]>([]),
    [remote, setRemote] = useState<{ word: string; rows: Row[] }>(),
    [roots, setRoots] = useState<Row[]>([])
  const list = useRef<HTMLDivElement>(null)
  const sid = w.chat.sid
  useEffect(() => {
    if (!editor) return
    function sync() {
      if (!editor || editor.isDestroyed || !editor.isFocused || !editor.isEditable) return show(undefined)
      const { empty, $from, from } = editor.state.selection
      const before = $from.parent.textBetween(0, $from.parentOffset, '\n', ' ')
      const word = empty && before.match(/(?:^|[^\w@./-])(@[^\s@]{0,2048})$/u)?.[1]
      show((old) =>
        !word
          ? undefined
          : old?.word === word && old.to === from
            ? old
            : { word, from: from - word.length, to: from },
      )
    }
    editor.on('transaction', sync).on('focus', sync).on('blur', sync)
    return () => {
      editor.off('transaction', sync).off('focus', sync).off('blur', sync)
    }
  }, [editor])
  const active = !!at && !b.members && !w.demo && !!sid
  useEffect(() => {
    if (!active) return
    let live = true
    const timer = setTimeout(() => {
      const add = (rows: Row[]) => {
        if (live) fill((old) => [...old, ...rows])
      }
      void w
        .rpc('cron.manage', { profile: b.id, action: 'list', include_disabled: true })
        .then((r) => {
          if (!Array.isArray(r.jobs) || (r.scoped && r.scoped !== b.id)) return
          add(
            scopedJobs(r, b.id)
              .map(jobIdentity)
              .flatMap((job: ReturnType<typeof jobIdentity>) =>
                job ? [reference('例行任务', job.name, job.id, job.schedule)] : [],
              ),
          )
        })
        .catch(() => {})
      void integrations(w, b.id)
        .then((items) =>
          add(
            items
              .filter((i) => typeof i.name === 'string')
              .map((i) =>
                reference(
                  i.category === '技能' ? '技能' : '插件',
                  i.name,
                  i.slug || i.name,
                  i.enabled === false ? ui('未启用') : '引用',
                ),
              ),
          ),
        )
        .catch(() => {})
    }, 150)
    return () => {
      live = false
      clearTimeout(timer)
      fill([])
    }
  }, [active, w, b.id, sid])
  useEffect(() => {
    if (!active || !at) return
    let live = true
    const { word } = at
    const timer = setTimeout(
      () => {
        w.rpc('complete.path', { profile: b.id, session_id: sid, word })
          .then((r) => {
            if (!live || !Array.isArray(r.items)) return
            const rows = r.items.flatMap(gatewayRow)
            if (word === '@') setRoots(rows)
            setRemote({ word, rows })
          })
          .catch(() => {})
      },
      word === '@' ? 20 : 110,
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [active, w, b.id, sid, at])
  useLayoutEffect(() => {
    select(0)
    if (list.current) list.current.scrollTop = 0
  }, [at])
  useLayoutEffect(() => {
    const el = list.current
    if (!editor || !at || !el) return
    function align() {
      if (!el || !editor || editor.isDestroyed || !at || at.from > editor.state.doc.content.size) return
      const pt = editor.view.coordsAtPos(at.from)
      el.style.left = Math.max(10, Math.min(innerWidth - el.offsetWidth - 10, pt.left - 18)) + 'px'
      el.style.bottom = innerHeight - pt.top + 5 + 'px'
      el.style.maxHeight = Math.min(320, Math.max(80, pt.top - 52)) + 'px'
    }
    align()
    const ro = new ResizeObserver(align)
    ro.observe(editor.view.dom)
    window.addEventListener('resize', align)
    document.addEventListener('scroll', align, true)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', align)
      document.removeEventListener('scroll', align, true)
    }
  }, [editor, at, remote, extras])
  useLayoutEffect(() => {
    list.current?.children[index]?.scrollIntoView({ block: 'nearest' })
  }, [index])
  keys.current = () => false
  if (!at || !editor) return null
  const query = at.word.slice(1).toLowerCase(),
    rows: Row[] = [],
    seen = new Set<string>()
  const add = (item: Row, force = false) => {
    if (
      seen.has(item.raw) ||
      (!force &&
        ![item.raw.slice(1), item.label, item.kind, ui(item.kind)].some((t) =>
          t.toLowerCase().includes(query),
        ))
    )
      return
    seen.add(item.raw)
    rows.push(item)
  }
  for (const bot of w.bots) {
    if (b.members ? !b.members.includes(bot.id) : bot.id === b.id) continue
    if (bot.members) add(reference('群组', bot.name, bot.id.slice(5), bot.members.length + ui(' 个 Bot')))
    else add({ raw: '@' + handle(b, bot, w.bots), label: bot.name, kind: 'Bot', bot })
  }
  if (!b.members) {
    if (!query.includes(':')) extras.forEach((item) => add(item))
    if (at.word.match(/^@folder:.+\/$/))
      add({ kind: '文件夹', raw: at.word, label: ui('引用当前文件夹'), hint: at.word.slice(8) }, true)
    for (const item of remote?.word === at.word ? remote.rows : []) {
      if (
        item.raw === '@' + handle(b, b, w.bots) ||
        (item.raw === '@default' && w.bots.some((x) => x.id === 'default'))
      )
        continue
      add(item, true)
    }
    for (const item of roots) if (item.more && item.raw !== at.word) add(item)
    Object.keys(defaults)
      .flatMap((text) => gatewayRow({ text }))
      .forEach((item) => {
        if (!item.more || item.raw !== at.word) add(item)
      })
  }
  const pick = (item: Row, drill = false) => {
    if (editor.isDestroyed) return
    const more =
      item.more || (drill && item.raw.startsWith('@folder:') && !/\s/.test(item.raw) && item.raw !== at.word)
    const raw = item.raw.replace(/^(@(?:file|folder|image):)([^"].*\s.*)$/, '$1"$2"')
    const before = editor.state.doc.textBetween(Math.max(0, at.from - 1), at.from)
    const leading = /[\p{L}\p{N}]$/u.test(before) ? ' ' : ''
    const after = editor.state.doc.textBetween(at.to, Math.min(editor.state.doc.content.size, at.to + 1))
    editor
      .chain()
      .focus()
      .insertContentAt(
        { from: at.from, to: at.to },
        more
          ? { type: 'text', text: leading + item.raw }
          : [
              ...(leading ? [{ type: 'text', text: leading }] : []),
              { type: 'mentionToken', attrs: { raw, label: item.label, kind: item.kind, id: item.bot?.id } },
              ...(/^\s/.test(after) ? [] : [{ type: 'text', text: ' ' }]),
            ],
      )
      .run()
    if (!more) show(undefined)
  }
  const cursor = Math.min(index, rows.length - 1)
  keys.current = (e) => {
    if (e.isComposing || e.keyCode === 229) return false
    if (e.key === 'Escape') {
      show(undefined)
      return true
    }
    if (!rows.length || e.ctrlKey || e.shiftKey || e.metaKey) return false
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      select((cursor + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length)
      return true
    }
    if (e.key === 'Tab' || e.key === 'Enter') {
      pick(rows[cursor], e.key === 'Tab')
      return true
    }
    return false
  }
  if (!rows.length) return null
  return createPortal(
    <div
      className="atMenu"
      role="listbox"
      aria-label={ui('提及与引用')}
      ref={list}
      onMouseDown={(e) => e.preventDefault()}
    >
      {rows.map((r, i) => (
        <button
          tabIndex={-1}
          key={r.raw}
          role="option"
          aria-selected={i === cursor}
          data-tip={r.raw + (r.kind === '文件夹' ? ui(' · Tab 进入目录') : '')}
          onMouseMove={() => select(i)}
          onClick={() => pick(r)}
        >
          {r.bot ? <Face w={w} b={r.bot} size={16} /> : <SymbolIcon kind={r.kind} size={15} />}
          <b>{r.label}</b>
          {r.hint && <span>{r.hint}</span>}
          <small>{ui(r.kind)}</small>
        </button>
      ))}
    </div>,
    document.body,
  )
}
