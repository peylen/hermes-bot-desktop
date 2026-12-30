import { ui, fieldLabel } from './i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import { ChevronRight, RefreshCw, Search, X } from 'lucide-react'
import { Dropdown } from './Dropdown'
import { Face, Modal, ModalClose, type Panel, type Show } from './components'
import { Field, optionNames } from './AgentSections'
import { ModelCatalog } from './BotSettings'
import { Resources } from './AgentResources'
import { RoutineList, RoutineForm } from './Routine'
import { quickFields, sections, type AgentSection } from './gateway/settings'
import { commonFields, planChanges, readProfiles, type Changes, type Snapshot } from './gateway/bulk'
import { clean } from './gateway/protocol'
import type { Workspace } from './gateway/model'
import type { Bot, Dict } from './types'

type Props = {
  w: Workspace
  panel: Panel
  bots: Bot[]
  show: Show
  close: () => void
  blocked: (dirty: boolean, busy: boolean) => void
}
const groups: Record<string, AgentSection[]> = {
  models: ['model', 'providers'],
  permissions: ['safety', 'tools', 'tools-advanced'],
  voice: ['voice'],
  advanced: [
    'chat',
    'memory',
    'workspace',
    'limits',
    'browser',
    'connections',
    'messaging',
    'plugins',
    'skills',
    'schedules',
    'instructions',
    'general',
  ],
}
const display = (v: Changes[string]) =>
  typeof v === 'boolean'
    ? v
      ? ui('开启')
      : ui('关闭')
    : ui(optionNames[String(v)]) || String(v) || ui('默认')
