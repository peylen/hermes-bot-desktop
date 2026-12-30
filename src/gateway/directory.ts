import type { Dict } from '../types'
import { skillCatalogInstallIdentifier } from '../../../hermes-agent-main/apps/shared/src/catalog-install.ts'
export type Area = 'apps' | 'plugins' | 'skills'
export type Item = {
  id: string
  kind: 'app' | 'account' | 'mcp' | 'provider' | 'channel' | 'pair' | 'plugin' | 'skill'
  name: string
  slug: string
  description: string
  category: string
  source: string
  status: string
  managed: boolean
  raw: Dict
  rank: number
  search: string
  installed?: Dict
  accounts?: Dict[]
  state?: Dict
  target?: string
}
const categories: Record<string, string> = {
  blockchain: '区块链',
  dogfood: '内部测试',
  mcp: 'MCP',
  mlops: '机器学习运维',
  'smart-home': '智能家居',
  apple: 'Apple 服务',
  google: 'Google 服务',
  'model-providers': '模型服务',
  'work-productivity': '效率办公',
  'design-content': '设计与创作',
  money: '金融支付',
  'customers-growth': '营销与客户',
  'data-analytics': '数据分析',
  engineering: '开发工具',
  'travel-fitness': '出行与健康',
  reference: '知识与文档',
  other: '其他',
  'autonomous-ai-agents': '智能体',
  creative: '创意',
  devops: '运维',
  media: '媒体',
  productivity: '效率办公',
  communication: '通信',
  'software-development': '软件开发',
  'data-science': '数据科学',
  'note-taking': '笔记',
  'web-development': '网页开发',
  'social-media': '社交媒体',
  research: '研究',
  finance: '财务',
  gaming: '游戏',
  security: '安全',
  health: '健康',
  email: '邮件',
  payments: '支付',
  tools: '工具',
  memory: '记忆',
  platform: '平台',
  web: '网络',
  automation: '自动化',
  desktop: '桌面扩展',
  models: '模型',
  voice: '语音',
  general: '通用',
  uncategorized: '其他',
}
const sources: Record<string, string> = {
  official: '官方',
  verified: '已验证',
  community: '社区',
  bundled: '内置',
  'built-in': '内置',
  optional: '官方可选',
  agent: '自建',
  external: '外部',
  hub: '技能中心',
}
export const normalized = (s: string) => s.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]/g, '')
export const rows = (v: any): Dict[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [])
const str = (v: unknown) => (typeof v === 'string' ? v : '')
function item(x: Partial<Item> & Pick<Item, 'id' | 'kind' | 'name' | 'raw' | 'category'>): Item {
  const r = x.raw
  const category = Object.hasOwn(categories, x.category) ? categories[x.category] : str(x.category) || '其他'
  const source = Object.hasOwn(sources, x.source || '') ? sources[x.source!] : str(x.source)
  const description = (str(x.description) || str(r.description) || str(r.summary) || str(r.subtitle) || '')
    .replace(/\s+/g, ' ')
    .trim()
  return {
    slug: x.name,
    status: '',
    managed: false,
    rank: 999,
    ...x,
    source,
    description,
    category,
    search: [
      x.name,
      x.slug,
      r.identifier,
      r.name,
      category,
      source,
      description,
      r.author,
      r.maintainer,
      r.tags,
      r.tools,
      r.commands,
      r.overview,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase(),
  }
}
export function connections(data: Dict, meta: Dict, demo = false): Item[] {
  const out: Item[] = []
  const taxonomy = new Map<string, Dict>()
  for (const a of rows(meta.apps))
    for (const key of [a.name, a.slug, ...a.aliases]) taxonomy.set(normalized(key), a)
  const favorites = ['gmail', 'googlecalendar', 'outlook', 'notion', 'slack', 'github', 'googledrive', 'figma']
  const states = new Map(rows(data.states).map((x) => [x.connector, x]))
  const apps = new Map<string, Dict>()
  for (const x of rows(demo ? meta.apps : data.apps)) if (x.slug && x.name) apps.set(x.slug, x)
  for (const x of [...rows(data.states), ...rows(data.accounts)])
    if (x.connector && !apps.has(x.connector)) apps.set(x.connector, { slug: x.connector, name: x.connector })
  for (const x of apps.values()) {
    const slug = x.slug,
      info = taxonomy.get(normalized(slug)) || taxonomy.get(normalized(x.name))
    const accounts = rows(data.accounts).filter((a) => a.connector === slug)
    const state = states.get(slug)
    const connected = !!state?.connected || accounts.some((a) => a.active)
    const category = info?.category || x.category || '其他'
    out.push(
      item({
        id: 'app:' + slug,
        kind: 'app',
        slug,
        name: x.name,
        category,
        raw: x,
        state,
        accounts,
        description: x.description || categories[category] || category,
        rank: favorites.includes(normalized(slug))
          ? favorites.indexOf(normalized(slug))
          : 10 + (info?.rank || 999),
        managed: connected || !!accounts.length,
        status: connected
          ? '已连接'
          : accounts.length
            ? '待重连'
            : state?.connection_status === 'pending'
              ? '授权中'
              : info?.noSignIn
                ? '添加'
                : '连接',
      }),
    )
  }
  for (const x of rows(data.providers).filter((x) => x.flow !== 'external')) {
    const on = !!x.status?.logged_in && !x.status?.expired
    out.push(
      item({
        id: 'provider:' + x.id,
        kind: 'provider',
        raw: x,
        slug: x.id,
        name: x.id === 'openai-codex' ? 'ChatGPT' : x.name,
        category: '模型服务',
        managed: on,
        status: on ? '已登录' : '登录',
        description: [
          x.status?.inherited ? '继承默认智能体' : x.status?.source === 'env_var' ? '由环境变量提供' : '',
          x.status?.email || x.status?.account_email || x.subtitle || x.name,
        ]
          .filter(Boolean)
          .join(' · '),
      }),
    )
  }
  const runtime = new Map(rows(data.runtime).map((x) => [x.name, x]))
  for (const x of rows(data.servers)) {
    const state = runtime.get(x.name)
    const status = !x.enabled
      ? '已停用'
      : state?.needs_auth
        ? '待授权'
        : state?.connected
          ? '已连接'
          : state?.status === 'failed'
            ? '连接失败'
            : state?.status === 'connecting'
              ? '连接中'
              : '已启用'
    out.push(
      item({
        id: 'mcp:' + x.name,
        kind: 'mcp',
        name: x.name,
        raw: x,
        state,
        category: 'MCP 服务',
        description: [x.description || x.transport, state?.tools != null ? state.tools + ' 个工具' : '']
          .filter(Boolean)
          .join(' · '),
        managed: true,
        status,
      }),
    )
  }
  for (const x of [...rows(data.channels?.platforms), ...rows(data.channels?.available)])
    out.push(
      item({
        id: 'channel:' + (x.id || x.name),
        kind: 'channel',
        name: x.title || x.name || x.id,
        slug: x.id || x.name,
        raw: x,
        category: '消息渠道',
        managed: !!(x.enabled || x.configured),
        status: !x.id ? '安装' : x.enabled ? '已启用' : x.configured ? '已停用' : '配置',
      }),
    )
  for (const x of [...rows(data.pairing?.pending), ...rows(data.pairing?.approved)])
    out.push(
      item({
        id: 'pair:' + x.platform + ':' + (x.request_id || x.user_id),
        kind: 'pair',
        name: x.user_name || x.user_id,
        slug: x.platform,
        description: x.platform + ' · ' + x.user_id,
        raw: x,
        category: '用户配对',
        managed: true,
        status: x.request_id ? '待确认' : '已授权',
      }),
    )
  return out
}
export function inventory(
  area: 'skills' | 'plugins',
  meta: Dict,
  local: Dict[],
  online: Dict[],
  live: Dict,
  found: Dict[],
): Item[] {
  const skill = area === 'skills',
    catalog = new Map<string, Dict>(),
    out: Item[] = []
  const featured = meta.featured?.[area] || []
  const removed = new Set(
    rows(meta.removed)
      .flatMap((x) => [x.name, x.repo])
      .filter(Boolean),
  )
  const installed = rows(live.installed)
  const byName = new Map<string, Dict>(),
    used = new Set<Dict>()
  const byId = new Map<string, Dict>()
  for (const x of installed) {
    const id = skill ? x.identifier : x.catalog_name
    if (id) byId.set(id, x)
    else if (x.name) byName.set(x.name, x)
  }
  for (const list of [local, online, rows(live.sources?.featured), rows(live.official), found]) {
    for (const r of list) {
      if (!str(r?.name) || (!skill && (removed.has(r.name) || removed.has(r.repo)))) continue
      const firstParty = !r.provider && ['optional', 'official'].includes(r.source)
      const key = skill
        ? firstParty
          ? 'official:' + r.name
          : r.source === 'built-in'
            ? 'builtin:' + r.name
            : r.installIdentifier || r.identifier || r.source + ':' + r.name
        : r.name
      const prior = catalog.get(key)
      catalog.set(key, prior ? { ...prior, ...r, category: r.category || prior.category } : r)
    }
  }
  for (const [key, r] of catalog) {
    const target = skill
      ? r.source === 'built-in' && !r.installIdentifier
        ? null
        : skillCatalogInstallIdentifier({
            name: r.name,
            source: str(r.source),
            identifier: r.identifier,
            installIdentifier: r.installIdentifier,
          })
      : r.name
    const lock =
      target && Object.hasOwn(live.sources?.installed || {}, target) ? live.sources.installed[target] : null
    const candidate = byName.get(lock?.name || r.name)
    const sameSource = !skill
      ? !candidate?.installed_source || candidate.installed_source === r.repo
      : candidate?.provenance === 'bundled'
        ? r.source === 'built-in'
        : candidate?.provenance === 'hub'
          ? !!lock || r.installed
          : !candidate?.provenance && (r.source === 'built-in' || r.installed || !!lock)
    const match = byId.get(target || '') || byId.get(r.identifier) || (sameSource ? candidate : undefined)
    const existing = match && !match.global && !used.has(match) ? match : undefined
    if (existing) used.add(existing)
    const source = skill ? r.provider?.label || r.source : r.tier
    const rank = featured.indexOf(skill ? r.category + '/' + r.name : r.name)
    const managed = !!(existing || lock || r.installed || r.provider?.managed_state === 'installed')
    const enabled = isEnabled(existing)
    const status = managed
      ? existing?.update_available
        ? '可更新'
        : !existing
          ? '已安装'
          : enabled
            ? '已启用'
            : '已停用'
      : !target || (skill && r.source === 'built-in' && !r.installIdentifier)
        ? '内置'
        : '安装'
    out.push(
      item({
        id: area + ':' + key,
        kind: skill ? 'skill' : 'plugin',
        raw: existing?.provider ? { ...r, provider: existing.provider } : r,
        name: str(r.title) || r.name,
        slug: r.name,
        category: r.category || r.categoryLabel || '通用',
        source,
        managed,
        status,
        target: target || undefined,
        installed: existing,
        rank:
          r.featured ||
          (rank === -1
            ? ['official', 'optional', 'built-in'].includes(source)
              ? 50
              : source === 'verified'
                ? 100
                : 999
            : rank + 1),
      }),
    )
  }
  for (const x of installed)
    if (!used.has(x) && x.name)
      out.push(
        item({
          id: 'local:' + (x.key || x.identifier || x.path || x.name),
          kind: skill ? 'skill' : 'plugin',
          name: x.name,
          raw: x,
          installed: x,
          category: x.category || '本地安装',
          source: x.global ? '网关全局' : x.provider?.label || x.provenance || x.source || '网关',
          managed: !x.global,
          status: x.global ? '只读' : x.update_available ? '可更新' : isEnabled(x) ? '已启用' : '已停用',
          rank: 90,
        }),
      )
  return out
}
export const isEnabled = (row?: Dict) =>
  row?.enabled ?? ['enabled', 'active', 'always on', 'default'].includes(row?.status)
export const isConnected = (x: Item) => x.kind !== 'pair' && ['已连接', '已登录', '已启用'].includes(x.status)
