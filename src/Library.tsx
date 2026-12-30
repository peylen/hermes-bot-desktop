import { useLanguage } from './LanguagePicker'
import { ui, locale, collator } from './i18n/index.ts'
import { bareAddress, webUrl } from './links'
import { useState, useEffect, memo, type ReactNode } from 'react'
import { Menu } from '@base-ui/react/menu'
import { PreviewCard } from '@base-ui/react/preview-card'
import {
  Copy,
  Globe,
  Check,
  ChevronRight,
  Download,
  Ellipsis,
  ListFilter,
  LocateFixed,
  Play,
  Search,
  Star,
  X,
} from 'lucide-react'
import { DocIcon, FileName, identity } from './FileIdentity'
import { canRead, downloadFile, previewOrigin, bytesLabel } from './attachments'
import { useThumbnail } from './thumbnails'
import { kind } from './gateway/content'
import { Face } from './components'
import type { Workspace } from './gateway/model'
import type { Bot, Dict, Line } from './types'

type Props = { w: Workspace; b: Bot }
type Entry = { file: Dict; line: Line; at: number; id: string }
const tabs = ['全部', '媒体', '文件', '网页']
const dates = ['不限时间', '今天', '最近 7 天', '更早']
const types = [
  '全部文件',
  '图片',
  '视频',
  '音频',
  '网页',
  'PDF',
  '文档',
  '演示文稿',
  '表格',
  '文本',
  'Markdown',
  '代码',
  '数据',
  '压缩包',
  '设计',
  '字体',
  '其他',
]
const index = new WeakMap<Line, Dict[]>()
function resources(line: Line) {
  if (line.live || !/(?:https?:\/\/|www\.)/i.test(line.text)) return line.files ?? []
  const known = index.get(line)
  if (known) return known
  const files = [...(line.files ?? [])]
  const found = new Set<string>()
  const text = line.text.replace(/^\s*(?:\x60{3}|~{3})[^\n]*\n[\s\S]*?^(?:\x60{3}|~{3})\s*$/gm, '')
  for (const m of text.matchAll(
    /(?:\[([^\]\n]{1,160})\]\()?((?:https?:\/\/|www\.)[^\s<>"\x60)\]，。！？、；（）]+)/gi,
  )) {
    try {
      const url = webUrl((m[1] ? m[2] : bareAddress(m[2])).replace(/[.,;!?]+$/, ''))
      if (!url || found.has(url.href)) continue
      found.add(url.href)
      files.push({ name: url.href, title: m[1] || url.hostname + url.pathname, web: true })
    } catch {}
  }
  index.set(line, files)
  return files
}
function category(file: Dict) {
  if (file.web || /\.html?$/i.test(file.name) || /^text\/html/i.test(file.mime)) return '网页'
  return {
    web: '网页',
    image: '图片',
    video: '视频',
    audio: ui('音频'),
    pdf: 'PDF',
    word: ui('文档'),
    slides: ui('演示文稿'),
    sheet: ui('表格'),
    csv: ui('表格'),
    text: ui('文本'),
    markdown: 'Markdown',
    code: ui('代码'),
    data: ui('数据'),
    archive: ui('压缩包'),
    design: ui('设计'),
    font: ui('字体'),
    file: ui('其他'),
  }[identity(file).type]
}
function section(name: string) {
  return name === '网页' ? '网页' : name === '图片' || name === '视频' ? '媒体' : '文件'
}
function timestamp(value: unknown) {
  const n = Number(value)
  if (Number.isFinite(n)) return n > 0 && n < 1e12 ? n * 1000 : n
  return typeof value === 'string' ? Date.parse(value) || 0 : 0
}
function dayStart(days = 0) {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - days)
  return d.getTime()
}
function relative(t: number) {
  if (!t) return ''
  const mins = Math.floor((Date.now() - t) / 60000)
  if (mins < 1) return ui('刚刚')
  if (mins < 60) return mins + ui(' 分钟')
  if (mins < 1440) return Math.floor(mins / 60) + ui(' 小时')
  const d = new Date(t)
  return d.toLocaleDateString(locale, { month: 'short', day: 'numeric' })
}
function groupFiles(
  lines: Line[],
  query: string,
  tab: string,
  order: string,
  sort: string,
  range: string,
  type: string,
  favorites: Set<string>,
  onlyStars: boolean,
) {
  const rows: Entry[] = []
  const today = dayStart(),
    yesterday = dayStart(1),
    week = dayStart((new Date().getDay() + 6) % 7),
    recent = dayStart(6)
  const q = query.trim().toLowerCase()
  for (const line of [...lines].reverse()) {
    resources(line).forEach((file, i) => {
      if (
        q &&
        ![file.name, file.title].some((s) =>
          String(s || '')
            .toLowerCase()
            .includes(q),
        )
      )
        return
      const categoryName = category(file)
      if (tab !== '全部' && section(categoryName) !== tab) return
      if (type !== types[0] && categoryName !== type) return
      const at = timestamp(file.created_at) || timestamp(line.time)
      if (
        (range === dates[1] && at < today) ||
        (range === dates[2] && at < recent) ||
        (range === dates[3] && (!at || at >= recent))
      )
        return
      const id = JSON.stringify([line.side, line.requestId || line.id, file.attachment_id || file.name, i])
      if (onlyStars && !favorites.has(id)) return
      rows.push({ line, file, at, id })
    })
  }
  const direction = order === '降序' ? -1 : 1
  rows.sort(
    (a, b) => direction * (sort === '名称' ? collator.compare(a.file.name, b.file.name) : a.at - b.at),
  )
  const groups = new Map<string, Entry[]>()
  for (const row of rows) {
    const t = row.at
    const key =
      sort === '名称'
        ? ui('按名称')
        : !t
          ? ui('会话文件')
          : t >= today
            ? ui('今天')
            : t >= yesterday
              ? ui('昨天')
              : t >= week
                ? ui('本周')
                : ui('更早')
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key)!.push(row)
  }
  return groups
}

