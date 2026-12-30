import { ui, locale } from './i18n/index.ts'
import { useState, useEffect, useMemo, useRef, useLayoutEffect, type CSSProperties } from 'react'
import { motion } from 'motion/react'
import {
  ArrowUpRight,
  ArrowLeft,
  ChevronRight,
  ChevronDown,
  Search,
  Plug,
  Store,
  RefreshCw,
  Plus,
  Boxes,
  BookMarked,
  LayoutGrid,
  Server,
  MessageCircle,
  Users,
  Check,
  SlidersHorizontal,
  Link2,
  X,
  CloudOff,
} from 'lucide-react'
import './directory.css'
import { Face, Modal } from './components'
import { Resources, providerCanDisconnect, type DirectoryControls } from './AgentResources'
import { Dropdown } from './Dropdown'
import { directoryActions } from './directoryActions'
import { useDirectory } from './useDirectory'
import { DirectorySetup } from './DirectorySetup'
import { normalized, rows, isEnabled, isConnected, type Area, type Item } from './gateway/directory'

import type { Workspace } from './gateway/model'
import type { Dict, Bot } from './types'
const all = '全部'
type State = {
  query: string
  category: string
  source: string
  sort: string
  manage: boolean
  offset: number
}
const initial = (query = ''): State => ({
  query,
  category: all,
  source: '所有来源',
  sort: '推荐排序',
  manage: false,
  offset: 0,
})
const names: Record<Area, string> = { apps: '应用', plugins: '插件', skills: '技能' }
const icons = {
  plugin: Boxes,
  skill: BookMarked,
  channel: MessageCircle,
  pair: Users,
  mcp: Server,
  app: Plug,
  account: Users,
  provider: Link2,
}
function Mark({ x, meta }: { x: Item; meta: Dict }) {
  const key = normalized(x.slug),
    brand = [
      key,
      normalized(x.name),
      key.replace(/mcp$/, ''),
      ...x.slug
        .toLowerCase()
        .split(/[-_]/)
        .filter((s) => s.length > 2),
    ]
      .map((k) => meta.brands?.[k])
      .find(Array.isArray)
  const shades = ['#5984f4', '#9872e8', '#ea8c43', '#25aa8a', '#da607e', '#4889a8', '#c475bf', '#cc6b48']
  const hue = shades[Array.from(x.slug).reduce((a, v) => a + v.charCodeAt(0), 0) % shades.length]
  const Icon = icons[x.kind]
  const word = Array.from(x.name.trim())[0]?.toUpperCase()
  return (
    <span
      className="hubMark"
      data-logo={!!brand}
      style={{ '--mark': hue } as CSSProperties}
      aria-hidden="true"
    >
      {brand?.[0] === 'png' ? (
        <img src={brand[1]} alt="" />
      ) : brand ? (
        <svg viewBox="0 0 24 24" fill={'#' + brand[0]}>
          <path d={brand[1]} />
        </svg>
      ) : x.kind === 'app' && word ? (
        word
      ) : (
        <Icon size={20} strokeWidth={1.8} />
      )}
    </span>
  )
}
function RecordRow({ x, meta, view }: { x: Item; meta: Dict; view: (x: Item) => void }) {
  const text = x.description || [ui(x.category), ui(x.source)].filter(Boolean).join(' · ')
  return (
    <button className="hubRow" onClick={() => view(x)} data-tip={x.name}>
      <Mark x={x} meta={meta} />
      <span className="hubCopy">
        <b>{x.name}</b>
        <small>{text}</small>
      </span>
      <span className="hubState" data-on={x.managed}>
        {x.managed && ['已连接', '已启用', '已登录'].includes(x.status) && <Check size={12} />}
        {ui(x.status)}
      </span>
    </button>
  )
}
type Share = {
  w: Workspace
  b: Bot
  area: Area
  revision: number
  refresh: () => void
  controls: DirectoryControls
  state: State
  patch: (s: Partial<State>) => void
  bots: Bot[]
  pick: (id: string) => void
  change: (a: Area) => void
}
function Browser({ w, b, area, revision, refresh, controls, state: s, patch, bots, pick, change }: Share) {
  const { items, meta, pending, issues, sync, sources, search, scanning, problem, request, cursor } =
    useDirectory(w, b.id, area, revision)
  const market = area !== 'apps'
  const [selected, view] = useState<Item>(),
    [limit, more] = useState(60)
  const [auth, start] = useState<{ result: Dict; slug: string }>()
  const [status, notify] = useState('')
  const scroller = useRef<HTMLDivElement>(null),
    searchBox = useRef<HTMLInputElement>(null)
  const action = directoryActions(w, b.id, controls, (result, slug) => start({ result, slug }))
  const active =
    selected &&
    (items.find((item) => item.id === selected.id) ||
      items.find((item) => item.installed?.path && item.installed.path === selected.installed?.path))
  const current = active || selected
  const managed = useMemo(() => items.filter((x) => x.managed), [items])
  const connected = market ? managed.filter((x) => !x.installed?.global) : managed.filter(isConnected)
  const pool = s.manage ? managed : items
  const categories = useMemo(() => [...new Set(pool.map((x) => x.category))], [pool])
  const sourceOptions = useMemo(() => [...new Set(pool.map((x) => x.source).filter(Boolean))].sort(), [pool])
  const q = s.query.trim().toLowerCase()
  const matches = useMemo(() => {
    const words = q.split(/\s+/)
    const result = pool.filter(
      (x) =>
        (s.category === all || s.category === x.category) &&
        (s.source === '所有来源' || s.source === x.source) &&
        words.every(
          (k) =>
            x.search.includes(k) ||
            ui(x.category).toLowerCase().includes(k) ||
            ui(x.source).toLowerCase().includes(k),
        ),
    )
    return result.sort((a, b) => {
      if (s.sort === '名称排序') return a.name.localeCompare(b.name, locale)
      if (s.sort === '最近更新')
        return String(b.raw.updatedAt || b.raw.addedAt || '').localeCompare(
          a.raw.updatedAt || a.raw.addedAt || '',
        )
      if (q) {
        const score = (x: Item) =>
          [x.name, x.slug].some((n) => n.toLowerCase() === q) ? 0 : x.name.toLowerCase().includes(q) ? 1 : 2
        const diff = score(a) - score(b)
        if (diff) return diff
      }
      return a.rank - b.rank
    })
  }, [pool, q, s.category, s.source, s.sort, locale])
  const byType = s.manage && !market && !q && s.category === all
  const grouped = !s.manage && !q && s.category === all && s.source === '所有来源' && s.sort === '推荐排序'
  const groups = useMemo(() => {
    if (!grouped && !byType) return []
    const map = new Map<string, Item[]>()
    for (const row of matches) {
      const label = byType
        ? (
            {
              app: ui('应用账号'),
              mcp: ui('MCP 服务'),
              pair: ui('用户配对'),
              channel: ui('消息渠道'),
              provider: ui('模型服务'),
            } as Record<string, string>
          )[row.kind]
        : row.category
      let list = map.get(label)
      if (!list) {
        list = []
        map.set(label, list)
      }
      list.push(row)
    }
    return Array.from(map)
  }, [matches, grouped, byType])
  const reset = (value: Partial<State>) => {
    view(undefined)
    patch({ offset: 0, ...value })
    more(60)
    scroller.current?.scrollTo(0, 0)
  }
  function open(x: Item) {
    patch({ offset: scroller.current?.scrollTop || 0 })
    view(x)
    notify('')
  }
  function back() {
    if (selected) {
      view(undefined)
      notify('')
    } else reset({ ...initial(), manage: false })
  }
  useLayoutEffect(() => {
    if (scroller.current) scroller.current.scrollTop = selected ? 0 : s.offset
  }, [selected])
  useEffect(() => {
    if (!auth) return
    const { result, slug } = auth
    const target = rows(result.targets).find((t) => t.name === slug) || result.targets?.[0]
    let live = true,
      timer: number
    const owner = { type: 'account' },
      params = { profile: b.id, owner, op_id: result.op_id }
    const poll = async () => {
      if (!live) return
      if (Date.now() > deadline) {
        start(undefined)
        notify(ui('授权已超时，请重试'))
        return
      }
      try {
        const r = await w.rpc('connectors.operation.status', params)
        if (!live) return
        const t = rows(r.targets).find((x) => x.name === slug) || r.targets?.[0]
        if (
          t?.state === 'connected' ||
          r.settled ||
          ['expired', 'skipped', 'failed', 'not_connected'].includes(t?.state)
        ) {
          start(undefined)
          notify(t?.state === 'connected' ? ui('账号已连接') : t?.detail || ui('授权未完成'))
          refresh()
          return
        }
      } catch {
        if (live) {
          start(undefined)
          notify(ui('未能确认授权状态，请完成后刷新。'))
        }
        return
      }
      timer = window.setTimeout(poll, 2200)
    }
    const deadline = result.deadline_at ? result.deadline_at * 1000 : Date.now() + 5 * 60 * 1000
    if (result.op_id) timer = window.setTimeout(poll, 1800)
    if (!target?.connect_url) notify(target?.instructions || result.note || ui('等待服务商授权'))
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [auth, b.id])
  const row = (x: Item) => <RecordRow key={x.id} x={x} view={open} meta={meta} />
  function section(label: string, list: Item[], browse?: () => void) {
    if (!list.length) return null
    return (
      <section className="hubSection" key={label}>
        <div className="hubHeading">
          <strong>{ui(label)}</strong>
          {browse && (
            <button onClick={browse}>
              {ui('查看全部')}
              <ChevronRight size={13} />
            </button>
          )}
        </div>
        <div className="catalog hubRows">{list.map(row)}</div>
      </section>
    )
  }
  const sub = !!current || s.manage
  const areaTitle = market ? 'Hermes Market' : ui('连接')
  const manageName = market ? ui('管理已安装') + ui(names[area]) : ui('管理连接')
  const add = area === 'apps' ? controls.addMcp : area === 'plugins' ? controls.addPlugin : controls.skillMenu
  const addTitle =
    area === 'apps' ? ui('添加 MCP 服务') : area === 'plugins' ? ui('从仓库安装插件') : ui('添加技能')
  const [hubSource, setHub] = useState('all')
  const menuSources = [
    { value: 'all', label: ui('搜索所有技能源') },
    ...sources
      .filter((x) => x.searchable !== false && x.id !== 'all')
      .map((x) => ({ label: x.label || x.id, value: x.id })),
  ]
  const lookup = (append = false) =>
    search({ q: s.query.trim(), source: hubSource, ...(append ? { cursor } : {}) })
  const accounts = current?.accounts || []
  const target = auth?.result.targets?.find((x: Dict) => x.name === auth.slug) || auth?.result.targets?.[0]
  const url = target?.connect_url
  const listTitle = s.manage
    ? manageName
    : q
      ? ui('搜索结果')
      : s.category === all
        ? ui(names[area])
        : ui(s.category)
  return (
    <>
      <div className="hubHeader">
        <div className="hubLine">
          {sub ? (
            <button className="hubBack" onClick={back}>
              <ArrowLeft size={16} />
              {selected && s.manage ? manageName : areaTitle}
            </button>
          ) : (
            <div className="hubTabs">
              {(['apps', 'plugins'] as Area[]).map((id) => {
                const on = (id === 'apps') !== market
                return (
                  <button
                    key={id}
                    aria-pressed={on}
                    onClick={() => {
                      if (!on) change(id)
                    }}
                  >
                    {id === 'apps' ? <Plug size={17} /> : <Store size={17} />}
                    {id === 'apps' ? ui('连接') : 'Hermes Market'}
                    {on && (
                      <motion.i
                        layoutId="hubTab"
                        transition={{ type: 'spring', damping: 32, stiffness: 430 }}
                      />
                    )}
                  </button>
                )
              })}
            </div>
          )}
          {!sub && (
            <button className="hubManage" onClick={() => reset({ ...initial(), manage: true })}>
              <span className="stackMarks">
                {connected.slice(0, 3).map((x) => (
                  <Mark key={x.id} x={x} meta={meta} />
                ))}
              </span>
              <span>
                {market ? ui('已安装') : connected.length ? ui('已连接') : ui('管理连接')}{' '}
                {connected.length || ''}
              </span>
              <ChevronRight size={14} />
            </button>
          )}
          <button
            className="hubReload"
            disabled={pending}
            aria-label={ui('刷新目录')}
            data-tip={ui('刷新目录')}
            onClick={() => {
              notify('')
              refresh()
            }}
          >
            <RefreshCw size={15} className={pending || sync ? 'spin' : ''} />
          </button>
        </div>
        {!current && (
          <>
            <div className="hubFind">
              <Search size={16} />
              <input
                ref={searchBox}
                aria-label={ui('搜索目录')}
                placeholder={
                  market ? ui('搜索{0}、作者或功能', ui(names[area])) : ui('搜索应用、MCP 服务或消息渠道')
                }
                value={s.query}
                onChange={(e) => {
                  search(undefined)
                  reset({ query: e.target.value })
                }}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.nativeEvent.isComposing &&
                    area === 'skills' &&
                    q &&
                    !w.demo &&
                    !s.manage
                  )
                    lookup()
                }}
              />
              {s.query && (
                <button
                  aria-label={ui('清空搜索')}
                  onClick={() => {
                    search(undefined)
                    reset({ query: '' })
                    searchBox.current?.focus()
                  }}
                >
                  <X size={14} />
                </button>
              )}
              <div className="hubOwner">
                <Face w={w} b={b} size={21} />
                <Dropdown
                  compact
                  label={ui('选择智能体')}
                  value={b.id}
                  items={bots.map((bot) => ({ value: bot.id, label: bot.name }))}
                  onChange={pick}
                />
              </div>
            </div>
            <div className="hubLine hubFilters">
              {market && (
                <div className="hubKinds">
                  {(['plugins', 'skills'] as Area[]).map((k) => (
                    <button key={k} onClick={() => change(k)} aria-pressed={area === k}>
                      {k === 'skills' ? <BookMarked size={14} /> : <Boxes size={14} />}
                      {ui(names[k])}
                    </button>
                  ))}
                </div>
              )}
              <div className="hubChips">
                {[all, ...categories.slice(0, market ? 2 : 7)].map((cat) => (
                  <button
                    key={cat}
                    aria-pressed={cat === s.category}
                    onClick={() => reset({ category: cat })}
                  >
                    {ui(cat)}
                  </button>
                ))}
              </div>
              {categories.length > 0 && (
                <Dropdown
                  compact
                  label={ui('全部分类')}
                  className="hubMore"
                  value={s.category}
                  items={[all, ...categories].map((cat) => ({
                    value: cat,
                    label: cat === all ? ui('全部分类') : ui(cat),
                  }))}
                  onChange={(category) => reset({ category })}
                />
              )}
              {market && !!sourceOptions.length && (
                <Dropdown
                  compact
                  label={ui('筛选来源')}
                  value={s.source}
                  items={['所有来源', ...sourceOptions].map((label) => ({ value: label, label: ui(label) }))}
                  onChange={(source) => reset({ source })}
                />
              )}
              <Dropdown
                compact
                iconOnly={<SlidersHorizontal size={15} />}
                className="hubOrder"
                label={ui('排序')}
                value={s.sort}
                items={(market ? ['推荐排序', '名称排序', '最近更新'] : ['推荐排序', '名称排序']).map(
                  (label) => ({ value: label, label: ui(label) }),
                )}
                onChange={(sort) => reset({ sort })}
              />
              {!w.demo && (
                <button className="hubAdd" aria-label={addTitle} data-tip={addTitle} onClick={add}>
                  <Plus size={17} />
                </button>
              )}
            </div>
          </>
        )}
      </div>
      <div
        ref={scroller}
        className="hubScroller"
        onScroll={(e) => {
          const el = e.currentTarget
          if (
            !selected &&
            !byType &&
            (grouped ? limit / 6 < groups.length : limit < matches.length) &&
            el.scrollHeight - el.scrollTop - el.clientHeight < 180
          )
            more((n) => n + 60)
        }}
      >
        <motion.div
          className="hubBody"
          key={current?.id || [area, s.manage, s.category].join('-')}
          initial={{ opacity: 0, y: 5 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.15 }}
        >
          {w.demo && (
            <div className="hubNote">
              <CloudOff size={14} />
              {ui('离线预览 · 登录后可管理连接与安装')}
            </div>
          )}
          {current ? (
            <div className="hubDetail">
              <div className="hubSummary">
                <Mark x={current} meta={meta} />
                <span>
                  <strong>{current.name}</strong>
                  <small>
                    {[ui(current.category), ui(current.source), current.raw.version, b.name]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </span>
                {!w.demo && active && !current.raw.relay_exclusive && (
                  <button
                    className="hubPrimary"
                    disabled={
                      (market && (pending || issues.some((x) => x.startsWith(ui('已安装'))))) ||
                      (!current.managed &&
                        (current.status === '内置' ||
                          (current.raw.provider && !current.raw.provider.actions?.includes('install')))) ||
                      !!current.installed?.revoked ||
                      auth?.slug === current.slug
                    }
                    onClick={() => action.primary(current)}
                  >
                    {current.installed?.legacy
                      ? ui('查看')
                      : current.kind === 'app' && accounts.length
                        ? ui('添加账号')
                        : current.kind === 'app' && current.managed
                          ? ui('重新连接')
                          : current.kind === 'provider' && current.managed
                            ? providerCanDisconnect(current.raw)
                              ? ui('断开授权')
                              : ui('单独登录')
                            : current.kind === 'pair'
                              ? current.raw.request_id
                                ? ui('批准')
                                : ui('撤销')
                              : current.managed
                                ? ui('管理')
                                : ui(current.status)}
                  </button>
                )}
              </div>
              {!active && !pending && (
                <div className="hubNote">
                  {ui('该项目已移除或不再可用。')}
                  <button onClick={back}>{ui('返回列表')}</button>
                </div>
              )}
              {current.description && <p>{current.description}</p>}
              {status && <p role="status">{status}</p>}
              {auth && current.slug === auth.slug && (
                <div className="hubButtons">
                  <span>{ui('等待授权')}</span>
                  {typeof url === 'string' && /^https:\/\//i.test(url) && (
                    <button onClick={() => window.hermes.openWeb(url).catch(w.handle)}>
                      {ui('前往服务商授权')}
                      <ArrowUpRight size={14} />
                    </button>
                  )}
                  {auth.result.op_id && (
                    <button
                      onClick={() =>
                        w
                          .rpc('connectors.operation.wake', {
                            profile: b.id,
                            owner: { type: 'account' },
                            op_id: auth.result.op_id,
                          })
                          .catch(w.handle)
                      }
                    >
                      {ui('我已授权')}
                    </button>
                  )}
                  <button onClick={() => start(undefined)}>{ui('停止等待')}</button>
                </div>
              )}
              {active && !w.demo && (
                <div className="hubButtons">
                  {current.kind === 'app' && (
                    <>
                      <button onClick={() => action.tools(current)}>
                        {ui('工具与权限')}
                        <ChevronRight size={14} />
                      </button>
                      {typeof current.state?.enabled === 'boolean' && (
                        <button onClick={() => action.policy(current)}>
                          {current.state.enabled ? ui('停用连接') : ui('启用连接')}
                        </button>
                      )}
                    </>
                  )}
                  {current.kind === 'skill' &&
                    current.installed &&
                    !current.raw.provider &&
                    !current.installed.revoked && (
                      <button onClick={() => action.toggle(current)}>
                        {isEnabled(current.installed) ? ui('停用技能') : ui('启用技能')}
                      </button>
                    )}
                  {current.kind === 'skill' && current.target && (
                    <button
                      onClick={() =>
                        controls.inspect(async () => {
                          const r = await window.hermes.agentAction(b.id, 'skillPreview', {
                            identifier: current.target,
                          })
                          return {
                            title: current.name,
                            info: r.skill_md || r.preview || r.description || current.description,
                          }
                        })
                      }
                    >
                      {ui('预览技能')}
                    </button>
                  )}
                  {(
                    [
                      [ui('项目主页'), current.raw.repo || current.raw.sourceUrl],
                      [ui('文档'), current.raw.docsUrl || current.raw.docs_url],
                    ] as const
                  ).map(
                    ([title, link]) =>
                      typeof link === 'string' &&
                      /^https:\/\//i.test(link) && (
                        <button key={title} onClick={() => window.hermes.openWeb(link).catch(w.handle)}>
                          {title}
                          <ArrowUpRight size={13} />
                        </button>
                      ),
                  )}
                </div>
              )}
              {active && !w.demo && (
                <DirectorySetup
                  key={current.id}
                  w={w}
                  x={current}
                  profile={b.id}
                  controls={controls}
                  refresh={refresh}
                />
              )}
              {current.installed?.revoked && <p role="alert">{ui('此技能已撤回，无法启用。')}</p>}
              {!!accounts.length && (
                <section>
                  <h3>{ui('已连接账号')}</h3>
                  {accounts.map((a) => (
                    <button
                      className="hubAccount"
                      key={a.connection_id}
                      onClick={() => action.account(a, current)}
                    >
                      <Users size={16} />
                      {a.alias || a.label || current.name}
                      <small>{a.active ? ui('已连接') : a.status}</small>
                      <ChevronRight size={14} />
                    </button>
                  ))}
                </section>
              )}
              {current.raw.overview && <p>{current.raw.overview}</p>}
              {market && (
                <dl>
                  {Object.entries({
                    作者: current.raw.maintainer || current.raw.author,
                    版本要求: current.raw.requiresHermes,
                    许可: current.raw.license,
                    适用平台: current.raw.platforms,
                    工具: current.raw.capabilities?.providesTools || current.raw.tools,
                    命令: current.raw.commands,
                    标签: current.raw.tags,
                    钩子: current.raw.capabilities?.providesHooks,
                    中间件: current.raw.capabilities?.providesMiddleware,
                    更新时间: current.raw.updatedAt,
                    权限与环境变量:
                      current.raw.capabilities?.requiresEnv ||
                      current.raw.requirements ||
                      current.raw.envVars,
                    标识: current.target || current.slug,
                  }).map(([label, v]) => {
                    const value = Array.isArray(v) ? v.join(' · ') : typeof v === 'string' ? v : ''
                    return value ? (
                      <div key={label}>
                        <dt>{ui(label)}</dt>
                        <dd>{value}</dd>
                      </div>
                    ) : null
                  })}
                </dl>
              )}
            </div>
          ) : (
            <>
              {area === 'skills' && q && !s.manage && !w.demo && (
                <div className="hubLookup">
                  <Dropdown
                    compact
                    value={hubSource}
                    label={ui('技能搜索来源')}
                    items={menuSources}
                    onChange={(v) => {
                      setHub(v)
                      search(undefined)
                    }}
                  />
                  <button disabled={scanning} onClick={() => lookup()}>
                    {scanning ? ui('搜索中…') : ui('在网关搜索')}
                  </button>
                  {request && cursor && (
                    <button disabled={scanning} onClick={() => lookup(true)}>
                      {ui('更多结果')}
                    </button>
                  )}
                  {problem && <small>{problem}</small>}
                </div>
              )}
              {!!issues.length && (
                <div className="hubNote" data-tip={issues.join('、')}>
                  <CloudOff size={14} />
                  {issues.join('、')} {ui('暂不可用')}
                  <button onClick={refresh}>{ui('重试')}</button>
                </div>
              )}
              {area === 'plugins' && s.manage && !w.demo && (
                <>
                  <button className="hubUpdate" onClick={action.updatePlugins}>
                    {ui('检查插件更新')}
                  </button>
                  <button className="hubUpdate" onClick={action.autoUpdate}>
                    {ui('自动更新设置')}
                  </button>
                </>
              )}
              {area === 'skills' && s.manage && !w.demo && (
                <button className="hubUpdate" onClick={action.updateSkills}>
                  {ui('检查技能更新')}
                </button>
              )}
              {pending && !items.length ? (
                <div className="hubSkeleton">
                  {Array.from({ length: 8 }, (_, i) => (
                    <i key={i} />
                  ))}
                </div>
              ) : !matches.length ? (
                <div className="hubEmpty">
                  <LayoutGrid size={27} />
                  <strong>
                    {q
                      ? ui('没有找到匹配项')
                      : s.manage
                        ? market
                          ? ui('还没有已安装的') + ui(names[area])
                          : ui('还没有已连接的应用')
                        : ui('当前分类没有内容')}
                  </strong>
                  <button
                    onClick={() => {
                      search(undefined)
                      reset(initial())
                    }}
                  >
                    {ui('查看全部')}
                    {market ? ui(names[area]) : ui('连接')}
                  </button>
                </div>
              ) : byType ? (
                groups.map(([name, list]) => section(ui(name) + ' · ' + list.length, list))
              ) : grouped ? (
                <>
                  {section(
                    ui('为你推荐'),
                    matches.filter((x) => !x.managed && x.kind !== 'pair' && x.status !== '内置').slice(0, 6),
                    () => reset({ sort: '名称排序' }),
                  )}
                  {groups
                    .slice(0, limit / 6)
                    .map(([name, list]) =>
                      section(
                        name,
                        list.slice(0, 6),
                        list.length > 6 ? () => reset({ category: name }) : undefined,
                      ),
                    )}
                  {limit / 6 < groups.length && (
                    <button className="hubNext" onClick={() => more((n) => n + 60)}>
                      {ui('更多分类')}
                      <ChevronDown size={15} />
                    </button>
                  )}
                </>
              ) : (
                <>
                  {section(listTitle + ' · ' + matches.length, matches.slice(0, limit))}
                  {limit < matches.length && (
                    <button className="hubNext" onClick={() => more((n) => n + 60)}>
                      {ui('查看更多')}
                      <ChevronDown size={15} />
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </motion.div>
      </div>
    </>
  )
}
export default function Directory({ w, b, close }: { w: Workspace; b?: Bot; close: () => void }) {
  const bots = w.bots.filter((x) => !x.members)
  const [owner, pick] = useState(
    b && !b.members ? b.id : bots.find((x) => x.defaultProfile)?.id || bots[0]?.id,
  )
  const bot = bots.find((x) => x.id === owner)
  const [area, setArea] = useState<Area>(w.appArea)
  const [market, setMarket] = useState<Area>(area === 'skills' ? 'skills' : 'plugins')
  const [states, update] = useState<Record<Area, State>>(() => ({
    apps: initial(),
    plugins: initial(),
    skills: initial(),
    [w.appArea]: initial(w.appFilter),
  }))
  const [revision, reload] = useState(0)
  useEffect(() => {
    w.appArea = 'apps'
    w.appFilter = ''
  }, [w])
  const refresh = () => reload((n) => n + 1)
  const change = (a: Area) => {
    const next = a === 'plugins' && area === 'apps' ? market : a
    if (next !== 'apps') setMarket(next)
    setArea(next)
  }
  return (
    <Modal title={ui('连接与 Hermes Market')} close={close} cls="hubModal">
      {bot ? (
        <Resources
          key={bot.id}
          w={w}
          b={bot}
          tab="overview"
          close={close}
          refresh={refresh}
          apps={() => change('apps')}
          directory={(controls) => (
            <Browser
              key={bot.id + ':' + area}
              w={w}
              b={bot}
              bots={bots}
              pick={(id) => {
                pick(id)
                update({ apps: initial(), plugins: initial(), skills: initial() })
              }}
              area={area}
              change={change}
              controls={controls}
              state={states[area]}
              patch={(s) => update((prev) => ({ ...prev, [area]: { ...prev[area], ...s } }))}
              revision={revision}
              refresh={refresh}
            />
          )}
        />
      ) : (
        <div className="hubEmpty">{ui('请先创建或选择智能体。')}</div>
      )}
    </Modal>
  )
}
