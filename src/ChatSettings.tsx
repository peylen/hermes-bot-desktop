import { ui, fieldLabel } from './i18n/index.ts'
import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { Bell, SlidersHorizontal, X, ArrowUpRight, Undo2, Check } from 'lucide-react'
import { General, NotificationSettings } from './PersonalCenter'
import { Field } from './AgentSections'
import { Face, type Show } from './components'
import { Dropdown } from './Dropdown'
import { sections, quickFields, type AgentSection, type SettingField } from './gateway/settings'
import { appSections, changeText, type SettingCard } from './gateway/settingActions'
import type { Workspace } from './gateway/model'
import type { Bot } from './types'
import './chatSettings.css'

type Props = { w: Workspace; bot: Bot; card: SettingCard; show: Show }
const inlineSections = new Set<AgentSection>(['overview', 'chat', 'memory', 'voice', 'model'])
const overview = new Set([
  'display.show_reasoning',
  'agent.reasoning_effort',
  'voice.concise_responses',
  'memory.memory_enabled',
])
const quickKeys = new Set([
  'display.show_reasoning',
  'display.personality',
  'timezone',
  'memory.memory_enabled',
  'memory.user_profile_enabled',
  'compression.enabled',
  'voice.barge_in',
  'voice.concise_responses',
  'voice.auto_tts',
  'agent.reasoning_effort',
  'agent.service_tier',
])
function AgentFields({ w, bot, card, tab }: Props & { tab: AgentSection }) {
  const [rows, setRows] = useState<SettingField[]>([])
  const [message, note] = useState('')
  const [retry, reload] = useState(0)
  const [saving, save] = useState('')
  const available = inlineSections.has(tab)
  useEffect(() => {
    if (card.pending) return
    if (w.demo || !available) return
    let active = true
    note(ui('正在读取当前智能体的设置…'))
    window.hermes
      .agentFields(bot.id)
      .then((fields) => {
        if (!active) return
        const fieldsHere = fields.filter(
          (f) =>
            quickKeys.has(f.key) &&
            (tab === 'overview' ? overview.has(f.key) : Object.hasOwn(quickFields[tab] || {}, f.key)) &&
            (f.type === 'boolean' || f.options?.length),
        )
        setRows(fieldsHere)
        note(fieldsHere.length ? '' : ui('当前网关未提供这些快捷选项。'))
      })
      .catch(() => {
        if (active) note(ui('未能读取配置，请检查连接和权限。'))
      })
    return () => {
      active = false
    }
  }, [bot.id, w, tab, card.pending, card.message, retry, available])
  if (w.demo) return <p className="prefInfo">{ui('连接网关后可修改此智能体的设置。')}</p>
  if (!available)
    return (
      <p className="prefInfo">
        {ui('请在此智能体的「')}
        {ui(sections[tab])}
        {ui('」中查看和调整。')}
      </p>
    )
  async function write(field: SettingField, next: SettingField['value']) {
    if (saving || card.pending || w.settings.card(bot.id) !== card || w.vaultFor(bot.id)) return
    save(field.key)
    card.pending = true
    card.message = card.error = card.undo = undefined
    w.emit()
    try {
      const result = await window.hermes.agentFields(bot.id, [{ ...field, next }])
      if (!result.some((f) => f.key === field.key && f.value === next))
        throw Error(ui('网关未确认修改，请核对设置。'))
      card.message = ui('已保存「{0}」', fieldLabel(field.label))
    } catch (e) {
      card.error = e instanceof Error ? e.message : ui('未能保存，请重试。')
    } finally {
      card.pending = false
      save('')
      w.emit()
    }
  }
  return (
    <>
      {rows.length > 0 && (
        <fieldset disabled={!!saving || card.pending} className="inlineAgentFields">
          {rows.map((f) => (
            <Field key={f.key} field={f} value={f.value} update={(next) => void write(f, next)} />
          ))}
        </fieldset>
      )}
      {!card.pending && message && !(rows.length && message === ui('正在读取当前智能体的设置…')) && (
        <p className="prefInfo">
          {message}{' '}
          {message !== ui('正在读取当前智能体的设置…') && (
            <button onClick={() => reload(retry + 1)}>{ui('重新读取')}</button>
          )}
        </p>
      )}
    </>
  )
}

