import { ui, fieldLabel } from './i18n/index.ts'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Boxes,
  Brain,
  CalendarClock,
  ChevronRight,
  Cpu,
  FolderCog,
  Globe,
  KeyRound,
  LayoutGrid,
  MessageCircle,
  Mic,
  NotebookPen,
  PanelsTopLeft,
  Plug,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Waypoints,
  Wrench,
} from 'lucide-react'
import { sections, quickFields, type AgentSection, type SettingField } from './gateway/settings'
import { clean } from './gateway/protocol'
import type { Bot } from './types'
import type { Workspace } from './gateway/model'
import { Dropdown } from './Dropdown'
import { RoutineForm, RoutineList } from './Routine'
import { Resources } from './AgentResources'
import { Modal, ModalClose } from './components'
import './agentSections.css'

const groups: [string, AgentSection[]][] = [
  ['智能体', ['overview', 'general', 'instructions']],
  ['行为', ['model', 'chat', 'memory', 'voice']],
  ['能力', ['tools', 'tools-advanced', 'skills', 'plugins', 'connections', 'messaging', 'schedules']],
  ['访问权限', ['safety', 'browser', 'providers']],
  ['运行环境', ['workspace', 'limits']],
]
const icons = {
  overview: LayoutGrid,
  general: Settings2,
  instructions: NotebookPen,
  model: Cpu,
  chat: MessageCircle,
  memory: Brain,
  voice: Mic,
  tools: Wrench,
  'tools-advanced': SlidersHorizontal,
  skills: Sparkles,
  plugins: Boxes,
  connections: Plug,
  messaging: Waypoints,
  schedules: CalendarClock,
  safety: ShieldCheck,
  browser: Globe,
  providers: KeyRound,
  workspace: FolderCog,
  limits: PanelsTopLeft,
}
const details: Record<AgentSection, string> = {
  overview: '管理当前智能体的行为、能力和访问权限',
  general: '名称、头像、默认智能体与管理',
  instructions: '编辑这个智能体的 SOUL.md 角色指令',
  model: '主模型、推理、备用模型、辅助任务和委派',
  chat: '回复风格、推理显示、时区和图片输入',
  memory: '长期记忆、用户偏好、上下文引擎和压缩',
  voice: '实时对话、语音识别、语音合成和问候语',
  tools: '工具集、可用工具和工具密钥',
  'tools-advanced': '工具执行与高级选项',
  skills: '安装、管理与启用技能',
  plugins: '插件目录、启用状态和插件配置',
  connections: '连接器、应用授权和 MCP 服务',
  messaging: '消息平台、频道和接入配置',
  schedules: '计划、运行状态与投递方式',
  safety: '操作审批、隐私保护和检查点',
  browser: '浏览器配置、凭据与网络访问',
  providers: '供应商登录、密钥和自定义端点',
  workspace: '工作目录、终端会话和文件读取',
  limits: '执行轮次、重试、终端与输出限制',
}
export const optionNames: Record<string, string> = {
  true: '启用',
  false: '关闭',
  deny: '拒绝',
  allow: '允许',
  subscription: '订阅',
  api_key: 'API 密钥',
  balanced: '均衡',
  patient: '耐心等待',
  snappy: '快速响应',
  manual: '手动审批',
  smart: '智能审批',
  off: '关闭',
  on: '开启',
  auto: '自动',
  native: '原生输入',
  text: '文本模式',
  chained: '分轮语音',
  'gpt-live': 'GPT-Live',
  'grok-live': 'Grok Voice',
  'gemini-live': 'Gemini Live',
  'elevenlabs-live': 'ElevenLabs Realtime',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
  none: '无',
  normal: '标准',
  fast: '快速',
  cold: '仅首轮',
  compressor: '内置压缩引擎',
}
const hints: Record<string, string> = {
  model_context_length: '设为 0 时根据模型自动判断',
  timezone: '默认使用服务器时区',
  'memory.memory_enabled': '在不同会话间保留重要信息',
  'memory.user_profile_enabled': '在后续会话中沿用你的习惯和偏好',
  'memory.provider': '默认使用 Hermes 内置记忆',
  'compression.threshold': '0 到 1 之间，例如 0.5 表示 50%',
  'voice.instructions': '指定语音对话使用的语言、语气和节奏',
  'agent.max_turns': '0 表示不限制轮数',
  'agent.gateway_timeout': '0 表示不限制空闲时间',
  'terminal.cwd': '使用远程电脑上的路径',
  'browser.allow_private_urls': '允许浏览器访问私有网络中的服务',
  'approvals.mode': '决定何时需要你确认命令执行',
}
type Draft = Record<string, string | number | boolean>
export function Field({
  field,
  value,
  update,
}: {
  field: SettingField
  value: Draft[string]
  update: (v: Draft[string]) => void
}) {
  const { options, type } = field
  const label = fieldLabel(field.label)
  const caption = (
    <span data-tip={field.key}>
      {label}
      {hints[field.key] && <small>{ui(hints[field.key])}</small>}
    </span>
  )
  if (type === 'models') {
    const rows: Array<{ provider: string; model: string }> = JSON.parse(String(value))
    return (
      <div className="fallbackRows">
        <strong>{label}</strong>
        {rows.map((row, i) => (
          <div key={i}>
            {(['provider', 'model'] as const).map((k, j) => (
              <input
                key={k}
                aria-label={ui('备用') + (j ? ui('模型') : ui('供应商')) + (i + 1)}
                placeholder={j ? ui('模型 ID') : ui('供应商')}
                value={row[k]}
                onChange={(e) => {
                  row[k] = e.target.value
                  update(JSON.stringify(rows))
                }}
              />
            ))}
            <button
              aria-label={ui('移除备用模型')}
              onClick={() => update(JSON.stringify(rows.filter((_, n) => i !== n)))}
            >
              {ui('移除')}
            </button>
          </div>
        ))}
        <button onClick={() => update(JSON.stringify([...rows, { provider: '', model: '' }]))}>
          {ui('＋ 添加备用模型')}
        </button>
      </div>
    )
  }
  if (type === 'boolean')
    return (
      <button
        className="settingRow"
        role="switch"
        aria-checked={!!value}
        aria-label={label}
        onClick={() => update(!value)}
      >
        {caption}
        <i className={'switch ' + (value ? 'on' : '')} />
      </button>
    )
  if (options?.length)
    return (
      <div className="settingRow">
        {caption}
        <Dropdown
          compact
          label={label}
          value={String(value)}
          items={Array.from(new Set([field.value, ...options])).map((x) => ({
            label: ui(optionNames[String(x)]) || String(x) || ui('默认'),
            value: String(x),
          }))}
          onChange={(v) => update(options.find((o) => String(o) === v) ?? field.value)}
        />
      </div>
    )
  return (
    <label className={'settingRow ' + (['text', 'lines'].includes(type) ? 'longField' : '')}>
      {caption}
      {['text', 'lines'].includes(type) ? (
        <textarea
          placeholder={type === 'lines' ? ui('每行填写一项') : undefined}
          aria-label={label}
          value={String(value)}
          onChange={(e) => update(e.target.value)}
        />
      ) : (
        <input
          aria-label={label}
          placeholder={ui('默认')}
          type={type === 'number' ? 'number' : 'text'}
          step={'any'}
          min={type === 'number' ? 0 : undefined}
          value={String(value)}
          onChange={(e) =>
            update(type === 'number' && e.target.value !== '' ? Number(e.target.value) : e.target.value)
          }
        />
      )}
    </label>
  )
}
export function AgentSections({
  w,
  b,
  profileBusy,
  profileDirty,
  profileEditor,
  profileMessage,
  reloadProfile,
  apps,
  close,
  tab,
  select,
  dirtyChange,
}: {
  w: Workspace
  b: Bot
  profileBusy: boolean
  profileDirty: boolean
  profileEditor: React.ReactNode
  profileMessage: string
  reloadProfile: () => void
  apps: () => void
  close: () => void
  tab: AgentSection
  select: (s: AgentSection) => void
  dirtyChange: (v: boolean) => void
}) {
  const [items, set] = useState<SettingField[]>([]),
    [creating, create] = useState(false),
    [query, search] = useState(''),
    [load, reload] = useState(0)
  const [draft, edit] = useState<Draft>({}),
    [busy, wait] = useState(false),
    [message, note] = useState(''),
    [error, report] = useState(''),
    [warn, ask] = useState(false)
  const top = useRef<HTMLDivElement>(null)
  const page = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (error) page.current?.scrollTo(0, page.current.scrollHeight)
  }, [error])
  useLayoutEffect(() => {
    page.current?.scrollTo(0, 0)
    const nav = top.current?.querySelector('nav')
    const selected = nav?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (nav && selected) {
      const offset = selected.getBoundingClientRect().top - nav.getBoundingClientRect().top
      if (offset < 42 || offset + selected.offsetHeight > nav.clientHeight)
        nav.scrollTop += offset - nav.clientHeight / 2
    }
  }, [tab, query])
  const dirty = Object.keys(draft).length > 0
  const update = (v: Draft) => {
    edit(v)
    dirtyChange(!!Object.keys(v).length)
    report('')
    note('')
  }
  useEffect(() => {
    if (w.demo) {
      note(ui('离线预览，连接 Hermes 后可使用这些设置。'))
      return
    }
    let alive = true
    set([])
    note(ui('正在读取智能体配置…'))
    window.hermes
      .agentFields(b.id)
      .then((fields) => {
        if (alive) {
          set(fields)
          note('')
        }
      })
      .catch(() => {
        if (alive) note(ui('当前网关未提供配置或账号缺少读取权限。'))
      })
    return () => {
      alive = false
    }
  }, [b.id, w, load])
  const active = quickFields[tab] || {}
  const fields = Object.keys(active).flatMap((k) => items.filter((f) => f.key === k))
  const [voiceGroup, setVoiceGroup] = useState('common')
  function groupFor(k: string) {
    return k.match(/^voice\.([a-z]+_live)\./)?.[1] || k.match(/^(stt|tts)\./)?.[1] || 'common'
  }
  const groupNames: Record<string, string> = {
    common: ui('通用'),
    gpt_live: 'GPT Live',
    gemini_live: 'Gemini',
    grok_live: 'Grok',
    elevenlabs_live: 'ElevenLabs',
    stt: ui('转写'),
    tts: ui('朗读'),
  }
  const voiceGroups = Array.from(new Set(fields.map((f) => groupFor(f.key))))
  const visibleFields = fields.filter(
    (f) =>
      tab !== 'voice' || groupFor(f.key) === (voiceGroups.includes(voiceGroup) ? voiceGroup : voiceGroups[0]),
  )
  const save = async (approved = false) => {
    if (busy) return
    const changes = items
      .filter((f) => Object.hasOwn(draft, f.key))
      .map((f) => ({ ...f, next: draft[f.key] }))
    if (changes.some((x) => x.type === 'number' && typeof x.next !== 'number'))
      return report(ui('请填写有效数值。'))
    if (
      !approved &&
      changes.some((x) =>
        /^(command_allowlist|updates|approvals|security|browser|checkpoints|terminal|code_execution|runtime|delegation|agent\.tool_use_enforcement|agent\.intent_ack_continuation)\b/.test(
          x.key,
        ),
      )
    ) {
      ask(true)
      return
    }
    ask(false)
    wait(true)
    note('')
    report('')
    try {
      const result = await window.hermes.agentFields(b.id, changes)
      const left: Draft = {}
      for (const f of changes)
        if (!result.some((v) => v.key === f.key && v.value === f.next)) left[f.key] = f.next
      set(result)
      update(left)
      if (Object.keys(left).length) report(ui('部分设置未能确认，请核对网关配置。'))
      else note(ui('已保存到 ') + b.name)
    } catch (e) {
      report(clean(e))
    } finally {
      wait(false)
    }
  }
  const filter = query.trim().toLowerCase()
  const matches = (s: AgentSection) =>
    [s, sections[s], details[s], ...Object.entries(quickFields[s] || {}).flat()]
      .flatMap((term) => [term, fieldLabel(term)])
      .join(' ')
      .toLowerCase()
      .includes(filter)
  const Icon = icons[tab]
  return (
    <div className="agentSections" ref={top} data-profile-dirty={profileDirty}>
      <nav aria-label={ui('Hermes 设置分区')}>
        <div className="sectionSearch">
          <Search size={15} />
          <input
            placeholder={ui('搜索设置')}
            aria-label={ui('搜索设置')}
            value={query}
            onChange={(e) => search(e.target.value)}
          />
        </div>
        {groups.map(([title, ids]) => {
          const visible = ids.filter(matches)
          if (!visible.length) return null
          return (
            <div key={title}>
              <h5>{ui(title)}</h5>
              {visible.map((id) => {
                const ItemIcon = icons[id]
                return (
                  <button key={id} aria-pressed={tab === id} onClick={() => select(id)}>
                    <ItemIcon size={15} />
                    {ui(sections[id])}
                    {Object.keys(quickFields[id] || {}).some((k) => Object.hasOwn(draft, k)) && <i />}
                  </button>
                )
              })}
            </div>
          )
        })}
        {!groups.some(([, ids]) => ids.some(matches)) && <p className="capEmpty">{ui('没有匹配项')}</p>}
      </nav>
      <div className="agentPage" ref={page}>
        <div className="sectionIntro">
          <Icon size={21} />
          <div>
            <strong>{ui(sections[tab])}</strong>
            <p>{ui(details[tab])}</p>
          </div>
        </div>
        {profileEditor && (
          <fieldset disabled={busy || profileBusy || dirty} className="agentInline">
            {profileEditor}
          </fieldset>
        )}
        {profileMessage && profileEditor && (
          <p className="sectionNote" role="status">
            {profileMessage}
          </p>
        )}
        {tab === 'schedules' && (
          <>
            <RoutineList w={w} b={b} create={() => create(true)} />
            {creating && (
              <Modal title={ui('新建例行任务')} cls="routineModal createRoutine" close={() => create(false)}>
                <RoutineForm w={w} b={b} close={() => create(false)} />
              </Modal>
            )}
          </>
        )}
        {fields.length > 0 && (
          <>
            {tab === 'voice' && voiceGroups.length > 1 && (
              <div className="agentPills">
                {voiceGroups.map((id) => (
                  <button
                    key={id}
                    aria-pressed={id === (voiceGroups.includes(voiceGroup) ? voiceGroup : voiceGroups[0])}
                    onClick={() => setVoiceGroup(id)}
                  >
                    {groupNames[id]}
                  </button>
                ))}
              </div>
            )}
            <fieldset disabled={busy || profileDirty || profileBusy} className="settingBox quickSettings">
              {visibleFields.map((f) => (
                <Field
                  key={f.key}
                  field={f}
                  value={draft[f.key] ?? f.value}
                  update={(v) => {
                    const next = { ...draft }
                    if (v === f.value) delete next[f.key]
                    else next[f.key] = v
                    update(next)
                  }}
                />
              ))}
            </fieldset>
          </>
        )}
        {!w.demo && (
          <fieldset className="resourceHost" disabled={busy || profileDirty || dirty || profileBusy}>
            <Resources
              key={tab}
              tab={tab}
              w={w}
              b={b}
              refresh={() => {
                reloadProfile()
                reload((n) => n + 1)
              }}
              apps={apps}
              close={close}
            />
          </fieldset>
        )}
        {!fields.length &&
          !message &&
          !w.demo &&
          ['chat', 'memory', 'limits', 'voice', 'workspace', 'tools-advanced', 'safety'].includes(tab) && (
            <p className="capEmpty">{ui('当前网关未返回此分区的可编辑设置。')}</p>
          )}
        {tab === 'instructions' && !profileEditor && !profileMessage && !w.demo && (
          <p className="capEmpty">{ui('正在读取角色指令，需网关支持 SOUL.md。')}</p>
        )}
        {tab === 'model' && (profileDirty || dirty) && (
          <p className="sectionNote">{ui('请先保存或还原当前更改，再编辑其他模型选项。')}</p>
        )}
        {tab === 'overview' && (
          <div className="overviewTiles">
            {(
              [
                'general',
                'instructions',
                'model',
                'chat',
                'memory',
                'voice',
                'tools',
                'skills',
                'plugins',
                'connections',
                'messaging',
                'schedules',
                'safety',
                'browser',
                'providers',
                'workspace',
                'limits',
                'tools-advanced',
              ] as AgentSection[]
            ).map((id) => {
              const Tile = icons[id]
              return (
                <button key={id} onClick={() => select(id)}>
                  <Tile size={18} />
                  <span>{ui(sections[id])}</span>
                  <ChevronRight size={14} />
                </button>
              )
            })}
          </div>
        )}
        {message && (
          <p className="sectionNote" role="status">
            {message}
          </p>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {error && !busy && (
          <button
            className="reloadConfig"
            onClick={() => {
              update({})
              reload((v) => v + 1)
            }}
          >
            <RefreshCw size={13} />
            {ui('放弃改动并重新读取')}
          </button>
        )}
      </div>
      {dirty && (
        <div className="profileSave">
          <span>
            {Object.keys(draft).length} {ui('项更改')}
          </span>
          <button disabled={busy} onClick={() => update({})}>
            {ui('还原')}
          </button>
          <button disabled={busy} className="profilePrimary" onClick={() => save()}>
            {ui('保存设置')}
          </button>
        </div>
      )}
      {warn && (
        <Modal cls="confirmSettings" title={ui('确认修改智能体权限或运行环境')} close={() => ask(false)}>
          <p>
            {ui('以下设置会影响')} {b.name} {ui('执行操作的方式。')}
          </p>
          {items
            .filter((f) => Object.hasOwn(draft, f.key))
            .map((f) => (
              <p key={f.key} className="confirmField">
                {fieldLabel(f.label)}　{String(f.value)} → {String(draft[f.key])}
              </p>
            ))}
          <div className="actions">
            <ModalClose>{ui('取消')}</ModalClose>
            <button className="primary" onClick={() => save(true)}>
              {ui('确认修改')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  )
}
