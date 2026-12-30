import { ui } from './i18n/index.ts'
import { ApprovalPicker } from './ApprovalPicker'
import { Popover } from '@base-ui/react/popover'
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Cpu,
  LoaderCircle,
  RefreshCw,
  Search,
  X,
  Clock3,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { paint } from './characters/light'
import { efforts, levels, modelChoices, type Effort, type Pick } from './gateway/picker'
import { clean } from './gateway/protocol'
import type { Workspace } from './gateway/model'
import type { Bot, Chat, Dict } from './types'
import './sessionPicker.css'

function Meter({ value }: { value?: string }) {
  const rank = value ? Object.keys(efforts).indexOf(value) : -1
  const count = rank < 0 ? 2 : rank === 0 ? 0 : rank <= 2 ? 1 : rank === 3 ? 2 : rank === 4 ? 3 : 4
  return (
    <i className="effortMeter" aria-hidden="true">
      {[0, 1, 2, 3].map((i) => (
        <i key={i} data-lit={i < count} />
      ))}
    </i>
  )
}

export function SessionPicker({
  w,
  b,
  chat,
  disabled,
}: {
  w: Workspace
  b: Bot
  chat: Chat
  disabled: boolean
}) {
  const [open, setOpen] = useState(false),
    [thinking, showLevels] = useState(false),
    [query, search] = useState('')
  const [catalog, setCatalog] = useState<Dict>(),
    [loading, load] = useState(false),
    [error, report] = useState(''),
    [refresh, retry] = useState(0)
  const [confirm, ask] = useState<{ pick: Pick; message: string }>()
  const [limit, more] = useState(60)
  const list = useRef<HTMLDivElement>(null)
  const sid = chat.sid,
    saving = w.switching.has(b.id)
  useEffect(() => {
    if (!open) return
    let active = true
    load(true)
    w.rpc('model.options', {
      profile: b.id,
      session_id: sid,
      include_unconfigured: false,
      ...(refresh ? { refresh: true } : {}),
    })
      .then((data) => {
        if (!active) return
        if (!Array.isArray(data.providers)) throw Error(ui('网关未提供模型目录'))
        setCatalog(data)
      })
      .catch((e) => {
        if (active) {
          setCatalog(undefined)
          report(clean(e))
        }
      })
      .finally(() => {
        if (active) load(false)
      })
    return () => {
      active = false
    }
  }, [w, b.id, sid, open, refresh])
  const rows = useMemo(() => modelChoices(catalog || {}), [catalog])
  const pending = chat.pendingPick
  const model = pending?.key === 'model' ? pending.model : chat.model || catalog?.model || ''
  const provider = pending?.key === 'model' ? pending.provider : chat.provider || catalog?.provider
  const current = useMemo(
    () => rows.find((x) => x.model === model && (!provider || x.provider === provider)),
    [rows, model, provider],
  )
  const caps = current?.caps
  const options = levels(caps)
  const effort = pending?.key === 'reasoning' ? pending.value : chat.effort
  const selected = effort && options.includes(effort as Effort) ? (effort as Effort) : undefined
  const label = options.length ? (selected ? ui(efforts[selected][0]) : ui('默认')) : ui('不支持')
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase().split(/\s+/)
    const found = rows.filter((x) =>
      q.every((word) => [x.name, x.model, x.provider].join(' ').toLowerCase().includes(word)),
    )
    if (current && found.includes(current)) return [current, ...found.filter((x) => x !== current)]
    return found
  }, [query, rows, current])
  function change(v: boolean) {
    if (saving && !v) return
    if (v) load(true)
    setOpen(v)
    report('')
    ask(undefined)
    search('')
    showLevels(false)
    more(60)
    if (!v) retry(0)
  }
  async function pick(target: Pick, approved = false) {
    if (saving || disabled || loading) return
    report('')
    try {
      const message = await w.switchChat(b.id, sid, target, approved)
      if (message) {
        ask({ pick: target, message })
        return
      }
      ask(undefined)
      setOpen(false)
      showLevels(false)
      search('')
      more(60)
      retry(0)
    } catch (e) {
      ask(undefined)
      report(clean(e))
    }
  }
  function move(direction: number) {
    const buttons = Array.from(list.current?.querySelectorAll<HTMLButtonElement>('button:enabled') || [])
    if (!buttons.length) return
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement)
    buttons[
      current < 0
        ? direction === 1
          ? 0
          : buttons.length - 1
        : (current + buttons.length + direction) % buttons.length
    ].focus()
  }
  const activeName = model.split('/').pop() || ui('模型')
  const title = (model || ui('选择模型')) + ui(' · 推理强度 ') + label + (pending ? ui(' · 下一轮生效') : '')
  return (
    <div className="pickerSlot">
      <ApprovalPicker
        w={w}
        b={b}
        disabled={disabled || !!chat.loading || saving}
        busy={!!chat.busy || !!chat.prompt}
      />
      <Popover.Root open={open} onOpenChange={change}>
        <Popover.Trigger
          className="sessionPick"
          data-tip={title}
          aria-label={ui('模型与推理强度')}
          disabled={disabled || chat.loading || (!open && saving)}
        >
          {saving ? (
            <LoaderCircle className="spin" size={14} />
          ) : pending ? (
            <Clock3 size={14} />
          ) : (
            <Cpu size={14} className="modelGlyph" />
          )}
          <span>{activeName}</span>
          {options.length > 0 && (
            <span className="effortTag">
              <Meter value={selected} />
              {selected && <span>{label}</span>}
            </span>
          )}
          <ChevronDown size={12} className="pickArrow" />
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Positioner
            side="top"
            align="end"
            sideOffset={13}
            collisionPadding={{ top: 55, bottom: 10, left: 12, right: 12 }}
            className="sessionPosition"
          >
            <Popover.Popup
              className="sessionMenu"
              aria-label={ui('当前会话的模型设置')}
              style={{ '--pickTone': paint(b.color) } as CSSProperties}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return
                if (['ArrowDown', 'ArrowUp'].includes(e.key) && !confirm) {
                  e.preventDefault()
                  move(e.key === 'ArrowDown' ? 1 : -1)
                }
              }}
            >
              <div className="pickerTop">
                {thinking && !confirm && (
                  <button aria-label={ui('返回模型列表')} onClick={() => showLevels(false)}>
                    <ChevronLeft size={16} />
                  </button>
                )}
                <strong>{confirm ? ui('确认切换') : thinking ? ui('推理强度') : ui('选择模型')}</strong>
                <small>{ui('仅当前会话')}</small>
                {!confirm && !thinking && (
                  <button
                    data-tip={ui('刷新模型目录')}
                    aria-label={ui('刷新模型目录')}
                    disabled={loading || saving}
                    onClick={() => {
                      report('')
                      retry((n) => n + 1)
                    }}
                  >
                    <RefreshCw size={14} className={loading ? 'spin' : ''} />
                  </button>
                )}
              </div>
              {confirm ? (
                <div className="pickGuard">
                  <p>{confirm.message}</p>
                  <div>
                    <button disabled={saving} onClick={() => ask(undefined)}>
                      {ui('取消')}
                    </button>
                    <button disabled={saving} onClick={() => pick(confirm.pick, true)}>
                      {ui('确认切换')}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {!thinking && (
                    <>
                      <button
                        className="reasonRow"
                        disabled={saving || loading || !catalog || !model || !!pending || !options.length}
                        onClick={() => {
                          report('')
                          showLevels(true)
                        }}
                      >
                        <Meter value={selected} />
                        <span>{ui('推理强度')}</span>
                        <small>{pending ? ui('等待下一轮') : !model ? ui('请先选择模型') : label}</small>
                        <ChevronRight size={14} />
                      </button>
                      <div className="pickerSearch">
                        <Search size={14} />
                        <input
                          aria-label={ui('搜索模型')}
                          placeholder={ui('搜索模型或供应商')}
                          value={query}
                          onChange={(e) => {
                            search(e.target.value)
                            more(60)
                            list.current?.scrollTo(0, 0)
                          }}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                              e.preventDefault()
                              list.current?.querySelector<HTMLButtonElement>('button:enabled')?.click()
                            }
                          }}
                        />
                        {query && (
                          <button aria-label={ui('清空搜索')} onClick={() => search('')}>
                            <X size={13} />
                          </button>
                        )}
                      </div>
                    </>
                  )}
                  {thinking && (
                    <p className="pickContext" data-tip={model}>
                      {model}
                    </p>
                  )}
                  {error && (
                    <p role="alert" className="pickError">
                      {error}
                    </p>
                  )}
                  <div
                    className="pickerList"
                    ref={list}
                    key={String(thinking)}
                    onScroll={(e) => {
                      const el = e.currentTarget
                      if (
                        !thinking &&
                        el.scrollHeight - el.scrollTop - el.clientHeight < 100 &&
                        limit < visible.length
                      )
                        more((n) => n + 60)
                    }}
                  >
                    {thinking ? (
                      options.map((level) => (
                        <button
                          key={level}
                          disabled={saving}
                          aria-pressed={level === selected}
                          onClick={() => pick({ key: 'reasoning', value: level })}
                        >
                          <Meter value={level} />
                          <span>
                            {ui(efforts[level][0])}
                            <small>{ui(efforts[level][1])}</small>
                          </span>
                          {selected === level && <Check size={16} />}
                        </button>
                      ))
                    ) : (
                      <>
                        {!visible.length && !error && (
                          <p>
                            {loading
                              ? ui('正在获取模型…')
                              : query
                                ? ui('没有匹配的模型')
                                : ui('没有可用模型，请在高级设置中配置供应商。')}
                          </p>
                        )}
                        {visible.slice(0, limit).map((row) => (
                          <button
                            key={row.provider + ' ' + row.model}
                            data-tip={row.model}
                            disabled={saving || loading}
                            aria-pressed={current === row}
                            onClick={() =>
                              current === row
                                ? change(false)
                                : pick({ key: 'model', model: row.model, provider: row.provider })
                            }
                          >
                            <span>
                              {row.model}
                              <small>
                                {row.name}
                                {row.caps?.context_window
                                  ? ' · ' + Math.round(row.caps.context_window / 1024) + ui('K 上下文')
                                  : ''}
                              </small>
                            </span>
                            {current === row && <Check size={16} />}
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                </>
              )}
            </Popover.Popup>
          </Popover.Positioner>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}
