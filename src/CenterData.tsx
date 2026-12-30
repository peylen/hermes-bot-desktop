import { ui, locale } from './i18n/index.ts'
import { readUsage } from './gateway/usage'
import { useEffect, useState, type ReactNode } from 'react'
import { Archive, ArchiveRestore, ChevronRight, RefreshCw } from 'lucide-react'
import { Dropdown } from './Dropdown'
import { Face, Modal, ModalClose, type Show } from './components'
import { readProfiles } from './gateway/bulk'
import { clean } from './gateway/protocol'
import type { Bot, Dict } from './types'
import type { Workspace } from './gateway/model'
const fmt = (n: unknown) =>
  typeof n === 'number' && Number.isFinite(n) ? n.toLocaleString(locale, { maximumFractionDigits: 5 }) : '—'
export function Row({ name, children, hint }: { name: string; children: ReactNode; hint?: string }) {
  return (
    <div className="option">
      <span>
        {name}
        {hint && <small>{hint}</small>}
      </span>
      {typeof children === 'string' || typeof children === 'number' || Array.isArray(children) ? (
        <div className="rowValue">{children}</div>
      ) : (
        children
      )}
    </div>
  )
}
function Bar({ value }: { value: number }) {
  return (
    <div className="centerBar">
      <progress max={100} value={Math.max(0, Math.min(100, value))} />
      <output>{Math.round(value)}%</output>
    </div>
  )
}
export function Usage({ w, bots }: { w: Workspace; bots: Bot[] }) {
  const [days, period] = useState('7'),
    [tab, choose] = useState('按 Bot'),
    [usage, set] = useState<Dict>(),
    [reports, list] = useState<Map<string, Dict>>()
  const [revision, reload] = useState(0)
  const profile = w.bot?.members ? undefined : w.bot?.id,
    sid = w.chat.sid
  const keys = JSON.stringify(bots.map((x) => x.id))
  useEffect(() => {
    let active = true
    set(undefined)
    if (!w.demo && profile && sid)
      void readUsage(w.rpc, profile, sid)
        .then((x) => {
          if (active) set(x)
        })
        .catch(() => {
          if (active) set({})
        })
    return () => {
      active = false
    }
  }, [profile, sid, w, revision])
  useEffect(() => {
    let active = true
    list(undefined)
    if (!w.demo)
      void readProfiles(
        bots.map((b) => b.id),
        async (id) => {
          const r = await window.hermes.agentAction(id, 'analytics', { days: Number(days) })
          if (!r.totals) throw Error()
          return r
        },
        () => active,
      ).then((map) => {
        if (active) list(map)
      })
    return () => {
      active = false
    }
  }, [keys, days, w, revision])
  if (w.demo) return <p className="centerNote">{ui('登录 Hermes 后可查看当前对话与各智能体的实际用量。')}</p>
  const plan = usage?.plan_gauge,
    values = new Map<string, number>()
  let total = 0,
    sessions = 0,
    cost = 0,
    hasCost = false
  function add(label: string, n: number) {
    values.set(label, (values.get(label) || 0) + n)
  }
  for (const b of bots) {
    const r = reports?.get(b.id)
    if (!r) continue
    const t = r.totals,
      tokens = (t.total_input || 0) + (t.total_output || 0)
    total += tokens
    sessions += t.total_sessions || 0
    if (typeof t.total_estimated_cost === 'number') {
      cost += t.total_estimated_cost
      hasCost = true
    }
    if (tab === '按 Bot') add(b.id, tokens)
    else if (tab === '按模型')
      for (const x of r.by_model || [])
        add(x.model || ui('未指定'), (x.input_tokens || 0) + (x.output_tokens || 0))
    else for (const x of r.tools || []) add(x.tool, x.count || 0)
  }
  const sum = Array.from(values.values()).reduce((a, b) => a + b, 0)
  const context =
    usage?.context_percent ??
    (usage?.context_max && usage?.context_used != null
      ? (usage.context_used / usage.context_max) * 100
      : null)
  return (
    <>
      {plan && Number.isFinite(plan.used_bp) && (
        <>
          <h4>{ui('当前计划')}</h4>
          <div className="prefsCard">
            <Row
              name={plan.label || ui('计划用量')}
              hint={
                plan.resets_at_ms
                  ? new Date(plan.resets_at_ms).toLocaleString(locale) + ui(' 重置')
                  : undefined
              }
            >
              <Bar value={plan.used_bp / 100} />
            </Row>
          </div>
        </>
      )}
      {profile && sid && (
        <>
          <h4>
            {ui('当前对话 ·')} {w.bot?.name}
          </h4>
          <div className="prefsCard">
            {!usage ? (
              <p className="sectionNote">{ui('正在读取…')}</p>
            ) : !Object.keys(usage).length ? (
              <div className="option usageRetry">
                <span>{ui('当前对话暂无用量数据')}</span>
                <button className="centerAction" onClick={() => reload((n) => n + 1)}>
                  {ui('重试')}
                </button>
              </div>
            ) : (
              <>
                <Row name={ui('当前模型')}>{usage.model || w.chat.model || '—'}</Row>
                <Row
                  name={ui('上下文用量')}
                  hint={
                    usage.context_max ? fmt(usage.context_used) + ' / ' + fmt(usage.context_max) : undefined
                  }
                >
                  {Number.isFinite(context) ? <Bar value={context} /> : fmt(usage.context_used)}
                </Row>
                <Row name={ui('输入 / 输出 Token')}>
                  {fmt(usage.input ?? usage.prompt)} / {fmt(usage.output ?? usage.completion)}
                </Row>
                {Object.entries({
                  calls: ui('调用次数'),
                  reasoning: ui('推理 Token'),
                  compressions: ui('上下文压缩'),
                  cache_read: ui('缓存读取'),
                  cache_write: ui('缓存写入'),
                  avg_tps: ui('平均 Token / 秒'),
                  cost_usd: ui('费用（美元）'),
                }).map(
                  ([k, v]) =>
                    typeof usage[k] === 'number' && (
                      <Row key={k} name={v}>
                        {fmt(usage[k])}
                      </Row>
                    ),
                )}
              </>
            )}
          </div>
        </>
      )}
      <h4>
        {ui('所有智能体')}{' '}
        <Dropdown
          label={ui('统计周期')}
          compact
          value={days}
          items={['7', '30', '90'].map((n) => ({ value: n, label: ui('最近 ') + n + ui(' 天') }))}
          onChange={period}
        />
        <button
          className="prefsIcon"
          data-tip={ui('刷新用量')}
          aria-label={ui('刷新用量')}
          onClick={() => reload(revision + 1)}
        >
          <RefreshCw size={15} />
        </button>
      </h4>
      {!reports ? (
        <p className="centerNote">{ui('正在统计…')}</p>
      ) : !reports.size ? (
        <p className="centerNote">{ui('此网关未提供分时段用量统计。')}</p>
      ) : (
        <>
          {reports.size < bots.length && (
            <p className="centerNote">
              {ui('已统计')} {reports.size} / {bots.length} {ui('个智能体，其余数据暂不可用。')}
            </p>
          )}
          <div className="prefsCard">
            <Row name={ui('输入与输出 Token')} hint={fmt(sessions) + ui(' 个会话')}>
              {fmt(total)}
            </Row>
            {hasCost && <Row name={ui('预估费用（美元）')}>{fmt(cost)}</Row>}
          </div>
          <div className="centerTabs">
            {['按 Bot', '按模型', '按工具'].map((x) => (
              <button key={x} aria-pressed={tab === x} onClick={() => choose(x)}>
                {ui(x)}
              </button>
            ))}
          </div>
          <div className="prefsCard">
            {Array.from(values)
              .sort((a, b) => b[1] - a[1])
              .map(([name, v]) => {
                const b = tab === '按 Bot' ? bots.find((x) => x.id === name) : undefined
                return (
                  <div className="option identityRow usageRow" key={name}>
                    {b && <Face b={b} w={w} size={26} />}
                    <span className="rowCopy">
                      <span className="rowName" data-tip={b?.name || name}>
                        {b?.name || name}
                      </span>
                      <small>
                        {fmt(v)} {tab === '按工具' ? ui('次') : 'Token'}
                      </small>
                    </span>
                    <Bar value={sum ? (100 * v) / sum : 0} />
                  </div>
                )
              })}
            {!values.size && <p className="sectionNote">{ui('没有使用记录')}</p>}
          </div>
        </>
      )}
    </>
  )
}
export function Sessions({ bot, w }: { bot: Bot; w: Workspace }) {
  const [archived, select] = useState(false),
    [list, set] = useState<Dict[]>([]),
    [total, count] = useState(0),
    [revision, reload] = useState(0)
  const [busy, wait] = useState(false),
    [error, report] = useState(''),
    [offset, page] = useState(0)
  const [target, ask] = useState<Dict>()
  useEffect(() => {
    let live = true
    wait(true)
    report('')
    set([])
    count(0)
    window.hermes
      .agentAction(bot.id, 'sessions', { archived, offset })
      .then((r) => {
        if (live) {
          set(r.sessions)
          count(r.total || 0)
        }
      })
      .catch((e) => {
        if (live) report(clean(e))
      })
      .finally(() => {
        if (live) wait(false)
      })
    return () => {
      live = false
    }
  }, [bot.id, archived, offset, revision])
  const apply = async () => {
    if (!target || busy) return
    wait(true)
    try {
      const r = await window.hermes.agentAction(bot.id, 'archiveSession', {
        id: target.id,
        archived: !archived,
      })
      if (r.ok !== true) throw Error(ui('网关未确认修改'))
      if (list.length === 1 && offset) page(offset - 40)
      reload(revision + 1)
    } catch (e) {
      report(clean(e))
    } finally {
      wait(false)
      ask(undefined)
    }
  }
  return (
    <>
      <div className="centerTabs">
        {[ui('未归档'), ui('已归档')].map((s, i) => (
          <button
            key={s}
            aria-pressed={archived === !!i}
            onClick={() => {
              select(!!i)
              page(0)
            }}
          >
            {s}
          </button>
        ))}
        <button onClick={() => reload(revision + 1)} data-tip={ui('刷新会话')} aria-label={ui('刷新会话')}>
          <RefreshCw size={14} />
        </button>
      </div>
      {error && (
        <p role="alert" className="centerNote">
          {error}
        </p>
      )}
      <div className="prefsCard">
        {list.map((r) => {
          const active = w.chats[bot.id]?.sid === r.id || r.title === 'Bot Chat'
          return (
            <div className="option" key={r.id}>
              <span>
                {r.title || ui('未命名会话')}
                <small>
                  {[
                    r.source,
                    Number.isFinite(r.message_count) ? fmt(r.message_count) + ui(' 条消息') : '',
                    r.started_at
                      ? new Date(r.started_at * (r.started_at < 1e12 ? 1000 : 1)).toLocaleDateString(locale)
                      : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              {active && !archived ? (
                ui('Bot 主会话')
              ) : (
                <button
                  className="prefsIcon"
                  disabled={busy || !r.id}
                  data-tip={archived ? ui('恢复会话') : ui('归档会话')}
                  aria-label={archived ? ui('恢复会话') : ui('归档会话')}
                  onClick={() => ask(r)}
                >
                  {archived ? <ArchiveRestore size={16} /> : <Archive size={16} />}
                </button>
              )}
            </div>
          )
        })}
      </div>
      {!list.length && !error && <p className="centerNote">{busy ? ui('正在读取…') : ui('暂无会话')}</p>}
      {total > 40 && (
        <div className="centerTabs">
          <button disabled={!offset} onClick={() => page(offset - 40)}>
            {ui('上一页')}
          </button>
          {offset + 1}–{offset + list.length} / {total}
          <button disabled={offset + list.length >= total} onClick={() => page(offset + 40)}>
            {ui('下一页')}
          </button>
        </div>
      )}
      {target && (
        <Modal
          title={archived ? ui('恢复会话？') : ui('归档会话？')}
          busy={busy}
          cls="confirmSettings"
          close={() => ask(undefined)}
        >
          <p>
            {bot.name} · {target.title || ui('未命名会话')}
          </p>
          <div className="actions">
            <ModalClose disabled={busy}>{ui('取消')}</ModalClose>
            <button disabled={busy} className="primary" onClick={apply}>
              {ui('确认')}
            </button>
          </div>
        </Modal>
      )}
    </>
  )
}
const gatewayState: Record<string, string> = {
  running: '运行中',
  stopped: '已停止',
  starting: '正在启动',
  stopping: '正在停止',
  offline: '离线',
  online: '在线',
  error: '异常',
  unknown: '未知',
}
export function SystemInfo({ w, id, show }: { w: Workspace; id: string; show: Show }) {
  const [data, set] = useState<Dict>({}),
    [revision, reload] = useState(0)
  useEffect(() => {
    let live = true
    set({})
    if (!w.demo && id)
      for (const op of ['statusInfo', 'systemStats', 'configIssues'] as const) {
        void window.hermes
          .agentAction(id, op)
          .then((r) => {
            if (live) set((o) => ({ ...o, [op]: r }))
          })
          .catch(() => {
            if (live) set((o) => ({ ...o, [op]: null }))
          })
      }
    return () => {
      live = false
    }
  }, [id, w, revision])
  const status = data.statusInfo,
    system = data.systemStats
  return (
    <>
      <h4>{ui('连接')}</h4>
      <div className="prefsCard">
        <Row name={ui('当前网关')}>{w.demo ? ui('离线预览') : w.url}</Row>
        {status && (
          <>
            <Row name={ui('Hermes 版本')}>{status.version || '—'}</Row>
            <Row name={ui('网关状态')}>
              {ui(gatewayState[status.gateway_state]) || status.gateway_state || '—'}
            </Row>
            <Row name={ui('活动会话')}>{fmt(status.active_sessions)}</Row>
            {Array.isArray(status.gateway_shared_with) && status.gateway_shared_with.length > 0 && (
              <Row name={ui('共用网关')}>{status.gateway_shared_with.join('、')}</Row>
            )}
          </>
        )}
        {!w.demo && (
          <button
            className="option"
            onClick={() => {
              reload(revision + 1)
              void w.refresh(false)
            }}
          >
            {ui('刷新连接信息')}
            <span />
            <RefreshCw size={15} />
          </button>
        )}
        <button className="option" onClick={() => show('signout')}>
          {ui('切换账户或网关')}
          <span />
          <ChevronRight size={16} />
        </button>
      </div>
      {system && (
        <>
          <h4>{ui('网关主机')}</h4>
          <div className="prefsCard">
            <Row name={ui('系统')}>{[system.system, system.arch].filter(Boolean).join(' ') || '—'}</Row>
            <Row name="Python">{system.python_version}</Row>
            {Object.entries({
              CPU: system.cpu_percent,
              内存: system.memory?.percent,
              磁盘: system.disk?.percent,
            }).map(
              ([label, x]) =>
                Number.isFinite(x) && (
                  <Row key={label} name={label}>
                    <Bar value={x} />
                  </Row>
                ),
            )}
          </div>
        </>
      )}
      {Array.isArray(data.configIssues?.issues) && data.configIssues.issues.length > 0 && (
        <>
          <h4>{ui('配置检查')}</h4>
          <div className="prefsCard">
            {data.configIssues.issues.map((x: Dict, i: number) => (
              <Row key={i} name={x.message} hint={x.hint}>
                {x.severity}
              </Row>
            ))}
          </div>
        </>
      )}
      {data.statusInfo === null && <p className="centerNote">{ui('当前网关未提供运行状态。')}</p>}
    </>
  )
}
