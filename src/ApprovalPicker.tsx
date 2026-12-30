import { ui } from './i18n/index.ts'
import { Popover } from '@base-ui/react/popover'
import {
  Check,
  ChevronLeft,
  LoaderCircle,
  RefreshCw,
  Shield,
  ShieldCheck,
  ShieldOff,
  ShieldQuestion,
} from 'lucide-react'
import { useEffect, useState, useRef } from 'react'
import type { Workspace } from './gateway/model'
import type { SettingField } from './gateway/settings'
import { clean } from './gateway/protocol'
import type { Bot } from './types'

const modes = [
  { value: 'manual', name: '手动审批', hint: '需要审批的命令先由你确认', Icon: ShieldQuestion },
  { value: 'smart', name: '智能审批', hint: '由 Hermes 评估风险，必要时向你确认', Icon: ShieldCheck },
  { value: 'off', name: '关闭审批', hint: '跳过常规命令审批，仍受强制安全规则限制', Icon: ShieldOff },
]
const key = 'approvals.mode'

export function ApprovalPicker({
  w,
  b,
  disabled,
  busy,
}: {
  w: Workspace
  b: Bot
  disabled: boolean
  busy: boolean
}) {
  const [open, toggle] = useState(false),
    [loading, load] = useState(false),
    [saving, save] = useState(false)
  const [field, setField] = useState<SettingField>(),
    [error, report] = useState('')
  const [choice, select] = useState<(typeof modes)[number]>(),
    [refresh, retry] = useState(0)
  const revision = useRef(0)
  const loaded = useRef('')
  useEffect(() => {
    const unsubscribe = window.hermes.onApprovalMode((profile, mode) => {
      if (profile !== b.id) return
      revision.current++
      setField(mode)
      load(false)
      select(undefined)
    })
    return () => {
      loaded.current = ''
      revision.current++
      unsubscribe()
    }
  }, [b.id])
  useEffect(() => {
    if (!open && loaded.current === b.id) return
    loaded.current = b.id
    const tick = ++revision.current
    load(open)
    select(undefined)
    report('')
    void window.hermes
      .agentFields(b.id)
      .then((fields) => {
        if (tick !== revision.current) return
        const f = fields.find((x) => x.key === key)
        if (!f || !modes.some((m) => m.value === f.value)) throw Error(ui('网关未提供可编辑的命令审批模式。'))
        setField(f)
      })
      .catch((e) => {
        if (tick === revision.current) {
          setField(undefined)
          if (open) report(clean(e))
        }
      })
      .finally(() => {
        if (tick === revision.current) load(false)
      })
  }, [b.id, open, refresh])
  const available = modes.filter((m) => !field?.options?.length || field.options.includes(m.value))
  const current = modes.find((m) => m.value === field?.value)
  const ModeIcon = current?.Icon ?? Shield
  const locked = busy || disabled || saving
  async function apply() {
    if (!field || !choice || locked || !w.active) return
    save(true)
    report('')
    try {
      const result = await window.hermes.agentFields(b.id, [{ ...field, next: choice.value }])
      if (!result.some((f) => f.key === key && f.value === choice.value))
        throw Error(ui('网关未确认审批模式，请刷新后重试。'))
      setField(result.find((f) => f.key === key))
      toggle(false)
      w.notify(b.name + ' · ' + ui(choice.name))
    } catch (e) {
      select(undefined)
      loaded.current = ''
      setField(undefined)
      report(clean(e))
    } finally {
      save(false)
    }
  }
  return (
    <Popover.Root
      open={open}
      onOpenChange={(v) => {
        if (!saving) {
          if (v) {
            load(true)
            select(undefined)
            report('')
          }
          toggle(v)
        }
      }}
    >
      <Popover.Trigger
        className="approvalPick"
        aria-label={ui('安全审批')}
        data-tip={current ? ui('安全审批 · ') + ui(current.name) : ui('安全审批')}
        data-mode={current?.value ?? 'unknown'}
        disabled={disabled && !open}
      >
        <ModeIcon size={16} strokeWidth={1.8} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner
          side="top"
          align="end"
          sideOffset={13}
          collisionPadding={{ top: 55, bottom: 10, left: 12, right: 12 }}
          className="sessionPosition"
        >
          <Popover.Popup className="sessionMenu approvalMenu" aria-label={ui('命令安全审批')}>
            <div className="pickerTop">
              {choice && (
                <button disabled={saving} aria-label={ui('返回审批模式')} onClick={() => select(undefined)}>
                  <ChevronLeft size={16} />
                </button>
              )}
              <strong>{choice ? ui('确认更改') : ui('安全审批')}</strong>
              <small data-tip={b.name}>{b.name}</small>
              {!choice && (
                <button
                  aria-label={ui('刷新审批模式')}
                  disabled={loading}
                  onClick={() => retry((n) => n + 1)}
                >
                  <RefreshCw className={loading ? 'spin' : ''} size={14} />
                </button>
              )}
            </div>
            {error ? (
              <p role="alert" className="pickError">
                {error}
              </p>
            ) : loading ? (
              <p>{ui('正在读取审批设置…')}</p>
            ) : choice ? (
              <div className="pickGuard">
                <p>
                  {ui(
                    '将「{0}」的命令审批从{1}切换为{2}。此设置会保存到该智能体，影响它的所有会话。',
                    b.name,
                    ui(current?.name || ''),
                    ui(choice.name),
                  )}
                </p>
                {choice.value === 'off' && (
                  <p className="approvalWarning">
                    {ui('命令可能在你未确认时直接执行。请确保你信任此智能体和它使用的工具。')}
                  </p>
                )}
                <div>
                  <button disabled={saving} onClick={() => select(undefined)}>
                    {ui('取消')}
                  </button>
                  <button disabled={locked} data-danger={choice.value === 'off'} onClick={apply}>
                    {saving ? <LoaderCircle size={14} className="spin" /> : ui('确认更改')}
                  </button>
                </div>
              </div>
            ) : (
              field && (
                <>
                  <div className="pickerList">
                    {available.map((m) => (
                      <button
                        key={m.value}
                        disabled={locked}
                        aria-pressed={m.value === field.value}
                        onClick={() => (m.value === field.value ? toggle(false) : select(m))}
                      >
                        <m.Icon size={17} strokeWidth={1.7} />
                        <span>
                          {ui(m.name)}
                          <small>{ui(m.hint)}</small>
                        </span>
                        {m.value === field.value && <Check size={15} />}
                      </button>
                    ))}
                  </div>
                  <p className="approvalScope">{ui('适用于此智能体的所有会话')}</p>
                </>
              )
            )}
            {busy && <p role="status">{ui('当前任务结束后可修改审批模式。')}</p>}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  )
}
