import { ui } from './i18n/index.ts'
import { visiblePreview } from './gateway/notifications'
import { integrations } from './gateway/catalog'
import { useLayoutEffect, useEffect, useState, useRef, type ReactNode } from 'react'
import {
  Cpu,
  Mic,
  Bell,
  History,
  Server,
  SlidersHorizontal,
  Info,
  Sun,
  Moon,
  Monitor,
  ShieldCheck,
  Settings,
  UserRound,
  ChartNoAxesColumn,
  Bot as BotIcon,
  Vault,
  Keyboard,
  LayoutGrid,
  BellDot,
  RotateCw,
  Users,
  Plus,
  Search,
  EyeOff,
  ChevronRight,
  Check,
  Plug,
  LoaderCircle,
} from 'lucide-react'
import { Face, Modal, type Show, type Panel } from './components'
import type { Workspace } from './gateway/model'
import type { Bot, Dict } from './types'
import { clean } from './gateway/protocol'
export type Theme = 'system' | 'light' | 'dark'
export const themes: [Theme, string, ReactNode][] = [
  ['system', '系统', <Monitor />],
  ['light', '浅色', <Sun />],
  ['dark', '深色', <Moon />],
]
export function useTheme() {
  const [value, set] = useState<Theme>(() => (localStorage.getItem('hermesbot.theme') as Theme) || 'dark')
  useLayoutEffect(() => {
    const media = matchMedia('(prefers-color-scheme: dark)')
    const sync = () => {
      const v = (localStorage.getItem('hermesbot.theme') as Theme) || 'dark'
      const dark = v === 'dark' || (v === 'system' && media.matches)
      set(dark ? 'dark' : 'light')
      document.documentElement.dataset.theme = dark ? 'dark' : 'light'
      window.hermes.setTheme(dark)
    }
    sync()
    media.addEventListener('change', sync)
    window.addEventListener('storage', sync)
    window.addEventListener('bot-theme', sync)
    return () => {
      media.removeEventListener('change', sync)
      window.removeEventListener('storage', sync)
      window.removeEventListener('bot-theme', sync)
    }
  }, [])
  return value
}
export function theme(v: Theme) {
  localStorage.setItem('hermesbot.theme', v)
  window.dispatchEvent(new Event('bot-theme'))
}
export const pages: [Panel, string, ReactNode][] = [
  ['settings', '通用', <Settings />],
  ['account', '账户', <UserRound />],
  ['usage', '用量', <ChartNoAxesColumn />],
  ['bots', 'Bot', <BotIcon />],
  ['permissions', '权限', <ShieldCheck />],
  ['vault', '保险库', <Vault />],
  ['models', '模型', <Cpu />],
  ['voice', '语音', <Mic />],
  ['notifications', '通知', <Bell />],
  ['sessions', '会话', <History />],
  ['gateway', '网关与系统', <Server />],
  ['advanced', '高级设置', <SlidersHorizontal />],
  ['about', '关于', <Info />],
]
type Item = { title: string; note?: string; part: string; icon: ReactNode; run: () => void; chosen?: boolean }
const norm = (v: string) => v.toLocaleLowerCase().replace(/\s/g, '')
const plain = (s: string) =>
  s
    .replace(/<\/?(?:mark|b|em)>/gi, '')
    .replace(/\s+/g, ' ')
    .trim()
