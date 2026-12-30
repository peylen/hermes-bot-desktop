import { useLanguage } from './LanguagePicker'
import { ui } from './i18n/index.ts'
import { splitReferences } from './gateway/references'
import { Blocks, CalendarClock, Users, Sparkles } from 'lucide-react'
import { WebLink, WebLinkText } from './WebLink'
import { emojiText } from './gateway/emoji'
import { StreamHead, useStreamText } from './stream'
import { memo, useState, useRef, useEffect, useLayoutEffect, useId, type ReactNode } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import 'katex/dist/katex.min.css'
import { Copy, ChevronDown, ChevronUp, Check, WrapText, Reply, CodeXml, FileText } from 'lucide-react'
import { Float, type Point } from './MessageActions'
import type { Workspace } from './gateway/model'
import type { Line, ReplyTarget } from './types'

function Diagram({ code }: { code: string }) {
  const id = 'diagram' + useId().replace(/\W/g, '')
  const [src, set] = useState('')
  useEffect(() => {
    let live = true,
      url = ''
    set('')
    const draw = async () => {
      if (
        code.length > 16000 ||
        /%%\s*\{|^\s*---|<|(?:^|\s)(?:click|href|linkStyle|classDef|style)\s+/im.test(code)
      )
        return
      const { default: m } = await import('mermaid')
      if (!live) return
      m.initialize({
        startOnLoad: false,
        securityLevel: 'strict',
        theme: document.documentElement.dataset.theme === 'light' ? 'neutral' : 'dark',
        flowchart: { htmlLabels: false },
        htmlLabels: false,
        suppressErrorRendering: true,
        maxEdges: 180,
      })
      const { svg } = await m.render(id, code)
      if (live) {
        url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
        set(url)
      }
    }
    void draw().catch(() => {})
    return () => {
      live = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [code, id])
  return src ? <img className="diagram" src={src} alt={ui('Mermaid 图表')} /> : <pre>{code}</pre>
}
export function Source({ code, language }: { code: string; language: string }) {
  const [html, set] = useState('')
  useEffect(() => {
    let live = true
    if (!language || code.length > 100000) {
      set('')
      return
    }
    void import('highlight.js/lib/common')
      .then(({ default: hl }) => {
        if (live)
          set(hl.getLanguage(language) ? hl.highlight(code, { language, ignoreIllegals: true }).value : '')
      })
      .catch(() => {
        if (live) set('')
      })
    return () => {
      live = false
    }
  }, [code, language])
  return html ? <code className="hljs" dangerouslySetInnerHTML={{ __html: html }} /> : <code>{code}</code>
}
function CodeBlock({ code, language, w }: { code: string; language: string; w: Workspace }) {
  const [wrap, toggle] = useState(false),
    [copied, mark] = useState(false)
  if (language === 'mermaid') return <Diagram code={code} />
  return (
    <div className="snippet">
      <div>
        <span>{language || ui('文本')}</span>
        <button
          data-tip={ui('复制代码')}
          aria-label={ui('复制代码')}
          onClick={() =>
            window.hermes
              .copyText(code)
              .then(() => {
                mark(true)
                setTimeout(() => mark(false), 1500)
              })
              .catch(w.handle)
          }
        >
          {copied ? <Check /> : <Copy />}
        </button>
        <button
          data-tip={ui('自动换行')}
          aria-label={ui('自动换行')}
          aria-pressed={wrap}
          onClick={() => toggle(!wrap)}
        >
          <WrapText />
        </button>
      </div>
      <pre className={wrap ? 'wrapped' : ''}>
        <Source language={language} code={code} />
      </pre>
    </div>
  )
}
function Table({ children, raw, w }: { children: ReactNode; raw: string; w: Workspace }) {
  const ref = useRef<HTMLTableElement>(null),
    [at, open] = useState<Point>()
  const copy = (type: string) => {
    const table = ref.current!
    const tsv = Array.from(table.rows, (r) => Array.from(r.cells, (c) => c.innerText).join('\t')).join('\n')
    const html =
      '<table>' +
      Array.from(
        table.rows,
        (row) =>
          '<tr>' +
          Array.from(
            row.cells,
            (c) =>
              '<td>' +
              c.innerText.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;') +
              '</td>',
          ).join('') +
          '</tr>',
      ).join('') +
      '</table>'
    open(undefined)
    window.hermes
      .copyText(type === 'md' ? raw : type === 'html' ? html : tsv)
      .then(() => w.notify(ui('已复制表格')))
      .catch(w.handle)
  }
  return (
    <div className="richTable">
      <div className="tableTools">
        <button data-tip={ui('复制表格')} aria-label={ui('复制表格')} onClick={() => copy('tsv')}>
          <Copy />
        </button>
        <button
          data-tip={ui('复制格式')}
          aria-label={ui('复制格式')}
          onClick={(e) => {
            const r = e.currentTarget.getBoundingClientRect()
            open({ x: r.right - 182, y: r.top, bottom: r.bottom })
          }}
        >
          <ChevronDown />
        </button>
      </div>
      {at && (
        <Float cls="copyOptions" anchor={at} close={() => open(undefined)}>
          <button onClick={() => copy('html')}>
            <CodeXml size={15} />
            {ui('复制为 HTML')}
          </button>
          <button onClick={() => copy('md')}>
            <FileText size={15} />
            {ui('复制为 Markdown')}
          </button>
        </Float>
      )}
      <table ref={ref}>{children}</table>
    </div>
  )
}
const callouts: Record<string, string> = {
  NOTE: '说明',
  TIP: '建议',
  IMPORTANT: '重要',
  WARNING: '注意',
  CAUTION: '警告',
}
function remarkCallouts() {
  return (root: import('mdast').Root) => {
    const visit = (node: import('mdast').Nodes) => {
      if (node.type === 'link' || node.type === 'linkReference') {
        node.children = node.children.map((child) =>
          child.type === 'image' ? { type: 'text', value: child.alt || ui('查看图片') } : child,
        )
      }
      if (node.type === 'text') node.value = emojiText(node.value)
      else if ('children' in node) node.children.forEach(visit)
    }
    visit(root)
    for (const node of root.children) {
      if (node.type !== 'blockquote') continue
      const first = node.children[0]
      if (first?.type !== 'paragraph') continue
      const text = first.children[0]
      if (text?.type !== 'text') continue
      const match = text.value.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\](?:[ \t]*\n|$)/)
      if (!match) continue
      text.value = text.value.slice(match[0].length)
      node.data = {
        ...node.data,
        hProperties: { className: ['callout'], 'data-tone': match[1], 'data-label': ui(callouts[match[1]]) },
      }
    }
  }
}
// Process Markdown text only. Code samples, URLs, and link labels are literal.
function referenceChips() {
  return (root: import('hast').Root) => {
    function visit(node: import('hast').Root | import('hast').Element) {
      if (node.type === 'element' && ['code', 'pre', 'a', 'math', 'script', 'style'].includes(node.tagName))
        return
      for (let i = node.children.length - 1; i >= 0; i--) {
        const child = node.children[i]
        if (child.type === 'element') visit(child)
        if (child.type !== 'text' || !child.value.includes('@')) continue
        const parts = splitReferences(child.value)
        if (!parts.some((p) => p.kind)) continue
        const nodes = parts.map((part): import('hast').ElementContent =>
          part.kind
            ? {
                type: 'element',
                tagName: 'span',
                properties: { className: ['messageRef'], title: part.kind + ' · ' + part.text },
                children: [{ type: 'text', value: part.text }],
              }
            : { type: 'text', value: part.text },
        )
        node.children.splice(i, 1, ...nodes)
      }
    }
    visit(root)
  }
}
const MessageBody = memo(function MessageBody({
  raw,
  w,
  mention,
  live,
}: {
  raw: string
  w: Workspace
  mention?: (value: ReactNode) => ReactNode
  live: boolean
}) {
  useLanguage()
  // Plain prose can be appended without running the whole Markdown pipeline per frame.
  if (live && !raw.includes('@「') && !/[\n\r<>_*~$\[\]\\#|:\x60]|www\./i.test(raw))
    return <p>{mention ? mention(raw) : raw}</p>
  return (
    <Markdown
      remarkPlugins={[remarkGfm, remarkMath, remarkCallouts]}
      rehypePlugins={[
        referenceChips,
        [rehypeKatex, { trust: false, maxExpand: 500, maxSize: 20, strict: 'ignore' }],
      ]}
      components={{
        span: ({ node, children, title, ...props }) => {
          if (props.className !== 'messageRef')
            return (
              <span {...props} data-tip={title}>
                {children}
              </span>
            )
          const kind = title?.split(' · ')[0]
          const Icon =
            kind === '技能'
              ? Sparkles
              : kind === '群组'
                ? Users
                : kind === '例行任务'
                  ? CalendarClock
                  : Blocks
          return (
            <span
              {...props}
              data-kind={kind}
              data-tip={kind ? ui(kind) + title?.slice(kind.length) : title}
              aria-label={kind ? ui(kind) + title?.slice(kind.length) : title}
            >
              <Icon size={13} strokeWidth={2.15} />
              <span>{children}</span>
            </span>
          )
        },
        p: ({ children }) => {
          const items = Array.isArray(children) ? children : [children]
          return (
            <p>
              {items.map((child, i) =>
                typeof child === 'string' && /(?:https?:\/\/|www\.)/i.test(child) ? (
                  <WebLinkText key={i} w={w} text={child} mention={mention} />
                ) : mention ? (
                  mention(child)
                ) : (
                  child
                ),
              )}
            </p>
          )
        },
        a: ({ children, href, node }) => (
          <WebLink w={w} href={href} auto={!['[', '<'].includes(raw[node?.position?.start.offset ?? 0])}>
            {children}
          </WebLink>
        ),
        img: ({ alt, src }) => (
          <WebLink w={w} href={typeof src === 'string' ? src : undefined} auto={false}>
            {alt || ui('查看图片')}
          </WebLink>
        ),
        table: ({ node, children }) => (
          <Table raw={raw.slice(node?.position?.start.offset, node?.position?.end.offset)} w={w}>
            {children}
          </Table>
        ),
        pre: ({ node, children }) => {
          const entry = node?.children[0]
          if (entry?.type !== 'element' || entry.tagName !== 'code') return <pre>{children}</pre>
          const language = String(entry.properties.className || '').match(/language-([^ ,]+)/)?.[1] || ''
          const code = entry.children
            .map((c) => (c.type === 'text' ? c.value : ''))
            .join('')
            .replace(/\n$/, '')
          if (live)
            return (
              <pre>
                <code>{code}</code>
              </pre>
            )
          return <CodeBlock language={language} code={code} w={w} />
        },
      }}
    >
      {raw}
    </Markdown>
  )
})
export function RichMessage({
  line,
  w,
  mention,
  quote,
  reply,
}: {
  line: Line
  w: Workspace
  mention?: (value: ReactNode) => ReactNode
  quote?: ReplyTarget
  reply?: (q: ReplyTarget) => void
}) {
  const box = useRef<HTMLDivElement>(null),
    [long, limit] = useState(false),
    [wide, expand] = useState(false)
  const [selection, select] = useState<{ at: Point; text: string }>()
  const foldable = line.side === 'user'
  const live = line.side === 'bot' && !!line.live
  // A short chat packet should arrive whole, without retyping the received sentence.
  const raw = useStreamText(line.text, live && !line.streamPaused && (!w.natural || line.text.length >= 140))
  useLayoutEffect(() => {
    if (!foldable) return
    const el = box.current!
    const measure = () => limit(el.scrollHeight > 22 * 30 + 10)
    const resize = new ResizeObserver(measure)
    resize.observe(el)
    for (const child of el.children) resize.observe(child)
    measure()
    return () => resize.disconnect()
  }, [raw, foldable])
  const flip = () => {
    const el = box.current!,
      scroller = el.closest('.scroll')
    const top = el.getBoundingClientRect().top
    expand(!wide)
    requestAnimationFrame(() => {
      if (!scroller) return
      if (wide) {
        el.parentElement?.querySelector('.expandText')?.scrollIntoView({ block: 'nearest' })
      } else scroller.scrollTop += el.getBoundingClientRect().top - top
    })
  }
  const pick = () => {
    const value = window.getSelection()
    if (
      !value ||
      value.isCollapsed ||
      !value.rangeCount ||
      !box.current?.contains(value.anchorNode) ||
      !box.current.contains(value.focusNode)
    )
      return
    const text = value.toString().trim()
    if (text) {
      const r = value.getRangeAt(0).getBoundingClientRect()
      select({ text, at: { x: (r.left + r.right) / 2 - 77, y: r.top, bottom: r.bottom } })
    }
  }
  return (
    <div className="richMessage">
      <div className={'richBody' + (foldable && long && !wide ? ' folded' : '')} ref={box} onMouseUp={pick}>
        <MessageBody w={w} raw={raw} mention={mention} live={live} />
      </div>
      {live && !line.streamPaused && <StreamHead box={box} text={raw} />}
      {foldable && long && (
        <button className="expandText" aria-expanded={wide} onClick={flip}>
          {wide ? ui('收起') : ui('展开')}
          {wide ? <ChevronUp /> : <ChevronDown />}
        </button>
      )}
      {selection && (
        <Float anchor={selection.at} above cls="selectionTools" close={() => select(undefined)}>
          <button
            onClick={() => {
              window.hermes.copyText(selection.text).catch(w.handle)
              select(undefined)
            }}
          >
            <Copy />
            {ui('复制')}
          </button>
          {quote && reply && (
            <button
              onClick={() => {
                reply({ ...quote, excerpt: selection.text.replace(/\s+/g, ' ').slice(0, 240) })
                select(undefined)
                window.getSelection()?.removeAllRanges()
              }}
            >
              <Reply />
              {ui('引用')}
            </button>
          )}
        </Float>
      )}
    </div>
  )
}
