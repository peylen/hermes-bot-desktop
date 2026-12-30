import { ui } from './i18n/index.ts'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Avatar } from './characters/Avatar'
import {
  ChevronRight,
  Plus,
  RefreshCw,
  Search,
  Check,
  KeyRound,
  MapPin,
  CreditCard,
  Eye,
  EyeOff,
  CircleAlert,
  LoaderCircle,
  type LucideIcon,
} from 'lucide-react'
import type { Bot, Dict, Method } from './types'
import type { Workspace } from './gateway/model'
import type { AgentSection } from './gateway/settings'
import type { AgentOperation } from '../electron/agentApi'
import { clean } from './gateway/protocol'
import { Modal, ModalClose } from './components'
import { Dropdown } from './Dropdown'
import './agentResources.css'

// A login inherited from the default profile is shared. Signing out there affects other agents.
export const providerCanDisconnect = (x: Dict) =>
  !!x.status?.logged_in &&
  !x.status.expired &&
  !x.status.inherited &&
  x.status.source !== 'env_var' &&
  (x.disconnectable ?? x.flow !== 'external')

export type DirectoryControls = {
  open: (dialog: Dialog) => void
  inspect: (fn: () => Promise<Dialog>) => void
  plugin: (x: Dict) => void
  skill: (name: string, record?: Dict) => void
  mcp: (x: Dict) => void
  channel: (x: Dict) => void
  signIn: (x: Dict) => void
  addPlugin: () => void
  addMcp: () => void
  skillMenu: () => void
}
type Props = {
  directory?: (controls: DirectoryControls) => ReactNode
  w: Workspace
  b: Bot
  tab: AgentSection
  apps: () => void
  close: () => void
  refresh: () => void
}
type Input = {
  key: string
  label: string
  kind?: 'password' | 'textarea' | 'boolean' | 'number' | 'json' | 'url'
  options?: string[]
  value?: any
  required?: boolean
  placeholder?: string
  hint?: string
}
export type Dialog = {
  variant?: 'vault' | 'endpoint' | 'credential'
  title: string
  options?: Record<string, () => void>
  info?: string
  fields?: Input[]
  action?: string
  danger?: boolean
  submit?: (values: Dict) => Promise<Dict | void>
  test?: (values: Dict) => Promise<string>
}
type Entry = { name: string; note?: string; status?: string; open: () => void }
type Group = { title: string; entries: Entry[]; add?: () => void; label?: string; error?: string }
const text = (key: string, label: string, value = '', required = false): Input => ({
  key,
  label,
  value,
  required,
})
const secret = (key: string, label: string, required = false): Input => ({
  key,
  label,
  kind: 'password',
  required,
})
const toggle = (key: string, label: string, value: boolean): Input => ({ key, label, kind: 'boolean', value })
const choice = (key: string, label: string, options: string[], value = options[0]): Input => ({
  key,
  label,
  options,
  value,
})
const parseLines = (s: string) =>
  s
    .split(/\r?\n/)
    .map((x) => x.trim())
    .filter(Boolean)