function relative(time?: number) {
  if (!time) return ''
  const t = (Date.now() - time * (time < 1e12 ? 1000 : 1)) / 60000
  return t < 1
    ? ui('刚刚')
    : t < 60
      ? Math.floor(t) + ui(' 分钟前')
      : t < 1440
        ? Math.floor(t / 60) + ui(' 小时前')
        : t < 43200
          ? Math.floor(t / 1440) + ui(' 天前')
          : Math.floor(t / 43200) + ui(' 个月前')
}
export function Palette({ w, show, close }: { w: Workspace; show: Show; close: () => void }) {
  const [input, setInput] = useState(''),
    [index, select] = useState(0),
    [plugins, setPlugins] = useState<Dict[]>([]),
    [hits, setHits] = useState<Dict[]>([]),
    [loading, setLoading] = useState(false)
  const query = input.trim(),
    q = norm(query),
    list = useRef<HTMLDivElement>(null)
  const current = localStorage.getItem('hermesbot.theme') || 'dark'
  const active = w.bot,
    r = w.roster,
    profile = active?.members ? 'default' : active?.id || 'default'
  const matches = (...words: string[]) => words.some((x) => norm(x).includes(q))
  useEffect(() => {
    if (w.demo || !q) return
    let live = true
    const timer = setTimeout(async () => {
      setLoading(true)
      const catalog = integrations(w, profile)
        .then((d) => {
          if (live) setPlugins(d)
        })
        .catch(() => {})
      const pending = r.visible.filter((b) => b.conversationId && !b.members)
      const found: Dict[] = []
      async function worker() {
        while (live && pending.length) {
          const b = pending.shift()!
          try {
            const res = await window.hermes.search(b.id, query)
            for (const hit of res)
              if (
                visiblePreview(String(hit.snippet || ''), hit) &&
                [hit.session_id, hit.lineage_root, hit.id].some(
                  (s) => s && (s === b.conversationId || s === b.resolvedId),
                )
              )
                found.push({ ...hit, bot: b.id })
          } catch {}
        }
      }
      await Promise.all([catalog, worker(), worker()])
      if (live) {
        setHits(found)
        setLoading(false)
      }
    }, 240)
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [w, profile, query])
  const items: Item[] = []
  const open = (b: Bot, line?: string) => {
    if (line === undefined) w.focusLine = undefined
    else w.focusLine = { bot: b.id, line, query }
    if (r.state.hidden.includes(b.id)) r.flag('hidden', b.id, false)
    w.select(b)
    close()
  }
  for (const b of w.bots)
    if (matches(b.name, b.section, b.id))
      items.push({
        part: 'Bot',
        title: b.name,
        note: r.state.hidden.includes(b.id) ? ui('已隐藏 · 打开并恢复') : undefined,
        icon: <Face w={w} b={b} size={33} />,
        run: () => open(b),
      })
  const add = (
    title: string,
    icon: ReactNode,
    run: () => void,
    note?: string,
    part = ui('操作'),
    chosen?: boolean,
  ) => {
    if (matches(title, note || '', part)) items.push({ title, icon, run, note, part, chosen })
  }
  add(ui('新建 Bot'), <Plus />, () => show('create'))
  add(ui('创建群聊'), <Users />, () => show('group'))
  if (active)
    add(
      r.isUnread(active) ? ui('标为已读') : ui('标为未读'),
      <BellDot />,
      () => {
        r.flag('unread', active.id, !r.isUnread(active))
        close()
      },
      ui('当前 Bot'),
    )
  add(ui('键盘快捷键'), <Keyboard />, () => show('help'), ui('帮助'))
  add(
    ui('连接应用'),
    <LayoutGrid />,
    () => {
      w.appArea = 'apps'
      w.appFilter = ''
      show('apps', active)
    },
    ui('应用、MCP 服务和消息渠道'),
  )
  add(
    'Hermes Market',
    <Plug />,
    () => {
      w.appArea = 'plugins'
      w.appFilter = ''
      show('apps', active)
    },
    ui('插件和技能'),
  )
  add(ui('检查更新'), <RotateCw />, () => show('version'), ui('更新'))
  if (r.state.hidden.length) add(ui('已隐藏的 Bot'), <EyeOff />, () => show('hidden'))
  add(ui('设置'), <Settings />, () => show('settings'), undefined, ui('设置'))
  for (const [p, title, icon] of pages)
    add(ui('设置 › ') + ui(title), icon, () => show(p), undefined, ui('设置'))
  for (const [value, title, icon] of themes)
    add(
      ui('设置 › 外观 › 主题：') + ui(title),
      icon,
      () => {
        theme(value)
        close()
      },
      undefined,
      ui('设置'),
      current === value,
    )
  if (q) {
    for (const plugin of plugins
      .filter((v) => matches(v.name || '', v.slug || '', v.description || ''))
      .slice(0, 8)) {
      items.push({
        part: ui(plugin.category === '技能' ? '技能' : '插件'),
        title: plugin.name,
        icon: <span className="appTile">{plugin.name?.[0] || <Plug />}</span>,
        note: plugin.description,
        run: () => {
          w.appArea = plugin.category === '技能' ? 'skills' : plugin.category === '插件' ? 'plugins' : 'apps'
          w.appFilter = plugin.name
          show('apps', active)
        },
      })
    }
    for (const b of r.visible) {
      const local =
        w.chats[b.id]?.lines
          .filter((l) => matches(l.text))
          .slice(-8)
          .reverse() || []
      const append = (text: string, user: boolean, time?: number, id = '') => {
        const value = plain(text),
          start = Math.max(0, value.toLowerCase().indexOf(query.toLowerCase()) - 18)
        items.push({
          part: ui('消息'),
          title: (start ? '…' : '') + value.slice(start, start + 130),
          icon: <Face w={w} b={b} size={32} />,
          note: [user ? ui('你发给 ') + b.name : b.name + ui(' 发给你'), relative(time)]
            .filter(Boolean)
            .join(' · '),
          run: () => open(b, id),
        })
      }
      for (const l of local) append(l.text, l.side === 'user', l.time, l.id)
      if (!local.length) {
        const hit = hits.find((h) => h.bot === b.id)
        if (hit?.snippet) append(hit.snippet, hit.role === 'user', hit.last_active || hit.session_started)
        else if (b.preview && matches(b.preview)) append(b.preview, false, b.updated)
      }
    }
  }
  function jump(i: number) {
    select(i)
    list.current?.querySelector('[data-index="' + i + '"]')?.scrollIntoView({ block: 'nearest' })
  }
  return (
    <Modal cls="palette" title={ui('搜索')} close={close}>
      <div className="search">
        <Search size={18} />
        <input
          autoFocus
          role="combobox"
          aria-label={ui('搜索 Bot、聊天、设置')}
          aria-expanded
          aria-controls="palette-list"
          aria-activedescendant={'result-' + index}
          placeholder={ui('搜索 Bot、聊天、设置…')}
          value={input}
          onChange={(e) => {
            setInput(e.target.value)
            select(0)
            setHits([])
            setLoading(false)
            if (list.current) list.current.scrollTop = 0
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || !items.length) return
            if (e.key === 'Enter') {
              e.preventDefault()
              items[index]?.run()
            }
            if (['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
              e.preventDefault()
              jump(
                e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? items.length - 1
                    : (index + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length,
              )
            }
          }}
        />
        {loading && <LoaderCircle className="spin" size={15} />}
      </div>
      <div id="palette-list" role="listbox" ref={list} className="results">
        {items.map((item, i) => (
          <div key={item.part + i + item.title}>
            {items[i - 1]?.part !== item.part && <h4>{item.part}</h4>}
            <button
              data-index={i}
              id={'result-' + i}
              role="option"
              aria-selected={index === i}
              tabIndex={-1}
              onMouseMove={() => select(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={item.run}
            >
              <div className="resultIcon">{item.icon}</div>
              <div className="match">
                <strong>
                  {item.title.split(' › ').map((s, j, arr) => (
                    <span key={j}>
                      {s}
                      {j < arr.length - 1 && <ChevronRight size={13} />}
                    </span>
                  ))}
                </strong>
                {item.note && <small>{item.note}</small>}
              </div>
              {item.chosen && <Check size={14} />}
            </button>
          </div>
        ))}
        {!items.length && <p>{loading ? ui('正在查找…') : ui('没有匹配的结果')}</p>}
      </div>
    </Modal>
  )
}