function Popup({ children, sub = false }: { children: ReactNode; sub?: boolean }) {
  return (
    <Menu.Portal>
      <Menu.Positioner
        className="libraryPosition"
        side={sub ? 'left' : 'bottom'}
        align={sub ? 'start' : 'end'}
        sideOffset={sub ? 4 : 2}
        collisionPadding={{ top: 56, left: 8, right: 8, bottom: 8 }}
      >
        <Menu.Popup className={'libraryMenu' + (sub ? ' sub' : '')}>{children}</Menu.Popup>
      </Menu.Positioner>
    </Menu.Portal>
  )
}
function Choices({ values, value, set }: { values: string[]; value: string; set: (v: string) => void }) {
  return (
    <Menu.RadioGroup value={value} onValueChange={set}>
      {values.map((label) => (
        <Menu.RadioItem closeOnClick className="libraryChoice" key={label} value={label}>
          {ui(label)}
          <Menu.RadioItemIndicator>
            <Check size={15} />
          </Menu.RadioItemIndicator>
        </Menu.RadioItem>
      ))}
    </Menu.RadioGroup>
  )
}
function Submenu({ label, summary, children }: { label: string; summary?: string; children: ReactNode }) {
  return (
    <Menu.SubmenuRoot>
      <Menu.SubmenuTrigger className="libraryChoice" openOnHover delay={80}>
        {label}
        <span>{summary && ui(summary)}</span>
        <ChevronRight size={15} />
      </Menu.SubmenuTrigger>
      <Popup sub>{children}</Popup>
    </Menu.SubmenuRoot>
  )
}

function Picture({ entry, large = false, w, b }: Props & { entry: Entry; large?: boolean }) {
  const { file } = entry
  const video = kind(file) === 'video'
  const { src, broken } = useThumbnail(w, b, file)
  return (
    <span className={'libraryPicture' + (large ? ' large' : '')}>
      {src ? (
        <img decoding="async" draggable={false} src={src} alt="" onError={broken} />
      ) : (
        <DocIcon file={file} />
      )}
      {video && (
        <i>
          <Play size={large ? 14 : 10} fill="currentColor" />
        </i>
      )}
    </span>
  )
}

