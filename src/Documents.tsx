import { ui } from './i18n/index.ts'
import { useMemo, useEffect, useState, useRef, type Dispatch, type SetStateAction } from 'react'
import type { Dict } from './types'
import type { Workspace } from './gateway/model'
import { kind } from './gateway/content'
import { Source, RichMessage } from './RichMessage'
import { unzipSync, strFromU8 } from 'fflate'
import Papa from 'papaparse'
import { ChevronLeft, ChevronRight, Copy, X, Table2 } from 'lucide-react'
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url'

type Book = { name: string; rows: string[][] }[]
const limit = 100000
function workbook(buf: Uint8Array): Book {
  let size = 0
  const zip = unzipSync(buf, {
    filter: (e) => {
      if (
        !/^xl\/(sharedStrings|workbook|_rels\/workbook.xml.rels|worksheets\/sheet\d+)(\.xml)?$/.test(e.name)
      )
        return false
      size += e.originalSize
      if (size > 24000000) throw Error(ui('工作表解压后过大，请下载查看'))
      return true
    },
  })
  const xml = (s: string) => {
    const raw = strFromU8(zip['xl/' + s])
    if (/<!DOCTYPE/i.test(raw)) throw Error(ui('工作簿包含不支持的声明'))
    const doc = new DOMParser().parseFromString(raw, 'application/xml')
    if (doc.querySelector('parsererror')) throw Error(ui('工作表格式异常'))
    return doc
  }
  const shared = zip['xl/sharedStrings.xml']
    ? Array.from(xml('sharedStrings.xml').querySelectorAll('si'), (n) => n.textContent || '')
    : []
  const rels = new Map(
    Array.from(xml('_rels/workbook.xml.rels').querySelectorAll('Relationship'), (r) => [
      r.getAttribute('Id'),
      r.getAttribute('Target'),
    ]),
  )
  let count = 0
  return Array.from(xml('workbook.xml').querySelectorAll('sheet')).flatMap((sheet, i) => {
    const path = (rels.get(sheet.getAttribute('r:id')) || 'worksheets/sheet' + (i + 1) + '.xml').replace(
      /^\/?xl\//,
      '',
    )
    if (!zip['xl/' + path]) return []
    const rows = Array.from(xml(path).querySelectorAll('sheetData row'), (row) => {
      const values: string[] = []
      for (const c of row.querySelectorAll('c')) {
        const col = (c.getAttribute('r') || '').replace(/\d/g, '')
        const idx = col
          ? Array.from(col).reduce((n, s) => n * 26 + s.charCodeAt(0) - 64, 0) - 1
          : values.length
        if (idx < 0 || idx >= 1024 || ++count > limit) throw Error(ui('表格过大，请下载查看'))
        const type = c.getAttribute('t'),
          v = c.querySelector('v,is')?.textContent ?? ''
        values[idx] = type === 's' ? shared[+v] || '' : type === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : v
      }
      return values
    })
    return [{ name: sheet.getAttribute('name') || 'Sheet ' + (i + 1), rows }]
  })
}
function column(i: number) {
  let value = ''
  for (let n = i + 1; n; n = Math.floor((n - 1) / 26))
    value = String.fromCharCode(65 + ((n - 1) % 26)) + value
  return value
}
function Grid({ book, w, describe }: { book: Book; w: Workspace; describe: (s: string) => void }) {
  const [sheet, set] = useState(0),
    [anchor, a] = useState([0, 0]),
    [end, z] = useState([0, 0]),
    [help, tip] = useState(true)
  const grid = useRef<HTMLDivElement>(null)
  const rows = book[sheet]?.rows ?? [],
    cols = rows.reduce((v, r) => Math.max(v, r.length), 0)
  useEffect(() => describe(rows.length + ui(' 行 × ') + cols + ui(' 列')), [rows.length, cols, describe])
  if (!cols || !rows.length) return <p>{ui('空白工作表')}</p>
  if (rows.length * cols > limit) return <p>{ui('表格过大，请下载原文件查看')}</p>
  const [y, x] = end
  const minY = Math.min(y, anchor[0]),
    maxY = Math.max(y, anchor[0]),
    minX = Math.min(x, anchor[1]),
    maxX = Math.max(x, anchor[1])
  const copy = () => {
    const value = rows
      .slice(minY, maxY + 1)
      .map((r) => Array.from({ length: maxX - minX + 1 }, (_, i) => r[minX + i] || '').join('\t'))
      .join('\n')
    window.hermes
      .copyText(value)
      .then(() => w.notify(ui('已复制选区')))
      .catch(w.handle)
  }
  return (
    <div className="sheetView">
      {help && (
        <div className="gridHelp">
          <span>
            {ui('拖动或按住')} <kbd>Shift</kbd> {ui('扩选，')}
            <kbd>Ctrl</kbd> + <kbd>C</kbd> {ui('复制')}
          </span>
          <button data-tip={ui('收起提示')} aria-label={ui('收起提示')} onClick={() => tip(false)}>
            <X size={15} />
          </button>
        </div>
      )}
      <div
        className="gridScroll"
        tabIndex={0}
        ref={grid}
        onKeyDown={(e) => {
          if (e.ctrlKey && e.key.toLowerCase() === 'c') {
            e.preventDefault()
            copy()
            return
          }
          if (e.ctrlKey && e.key.toLowerCase() === 'a') {
            e.preventDefault()
            a([0, 0])
            z([rows.length - 1, cols - 1])
            return
          }
          if (!e.key.startsWith('Arrow')) return
          e.preventDefault()
          const ny = Math.max(
            0,
            Math.min(rows.length - 1, y + Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp')),
          )
          const nx = Math.max(
            0,
            Math.min(cols - 1, x + Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')),
          )
          if (!e.shiftKey) a([ny, nx])
          z([ny, nx])
          grid.current
            ?.querySelector('[data-pos="' + ny + '-' + nx + '"]')
            ?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
        }}
      >
        <table>
          <thead>
            <tr>
              <th />
              <>
                {Array.from({ length: cols }, (_, i) => (
                  <th key={i}>{column(i)}</th>
                ))}
              </>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <th>{i + 1}</th>
                {Array.from({ length: cols }, (_, j) => (
                  <td
                    key={j}
                    data-tip={r[j]}
                    data-pos={i + '-' + j}
                    className={
                      (i >= minY && i <= maxY && j >= minX && j <= maxX ? 'range ' : '') +
                      (i === y && j === x ? 'cursor' : '')
                    }
                    onMouseDown={(e) => {
                      grid.current?.focus()
                      if (!e.shiftKey) a([i, j])
                      z([i, j])
                    }}
                    onMouseEnter={(e) => {
                      if (e.buttons === 1) z([i, j])
                    }}
                  >
                    {r[j]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="sheetTabs">
        {book.map((v, i) => (
          <button
            aria-pressed={sheet === i}
            key={i}
            onClick={() => {
              set(i)
              a([0, 0])
              z([0, 0])
            }}
          >
            <Table2 size={14} />
            {v.name}
          </button>
        ))}
        <small>
          {column(minX)}
          {minY + 1}
          {maxX !== minX || maxY !== minY ? ' – ' + column(maxX) + (maxY + 1) : ''}
        </small>
        <button onClick={copy}>
          <Copy size={14} />
          {ui('复制选区')}
        </button>
      </div>
    </div>
  )
}
function Pdf({ blob, scale, fail }: { blob: Blob; scale: number; fail: (s: string) => void }) {
  const [pdf, set] = useState<import('pdfjs-dist').PDFDocumentProxy>(),
    [page, go] = useState(1)
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let active = true,
      task: import('pdfjs-dist').PDFDocumentLoadingTask | undefined
    async function init() {
      const lib = await import('pdfjs-dist')
      lib.GlobalWorkerOptions.workerSrc = workerUrl
      const data = await blob.arrayBuffer()
      if (!active) return
      task = lib.getDocument({ data, useSystemFonts: true, stopAtErrors: true })
      const doc = await task.promise
      if (active) set(doc)
    }
    init().catch(() => {
      if (active) fail(ui('PDF 无法打开，文件可能已加密'))
    })
    return () => {
      active = false
      void task?.destroy()
    }
  }, [blob, fail])
  useEffect(() => {
    let active = true,
      task: import('pdfjs-dist').RenderTask | undefined
    if (!pdf) return
    pdf
      .getPage(page)
      .then((p) => {
        if (!active || !canvas.current) return
        const el = canvas.current
        const natural = p.getViewport({ scale: 1 })
        const cssScale = scale * Math.min(1.6, (el.parentElement!.clientWidth - 42) / natural.width)
        const ratio = Math.min(
          devicePixelRatio * cssScale,
          Math.sqrt(12000000 / (natural.width * natural.height)),
        )
        const viewport = p.getViewport({ scale: ratio })
        el.width = viewport.width
        el.height = viewport.height
        el.style.width = cssScale * natural.width + 'px'
        task = p.render({ canvas: el, viewport })
        return task.promise
      })
      .catch(() => {
        if (active) fail(ui('无法渲染这一页'))
      })
    return () => {
      active = false
      task?.cancel()
    }
  }, [page, pdf, scale, fail])
  return (
    <div className="pdfView">
      <div className="pdfPaper">
        <canvas ref={canvas} />
      </div>
      {pdf && (
        <div className="pdfPages">
          <button
            data-tip={ui('上一页')}
            aria-label={ui('上一页')}
            disabled={page <= 1}
            onClick={() => go(page - 1)}
          >
            <ChevronLeft />
          </button>
          {page} / {pdf.numPages}
          <button
            data-tip={ui('下一页')}
            aria-label={ui('下一页')}
            disabled={page >= pdf.numPages}
            onClick={() => go(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      )}
    </div>
  )
}
function WebPage({ text }: { text: string }) {
  const [source, toggle] = useState(false)
  const page = useMemo(() => {
    const template = document.createElement('template')
    template.innerHTML = text
    template.content
      .querySelectorAll('script,iframe,object,embed,base,meta,link,form,svg foreignObject')
      .forEach((node) => node.remove())
    template.content.querySelectorAll('[href],[srcset],[action],[xlink\\:href]').forEach((el) => {
      for (const attr of ['href', 'srcset', 'action', 'xlink:href']) el.removeAttribute(attr)
    })
    return (
      `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"><style>body{font:15px/1.55 system-ui;margin:20px;overflow-wrap:anywhere}img{max-width:100%}</style>` +
      template.innerHTML
    )
  }, [text])
  return (
    <div className="webPage">
      <div>
        <span>{ui('网页静态预览')}</span>
        <button className="pill" onClick={() => toggle(!source)}>
          {source ? ui('预览') : ui('查看源码')}
        </button>
      </div>
      {source ? (
        <pre className="textFile">
          <Source code={text} language="html" />
        </pre>
      ) : (
        <iframe aria-label={ui('网页静态预览')} referrerPolicy="no-referrer" sandbox="" srcDoc={page} />
      )}
    </div>
  )
}
export default function Documents({
  file,
  w,
  blob,
  scale,
  describe,
}: {
  file: Dict
  w: Workspace
  blob: Blob
  scale: number
  describe: Dispatch<SetStateAction<string>>
}) {
  const [text, set] = useState<string>(),
    [book, load] = useState<Book>(),
    [error, fail] = useState('')
  const k = kind(file),
    ext = file.name.split('.').pop().toLowerCase()
  useEffect(() => {
    let active = true
    async function read() {
      if (k === 'pdf') return
      if (blob.size > 12000000) throw Error(ui('内容过长，请下载查看'))
      if (ext === 'xlsx') {
        const buf = await blob.arrayBuffer()
        if (active) load(workbook(new Uint8Array(buf)))
        return
      }
      const buf = await blob.arrayBuffer()
      if (!active) return
      let data = ''
      try {
        data = new TextDecoder('utf-8', { fatal: true }).decode(buf)
      } catch {
        data = new TextDecoder('gb18030').decode(buf)
      }
      if (k === 'sheet') {
        const rows = Papa.parse<string[]>(data, {
          skipEmptyLines: true,
          delimiter: ext === 'tsv' ? '\t' : '',
          preview: limit + 1,
        }).data
        load([{ name: file.name, rows }])
        return
      }
      if (ext === 'json') {
        try {
          data = JSON.stringify(JSON.parse(data), null, 2)
        } catch {}
      }
      set(data)
    }
    read().catch((e) => {
      if (active) fail(e.message || ui('无法读取文件'))
    })
    return () => {
      active = false
    }
  }, [file, blob, k, ext])
  if (error)
    return (
      <p className="viewerError">
        {error}
        {ui('，可下载原文件。')}
      </p>
    )
  if (k === 'pdf') return <Pdf blob={blob} scale={scale} fail={fail} />
  if (book) return <Grid w={w} book={book} describe={describe} />
  if (text === undefined) return <p>{ui('正在读取…')}</p>
  if (['htm', 'html'].includes(ext) && text.length <= 2000000) return <WebPage text={text} />
  if (['md', 'markdown'].includes(ext) && text.length < 200000)
    return (
      <article className="mdFile">
        <RichMessage w={w} line={{ text, id: 'preview', side: 'bot' }} />
      </article>
    )
  return (
    <pre className="textFile">
      <Source code={text} language={ext} />
    </pre>
  )
}
