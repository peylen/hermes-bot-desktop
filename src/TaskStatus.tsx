import { ui } from './i18n/index.ts'
import { workingText } from './gateway/activity'
import { WebLinkText } from './WebLink'
import { emojiText } from './gateway/emoji'
import { useId, useState } from 'react'
import { stepCaption } from './gateway/stepDetails'
import { Check, ChevronDown, Clock, LoaderCircle, CircleAlert } from 'lucide-react'
import { Face } from './components'
import { questions, clarifyAnswers } from './gateway/content'
import type { Workspace } from './gateway/model'
import type { Bot, Line, Step, Dict } from './types'
const letter = (i: number) => (i < 0 ? '✓' : i < 26 ? String.fromCharCode(65 + i) : i + 1)
export function Answer({ line, w }: { line: Line; w: Workspace }) {
  return (
    <div className="askCard answered" data-line={line.id}>
      {line.choices?.map((q, i) => (
        <section key={i}>
          <strong>
            <WebLinkText w={w} text={emojiText(q.question)} />
          </strong>
          <div className="answerChoice">
            <b>{letter(q.index)}</b>
            <WebLinkText w={w} text={emojiText(q.answer)} />
          </div>
        </section>
      ))}
    </div>
  )
}
export function Question({ w, b, body }: { w: Workspace; b: Bot; body: Dict }) {
  const qs = questions(body),
    [extra, type] = useState<Dict>({}),
    [values, set] = useState<Dict>({}),
    [pending, wait] = useState(false)
  const submit = async (result: Dict) => {
    if (pending) return
    wait(true)
    const answers = clarifyAnswers(qs, result, extra)
    try {
      await w.respond(b, answers[qs[0].qid], answers)
    } catch (e) {
      w.handle(e)
    } finally {
      wait(false)
    }
  }
  return (
    <div className="askCard promptGlow">
      {qs.map((q, i) => {
        const choices: string[] = Array.isArray(q.choices) ? q.choices : []
        const selected = values[q.qid],
          multi = q.multi_select && !!choices.length
        return (
          <section key={q.qid || i}>
            <strong>
              <WebLinkText w={w} text={emojiText(q.question)} />
            </strong>
            {choices.map((v, j) => {
              const active = Array.isArray(selected) ? selected.includes(v) : v === selected
              return (
                <button
                  className="answerChoice"
                  disabled={pending}
                  key={j}
                  aria-pressed={active}
                  onClick={() => {
                    const list = Array.isArray(selected) ? selected : []
                    const result = {
                      ...values,
                      [q.qid]: multi ? (active ? list.filter((x) => x !== v) : [...list, v]) : v,
                    }
                    set(result)
                    if (!multi && qs.length === 1) void submit(result)
                  }}
                >
                  <b>{letter(j)}</b>
                  {emojiText(v)}
                </button>
              )
            })}
            {!choices.length ||
            multi ||
            qs.length > 1 ||
            (typeof selected === 'string' && !choices.includes(selected)) ? (
              <input
                placeholder={ui('输入回答')}
                disabled={pending}
                value={multi ? extra[q.qid] || '' : typeof selected === 'string' ? selected : ''}
                onChange={(e) =>
                  multi
                    ? type({ ...extra, [q.qid]: e.target.value })
                    : set({ ...values, [q.qid]: e.target.value })
                }
              />
            ) : (
              <button className="customAnswer" onClick={() => set({ ...values, [q.qid]: '' })}>
                {ui('其他回答')}
              </button>
            )}
          </section>
        )
      })}
      {(qs.length > 1 ||
        qs[0].multi_select ||
        !qs[0].choices?.length ||
        (typeof values[qs[0].qid] === 'string' && !qs[0].choices.includes(values[qs[0].qid]))) && (
        <button
          className="pill"
          disabled={pending || !Object.values(clarifyAnswers(qs, values, extra)).every(Boolean)}
          onClick={() => void submit(values)}
        >
          {ui('提交回答')}
        </button>
      )}
    </div>
  )
}
function StepRow({ step, smart }: { step: Step; smart: boolean }) {
  const [show, setShow] = useState<boolean | null>(null)
  const id = useId()
  const action = ui(step.operation || step.specific || step.title)
  const caption = stepCaption(step, smart)
  const info = [
    [ui('操作'), !caption.includes(action) ? action : undefined],
    [ui('位置'), step.path],
    [ui('命令'), step.command],
    [ui('结果'), step.outcome],
    [ui('原因'), step.failure && ui(step.failure)],
  ].filter((entry): entry is [string, string] => !!entry[1])
  const expandable = !!(info.length || step.diff?.length)
  const body = (
    <>
      {step.failed ? (
        <CircleAlert aria-label={ui('失败')} />
      ) : step.done ? (
        <Check aria-label={ui('结束')} />
      ) : (
        <LoaderCircle className="spin" aria-label={ui('进行中')} />
      )}
      <span className="stepCopy">
        <span>{caption}</span>
        {step.detail && step.detail !== caption && <small>{step.detail}</small>}
      </span>
      {expandable && <ChevronDown className="stepArrow" />}
      <small className="stepTime">
        {step.duration != null
          ? step.duration.toFixed(1) + ui(' 秒')
          : step.percent != null
            ? step.percent + '%'
            : ''}
      </small>
    </>
  )
  return (
    <li data-failed={step.failed || undefined}>
      {expandable ? (
        <button className="stepRow" aria-expanded={!!show} aria-controls={id} onClick={() => setShow(!show)}>
          {body}
        </button>
      ) : (
        <div className="stepRow">{body}</div>
      )}
      {expandable && (
        <div className="activityFold stepFold" id={id} inert={!show} data-open={!!show}>
          <div>
            {show !== null && (
              <div className="stepInfo">
                {info.map(([k, v]) => (
                  <div key={k}>
                    <span>{k}</span>
                    <span>{v}</span>
                  </div>
                ))}
                {!!step.diff?.length && (
                  <pre aria-label={ui('变更预览')} tabIndex={0}>
                    {step.diff.map((line, i) => (
                      <span key={i} data-change={line[0]}>
                        {line}
                      </span>
                    ))}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </li>
  )
}

export function Activity({
  steps = [],
  busy = false,
  w,
  b,
  initiallyOpen = false,
  onToggle,
}: {
  steps?: Step[]
  busy?: boolean
  w: Workspace
  b: Bot
  initiallyOpen?: boolean
  onToggle?: (open: boolean) => void
}) {
  const [expanded, toggle] = useState<boolean | null>(initiallyOpen ? true : null)
  const id = useId()
  const current = steps.findLast((s) => !s.done)
  const smart = w.smartActivity
  const label = busy ? workingText(w.chat, smart) : ui('已处理 ') + steps.length + ui(' 个步骤')
  const open = !!expanded && steps.length > 0
  return (
    <div className={'activity' + (busy ? ' running' : '')}>
      <button
        className="activityToggle"
        aria-controls={id}
        aria-expanded={open}
        disabled={!steps.length}
        onClick={() => {
          toggle(!open)
          onToggle?.(!open)
        }}
      >
        {busy ? <Face w={w} b={b} size={28} /> : <Clock size={14} />}
        <span className="activityText" key={label}>
          {label}
        </span>
        {busy && !smart && current?.percent != null && (
          <small className="activityPercent">{current.percent}%</small>
        )}
        {!!steps.length && <ChevronDown size={14} />}
      </button>
      <div id={id} className="activityFold" data-open={open} inert={!open}>
        <div>
          {expanded !== null && (
            <ol aria-label={ui('执行步骤')}>
              {steps.map((s) => (
                <StepRow key={s.id} step={s} smart={smart} />
              ))}
            </ol>
          )}
        </div>
      </div>
    </div>
  )
}