function FilePeek({ entry, w, b }: Props & { entry: Entry }) {
  const { line, file, at } = entry
  const author = line.side === 'user' ? undefined : b.members ? w.bots.find((x) => x.id === line.actor) : b
  const d = new Date(at)
  const when = at
    ? (at >= dayStart() ? ui('今天') : d.toLocaleDateString(locale)) +
      ' ' +
      d.getHours() +
      ':' +
      String(d.getMinutes()).padStart(2, '0')
    : ''
  return (
    <PreviewCard.Portal>
      <PreviewCard.Positioner
        className="libraryPosition"
        side="top"
        align="start"
        sideOffset={6}
        collisionPadding={12}
      >
        <PreviewCard.Popup className="filePeek">
          {['image', 'video'].includes(kind(file)) && <Picture w={w} b={b} entry={entry} large />}
          <div>
            <small>
              {[file.web ? ui('网页链接') : identity(file).description, bytesLabel(file.size)]
                .filter(Boolean)
                .join(' · ')}
            </small>
            <FileName name={file.title || file.name} />
            <footer>
              {author && <Face w={w} b={author} size={16} />}
              <span>
                {[line.side === 'user' ? ui('我') : author?.name || line.name || b.name, when]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            </footer>
          </div>
        </PreviewCard.Popup>
      </PreviewCard.Positioner>
    </PreviewCard.Portal>
  )
}
function LibraryRow({
  w,
  b,
  entry,
  starred,
  toggle,
}: Props & { entry: Entry; starred: boolean; toggle: () => void }) {
  const { file, line, at } = entry
  const k = kind(file)
  const readable = canRead(w, b, file)
  const preview = readable && !['archive', 'file'].includes(k)
  const [peek, show] = useState(false)
  const locate = () => {
    w.focusLine = { bot: b.id, line: line.id }
    w.emit()
  }
  return (
    <div className="libraryRow" data-starred={starred}>
      <PreviewCard.Root open={peek} onOpenChange={show}>
        <PreviewCard.Trigger
          delay={380}
          closeDelay={60}
          className="libraryOpen"
          render={
            <button
              type="button"
              onClick={(e) => {
                show(false)
                if (file.web) void window.hermes.openWeb(file.name).catch(w.handle)
                else if (preview)
                  w.previewAttachment?.({
                    line,
                    file,
                    autoplay: k === 'video',
                    origin: previewOrigin(e.currentTarget),
                  })
                else locate()
              }}
            />
          }
        >
          {file.web ? (
            <Globe className="webIcon" size={23} />
          ) : k === 'image' || k === 'video' ? (
            <Picture entry={entry} w={w} b={b} />
          ) : (
            <DocIcon file={file} />
          )}
          <FileName name={file.title || file.name} tooltip={false} />
        </PreviewCard.Trigger>
        <FilePeek w={w} b={b} entry={entry} />
      </PreviewCard.Root>
      <div className="libraryActions">
        <small>{relative(at)}</small>
        <Menu.Root
          modal={false}
          onOpenChange={(open) => {
            if (open) show(false)
          }}
        >
          <Menu.Trigger aria-label={ui('更多操作 ') + file.name}>
            <Ellipsis size={15} />
          </Menu.Trigger>
          <Popup>
            <Menu.Item className="libraryChoice" onClick={locate}>
              <LocateFixed size={15} />
              {ui('定位到消息')}
            </Menu.Item>
            {file.web && (
              <Menu.Item
                className="libraryChoice"
                onClick={() =>
                  window.hermes
                    .copyText(file.name)
                    .then(() => w.notify(ui('已复制链接')))
                    .catch(w.handle)
                }
              >
                <Copy size={15} />
                {ui('复制链接')}
              </Menu.Item>
            )}
            {readable && (
              <Menu.Item className="libraryChoice" onClick={() => downloadFile(w, b, file).catch(w.handle)}>
                <Download size={15} />
                {ui('下载原文件')}
              </Menu.Item>
            )}
          </Popup>
        </Menu.Root>
        <button
          className="libraryStar"
          aria-pressed={starred}
          aria-label={(starred ? ui('取消收藏 ') : ui('在本机收藏 ')) + file.name}
          data-tip={starred ? ui('取消收藏') : ui('在本机收藏')}
          onClick={toggle}
        >
          <Star size={15} fill={starred ? 'currentColor' : 'none'} />
        </button>
      </div>
    </div>
  )
}

export function Library({ w, b }: Props) {
  // A streaming text delta leaves the file list unchanged.
  return (
    <Files
      w={w}
      b={b}
      lines={w.chat.lines}
      loading={w.chat.loading}
      more={!!w.chat.older}
      older={w.loadingOlder(b.id)}
    />
  )
}
const Files = memo(
  function Files({
    w,
    b,
    lines,
    loading,
    more,
    older,
  }: Props & { lines: Line[]; loading?: boolean; more: boolean; older: boolean }) {
    useLanguage()
    const storageKey = 'hermesbot.fileStars.' + JSON.stringify([w.url, w.username, b.id])
    const [favorites, save] = useState<Set<string>>(() => {
      try {
        return new Set(JSON.parse(localStorage.getItem(storageKey) || '[]'))
      } catch {
        return new Set()
      }
    })
    const [onlyStars, filterStars] = useState(false)
    const [q, query] = useState(''),
      [selected, select] = useState(tabs[0]),
      [sort, sortBy] = useState('日期'),
      [order, direction] = useState('降序'),
      [range, filter] = useState(dates[0]),
      [selectedType, byType] = useState(types[0])
    const present = new Set(lines.flatMap((line) => resources(line).map(category)))
    const available = tabs.filter((name) => name === tabs[0] || [...present].some((t) => section(t) === name))
    const tab = available.includes(selected) ? selected : tabs[0]
    const type = present.has(selectedType) ? selectedType : types[0]
    const [, refresh] = useState(0)
    useEffect(() => {
      const timer = setInterval(() => refresh((n) => n + 1), 60000)
      return () => clearInterval(timer)
    }, [])
    const groups = groupFiles(lines, q, tab, order, sort, range, type, favorites, onlyStars)
    const filtered = range !== dates[0] || type !== types[0] || onlyStars
    const changeTab = (next: string) => {
      select(next)
      byType(types[0])
    }
    function toggleStar(id: string) {
      const next = new Set(favorites)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      try {
        localStorage.setItem(storageKey, JSON.stringify([...next]))
        save(next)
      } catch {
        w.notify(ui('无法在本机保存收藏'))
      }
    }
    return (
      <div className="libraryPane">
        <div className="fileSearch">
          <Search size={15} />
          <input
            aria-label={ui('搜索资料库')}
            placeholder={ui('搜索')}
            value={q}
            onChange={(e) => query(e.target.value)}
          />
          {q && (
            <button aria-label={ui('清空搜索')} onClick={() => query('')}>
              <X size={14} />
            </button>
          )}
        </div>
        {present.size > 0 && (
          <div className="libraryBar">
            {available.map((name) => (
              <button
                className="libraryTab"
                key={name}
                aria-pressed={tab === name}
                onClick={() => changeTab(name)}
              >
                {ui(name)}
              </button>
            ))}
            <Menu.Root modal={false}>
              <Menu.Trigger
                className="libraryFilter"
                data-filtered={filtered}
                aria-label={ui('筛选文件')}
                data-tip={ui('排序和筛选')}
              >
                <ListFilter size={16} />
              </Menu.Trigger>
              <Popup>
                <Submenu label={ui('排序方式')} summary={sort}>
                  <Choices values={['日期', '名称']} value={sort} set={sortBy} />
                </Submenu>
                <Submenu label={ui('顺序')} summary={order}>
                  <Choices values={['降序', '升序']} value={order} set={direction} />
                </Submenu>
                <Submenu label={ui('筛选条件')} summary={range !== dates[0] ? range : undefined}>
                  <Choices values={dates} value={range} set={filter} />
                  <Menu.Separator className="libraryDivider" />
                  <Menu.CheckboxItem
                    closeOnClick
                    className="libraryChoice"
                    checked={onlyStars}
                    onCheckedChange={filterStars}
                  >
                    {ui('仅看收藏')}
                    <Menu.CheckboxItemIndicator>
                      <Check size={15} />
                    </Menu.CheckboxItemIndicator>
                  </Menu.CheckboxItem>
                </Submenu>
                <Submenu label={ui('文件类型')} summary={type !== types[0] ? type : undefined}>
                  <Choices
                    values={types.filter((t) => t === types[0] || present.has(t))}
                    value={type}
                    set={(next) => {
                      byType(next)
                      select(tabs[0])
                    }}
                  />
                </Submenu>
              </Popup>
            </Menu.Root>
          </div>
        )}
        {filtered && (
          <button
            className="libraryClear"
            onClick={() => {
              filter(dates[0])
              byType(types[0])
              filterStars(false)
            }}
          >
            {[range !== dates[0] && range, type !== types[0] && type, onlyStars && ui('仅看收藏')]
              .filter(Boolean)
              .map((v) => ui(String(v)))
              .join(' · ')}{' '}
            <X size={13} />
          </button>
        )}
        {[...groups].map(([key, items]) => {
          return (
            <section key={key}>
              <h4>{key}</h4>
              <div className="fileGroup">
                {items.map((entry) => (
                  <LibraryRow
                    key={entry.id}
                    w={w}
                    b={b}
                    entry={entry}
                    starred={favorites.has(entry.id)}
                    toggle={() => toggleStar(entry.id)}
                  />
                ))}
              </div>
            </section>
          )
        })}
        {more && (
          <button className="historyMore" disabled={loading || older} onClick={() => void w.older(b.id, 500)}>
            {older ? ui('正在加载更早的消息…') : ui('查看更早的资料')}
          </button>
        )}
        {!more && !groups.size && (
          <p className="quietStatus">
            {w.chat.loading
              ? ui('正在同步会话…')
              : q || filtered || tab !== tabs[0]
                ? ui('没有匹配的文件')
                : ui('当前会话暂无文件')}
          </p>
        )}
      </div>
    )
  },
  (a, b) =>
    a.w === b.w &&
    a.b === b.b &&
    a.more === b.more &&
    a.older === b.older &&
    a.loading === b.loading &&
    a.lines.length === b.lines.length &&
    a.lines.every(
      (line, i) => line === b.lines[i] || (!resources(line).length && !resources(b.lines[i]).length),
    ),
)