const formatList = (list: string[]) => list.join('、')
export default function GlobalSettings({ w, panel, bots, show, close, blocked }: Props) {
  const tabs = groups[panel]
  const [tab, select] = useState<AgentSection>(tabs[0])
  const [id, choose] = useState(
    bots.length === 1 || panel === 'permissions'
      ? bots.find((b) => b.id === w.bot?.id)?.id || bots[0]?.id || '*'
      : '*',
  )
  const [voiceGroup, setVoiceGroup] = useState('voice')
  const [query, search] = useState('')
  const single = bots.find((x) => x.id === id)
  const targets = single ? [single] : id === '*' ? bots : []
  const scope = JSON.stringify(targets.map((x) => x.id).sort())
  const [data, set] = useState<Snapshot[]>([]),
    [draft, edit] = useState<Changes>({})
  const [loading, load] = useState(true),
    [busy, wait] = useState(false),
    [revision, refresh] = useState(0)
  const [confirm, ask] = useState(false),
    [message, note] = useState('')
  const [create, newTask] = useState(false)
  const mounted = useRef(true)
  const dirty = !!Object.keys(draft).length
  const update = (d: Changes) => {
    edit(d)
    blocked(!!Object.keys(d).length, false)
    note('')
  }
  const reset = () => {
    set([])
    update({})
    refresh((n) => n + 1)
  }
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    let active = true
    ask(false)
    update({})
    if (dirty) note(ui('智能体列表已变化，请核对应用范围后重新编辑。'))
    if (w.demo || !targets.length) {
      set([])
      load(false)
      return
    }
    load(true)
    set([])
    void readProfiles(
      targets.map((t) => t.id),
      (key) => window.hermes.agentFields(key),
      () => active,
    ).then((result) => {
      if (!active) return
      set(
        targets.flatMap((t) =>
          result.has(t.id) ? [{ name: t.name, id: t.id, fields: result.get(t.id)! }] : [],
        ),
      )
      load(false)
    })
    return () => {
      active = false
    }
  }, [scope, w, revision])
  const failed = targets.filter((t) => !data.some((r) => r.id === t.id))
  const rows = commonFields(data)
  const term = query.toLowerCase().trim()
  const visible = rows.filter((f) =>
    term
      ? (f.key + f.label + fieldLabel(f.label)).toLowerCase().includes(term)
      : tab === 'voice'
        ? f.key.startsWith(voiceGroup + '.')
        : Object.hasOwn(quickFields[tab] || {}, f.key),
  )
  const apps = () => {
    w.appArea = 'apps'
    w.appFilter = ''
    show('apps', single)
  }
  const change = (key: string, v: Changes[string]) => {
    const field = rows.find((f) => f.key === key)!
    const next = { ...draft }
    if (!field.mixed && field.value === v) delete next[key]
    else next[key] = v
    update(next)
  }
  const inspect = () => {
    try {
      const planned = planChanges(data, draft)
      if (!planned.length) return update({})
      ask(true)
    } catch (e) {
      note(clean(e))
    }
  }
  const save = async () => {
    if (busy) return
    ask(false)
    wait(true)
    blocked(true, true)
    const next = [...data],
      errors: string[] = []
    try {
      for (const row of planChanges(data, draft)) {
        if (!w.active || !mounted.current) break
        note(ui('正在保存到 ') + row.name + '…')
        try {
          const fields = await window.hermes.agentFields(row.id, row.changes)
          next[next.findIndex((r) => r.id === row.id)] = { id: row.id, name: row.name, fields }
          if (!row.changes.every((c) => fields.some((f) => f.key === c.key && f.value === c.next)))
            errors.push(row.name + ui(' 未确认全部修改'))
        } catch (e) {
          errors.push(row.name + ' · ' + clean(e))
        }
      }
      set(next)
      update(errors.length ? draft : {})
      note(
        errors.length ? ui('未完成的修改：') + errors.join('；') : ui('已保存，部分更改将在新会话中生效。'),
      )
    } catch (e) {
      note(clean(e))
    } finally {
      wait(false)
      blocked(errors.length > 0, false)
    }
  }
  const shared = targets.length > 1
  const hasResources = [
    'tools',
    'model',
    'providers',
    'browser',
    'skills',
    'plugins',
    'messaging',
    'connections',
    'general',
  ].includes(tab)
  return (
    <div className="globalSettings">
      <div className="scopeRow">
        <span>{ui('应用范围')}</span>
        <Dropdown
          label={ui('应用范围')}
          value={id}
          items={[
            ...(bots.length > 1 ? [{ value: '*', label: ui('所有智能体') }] : []),
            ...bots.map((b) => ({ value: b.id, label: b.name, icon: <Face w={w} b={b} size={18} /> })),
          ]}
          onChange={(v) => {
            if (!dirty && !busy) {
              choose(v)
              reset()
            } else note(ui('请先保存或还原更改。'))
          }}
        />
        <button
          className="prefsIcon"
          data-tip={ui('刷新配置')}
          aria-label={ui('刷新配置')}
          disabled={dirty || busy || loading}
          onClick={reset}
        >
          <RefreshCw size={15} />
        </button>
      </div>
      <div className="centerFind">
        <Search size={15} />
        <input
          aria-label={ui('搜索 Hermes 设置')}
          placeholder={ui('搜索全部智能体设置')}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {query && (
          <button aria-label={ui('清空搜索')} onClick={() => search('')}>
            <X size={15} />
          </button>
        )}
      </div>
      {!term && tabs.length > 1 && (
        <div className="centerTabs">
          {tabs.map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => select(t)}>
              {ui(sections[t])}
            </button>
          ))}
        </div>
      )}
      {w.demo ? (
        <p className="centerNote">
          {ui('当前为离线预览。登录 Hermes 后可查看和修改{0}设置。', ui(sections[tab]))}
        </p>
      ) : (
        <>
          {loading && <p className="centerNote">{ui('正在读取配置…')}</p>}
          {!loading && !!failed.length && (
            <p className="centerNote" role="alert">
              {ui('未能读取')} {formatList(failed.map((b) => b.name))}
              {ui('，请刷新或选择单个智能体。')}
            </p>
          )}
          {!term && tab === 'model' && (
            <MainModel key={scope + revision} w={w} bots={targets} disabled={busy || dirty} />
          )}
          {!term && panel === 'permissions' && tab === 'safety' && (
            <Permissions key={scope + revision} w={w} bots={targets} disabled={busy || dirty} />
          )}
          {!term && tab === 'voice' && !loading && !failed.length && (
            <div className="centerTabs">
              {Object.entries({ voice: ui('通话'), stt: ui('语音识别'), tts: ui('语音合成') }).map(
                ([k, v]) => (
                  <button key={k} aria-pressed={voiceGroup === k} onClick={() => setVoiceGroup(k)}>
                    {v}
                  </button>
                ),
              )}
            </div>
          )}
          {!loading && !failed.length && !!visible.length && (
            <>
              <h4>
                {term
                  ? ui('搜索结果')
                  : tab === 'voice'
                    ? voiceGroup === 'voice'
                      ? ui('通话')
                      : voiceGroup === 'stt'
                        ? ui('语音识别')
                        : ui('语音合成')
                    : ui(sections[tab])}
                {shared ? ' · ' + targets.length + ui(' 个智能体') : ''}
              </h4>
              {shared && <p className="centerNote">{ui('仅显示共同支持的设置。修改只对现有智能体生效。')}</p>}
              <fieldset className="settingBox centerFields" disabled={busy}>
                {visible.map((f) => {
                  const different = f.mixed && !Object.hasOwn(draft, f.key)
                  return (
                    <div key={f.key} className="centerField" data-changed={Object.hasOwn(draft, f.key)}>
                      {different ? (
                        <div className="settingRow">
                          <span>
                            {fieldLabel(f.label)}
                            <small>{ui('各智能体的值不同')}</small>
                          </span>
                          <button className="centerAction" onClick={() => change(f.key, f.value)}>
                            {ui('统一设置')}
                          </button>
                        </div>
                      ) : (
                        <Field field={f} value={draft[f.key] ?? f.value} update={(v) => change(f.key, v)} />
                      )}
                    </div>
                  )
                })}
              </fieldset>
            </>
          )}
          {!loading &&
            !visible.length &&
            !failed.length &&
            (term || (!hasResources && !!quickFields[tab])) && (
              <p className="centerNote">
                {term
                  ? ui('未找到匹配的设置')
                  : ui('当前范围暂无可编辑的「') + ui(sections[tab]) + ui('」配置。')}
              </p>
            )}
          {!term && single && (
            <fieldset disabled={dirty || busy} className="resourceHost">
              {hasResources && (
                <Resources
                  key={single.id + tab}
                  w={w}
                  b={single}
                  tab={tab}
                  apps={apps}
                  close={close}
                  refresh={reset}
                />
              )}
              {tab === 'schedules' && <RoutineList w={w} b={single} create={() => newTask(true)} />}
              {create && (
                <Modal
                  cls="routineModal createRoutine"
                  title={ui('新建例行任务')}
                  close={() => newTask(false)}
                >
                  <RoutineForm w={w} b={single} close={() => newTask(false)} />
                </Modal>
              )}
              {['general', 'instructions', 'tools', 'skills'].includes(tab) && (
                <button className="option" onClick={() => show('profile', single)}>
                  <span>
                    {ui('编辑')} {single.name} {ui('的角色指令与能力')}
                  </span>
                  <ChevronRight size={15} />
                </button>
              )}
            </fieldset>
          )}
          {!term && !loading && shared && (hasResources || tab === 'schedules' || tab === 'instructions') && (
            <>
              <h4>
                {ui('按智能体管理')}
                {ui(sections[tab])}
              </h4>
              <div className="prefsCard">
                {targets.map((bot) => (
                  <button
                    className="option identityRow"
                    disabled={dirty || busy}
                    key={bot.id}
                    onClick={() => {
                      choose(bot.id)
                      reset()
                    }}
                  >
                    <Face w={w} b={bot} size={26} />
                    <span className="rowCopy">
                      <span className="rowName" data-tip={bot.name}>
                        {bot.name}
                      </span>
                    </span>
                    <ChevronRight size={15} />
                  </button>
                ))}
              </div>
            </>
          )}
          {(dirty || message) && (
            <div className="centerSave">
              <span role="status">{message || ui('已修改 ') + Object.keys(draft).length + ui(' 项')}</span>
              {dirty && (
                <>
                  <button className="centerAction" disabled={busy} onClick={reset}>
                    {ui('还原')}
                  </button>
                  <button className="primary" disabled={loading || !!failed.length || busy} onClick={inspect}>
                    {ui('保存设置')}
                  </button>
                </>
              )}
            </div>
          )}
          {confirm && (
            <Modal title={ui('确认修改智能体设置')} cls="batchReview" close={() => ask(false)}>
              <p>{ui('以下变更只应用到列出的智能体。')}</p>
              <div className="reviewList">
                {planChanges(data, draft).map((r) => (
                  <section key={r.id}>
                    <strong>{r.name}</strong>
                    {r.changes.map((f) => (
                      <p key={f.key}>
                        {fieldLabel(f.label)}　{display(f.value)} → {display(f.next)}
                      </p>
                    ))}
                  </section>
                ))}
              </div>
              <div className="actions">
                <ModalClose>{ui('取消')}</ModalClose>
                <button className="primary" onClick={save}>
                  {ui('确认修改')}
                </button>
              </div>
            </Modal>
          )}
        </>
      )}
    </div>
  )
}
function Permissions({ w, bots, disabled }: { w: Workspace; bots: Bot[]; disabled: boolean }) {
  const [data, set] = useState<Map<string, Dict>>(),
    [revision, reload] = useState(0)
  const [pending, ask] = useState<{ group: string; key: string; title: string; enabled: boolean }>()
  const [busy, wait] = useState(false),
    [message, note] = useState('')
  useEffect(() => {
    let active = true
    set(undefined)
    void readProfiles(
      bots.map((b) => b.id),
      (name) => w.rpc('profiles.describe', { name }),
      () => active,
    ).then((r) => {
      if (active) set(r)
    })
    return () => {
      active = false
    }
  }, [w, revision])
  if (!data || !bots.length) return null
  if (data.size !== bots.length)
    return <p className="centerNote">{ui('有智能体未能返回工具权限，请检查连接或选择单个智能体。')}</p>
  const save = async () => {
    if (!pending || busy) return
    const { group, key, enabled } = pending
    const errors: string[] = []
    wait(true)
    for (const b of bots) {
      if (!w.active) break
      try {
        const before = data.get(b.id)![group] as Dict[]
        if (before.find((x) => x.name === key)?.enabled === enabled) continue
        const snapshot = await w.rpc('profiles.describe', { name: b.id })
        const signature = (rows: Dict[]) => JSON.stringify(rows.map((x) => [x.name, x.enabled]))
        if (!Array.isArray(snapshot[group]) || signature(before) !== signature(snapshot[group]))
          throw Error(ui('权限已变化，请重新检查'))
        const names = before.filter((x) => (x.name === key ? enabled : x.enabled)).map((x) => x.name)
        if (group === 'toolsets' && !names.length) throw Error(ui('至少需要保留一个工具集'))
        const field = group === 'toolsets' ? 'enabled_toolsets' : 'enabled_mcp_servers'
        const result = await w.rpc('profiles.configure', {
          name: b.id,
          [field]: group === 'toolsets' && names.length === before.length ? [] : names,
        })
        if (result.applied?.[group] !== true) throw Error(ui('网关未确认变更'))
      } catch (e) {
        errors.push(b.name + ' · ' + clean(e))
      }
    }
    note(errors.length ? errors.join('；') : ui('权限已更新'))
    wait(false)
    ask(undefined)
    reload((n) => n + 1)
  }
  return (
    <>
      {['toolsets', 'mcp_servers'].map((group) => {
        const sets = bots.map((b) => {
          const r = data.get(b.id)?.[group]
          return Array.isArray(r) &&
            r.every((x) => typeof x?.name === 'string' && typeof x.enabled === 'boolean')
            ? r
            : []
        })
        const entries = sets[0].filter(
          (r: Dict) => r.name && sets.every((rows) => rows.some((t: Dict) => t.name === r.name)),
        )
        if (!entries.length) return null
        return (
          <section key={group}>
            <h4>{group === 'toolsets' ? ui('工具权限') : ui('MCP 服务')}</h4>
            <div className="prefsCard">
              {entries.map((r: Dict) => {
                const states = sets.map((rows) => rows.find((t: Dict) => t.name === r.name)?.enabled)
                const mixed = new Set(states).size > 1
                const title = r.label || r.name
                const change = (enabled: boolean) => ask({ key: r.name, title, group, enabled })
                return mixed ? (
                  <div className="option" key={r.name}>
                    <span>
                      {title}
                      <small>{ui('各智能体的值不同')}</small>
                    </span>
                    <button disabled={disabled} className="centerAction" onClick={() => change(true)}>
                      {ui('全部启用')}
                    </button>
                    <button disabled={disabled} className="centerAction" onClick={() => change(false)}>
                      {ui('全部停用')}
                    </button>
                  </div>
                ) : (
                  <button
                    className="option"
                    key={r.name}
                    role="switch"
                    aria-label={title}
                    aria-checked={!!r.enabled}
                    disabled={disabled}
                    onClick={() => change(!r.enabled)}
                  >
                    <span>{title}</span>
                    <i className={'switch ' + (r.enabled ? 'on' : '')} />
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}
      {message && (
        <p role="status" className="centerNote">
          {message}
        </p>
      )}
      {pending && (
        <Modal title={ui('修改工具权限')} cls="confirmSettings" busy={busy} close={() => ask(undefined)}>
          <p>
            {ui('为')} {formatList(bots.map((b) => b.name))} {pending.enabled ? ui('启用') : ui('停用')}「
            {pending.title}」？
          </p>
          <div className="actions">
            <ModalClose disabled={busy}>{ui('取消')}</ModalClose>
            <button disabled={busy} className="primary" onClick={save}>
              {ui('确认修改')}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
function MainModel({ w, bots, disabled }: { w: Workspace; bots: Bot[]; disabled: boolean }) {
  const [open, toggle] = useState(false),
    [message, note] = useState(''),
    [pending, set] = useState<{ provider: string; model: string }>(),
    [busy, wait] = useState(false)
  const [fees, askFees] = useState<{ id: string; message: string }[]>([])
  const [models, list] = useState<Map<string, string>>()
  const [refresh, reload] = useState(0)
  useEffect(() => {
    let active = true
    void readProfiles(
      bots.map((b) => b.id),
      async (name) => {
        const r = await w.rpc('profiles.describe', { name })
        return [r.model?.provider, r.model?.default].filter(Boolean).join(' / ') || ui('跟随默认')
      },
      () => active,
    ).then((r) => {
      if (active) list(r)
    })
    return () => {
      active = false
    }
  }, [refresh, w])
  const save = async () => {
    if (!pending || busy) return
    wait(true)
    const failed: string[] = [],
      checks: { id: string; message: string }[] = []
    for (const bot of bots) {
      if (fees.length && !fees.some((x) => x.id === bot.id)) continue
      if (!w.active) break
      try {
        const current = await w.rpc('profiles.describe', { name: bot.id })
        const label =
          [current.model?.provider, current.model?.default].filter(Boolean).join(' / ') || ui('跟随默认')
        if (label !== models?.get(bot.id)) throw Error(ui('默认模型已变化，请刷新'))
        if (current.model?.provider === pending.provider && current.model?.default === pending.model) continue
        const r = await w.rpc('profiles.configure', {
          name: bot.id,
          ...pending,
          ...(fees.length ? { confirm_expensive_model: true } : {}),
        })
        if (r.confirm_required && !fees.length) {
          checks.push({
            id: bot.id,
            message: bot.name + ' · ' + (r.confirm_message || ui('使用该模型可能产生额外费用')),
          })
          continue
        }
        if (!r.applied?.model) failed.push(bot.name + ui(' 未确认更改'))
      } catch (e) {
        failed.push(bot.name + ' · ' + clean(e))
      }
    }
    askFees(checks)
    if (checks.length) {
      wait(false)
      note(failed.join('；'))
      return
    }
    note(
      [...(fees.length && message ? [message] : []), ...failed].join('；') ||
        ui('已保存，新会话使用该模型。'),
    )
    wait(false)
    set(undefined)
    toggle(false)
    reload((n) => n + 1)
  }
  if (!bots.length) return null
  return (
    <>
      <h4>{ui('主模型')}</h4>
      <div className="prefsCard">
        <button
          className="option"
          disabled={disabled || busy || models?.size !== bots.length}
          onClick={() => toggle(!open)}
        >
          <span>{ui('默认模型')}</span>
          <small>
            {!models
              ? ui('读取中…')
              : models.size !== bots.length
                ? ui('部分不可用')
                : new Set(models.values()).size > 1
                  ? ui('各智能体不同')
                  : models.get(bots[0].id)}
          </small>
          <ChevronRight size={14} />
        </button>
      </div>
      {open && !disabled && (
        <ModelCatalog
          w={w}
          scope={JSON.stringify(bots.map((b) => b.id))}
          b={bots[0]}
          select={(provider, model) => set({ provider, model })}
        />
      )}
      {message && (
        <p className="centerNote" role="status">
          {message}
        </p>
      )}
      {pending && (
        <Modal
          title={fees.length ? ui('确认模型费用') : ui('切换默认模型')}
          cls="confirmSettings"
          busy={busy}
          close={() => {
            set(undefined)
            askFees([])
            reload((n) => n + 1)
          }}
        >
          {fees.length ? (
            fees.map((x) => <p key={x.id}>{x.message}</p>)
          ) : (
            <p>
              {formatList(bots.map((x) => x.name))} {ui('将使用')} {pending.provider} / {pending.model}。
            </p>
          )}
          <div className="actions">
            <ModalClose disabled={busy}>{ui('取消')}</ModalClose>
            <button disabled={busy} className="primary" onClick={save}>
              {busy ? ui('保存中…') : ui('确认切换')}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