const format = (s: unknown) => (typeof s === 'string' ? s : '')
const labels: Record<string, string> = {
  per_iteration: '每轮迭代',
  user_turn: '每次提问',
  'every_n:2': '每两轮',
  'every_n:3': '每三轮',
  loud: '提示错误',
  silent: '静默跳过',
  manual: '手动',
  auto: '自动',
  true: '启用',
  false: '关闭',
  email: '电子邮箱',
  username: '用户名',
  phone: '手机号码',
  login: '登录账号',
  address: '地址',
  payment: '付款信息',
  http: '远程 HTTP',
  stdio: '网关本机命令',
  chat_completions: 'Chat Completions',
  codex_responses: 'Responses',
  anthropic_messages: 'Anthropic Messages',
  none: '无',
  low: '低',
  medium: '中',
  high: '高',
  xhigh: '极高',
}
const vaultIcons: Record<string, LucideIcon> = { 登录账号: KeyRound, 地址: MapPin, 付款信息: CreditCard }
function SecretInput({ field, value, change }: { field: Input; value: string; change: (v: string) => void }) {
  const [show, reveal] = useState(false)
  return (
    <div className="secretControl">
      <input
        aria-label={field.label}
        type={show && value ? 'text' : 'password'}
        autoComplete="new-password"
        spellCheck={false}
        placeholder={field.placeholder || (field.required ? ui('必填') : ui('选填'))}
        value={value}
        onChange={(e) => {
          if (!e.target.value) reveal(false)
          change(e.target.value)
        }}
      />
      {value && (
        <button
          type="button"
          aria-label={(show ? ui('隐藏') : ui('显示')) + field.label}
          aria-pressed={show}
          onClick={() => reveal(!show)}
        >
          {show ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      )}
    </div>
  )
}

function EditDialog({
  dialog: d,
  done,
  close,
  bot,
}: {
  dialog: Dialog
  done: (r?: Dict | void) => void
  close: () => void
  bot: Bot
}) {
  const [values, set] = useState<Dict>(() =>
    Object.fromEntries((d.fields || []).map((f) => [f.key, f.value ?? ''])),
  )
  const [busy, wait] = useState(false),
    [error, report] = useState(''),
    [info, note] = useState('')
  const [invalid, mark] = useState('')
  const [testing, setTesting] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const fields = d.fields || []
  const endpoint = d.variant === 'endpoint'
  const grouped = endpoint || d.variant === 'credential'
  const sections = endpoint ? [fields.slice(0, 4), fields.slice(4)] : [fields]
  async function submit(test = false) {
    if (busy) return
    wait(true)
    setTesting(test)
    mark('')
    report('')
    note('')
    let checking: Input | undefined
    try {
      const out: Dict = {}
      for (const f of fields) {
        checking = f
        let v = values[f.key]
        if (f.required && String(v).trim() === '') throw Error(ui('请填写') + f.label)
        if (f.kind === 'number' && v !== '') {
          v = Number(v)
          if (!Number.isFinite(v)) throw Error(ui('请检查') + f.label)
        }
        if (f.kind === 'json' && v !== '') {
          try {
            v = JSON.parse(v)
          } catch {
            throw Error(ui('请检查') + f.label + ui(' 的 JSON 格式'))
          }
        }
        if (f.kind === 'url' && v && !/^https?:\/\//i.test(v))
          throw Error(ui('地址需以 https:// 或 http:// 开头'))
        out[f.key] = v
      }
      checking = undefined
      if (test && d.test) note(await d.test(out))
      else if (d.submit) done(await d.submit(out))
      else close()
    } catch (e) {
      if (checking) {
        mark(checking.key)
        form.current
          ?.querySelectorAll<HTMLElement>('.editorField')
          [fields.indexOf(checking)]?.querySelector<HTMLElement>('input,textarea,button')
          ?.focus()
      }
      report(clean(e))
    } finally {
      setTesting(false)
      wait(false)
    }
  }
  return (
    <Modal
      title={d.title}
      caption={
        <>
          <Avatar bot={bot} size={17} />
          <span data-tip={bot.name}>{bot.name}</span>
        </>
      }
      busy={busy}
      cls={
        'agentEditor ' +
        (d.options ? 'optionEditor' : fields.length ? 'formEditor' : 'infoEditor') +
        (d.variant ? ' ' + d.variant + 'Editor' : '')
      }
      close={close}
    >
      <form
        ref={form}
        onSubmit={(e) => {
          e.preventDefault()
          void submit()
        }}
        autoComplete="off"
      >
        <div className="editorScroll">
          {d.info && !endpoint && <p className="editorIntro">{d.info}</p>}
          {d.options && (
            <div className="editorOptions">
              {Object.entries(d.options).map(([name, run]) => {
                const Icon = d.variant === 'vault' ? vaultIcons[name] : undefined
                return (
                  <button
                    type="button"
                    key={name}
                    aria-label={ui(name)}
                    data-action={
                      /^(删除|卸载|移除|断开连接|刪除|解除安裝|中斷連線|Delete|Uninstall|Remove|Disconnect)/.test(
                        name,
                      )
                        ? 'danger'
                        : undefined
                    }
                    onClick={() => {
                      close()
                      run()
                    }}
                  >
                    {Icon && <Icon size={17} aria-hidden="true" />}
                    <span>{ui(name)}</span>
                    <ChevronRight size={15} />
                  </button>
                )
              })}
            </div>
          )}
          {fields.length > 0 &&
            sections.map((section, index) => (
              <div className="editorSection" key={index}>
                <div className={grouped ? 'editorRows' : 'editorGrid'}>
                  {section.map((f) => {
                    const v = values[f.key]
                    const change = (value: any) => {
                      set({ ...values, [f.key]: value })
                      if (invalid === f.key) {
                        mark('')
                        report('')
                      }
                      note('')
                    }
                    return (
                      <div
                        key={f.key}
                        className="editorField"
                        data-invalid={invalid === f.key}
                        data-field={f.key}
                      >
                        {f.kind === 'boolean' ? (
                          <button
                            role="switch"
                            aria-checked={!!v}
                            aria-label={f.label}
                            type="button"
                            className="settingRow"
                            onClick={() => change(!v)}
                          >
                            <span>{f.label}</span>
                            <i className={'switch ' + (v ? 'on' : '')} />
                          </button>
                        ) : (
                          <>
                            <span>
                              {f.label}
                              {f.required && !grouped && <em aria-hidden="true">*</em>}
                            </span>
                            {f.options?.length ? (
                              <Dropdown
                                label={f.label}
                                value={String(v)}
                                items={[...new Set([...(v ? [String(v)] : []), ...f.options])].map((x) => ({
                                  label:
                                    labels[x] || x === '仅允许' || x === '排除'
                                      ? ui(labels[x] || x)
                                      : x || ui('继承默认'),
                                  value: x,
                                }))}
                                onChange={change}
                              />
                            ) : f.kind === 'textarea' || f.kind === 'json' ? (
                              <textarea
                                aria-label={f.label}
                                value={v}
                                onChange={(e) => change(e.target.value)}
                              />
                            ) : f.kind === 'password' ? (
                              <SecretInput field={f} value={v} change={change} />
                            ) : (
                              <input
                                aria-label={f.label}
                                type={f.kind || 'text'}
                                step="any"
                                value={v}
                                placeholder={
                                  f.placeholder || (grouped ? (f.required ? ui('必填') : ui('选填')) : '')
                                }
                                autoComplete="off"
                                onChange={(e) => change(e.target.value)}
                              />
                            )}
                          </>
                        )}
                        {f.hint && <small>{f.hint}</small>}
                      </div>
                    )
                  })}
                </div>
                {endpoint && index === 0 && <small className="keyNote">{d.info}</small>}
              </div>
            ))}
        </div>
        {error && (
          <p className="editorMessage" role="alert">
            <CircleAlert size={15} />
            {error}
          </p>
        )}
        {info && (
          <p className="editorMessage" role="status">
            {info}
          </p>
        )}
        {(d.submit || d.test) && (
          <div className="actions">
            {d.test && (
              <button className="probe" type="button" disabled={busy} onClick={() => submit(true)}>
                {testing && <LoaderCircle size={15} className="spin" />}
                {testing ? ui('正在测试…') : ui('测试连接')}
              </button>
            )}
            <ModalClose disabled={busy}>{ui('取消')}</ModalClose>
            {d.submit && (
              <button className={d.danger ? 'destructive' : 'primary'} disabled={busy} type="submit">
                {busy && !testing ? ui('正在处理…') : d.action || ui('保存')}
              </button>
            )}
          </div>
        )}
      </form>
    </Modal>
  )
}

function Collection({ group: g, reload }: { group: Group; reload: () => void }) {
  const [query, filter] = useState('')
  const rows = g.entries.filter((x) =>
    (x.name + ' ' + (x.note || '')).toLowerCase().includes(query.toLowerCase().trim()),
  )
  return (
    <section className="agentCollection">
      <h4>
        {ui(g.title)}
        <span>{g.entries.length || ''}</span>
        {g.add && (
          <button onClick={g.add}>
            <Plus size={14} />
            {g.label || ui('添加')}
          </button>
        )}
      </h4>
      {g.error ? (
        <button className="resourceRetry" onClick={reload}>
          <RefreshCw size={14} />
          {g.error} {ui('· 重试')}
        </button>
      ) : (
        <div className="settingBox">
          {g.entries.length > 5 && (
            <div className="capFilter">
              <Search size={15} />
              <input
                placeholder={ui('搜索') + ui(g.title)}
                value={query}
                onChange={(e) => filter(e.target.value)}
              />
            </div>
          )}
          <div className="capList">
            {rows.map((entry, i) => (
              <button key={i} className="settingRow" onClick={entry.open}>
                <span>
                  {entry.name}
                  <small>{entry.note}</small>
                </span>
                {entry.status && <em>{entry.status}</em>}
                <ChevronRight size={15} />
              </button>
            ))}
            {!rows.length && (
              <p className="capEmpty">{query ? ui('没有匹配项') : ui('暂无') + ui(g.title)}</p>
            )}
          </div>
        </div>
      )}
    </section>
  )
}

export function Resources({ w, b, tab, apps, refresh, close, directory }: Props) {
  const [groups, show] = useState<Group[]>([]),
    [dialog, edit] = useState<Dialog>(),
    [load, reload] = useState(0)
  const [busy, wait] = useState(false),
    [status, note] = useState(''),
    [error, report] = useState('')
  const [auth, authorize] = useState<Dict>()
  const alive = useRef(true)
  const profile = b.id
  const api = (action: AgentOperation, body?: Dict, id?: string, params?: Dict) =>
    window.hermes.agentAction(profile, action, { ...params, id, body })
  const rpc = async (method: Method, args: Dict = {}) => {
    const r = await w.rpc(method, { ...args, profile })
    if (!r || r.error || r.ok === false || r.success === false || r.removed === false)
      throw Error(format(r?.error) || ui('网关未确认操作'))
    return r
  }
  const changed = (result?: Dict | void) => {
    if (!alive.current) return
    edit(undefined)
    if (result?.next) {
      edit(result.next)
      return
    }
    if (result?.auth) {
      authorize(result.auth)
      return
    }
    if (result?.pid && result?.name?.startsWith('skills-')) {
      const check = async () => {
        for (let n = 0; n < 60; n++) {
          await new Promise((resolve) => setTimeout(resolve, 2000))
          if (!alive.current) return
          const state = await api('skillProgress', undefined, result.name)
          if (!alive.current) return
          if (state.pid && state.pid !== result.pid) break
          if (state.running) continue
          if (state.exit_code === 0) {
            changed({ notice: ui('技能列表已同步') })
            return
          }
          if (typeof state.exit_code === 'number') {
            report(ui('技能操作失败，请检查网关日志。'))
            return
          }
          break
        }
        if (alive.current) report(ui('暂时无法确认任务结果，请稍后刷新技能列表。'))
      }
      void check().catch(() => {
        if (alive.current) report(ui('暂时无法读取任务状态，请稍后刷新。'))
      })
    }
    if (directory)
      w.notify(
        result?.notice ||
          (result?.restart_required || result?.live?.applied === false
            ? ui('已保存，重启网关后生效')
            : ui('已完成')),
      )
    note(
      result?.notice ||
        (result?.restart_required || result?.live?.applied === false
          ? ui('已保存，重启网关后生效')
          : ui('已完成')),
    )
    reload((n) => n + 1)
    refresh()
  }
  const open = (d: Dialog) => {
    report('')
    note('')
    edit(d)
  }
  const confirm = (
    title: string,
    info: string,
    submit: NonNullable<Dialog['submit']>,
    action = ui('确认'),
    danger = false,
  ) => open({ title, info, action, danger, submit })
  const choose = (title: string, options: Record<string, () => void>, info?: string) =>
    open({ title, info, options })
  const inspect = async (fn: () => Promise<Dialog>) => {
    report('')
    wait(true)
    try {
      const d = await fn()
      if (alive.current) open(d)
    } catch (e) {
      report(clean(e))
    } finally {
      wait(false)
    }
  }
  const entry = (name: string, open: () => void, note?: string, status?: string): Entry => ({
    name,
    open,
    note,
    status,
  })
  const group = (title: string, entries: Entry[], add?: () => void, label?: string): Group => ({
    title,
    entries,
    add,
    label,
  })
  function keyEditor(key: string, meta: Dict, provider = false) {
    const editKey = () =>
      open({
        title: ui('配置 ') + key,
        info: meta.description,
        fields: [
          { ...secret('value', ui('新值'), true), kind: meta.is_password === false ? undefined : 'password' },
        ],
        submit: (v) => api('keySet', { key, value: v.value, provider_setup: provider }),
      })
    if (!meta.is_set) return editKey()
    choose(
      key,
      {
        更换: editKey,
        清除: () =>
          confirm(
            ui('清除 ') + key,
            ui('会影响使用此凭据的工具和服务。'),
            () => api('keyDelete', { key }),
            ui('确认清除'),
            true,
          ),
      },
      ui('已配置，原值不会回显。'),
    )
  }
  function keys(env: Dict, provider: boolean) {
    return Object.entries(env)
      .filter(([, x]) =>
        provider
          ? x.provider || x.category === 'provider'
          : x.tools?.length || (!x.provider && x.category !== 'provider'),
      )
      .sort((a, b) => Number(b[1].is_set) - Number(a[1].is_set))
      .map(([k, x]) =>
        entry(
          x.provider_label || k,
          () => keyEditor(k, x, provider),
          x.provider_label ? k : x.description,
          x.is_set ? ui('已配置') : ui('未配置'),
        ),
      )
  }
  function endpoint(x: Dict = {}) {
    const form = () =>
      open({
        title: x.id ? ui('编辑端点') : ui('添加端点'),
        variant: 'endpoint',
        info: x.id ? ui('密钥留空时，网关会保留原密钥。') : ui('密钥仅发送至当前网关。'),
        fields: [
          { ...text('name', ui('名称'), x.name, true), placeholder: ui('端点名称') },
          {
            ...text('base_url', ui('服务地址'), x.base_url, true),
            kind: 'url',
            placeholder: 'https://api.example.com/v1',
          },
          { ...text('model', ui('默认模型'), x.model, true), placeholder: ui('模型 ID') },
          { ...secret('api_key', ui('API 密钥')), placeholder: x.id ? ui('留空保留原密钥') : ui('选填') },
          choice(
            'api_mode',
            ui('接口协议'),
            ['', 'chat_completions', 'codex_responses', 'anthropic_messages'],
            x.api_mode || '',
          ),
          {
            ...text('context_length', ui('上下文长度'), x.context_length),
            kind: 'number',
            placeholder: ui('模型默认值'),
          },
          toggle('discover_models', ui('自动发现模型'), x.discover_models !== false),
        ],
        test: async (v) => {
          const r = await api('endpointTest', payload(v))
          if (!r.reachable) throw Error(ui('无法连接，请检查服务地址和密钥'))
          return ui('连接成功 ') + (r.models || []).slice(0, 6).join('、')
        },
        submit: (v) => api('endpointSave', payload(v)),
      })
    function payload(v: Dict) {
      return {
        ...v,
        id: x.id,
        api_key: v.api_key || undefined,
        context_length: v.context_length || undefined,
        models: x.models,
      }
    }
    if (!x.id) return form()
    choose(
      x.name,
      {
        编辑端点: form,
        设为主模型: () =>
          confirm(ui('切换主模型'), x.name + ' · ' + x.model + ui('，新会话将使用这个端点。'), () =>
            api('endpointActivate', {}, x.id),
          ),
        删除端点: () =>
          confirm(ui('删除端点'), x.name, () => api('endpointDelete', undefined, x.id), ui('确认删除'), true),
      },
      x.base_url,
    )
  }
  function auxiliary(x: Dict) {
    const submit = async (v: Dict) => {
      const body = { ...v, task: x.task, reasoning_effort: v.reasoning_effort || null }
      const r = await api('assign', body)
      if (r.confirm_required)
        return {
          next: {
            title: ui('确认模型变更'),
            info: r.confirm_message,
            submit: () => api('assign', { ...body, confirm_expensive_model: true }),
          },
        }
      return r
    }
    open({
      title: x.label || x.task,
      info: ui('设置辅助任务使用的模型，新会话生效。'),
      fields: [
        text('provider', ui('供应商'), x.provider, true),
        text('model', ui('模型 ID'), x.model, true),
        choice(
          'reasoning_effort',
          ui('推理强度'),
          ['', 'none', 'low', 'medium', 'high', 'xhigh'],
          x.reasoning_effort || '',
        ),
      ],
      submit,
    })
  }
  function channel(x: Dict) {
    const vars: Dict[] = x.env_vars || []
    const fields: Input[] = [toggle('enabled', ui('启用渠道'), !!x.enabled)]
    for (const item of vars) {
      fields.push({
        ...text(item.key, item.prompt || item.key, item.value || ''),
        kind: item.is_password ? 'password' : undefined,
        hint: [
          item.key,
          item.is_set ? ui('已配置，留空保留') : item.required ? ui('启用时必填') : ui('选填'),
        ].join(' · '),
      })
      if (item.is_set) fields.push(toggle('clear:' + item.key, ui('清除 ') + item.key, false))
    }
    open({
      title: x.name,
      info: [x.description, x.error_message, x.home_channel?.name].filter(Boolean).join('\n'),
      fields,
      test: async () => {
        const r = await api('channelTest', {}, x.id)
        return r.message || r.state || ui('测试完成（已保存配置）')
      },
      submit: async (v) => {
        const env: Dict = {},
          clear_env: string[] = []
        for (const item of vars) {
          const key = item.key
          if (v['clear:' + key]) clear_env.push(key)
          else if (v[key] && v[key] !== item.value) env[key] = v[key]
          if (v.enabled && item.required && (v['clear:' + key] || (!item.is_set && !v[key])))
            throw Error(ui('请填写 ') + key)
        }
        return api('channelSave', { enabled: v.enabled, env, clear_env }, x.id)
      },
    })
  }
  function tools(x: Dict) {
    void inspect(async () => {
      const info = [x.description, ...(x.tools || [])].filter(Boolean).join('\n'),
        title = x.label || x.name
      const config = await api('toolConfig', undefined, x.name).catch(() => null)
      if (!config?.providers?.length) return { title, info }
      const options: Record<string, () => void> = {}
      for (const p of config.providers) {
        const name = p.name
        options[name + (p.is_active ? ui(' · 当前') : '')] = () => {
          const capabilities = p.capabilities || []
          const actions: Record<string, () => void> = {}
          const apply = (capability?: string) =>
            confirm(
              ui('选择 ') + name,
              ui('修改 ') +
                title +
                ui(' 的服务商') +
                (p.status === 'needs_auth' ? ui('。该服务需要额外授权。') : ''),
              async () => {
                const r = await api('toolProvider', { provider: name, capability }, x.name)
                return r.needs_nous_auth ? { notice: ui('已保存此选择，还需在供应商账号完成授权。') } : r
              },
            )
          if (capabilities.length)
            for (const c of capabilities)
              actions[c === 'search' ? ui('用于搜索') : ui('用于提取网页')] = () => apply(c)
          else actions['设为当前服务商'] = () => apply()
          for (const item of [...(p.env_vars || []), ...(p.alt_env_vars || [])])
            actions[ui('配置 ') + item.key] = () => keyEditor(item.key, item)
          if (p.is_active && ['image_gen', 'video_gen'].includes(x.name))
            actions['选择生成模型'] = () =>
              inspect(async () => {
                const models = await api('toolModels', undefined, x.name)
                if (!models.models?.length) throw Error(ui('该服务商未返回模型'))
                return {
                  title: ui('选择生成模型'),
                  fields: [
                    choice(
                      'model',
                      ui('模型'),
                      models.models.map((m: Dict) => m.id),
                      models.current || models.default,
                    ),
                  ],
                  submit: (v) => api('toolModel', { model: v.model, provider: name }, x.name),
                }
              })
          choose(name, actions, p.tag)
        }
      }
      return { title, info, options }
    })
  }
  function presets(data: Dict): Group {
    const names = Object.keys(data.presets)
    const save = async (body: Dict) => {
      const latest = await api('moa')
      if (JSON.stringify(latest) !== JSON.stringify(data)) throw Error(ui('模型预设已更新，请刷新后再修改'))
      return api('moaSave', {
        default_preset: data.default_preset,
        active_preset: data.active_preset,
        presets: data.presets,
        ...body,
      })
    }
    function configure(name: string, copy = false) {
      const p = data.presets[name]
      const fields: Input[] = [
        ...(copy ? [text('name', ui('预设名称'), '', true)] : []),
        toggle('enabled', ui('启用预设'), p.enabled !== false),
        text('provider', ui('汇总供应商'), p.aggregator.provider, true),
        text('model', ui('汇总模型'), p.aggregator.model, true),
        {
          key: 'references',
          label: ui('参考模型'),
          kind: 'textarea',
          hint: ui('每行一组，格式为 供应商/模型 ID。使用多个模型可能增加费用。'),
          value: p.reference_models.map((x: Dict) => x.provider + '/' + x.model).join('\n'),
          required: true,
        },
        choice('fanout', ui('运行频率'), ['user_turn', 'per_iteration', 'every_n:2', 'every_n:3'], p.fanout),
        choice(
          'degraded_reference_policy',
          ui('参考模型失败时'),
          ['loud', 'silent'],
          p.degraded_reference_policy,
        ),
        ...['reference_temperature', 'aggregator_temperature', 'reference_timeout'].map((key, i): Input => ({
          key,
          kind: 'number',
          label: [ui('参考温度'), ui('汇总温度'), ui('超时秒数')][i],
          value: p[key] ?? '',
        })),
      ]
      open({
        title: copy ? ui('新建协作预设') : name,
        fields,
        submit: async (v) => {
          const id = copy ? v.name.trim() : name
          if (!id || (copy && Object.hasOwn(data.presets, id))) throw Error(ui('请使用新的预设名'))
          const { model, provider, references, name: _, ...opts } = v
          for (const key of ['reference_temperature', 'aggregator_temperature', 'reference_timeout'])
            if (opts[key] === '') opts[key] = null
          const reference_models = parseLines(references).map((s, i) => {
            const j = s.indexOf('/')
            if (j <= 0 || j === s.length - 1) throw Error(ui('请检查参考模型格式'))
            const previous = p.reference_models.find((x: Dict) => x.provider + '/' + x.model === s)
            return { ...previous, provider: s.slice(0, j), model: s.slice(j + 1) }
          })
          return save({
            presets: {
              ...data.presets,
              [id]: { ...p, ...opts, aggregator: { ...p.aggregator, model, provider }, reference_models },
            },
          })
        },
      })
    }
    const rows = names.map((name) =>
      entry(
        name,
        () => {
          const actions: Record<string, () => void> = {
            编辑预设: () => configure(name),
            设为默认: () => confirm(ui('设为默认预设'), name, () => save({ default_preset: name })),
          }
          const on = data.active_preset === name
          actions[on ? ui('停止使用') : ui('开始使用')] = () =>
            confirm(ui('切换多模型协作'), name + ui(' · 启用后可能增加模型调用费用。'), () =>
              save({ active_preset: on ? '' : name }),
            )
          if (!on && name !== data.default_preset)
            actions['删除预设'] = () =>
              confirm(
                ui('删除预设'),
                name,
                () => {
                  const all = { ...data.presets }
                  delete all[name]
                  return save({ presets: all })
                },
                ui('确认删除'),
                true,
              )
          choose(name, actions)
        },
        data.presets[name].aggregator.model,
        name === data.active_preset ? ui('使用中') : name === data.default_preset ? ui('默认') : '',
      ),
    )
    return group('多模型协作', rows, () => configure(data.default_preset, true), ui('新建'))
  }
  function plugin(x: Dict) {
    const key = x.key || x.name,
      enabled = ['active', 'enabled', 'default', 'always on'].includes(x.status)
    const schema: Dict[] = x.settings_schema || []
    const general = schema.filter((s) => s.type !== 'secret')
    const actions: Record<string, () => void> = {}
    if (general.length)
      actions['编辑配置'] = () =>
        open({
          title: x.name,
          fields: general.map((s) => ({
            key: s.key,
            label: s.label || s.key,
            kind: s.type === 'enum' || s.type === 'string' ? undefined : s.type,
            options: s.choices || undefined,
            required: s.required,
            hint: s.description,
            value:
              s.type === 'json'
                ? JSON.stringify(s.value ?? s.default ?? {}, null, 2)
                : (s.value ?? s.default ?? (s.type === 'boolean' ? false : '')),
          })),
          submit: (v) => rpc('plugins.manage', { action: 'settings', key, values: v }),
        })
    for (const s of schema)
      if (s.type === 'secret' && s.env)
        actions[ui('配置 ') + s.env] = () =>
          keyEditor(s.env, { is_set: s.has_value, description: s.description })
    async function updatePlugin(options: Dict = {}): Promise<Dict> {
      const r = await w.rpc('plugins.manage', { profile, action: 'update', name: x.name, ...options })
      if (r.consent_required && !options.accept_capabilities && r.delta_lines?.length) {
        return {
          next: {
            title: ui('确认新增权限'),
            info: [x.name, ...r.delta_lines].join('\n'),
            action: ui('同意并更新'),
            submit: () => updatePlugin({ ...options, accept_capabilities: true }),
          },
        }
      }
      if (r.scan_blocked)
        throw Error(
          [r.error, ...(r.scan_findings || []).map((i: Dict) => i.description)].join('\n') ||
            ui('安全检查阻止了此次更新'),
        )
      if (!r.ok) throw Error(r.error || ui('更新失败'))
      return r
    }
    const verb = enabled ? ui('停用插件') : ui('启用插件')
    actions[verb] = () =>
      confirm(verb, x.name + ' · ' + (x.description || key), () =>
        rpc('plugins.manage', { action: 'toggle', key, enable: !enabled }),
      )
    if (x.source !== 'bundled') {
      actions['检查并更新'] = () => confirm(ui('更新插件'), x.name, () => updatePlugin())
      actions['卸载插件'] = () =>
        confirm(
          ui('卸载插件'),
          x.name,
          () => rpc('plugins.manage', { action: 'remove', name: x.name }),
          ui('确认卸载'),
          true,
        )
    }
    choose(x.name, actions, [x.version, x.description, x.status].filter(Boolean).join(' · '))
  }
  function addPlugin() {
    open({
      title: ui('安装智能体插件'),
      fields: [text('identifier', ui('插件来源或仓库地址'), '', true)],
      action: ui('检查来源'),
      submit: async (v) => {
        const result = await rpc('plugins.manage', { action: 'inspect', identifier: v.identifier })
        if (!result.agent || result.insecure || !result.sha) throw Error(ui('来源不安全或未找到智能体插件'))
        return {
          next: {
            title: ui('确认安装插件'),
            action: ui('安装'),
            info: [
              v.identifier,
              result.agent_name,
              result.sha,
              ...(result.capabilities?.declared || []).map(
                (k: string) => k + ' · ' + (result.capabilities.descriptions?.[k] || ''),
              ),
              ...(result.warnings || []),
              ui('插件会在网关运行代码，请确认来源可信。'),
            ]
              .filter(Boolean)
              .join('\n'),
            submit: () =>
              rpc('plugins.manage', {
                action: 'install',
                identifier: v.identifier,
                inspected_sha: result.sha,
                ...(result.capabilities?.hash
                  ? { capability_consent: { sha: result.sha, hash: result.capabilities.hash } }
                  : {}),
                enable: false,
              }),
          },
        }
      },
    })
  }
  function mcp(x: Dict) {
    const name = x.name
    const actions: Record<string, () => void> = {
      [x.enabled ? ui('停用服务') : ui('启用服务')]: () =>
        confirm(ui('修改 MCP 服务'), name, () => api('mcpToggle', { enabled: !x.enabled }, name)),
      测试连接: () =>
        inspect(async () => {
          const r = await rpc('mcp.servers.test', { name, refresh: true })
          return {
            title: ui('连接测试'),
            info: r.oauth_needed
              ? ui('此服务需要 OAuth 授权')
              : ui('可用工具 ') + r.tools.length + ui(' 个\n') + r.tools.map((t: Dict) => t.name).join('、'),
          }
        }),
      筛选工具: () =>
        open({
          title: ui('筛选工具'),
          fields: [
            choice('mode', ui('筛选模式'), ['仅允许', '排除'], x.tools?.include ? '仅允许' : '排除'),
            {
              key: 'tools',
              label: ui('工具名，每行一项'),
              kind: 'textarea',
              value: (x.tools?.include || x.tools?.exclude || []).join('\n'),
            },
          ],
          submit: (v) =>
            api('mcpTools', { [v.mode === '仅允许' ? 'include' : 'exclude']: parseLines(v.tools) }, name),
        }),
    }
    if (x.source !== 'plugin') {
      actions['配置密钥'] = () =>
        open({
          title: ui('配置 MCP 密钥'),
          fields: [text('env_var', ui('环境变量名')), secret('value', ui('密钥'), true)],
          submit: (v) =>
            rpc('mcp.servers.set_api_key', { name, value: v.value, env_var: v.env_var || undefined }),
        })
      actions['移除服务'] = () =>
        confirm(ui('移除 MCP 服务'), name, () => rpc('mcp.servers.remove', { name }), ui('确认移除'), true)
    }
    choose(name, actions, x.description || x.transport)
  }
  function addMcp() {
    choose(
      ui('添加 MCP 服务'),
      Object.fromEntries(
        ['http', 'stdio'].map((kind) => [
          ui(labels[kind]),
          () =>
            open({
              title: ui('添加 ') + ui(labels[kind]) + ui(' 服务'),
              info:
                kind === 'stdio'
                  ? ui('命令会在当前智能体所在的网关执行，请核对命令与参数。')
                  : ui('请使用可信的服务器地址。'),
              fields: [
                text('name', ui('服务名称'), '', true),
                ...(kind === 'stdio'
                  ? [
                      text('command', ui('命令'), '', true),
                      { key: 'args', label: ui('参数，每行一项'), kind: 'textarea' } as Input,
                    ]
                  : [
                      { ...text('url', ui('服务地址'), '', true), kind: 'url' } as Input,
                      secret('token', ui('访问凭据')),
                    ]),
              ],
              submit: (v) =>
                rpc('mcp.servers.add', {
                  name: v.name,
                  config: kind === 'http' ? { url: v.url } : { command: v.command, args: parseLines(v.args) },
                  bearer_token: v.token || undefined,
                }),
            }),
        ]),
      ),
    )
  }
  function vault(kind: string, x: Dict = {}) {
    const fields: Input[] = [text('label', ui('显示名称'), x.label, true)]
    if (kind === 'login')
      fields.push(
        { ...text('origin', ui('网站来源'), x.origin, true), kind: 'url' },
        choice('identifier_type', ui('账号类型'), ['email', 'phone', 'username'], x.identifier_type),
        text('identifier', ui('账号'), x.identifier, true),
        secret('password', ui('密码'), !x.id),
        secret('otp_secret', ui('一次性密码密钥')),
      )
    else
      for (const [key, label] of Object.entries(
        kind === 'payment'
          ? {
              card_number: ui('卡号'),
              cardholder_name: ui('持卡人'),
              exp_month: ui('到期月'),
              exp_year: ui('到期年'),
              cvc: ui('安全码'),
              billing_postal_code: ui('邮编'),
            }
          : {
              address_line1: ui('地址'),
              address_line2: ui('详细地址'),
              city: ui('城市'),
              postal_code: ui('邮编'),
              state: ui('省份'),
              country: ui('国家'),
            },
      )) {
        fields.push(secret(key, label!, !x.id && !['state', 'address_line2'].includes(key)))
      }
    open({
      title: (x.id ? ui('编辑') : ui('添加')) + ui(labels[kind]),
      variant: 'credential',
      fields,
      info: x.id ? ui('敏感字段留空保留原值。') : ui('由当前网关的保险库保存。'),
      submit: async ({ label, origin, ...data }) => {
        const values = Object.fromEntries(Object.entries(data).filter(([, v]) => v !== ''))
        return x.id
          ? rpc('vault.update', { id: x.id, label, origin, expected_revision: x.revision, secret: values })
          : rpc('vault.add', { label, origin, kind, secret: values })
      },
    })
  }
  function skill(name: string, record?: Dict) {
    const lock = (locked: boolean) =>
      confirm(locked ? ui('禁止智能体修改技能') : ui('允许智能体修改技能'), name, () =>
        api('skillLock', { name, locked }),
      )
    const editable = !record?.provenance || ['agent', 'external'].includes(record.provenance)
    const actions: Record<string, () => void> = {
      [editable ? ui('查看和编辑') : ui('查看技能正文')]: () =>
        inspect(async () => {
          const original = await api('skillContent', undefined, undefined, { name, path: record?.path })
          if (typeof original.content !== 'string') throw Error(ui('未获取到技能正文'))
          if (!editable) return { title: name, info: original.content }
          return {
            title: name,
            fields: [
              {
                key: 'content',
                label: 'SKILL.md',
                kind: 'textarea',
                required: true,
                value: original.content,
              },
            ],
            submit: async (v) => {
              const now = await api('skillContent', undefined, undefined, { name, path: record?.path })
              if (now.content !== original.content || now.path !== original.path)
                throw Error(ui('技能已变更，请重新打开'))
              return api('skillSave', { name, content: v.content, path: original.path })
            },
          }
        }),
      锁定: () => lock(true),
      解锁: () => lock(false),
      卸载: () =>
        confirm(
          ui('卸载技能'),
          name,
          async () => {
            const job = await api('skillRemove', { name })
            return { ...job, notice: ui('已提交卸载请求') }
          },
          ui('确认卸载'),
          true,
        ),
    }
    if (record?.provenance && record.provenance !== 'hub') delete actions['卸载']
    if (typeof record?.locked === 'boolean') delete actions[record.locked ? ui('锁定') : ui('解锁')]
    choose(name, actions)
  }
  const skillMenu = () =>
    choose(ui('添加技能'), {
      从目录安装: addSkill,
      新建技能: () =>
        open({
          title: ui('新建技能'),
          fields: [
            text('name', ui('技能名称'), '', true),
            text('category', ui('分类')),
            { key: 'content', label: 'SKILL.md', kind: 'textarea', required: true },
          ],
          submit: (v) => api('skillCreate', v),
        }),
    })
  function addSkill() {
    open({
      title: ui('查找技能'),
      fields: [text('q', ui('技能关键词'), '', true)],
      action: ui('搜索'),
      submit: async (v) => {
        const found = await api('skills', undefined, undefined, { q: v.q })
        const ids: string[] = (found.results || []).map((x: Dict) => x.identifier).filter(Boolean)
        if (!ids.length) throw Error(ui('没有匹配的技能'))
        return {
          next: {
            title: ui('选择技能'),
            fields: [choice('identifier', ui('来源和技能'), ids)],
            action: ui('查看安全检查'),
            submit: async ({ identifier }: Dict) => {
              const r = await api('skillScan', undefined, undefined, { identifier })
              const ok = ['allow', 'ask'].includes(r.policy)
              return {
                next: {
                  title: ok ? ui('确认安装技能') : ui('网关已阻止安装'),
                  info: [
                    identifier,
                    r.summary,
                    r.policy_reason,
                    ...(r.findings || []).map((x: Dict) => x.description),
                  ].join('\n'),
                  action: ui('安装'),
                  submit: ok
                    ? async () => {
                        const job = await api('skillInstall', { identifier })
                        return { ...job, notice: ui('已提交安装请求') }
                      }
                    : undefined,
                },
              }
            },
          },
        }
      },
    })
  }
  function signIn(x: Dict) {
    if (providerCanDisconnect(x))
      return confirm(
        ui('断开授权'),
        x.name + ' · ' + (x.status.email || x.status.account_email || ''),
        () => api('signOut', undefined, x.id),
        ui('确认断开'),
        true,
      )
    confirm(
      ui('授权登录'),
      x.name + ui(' 将通过服务商验证账号。'),
      async () => {
        const r = await api('signIn', {}, x.id)
        if (!r.session_id) throw Error(ui('网关未返回登录会话'))
        return { auth: { ...r, id: x.id, name: x.name } }
      },
      ui('开始授权'),
    )
  }
  useEffect(() => {
    if (!auth) return
    let active = true,
      timer: number,
      finished = false
    const poll = async () => {
      try {
        const r = await api('authStatus', undefined, auth.id, { session: auth.session_id })
        if (!active) return
        if (r.status === 'approved') {
          finished = true
          authorize(undefined)
          changed({ notice: ui('已登录 ') + auth.name })
          return
        }
        if (['expired', 'cancelled', 'error', 'denied'].includes(r.status))
          throw Error(ui('授权未完成，请重试'))
        timer = window.setTimeout(poll, Math.max(2, auth.poll_interval || 3) * 1000)
      } catch (e) {
        if (active) {
          authorize(undefined)
          report(clean(e))
        }
      }
    }
    timer = window.setTimeout(poll, 2500)
    return () => {
      active = false
      clearTimeout(timer)
      if (!finished) void api('authCancel', undefined, auth.session_id).catch(() => {})
    }
  }, [auth])
  useEffect(() => {
    alive.current = true
    let active = true
    const requests: Promise<Group>[] = []
    function add(title: string, fetch: () => Promise<Entry[]>, create?: () => void, label?: string) {
      requests.push(
        fetch()
          .then((rows) => group(title, rows, create, label))
          .catch((e) => ({ ...group(title, [], create, label), error: clean(e) })),
      )
    }
    if (tab === 'general')
      add(ui('智能体管理'), async () => [
        entry(
          ui('启动时默认打开'),
          () =>
            confirm(
              ui('默认智能体'),
              w.startupBot === profile
                ? ui('取消本机的默认选择？')
                : ui('下次登录当前网关时，优先打开 ') + b.name,
              async () => w.setStartupBot(w.startupBot === profile ? '' : profile),
            ),
          ui('只影响当前账号在这台电脑上的启动选择'),
          w.startupBot === profile ? ui('已设置') : ui('设置'),
        ),
        ...(!b.defaultProfile && profile !== 'default'
          ? [
              entry(
                ui('删除智能体'),
                () =>
                  confirm(
                    ui('删除 ') + b.name + '？',
                    ui('将从网关删除当前智能体及其配置。此操作无法撤销。'),
                    async () => {
                      await w.roster.remove(b)
                      close()
                    },
                    ui('确认删除'),
                    true,
                  ),
                ui('删除远程智能体及配置'),
              ),
            ]
          : []),
        entry(
          ui('复制智能体'),
          () =>
            open({
              title: ui('复制智能体'),
              info: ui('从当前 Bot 复制配置，沿用网关的授权共享方式，不复制消息渠道。'),
              fields: [text('name', ui('新名称'), b.name + ui(' 副本'), true)],
              action: ui('创建副本'),
              submit: async (v) => {
                await w.create(v.name.trim(), b.role, b.color, undefined, profile)
                close()
              },
            }),
          ui('从现有配置新建独立 Bot'),
        ),
      ])
    if (tab === 'model')
      requests.push(
        api('moa')
          .then(presets)
          .catch(() => group('多模型协作', [])),
      )
    if (tab === 'model')
      add(ui('辅助任务模型'), async () =>
        (await api('auxiliary')).tasks.map((x: Dict) =>
          entry(
            x.label || x.task,
            () => auxiliary(x),
            [x.provider, x.model].filter(Boolean).join(' / ') || ui('跟随主模型'),
          ),
        ),
      )
    if (tab === 'plugins')
      add(
        ui('网关插件'),
        async () =>
          (await rpc('plugins.manage', { action: 'list' })).plugins.map((x: Dict) =>
            entry(
              x.name,
              () => plugin(x),
              x.description || x.version,
              x.status === 'enabled'
                ? ui('已启用')
                : ['disabled', 'not enabled'].includes(x.status)
                  ? ui('已停用')
                  : x.status,
            ),
          ),
        addPlugin,
        ui('安装'),
      )
    if (tab === 'skills')
      add(
        ui('技能文件'),
        async () =>
          (await w.rpc('profiles.describe', { name: profile })).skills.map((x: Dict) =>
            entry(x.name, () => skill(x.name), 'SKILL.md'),
          ),
        skillMenu,
        ui('添加'),
      )
    if (tab === 'tools') {
      add(ui('可用工具'), async () => {
        const list = await api('tools')
        return (Array.isArray(list) ? list : list.toolsets).map((x: Dict) =>
          entry(x.label || x.name, () => tools(x), x.description, (x.tools || []).length + ui(' 项')),
        )
      })
      add(ui('工具凭据'), async () => keys(await api('env'), false))
    }
    if (tab === 'connections') {
      add(
        ui('应用账号'),
        async () =>
          (await rpc('connectors.accounts')).accounts.map((x: Dict) =>
            entry(
              x.alias || x.label || x.connector,
              () =>
                choose(x.connector, {
                  修改别名: () =>
                    open({
                      title: ui('修改别名'),
                      fields: [text('alias', ui('账号别名'), x.alias, true)],
                      submit: (v) =>
                        rpc('connectors.accounts.rename', { alias: v.alias, connection_id: x.connection_id }),
                    }),
                  断开连接: () =>
                    confirm(
                      ui('断开连接'),
                      x.label + ui(' · 此操作会影响共享此账号的连接。'),
                      () => rpc('connectors.accounts.remove', { connection_id: x.connection_id }),
                      ui('确认断开'),
                      true,
                    ),
                }),
              x.connector,
              x.active ? ui('已连接') : x.status,
            ),
          ),
        apps,
        ui('连接应用'),
      )
      add(
        ui('MCP 服务管理'),
        async () =>
          (await rpc('mcp.servers.list')).servers.map((x: Dict) =>
            entry(
              x.name,
              () => mcp(x),
              x.description || x.transport,
              x.enabled ? ui('已启用') : ui('已停用'),
            ),
          ),
        addMcp,
      )
    }
    if (tab === 'messaging') {
      add(ui('消息平台'), async () => {
        const data = await api('channels')
        return [
          ...data.platforms.map((x: Dict) =>
            entry(
              x.name,
              () =>
                x.relay_exclusive ? open({ title: x.name, info: ui('由团队网关统一管理') }) : channel(x),
              x.description,
              x.enabled ? ui('已启用') : x.configured ? ui('已停用') : ui('待配置'),
            ),
          ),
          ...(data.available || []).map((x: Dict) =>
            entry(
              x.title || x.name,
              () =>
                x.blocked
                  ? open({ title: x.name, info: x.blocked_reason })
                  : confirm(
                      ui('安装消息平台'),
                      x.name + ui(' 将在网关上安装插件和依赖。') + (x.disclosure || ''),
                      () => api('channelInstall', {}, x.name),
                      ui('安装'),
                    ),
              x.summary,
              ui('未安装'),
            ),
          ),
        ]
      })
      add(ui('配对用户'), async () => {
        const r = await api('pairing')
        return [...r.pending, ...r.approved].map((x: Dict) => {
          const pending = !!x.request_id
          const action = pending ? ui('批准配对') : ui('撤销授权')
          return entry(
            x.user_name || x.user_id,
            () =>
              confirm(
                action,
                x.platform + ' · ' + x.user_id,
                () =>
                  pending
                    ? api('approve', { platform: x.platform, request_id: x.request_id })
                    : api('revoke', { platform: x.platform, user_id: x.user_id }),
                action,
                !pending,
              ),
            x.platform,
            pending ? ui('待确认') : ui('已授权'),
          )
        })
      })
    }
    if (tab === 'providers') {
      add(
        ui('自定义端点'),
        async () =>
          (await api('endpoints')).endpoints.map((x: Dict) =>
            entry(x.name, () => endpoint(x), x.model, x.is_current ? ui('当前使用') : ''),
          ),
        () => endpoint(),
      )
      add(ui('供应商账号'), async () =>
        (await api('accounts')).providers
          .filter((x: Dict) => x.flow !== 'external')
          .map((x: Dict) =>
            entry(
              x.name,
              () => signIn(x),
              x.status?.email || x.status?.account_email || x.subtitle,
              x.status?.logged_in && !x.status?.expired ? ui('已登录') : ui('登录'),
            ),
          ),
      )
      add(ui('供应商凭据'), async () => keys(await api('env'), true))
    }
    if (tab === 'browser') {
      add(
        ui('保险库'),
        async () =>
          (await rpc('vault.list')).items.map((x: Dict) =>
            entry(
              x.label,
              () =>
                x.backend && x.backend !== 'local'
                  ? open({ title: x.label, info: x.backend })
                  : choose(x.label, {
                      编辑: () => vault(x.kind, x),
                      删除: () =>
                        confirm(
                          ui('删除保险库条目'),
                          x.label,
                          () => rpc('vault.remove', { id: x.id }),
                          ui('确认删除'),
                          true,
                        ),
                    }),
              x.origin || x.backend,
              ui(labels[x.kind]),
            ),
          ),
        () =>
          open({
            title: ui('添加保险库条目'),
            variant: 'vault',
            options: {
              登录账号: () => vault('login'),
              地址: () => vault('address'),
              付款信息: () => vault('payment'),
            },
          }),
      )
      add(ui('保险库来源'), async () =>
        (await rpc('vault.sources')).sources
          .filter((x: Dict) => x.installed)
          .map((x: Dict) =>
            entry(
              x.display_name || x.name,
              () => {
                const actions: Record<string, () => void> = {}
                actions[x.enabled ? ui('停用') : ui('启用')] = () =>
                  confirm(ui('修改保险库来源'), x.name, () =>
                    rpc('vault.source.set', { name: x.name, enabled: !x.enabled }),
                  )
                if (x.enabled && x.needs_unlock)
                  actions[x.unlocked ? ui('锁定') : ui('解锁')] = () =>
                    open({
                      title: x.display_name,
                      fields: x.unlocked ? [] : [secret('password', ui('主密码'), true)],
                      submit: (v) => rpc(x.unlocked ? 'vault.lock' : 'vault.unlock', { name: x.name, ...v }),
                    })
                choose(x.name, actions)
              },
              x.name,
              x.enabled ? ui('已启用') : ui('已停用'),
            ),
          ),
      )
    }
    wait(!!requests.length)
    const received: Group[] = []
    requests.forEach(
      (job, i) =>
        void job.then((g) => {
          if (!active) return
          received[i] = g
          show(received.filter((g) => g && (g.title !== '多模型协作' || g.entries.length)))
          if (received.filter(Boolean).length === requests.length) wait(false)
        }),
    )
    return () => {
      active = false
      alive.current = false
    }
  }, [tab, profile, load])
  const link = auth?.auth_url || auth?.verification_url
  return (
    <>
      {directory?.({ open, inspect, plugin, skill, mcp, signIn, channel, addPlugin, addMcp, skillMenu })}
      {busy && (
        <p className="sectionNote" role="status">
          {ui('正在读取…')}
        </p>
      )}
      {status && !directory && (
        <p className="resourceNote" role="status">
          <Check size={14} />
          {status}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {groups.map((g) => (
        <Collection key={g.title} group={g} reload={() => reload((n) => n + 1)} />
      ))}
      {groups.length > 0 && tab !== 'general' && (
        <button
          disabled={busy}
          className="reloadConfig"
          onClick={() => {
            note('')
            reload((n) => n + 1)
            refresh()
          }}
        >
          <RefreshCw size={13} />
          {ui('刷新列表')}
        </button>
      )}
      {dialog && (
        <EditDialog
          key={dialog.title + dialog.action + String(!!dialog.options)}
          dialog={dialog}
          bot={b}
          close={() => edit(undefined)}
          done={(r) => {
            changed(r)
          }}
        />
      )}
      {auth && !dialog && (
        <Modal title={ui('登录 ') + auth.name} cls="authEditor" close={() => authorize(undefined)}>
          <p>{ui('请在服务商处确认授权。完成后会自动同步登录状态。')}</p>
          {auth.user_code && <code>{auth.user_code}</code>}
          <div className="actions">
            <ModalClose>{ui('取消')}</ModalClose>
            {auth.flow === 'pkce' && (
              <button
                onClick={() =>
                  open({
                    title: ui('提交授权码'),
                    fields: [secret('code', ui('服务商返回的授权码'), true)],
                    submit: async (v) => {
                      const result = await api(
                        'authCode',
                        { session_id: auth.session_id, code: v.code },
                        auth.id,
                      )
                      authorize(undefined)
                      return result
                    },
                  })
                }
              >
                {ui('输入授权码')}
              </button>
            )}
            {typeof link === 'string' && /^https:\/\//i.test(link) && (
              <button className="primary" onClick={() => window.hermes.openWeb(link).catch(w.handle)}>
                {ui('前往服务商授权')}
              </button>
            )}
          </div>
        </Modal>
      )}
    </>
  )
}