export default function ChatSettings(props: Props) {
  const { w, bot, card, show } = props
  const box = useRef<HTMLElement>(null)
  const [tab, select] = useState<AgentSection>(card.section || 'overview')
  const [group, choose] = useState('appearance')
  const isAgent = card.panel === 'agent'
  const notify = card.panel === 'notifications'
  const title = isAgent ? ui('智能体设置') : ui(appSections[card.panel as keyof typeof appSections])
  const Icon = notify ? Bell : SlidersHorizontal
  const go = () => {
    if (isAgent) w.settings.section = { bot: bot.id, tab }
    show(isAgent ? 'profile' : notify ? 'notifications' : 'settings', bot)
  }
  useLayoutEffect(() => {
    const parent = box.current?.closest('.scroll')
    if (parent && card.after === w.chat.lines.length) parent.scrollTop = parent.scrollHeight
  }, [card, w])
  const showResult =
    !card.undo || isAgent || localStorage.getItem('hermesbot.' + card.undo.key) === card.change?.value
  const propose = !card.question && card.change && !card.message && !card.error && !card.pending
  return (
    <>
      {card.question && (
        <div className="line user settingQuestion">
          <div className="bubble">{card.question}</div>
        </div>
      )}
      <section ref={box} aria-label={title} className="chatPrefs">
        <div className="prefHead">
          {isAgent ? <Face b={bot} w={w} size={23} /> : <Icon size={17} />}
          <strong>{title}</strong>
          <span>{isAgent ? bot.name : ui('本机')}</span>
          <button
            aria-label={ui('关闭设置卡片')}
            data-tip={ui('关闭')}
            disabled={card.pending}
            onClick={() => w.settings.close(bot.id)}
          >
            <X size={15} />
          </button>
        </div>
        {isAgent && (
          <div className="prefSelect" inert={card.pending}>
            <span>{ui('设置分区')}</span>
            <Dropdown
              compact
              label={ui('智能体设置分区')}
              value={tab}
              items={Object.entries(sections).map(([value, label]) => ({ value, label: ui(label) }))}
              onChange={(v) => {
                if (!card.pending) select(v as AgentSection)
              }}
            />
          </div>
        )}
        {card.panel === 'general' && (
          <div className="prefSelect">
            <span>{ui('设置分区')}</span>
            <Dropdown
              compact
              label={ui('本机偏好分区')}
              value={group}
              items={['appearance', 'input', 'chat', 'layout'].map((value, i) => ({
                value,
                label: [ui('外观'), ui('输入'), ui('聊天'), ui('启动与布局')][i],
              }))}
              onChange={choose}
            />
          </div>
        )}
        {propose && card.change && (
          <div className="prefResult">
            <span>
              {ui('建议')}
              {changeText(card.change.key, card.change.value)}
            </span>
            <button onClick={() => void w.settings.apply(bot, card)}>{ui('应用')}</button>
          </div>
        )}
        {showResult && (card.pending || card.message || card.error) && (
          <div role="status" className="prefResult" data-error={!!card.error}>
            {card.message && <Check size={14} />}
            <span>{card.pending ? ui('正在保存…') : ui(card.error || card.message || '')}</span>
            {card.undo && !card.pending && (
              <button onClick={() => void w.settings.apply(bot, card, true)}>
                <Undo2 size={13} />
                {ui('撤销')}
              </button>
            )}
          </div>
        )}
        <div className="prefBody">
          {notify ? (
            <NotificationSettings />
          ) : isAgent ? (
            <AgentFields {...props} tab={tab} key={tab} />
          ) : (
            <General
              w={w}
              show={show}
              bots={w.bots.filter((b) => !b.members)}
              close={() => w.settings.close(bot.id)}
              group={card.panel === 'general' ? group : card.panel}
            />
          )}
        </div>
        <button className="prefGo" disabled={card.pending} onClick={go}>
          {isAgent ? ui('打开{0}', ui(sections[tab])) : ui('在个人中心查看')}
          <ArrowUpRight size={14} />
        </button>
      </section>
    </>
  )
}
