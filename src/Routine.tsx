import { ui, locale, weekday } from './i18n/index.ts'
import { jobName, scopedJobs } from './gateway/routines'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { Plus, Pencil, Trash2, Clock3, ChevronLeft, ChevronDown } from 'lucide-react'
import { Modal, ModalClose } from './components'
import type { Bot, Dict } from './types'
import type { Workspace } from './gateway/model'
import { clean } from './gateway/protocol'
import { Dropdown } from './Dropdown'
import { WebLinkText } from './WebLink'
type Props = { w: Workspace; b: Bot; close: () => void }
function expression(job: Dict) {
  const x = job.schedule
  if (!x) return ''
  return typeof x === 'string' ? x : x.expr || x.run_at || (x.minutes ? 'every ' + x.minutes + 'm' : '')
}
export function when(job: Dict) {
  const raw = expression(job) || job.schedule_display || ''
  const match = raw.match(/^(\d+) (\d+) \* \* (\*|[0-6]|1-5)$/)
  if (match)
    return (
      (match[3] === '*'
        ? ui('每天')
        : match[3] === '1-5'
          ? ui('每周一至周五')
          : locale === 'zh-CN'
            ? '每周' + '日一二三四五六'[Number(match[3])]
            : locale === 'en'
              ? 'Every ' + weekday(Number(match[3]))
              : '每週' + '日一二三四五六'[Number(match[3])]) +
      ' ' +
      match[2].padStart(2, '0') +
      ':' +
      match[1].padStart(2, '0')
    )
  return (
    raw.replace(/^every (\d+)m$/i, ui('每 $1 分钟')).replace(/^every (\d+)h$/i, ui('每 $1 小时')) ||
    ui('未提供运行时间')
  )
}
function localTime(raw: string) {
  const date = new Date(raw)
  return Number.isNaN(+date)
    ? String(raw)
    : date.toLocaleString(locale, {
        month: 'long',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
}
export function RoutineSwitch({
  w,
  b,
  job,
  disabled = false,
}: {
  w: Workspace
  b: Bot
  job: Dict
  disabled?: boolean
}) {
  const [busy, set] = useState(false),
    [next, pending] = useState<boolean>()
  const on = next ?? job.enabled !== false
  useEffect(() => {
    if (job.enabled === next) pending(undefined)
  }, [job.enabled, next])
  useEffect(() => {
    if (next == null) return
    const t = setTimeout(() => pending(undefined), 4000)
    return () => clearTimeout(t)
  }, [next])
  return (
    <button
      type="button"
      className={'switch ' + (on ? 'on' : '')}
      role="switch"
      aria-checked={on}
      data-tip={on ? ui('暂停') : ui('启用')}
      aria-label={on ? ui('暂停') : ui('启用')}
      disabled={busy || disabled || next != null}
      onClick={async () => {
        set(true)
        pending(!on)
        try {
          await w.manageRoutine(b.id, job.job_id, on ? 'pause' : 'resume')
        } catch (e) {
          pending(undefined)
          w.handle(e)
        } finally {
          set(false)
        }
      }}
    />
  )
}
export function RoutineForm({
  w,
  b,
  close,
  job,
  back,
  saved,
}: Props & { job?: Dict; back?: () => void; saved?: (r: Dict) => void }) {
  const [name, setName] = useState<string>(jobName(job?.name)),
    [prompt, setPrompt] = useState<string>(job?.prompt || '')
  const [repeat, times] = useState(''),
    [deliver, toChat] = useState('local')
  const [type, choose] = useState(job ? 'custom' : 'daily'),
    [hour, time] = useState('09:00'),
    [day, setDay] = useState('1'),
    [minutes, interval] = useState('30'),
    [date, once] = useState(''),
    [custom, text] = useState<string>(job ? expression(job) : '0 9 * * *')
  const [keep, remember] = useState(!!job?.continuity),
    [busy, wait] = useState(false),
    [error, report] = useState('')
  const [h, m] = hour.split(':')
  const schedule =
    type === 'custom'
      ? custom.trim()
      : type === 'once'
        ? date
        : type === 'interval'
          ? Number(minutes) > 0
            ? 'every ' + minutes + 'm'
            : ''
          : hour
            ? Number(m) +
              ' ' +
              Number(h) +
              ' * * ' +
              (type === 'weekly' ? day : type === 'weekday' ? '1-5' : '*')
            : ''
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !name.trim() || !schedule || (!job && !prompt.trim())) return
    wait(true)
    report('')
    try {
      if (job) {
        const changes: Dict = {}
        if (name.trim() !== jobName(job.name))
          changes.name =
            (job.name || '').slice(0, (job.name || '').length - jobName(job.name).length) + name.trim()
        if (prompt !== (job.prompt || '')) changes.prompt = prompt.trim()
        if (schedule !== expression(job)) changes.schedule = schedule
        if (keep !== !!job.continuity) changes.continuity = keep
        if (!Object.keys(changes).length) return back?.()
        const latest = await window.hermes.routine(b.id, job.job_id)
        if (
          Object.keys(changes).some((k) =>
            k === 'schedule' ? expression(latest) !== expression(job) : latest[k] !== job[k],
          )
        )
          throw Error(ui('此任务已在别处更改，请重新打开后核对'))
        const row = await w.manageRoutine(b.id, job.job_id, 'edit', changes)
        saved?.({ ...job, ...row, job_id: job.job_id })
        back?.()
      } else {
        await w.createRoutine(b.id, name.trim(), schedule, prompt.trim(), {
          ...(keep ? { continuity: true } : {}),
          ...(type !== 'once' && repeat ? { repeat: Number(repeat) } : {}),
          ...(deliver === 'bot-chat' ? { deliver } : {}),
        })
        close()
      }
    } catch (e) {
      report(clean(e))
    } finally {
      wait(false)
    }
  }
  return (
    <form className="routineForm" onSubmit={submit}>
      <label>
        {ui('名称')}
        <input
          required
          maxLength={160}
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={ui('例如，晨间简报')}
        />
      </label>
      <div className="runTimeRow">
        <Dropdown
          label={ui('运行频率')}
          value={type}
          onChange={choose}
          items={[
            ['daily', ui('每天')],
            ['weekday', ui('工作日')],
            ['weekly', '每周'],
            ['interval', ui('固定间隔')],
            ['once', ui('仅一次')],
            ['custom', ui('自定义')],
          ].map(([value, label]) => ({ value, label }))}
        />
        {type === 'weekly' && (
          <Dropdown
            label={ui('星期')}
            value={day}
            onChange={setDay}
            items={Array.from('日一二三四五六', (c, i) => ({ value: String(i), label: weekday(i) }))}
          />
        )}
        {type === 'custom' ? (
          <input
            aria-label={ui('执行时间')}
            value={custom}
            placeholder="0 9 * * *"
            onChange={(e) => text(e.target.value)}
          />
        ) : type === 'once' ? (
          <input
            type="datetime-local"
            aria-label={ui('执行时间')}
            value={date}
            onChange={(e) => once(e.target.value)}
          />
        ) : type === 'interval' ? (
          <>
            <input
              type="number"
              aria-label={ui('间隔分钟')}
              min={1}
              step={1}
              value={minutes}
              onChange={(e) => interval(e.target.value)}
            />
            {ui('分钟')}
          </>
        ) : (
          <input
            type="time"
            aria-label={ui('执行时间')}
            value={hour}
            onChange={(e) => time(e.target.value)}
          />
        )}
      </div>
      <small>
        {type === 'custom' ? ui('可用 Cron 表达式、every 30m 或 ISO 时间。') : ''}
        {ui('按')}
        {job?.timezone && typeof job.timezone === 'string' ? job.timezone : ui(' Hermes 配置的时区')}
        {ui('执行')}
      </small>
      <label>
        {ui('任务内容')}
        <textarea
          rows={5}
          value={prompt}
          disabled={!!job?.no_agent}
          placeholder={ui('希望 Bot 每次运行时做什么？')}
          onChange={(e) => setPrompt(e.target.value)}
        />
      </label>
      {!job && (
        <div className="runTimeRow extraSchedule">
          <Dropdown
            label={ui('投递位置')}
            value={deliver}
            onChange={toChat}
            items={[
              { value: 'local', label: ui('保存到网关') },
              { value: 'bot-chat', label: ui('发送到当前 Bot 聊天') },
            ]}
          />
          {type !== 'once' && (
            <input
              type="number"
              min={1}
              max={999999}
              step={1}
              aria-label={ui('执行次数')}
              value={repeat}
              onChange={(e) => times(e.target.value)}
              placeholder={ui('次数不限')}
            />
          )}
        </div>
      )}
      <button
        type="button"
        className="settingRow continuity"
        role="switch"
        aria-checked={keep}
        onClick={() => remember(!keep)}
      >
        <span>
          {ui('延续上下文')}
          <small>{ui('保留上次运行的对话背景')}</small>
        </span>
        <i className={'switch ' + (keep ? 'on' : '')} />
      </button>
      {error && <p className="error">{error}</p>}
      <div className="actions">
        {back ? (
          <button type="button" disabled={busy} onClick={back}>
            <ChevronLeft size={14} />
            {ui('取消')}
          </button>
        ) : (
          <ModalClose disabled={busy}>{ui('取消')}</ModalClose>
        )}
        <button
          className="primary"
          disabled={
            busy || !name.trim() || !schedule || (!prompt.trim() && !job?.no_agent && !job?.skills?.length)
          }
        >
          {busy ? ui('保存中…') : job ? ui('保存') : ui('创建')}
        </button>
      </div>
    </form>
  )
}
export function RoutineDetail({ w, b, job, close }: Props & { job: Dict }) {
  const [full, store] = useState<Dict>(),
    [status, set] = useState(ui('正在读取指令…')),
    [expanded, expand] = useState(false),
    [edit, change] = useState(false),
    [confirm, ask] = useState(false),
    [busy, wait] = useState(false),
    [error, report] = useState('')
  const [long, limit] = useState(false),
    body = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let active = true
    window.hermes
      .routine(b.id, job.job_id)
      .then((row) => {
        if (active) {
          store({ ...row, job_id: job.job_id })
          set('')
        }
      })
      .catch(() => {
        if (active) set(ui('网关仅返回摘要，无法直接编辑完整指令。'))
      })
    return () => {
      active = false
    }
  }, [job.job_id, b.id])
  const prompt = String(full?.prompt ?? job.prompt_preview ?? job.prompt ?? '')
  useEffect(() => {
    const el = body.current
    if (!el) return
    const measure = () => limit(el.scrollHeight > 168)
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    measure()
    return () => ro.disconnect()
  }, [prompt, edit])
  const remove = async () => {
    wait(true)
    try {
      await w.manageRoutine(b.id, job.job_id, 'remove')
      close()
      w.notify(ui('已删除例行任务'))
    } catch (e) {
      report(clean(e))
    } finally {
      wait(false)
    }
  }
  const end = () => {
    if (!busy) close()
  }
  return (
    <Modal
      busy={busy}
      cls="routineModal"
      title={edit ? ui('编辑例行任务') : jobName(full?.name || job.name) || job.job_id}
      close={end}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={edit ? 'edit' : 'view'}
          initial={{ opacity: 0, x: edit ? 10 : -10 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
        >
          {edit && full ? (
            <RoutineForm w={w} b={b} job={full} back={() => change(false)} saved={store} close={end} />
          ) : (
            <>
              <div className="settingBox runSummary">
                <div className="settingRow">
                  <span>{job.enabled === false ? ui('已暂停') : ui('已启用')}</span>
                  <RoutineSwitch w={w} b={b} job={job} />
                </div>
                <div className="settingRow">
                  <span>{ui('运行时间')}</span>
                  <strong>{when(full || job)}</strong>
                </div>
                {job.next_run_at && job.enabled !== false && (
                  <div className="settingRow">
                    <span>{ui('下次运行')}</span>
                    <strong data-tip={job.next_run_at}>
                      {localTime(job.next_run_at)}
                      {ui('（本地）')}
                    </strong>
                  </div>
                )}
                {job.last_run_at && (
                  <div className="settingRow">
                    <span>{ui('上次运行')}</span>
                    <strong>
                      {localTime(job.last_run_at)} · {job.last_status || ui('暂无状态')}
                    </strong>
                  </div>
                )}
              </div>
              {job.last_error && <p className="error">{String(job.last_error)}</p>}
              <h4>{ui('指令')}</h4>
              <div className="settingBox runPrompt">
                <div ref={body} data-fold={long && !expanded}>
                  <WebLinkText w={w} text={prompt || job.script || ui('未提供文本指令')} />
                </div>
                {long && (
                  <button onClick={() => expand(!expanded)} aria-expanded={expanded}>
                    {expanded ? ui('收起') : ui('展开')}
                    <ChevronDown size={14} />
                  </button>
                )}
              </div>
              {status && <small>{status}</small>}
              {job.skills?.length > 0 && (
                <p>
                  {ui('技能')} {job.skills.join('、')}
                </p>
              )}
              {job.deliver && (
                <small>
                  {ui('投递位置')}
                  {job.deliver === 'local'
                    ? ui('网关本地')
                    : job.deliver === 'bot-chat'
                      ? ui('当前 Bot 聊天')
                      : String(job.deliver)}
                </small>
              )}
              {error && <p className="error">{error}</p>}
              <footer className="routineActions">
                {confirm ? (
                  <>
                    <button className="deleteRoutine" disabled={busy} onClick={remove}>
                      {ui('确认删除此任务')}
                    </button>
                    <button disabled={busy} onClick={() => ask(false)}>
                      {ui('取消')}
                    </button>
                  </>
                ) : (
                  <>
                    <button className="deleteRoutine" onClick={() => ask(true)}>
                      <Trash2 size={15} />
                      {ui('删除')}
                    </button>
                    <button disabled={!full} onClick={() => change(true)}>
                      <Pencil size={14} />
                      {ui('编辑')}
                    </button>
                  </>
                )}
              </footer>
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </Modal>
  )
}

export function RoutineList({ w, b, create }: { w: Workspace; b: Bot; create: () => void }) {
  const [jobs, setJobs] = useState<Dict[]>([]),
    [status, setStatus] = useState('')
  const profile = b.id
  const target = w.routineTarget?.profile === profile ? w.routineTarget : undefined
  const [highlight, mark] = useState(''),
    [selected, select] = useState('')
  const current = jobs.find((j) => j.job_id === selected)
  useEffect(() => {
    if (w.demo) return
    let disposed = false,
      inFlight = false,
      dirty = false
    let timer: number | undefined, followUp: number | undefined
    // Serialize reads. A change during a slow list request requires one fresh read.
    const load = async () => {
      if (disposed || document.hidden) return
      if (inFlight) {
        dirty = true
        return
      }
      inFlight = true
      try {
        const data = await w.rpc('cron.manage', { profile, action: 'list', include_disabled: true })
        if (disposed || dirty) return
        if (
          data.error ||
          data.success === false ||
          !Array.isArray(data.jobs) ||
          (data.scoped && data.scoped !== profile)
        )
          throw Error(ui('任务列表不可用'))
        setJobs(scopedJobs(data, profile).map((j: Dict) => ({ ...j, job_id: j.job_id || j.id })))
        select((id) => (data.jobs.some((j: Dict) => (j.job_id || j.id) === id) ? id : ''))
        setStatus('')
        if (target && w.routineTarget === target) {
          w.routineTarget = undefined
          if (data.jobs.some((j: Dict) => j.job_id === target.job)) mark(target.job)
          else w.notify(ui('任务已不在当前列表中'))
        }
      } catch {
        if (!disposed && !dirty) setStatus(ui('任务列表暂时无法同步'))
      } finally {
        inFlight = false
        if (dirty && !disposed) {
          dirty = false
          void load()
        }
      }
    }
    const schedule = () => {
      clearTimeout(timer)
      timer = window.setTimeout(() => void load(), 70)
    }
    const unwatch = w.watchTasks((owner, afterApproval) => {
      if (owner && owner !== profile) return
      schedule()
      // Approval acknowledges permission; the scheduler may commit the job a moment later.
      if (afterApproval) {
        clearTimeout(followUp)
        followUp = window.setTimeout(() => void load(), 900)
      }
    })
    void load()
    const poll = window.setInterval(() => {
      if (!inFlight) void load()
    }, 5000)
    window.addEventListener('focus', schedule)
    document.addEventListener('visibilitychange', schedule)
    return () => {
      disposed = true
      unwatch()
      clearTimeout(timer)
      clearTimeout(followUp)
      clearInterval(poll)
      window.removeEventListener('focus', schedule)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [w, profile, target])
  useEffect(() => {
    if (!highlight) return
    const row = document.querySelector('.taskList .routineFocus')
    row?.scrollIntoView({
      block: 'nearest',
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
    const timer = window.setTimeout(() => mark(''), 1700)
    return () => clearTimeout(timer)
  }, [highlight])
  return (
    <>
      <h4>
        {ui('例行任务')}
        {!w.demo && !status && (
          <button data-tip={ui('新建例行任务')} aria-label={ui('新建例行任务')} onClick={create}>
            <Plus size={16} />
          </button>
        )}
      </h4>
      {status && <p className="quietStatus">{status}</p>}
      <div className="taskList" aria-live="polite" aria-relevant="additions removals">
        <AnimatePresence initial={false}>
          {jobs.map((j) => (
            <motion.div
              className={'option' + (j.job_id === highlight ? ' routineFocus' : '')}
              key={j.job_id}
              initial={{ opacity: 0, y: -5 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -3 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
            >
              <button
                className="routineOpen"
                data-tip={jobName(j.name) || j.job_id}
                onClick={() => select(j.job_id)}
              >
                <Clock3 size={18} />
                <span>
                  {jobName(j.name) || j.job_id}
                  <small>{when(j)}</small>
                </span>
              </button>
              <RoutineSwitch w={w} b={b} job={j} disabled={!!status} />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      {current && <RoutineDetail key={current.job_id} job={current} b={b} w={w} close={() => select('')} />}
      {!jobs.length && !status && (
        <p className="quietStatus">
          {ui('让')} {b.name} {ui('开始工作吧，')}
          <br />
          {ui('这里会显示已安排的任务。')}
        </p>
      )}
    </>
  )
}
