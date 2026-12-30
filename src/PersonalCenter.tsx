import { ui, locale } from './i18n/index.ts'
import { LanguagePicker } from './LanguagePicker'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { projectSlug, projectUrl } from './project'
import { Github, ArrowUpRight, ChevronRight, RotateCw, Plus, Users, EyeOff, RefreshCw, History, CircleHelp, Mail } from 'lucide-react'
import { Avatar, colors } from './characters/Avatar'
import { Dropdown } from './Dropdown'
import { Face, Modal, ModalClose, type Panel, type Show } from './components'
import { paint } from './characters/light'
import { theme, themes, pages, type Theme } from './palette'
import { chord, commands, enabled, pref, savePref, shortcut, type Command } from './desktopPrefs'
import { Row, Usage, SystemInfo, Sessions } from './CenterData'
import GlobalSettings from './GlobalSettings'
import { Resources } from './AgentResources'
import { engineKey, engineNames } from './liveCall'
import { SidebarVoice } from './Voice'
import type { Workspace } from './gateway/model'
import type { Bot } from './types'

type Props = { w: Workspace; panel: Panel; show: Show; close: () => void; exit: () => void }
const option = (name: string, right: ReactNode, go: () => void, hint?: string) => (
  <button key={name} className="option" onClick={go}>
    <span>
      {name}
      {hint && <small>{hint}</small>}
    </span>
    {right}
  </button>
)
const link = (name: string, go: () => void, hint?: string) =>
  option(name, <ChevronRight size={15} />, go, hint)
function Toggle({
  name,
  id,
  initial = true,
  hint,
  extra,
}: {
  name: string
  id: string
  initial?: boolean
  hint?: string
  extra?: ReactNode
}) {
  const v = enabled(id, initial)
  return (
    <button className="option" aria-pressed={v} onClick={() => savePref(id, v ? 'off' : 'on')}>
      <span>
        <span>{name}</span>
        {extra}
        {hint && <small>{hint}</small>}
      </span>
      <i className={'switch ' + (v ? 'on' : '')} />
    </button>
  )
}
const options = (values: Record<string, string>) =>
  Object.entries(values).map(([value, label]) => ({ value, label }))
function SelectRow({
  name,
  id,
  initial,
  values,
  hint,
}: {
  name: string
  id: string
  initial: string
  values: Record<string, string>
  hint?: string
}) {
  return (
    <Row name={name} hint={hint}>
      <Dropdown
        label={name}
        value={pref(id, initial)}
        items={options(values)}
        onChange={(v) => savePref(id, v)}
      />
    </Row>
  )
}
function Microphone() {
  const [devices, set] = useState<MediaDeviceInfo[]>([])
  useEffect(() => {
    const api = navigator.mediaDevices
    let alive = true
    const refresh = () =>
      void api
        ?.enumerateDevices?.()
        .then((list) => {
          if (alive)
            set(list.filter((x) => x.kind === 'audioinput' && x.deviceId && x.deviceId !== 'default'))
        })
        .catch(() => {})
    refresh()
    api?.addEventListener?.('devicechange', refresh)
    return () => {
      alive = false
      api?.removeEventListener?.('devicechange', refresh)
    }
  }, [])
  return (
    <SelectRow
      name={ui('麦克风')}
      id="microphone"
      initial=""
      values={{
        '': ui('系统默认'),
        ...Object.fromEntries(devices.map((d, i) => [d.deviceId, d.label || ui('麦克风 ') + (i + 1)])),
      }}
    />
  )
}
export function NotificationSettings() {
  return (
    <>
      <h4>{ui('通知方式')}</h4>
      <div className="prefsCard">
        <Toggle
          name={ui('桌面通知')}
          hint={ui('仅在 Hermes Bot 窗口不在前台时通知')}
          id="notifications"
          initial={false}
        />
        <Toggle name={ui('通知声音')} id="alert.sound" />
      </div>
      <h4>{ui('通知内容')}</h4>
      <div className="prefsCard">
        <Toggle name={ui('智能体完成回复')} id="alert.reply" />
        <Toggle name={ui('有操作需要审批')} id="alert.approval" />
      </div>
    </>
  )
}
function CacheSettings({ w }: { w: Workspace }) {
  const [state, set] = useState<{ limit: number; bytes: number; enabled: boolean }>()
  const [busy, setBusy] = useState(false)
  const change = async (op: 'status' | 'clear' | 'limit', limit?: number) => {
    if (!window.hermes.historyCache || w.demo) return
    setBusy(true)
    try {
      const value = await window.hermes.historyCache(op, { limit })
      if (typeof value.limit !== 'number') throw Error()
      set({ limit: value.limit, bytes: value.bytes, enabled: value.enabled })
      if (op === 'clear') w.notify(ui('已清空本机聊天缓存'))
    } catch {
      if (op !== 'status') w.notify(ui('本机聊天缓存不可用'))
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    void change('status')
  }, [w])
  if (!state) return null
  return (
    <>
      <Row
        name={ui('本机聊天缓存')}
        hint={
          state.enabled
            ? ui('仅在保持登录时加密缓存最近的消息文本。空间上限由本机所有账号共用。')
            : ui('本次登录未使用磁盘缓存')
        }
      >
        <Dropdown
          label={ui('本机聊天缓存')}
          value={String(state.limit)}
          disabled={busy}
          items={[0, 8, 32, 64, 128].map((n) => ({ value: String(n), label: n ? n + ' MiB' : ui('关闭') }))}
          onChange={(v) => void change('limit', Number(v))}
        />
      </Row>
      <button className="option" disabled={busy || !state.bytes} onClick={() => void change('clear')}>
        <span>
          {ui('清空本机聊天缓存')}
          <small>{ui('清理所有账号的预览，不会删除服务器上的聊天记录。')}</small>
        </span>
        <div className="rowValue">
          {state.bytes < 1048576
            ? Math.ceil(state.bytes / 1024) + ' KiB'
            : (state.bytes / 1048576).toFixed(1) + ' MiB'}
        </div>
      </button>
    </>
  )
}
export function General({
  w,
  show,
  close,
  bots,
  group,
}: {
  w: Workspace
  show: Show
  close: () => void
  bots: Bot[]
  group?: string
}) {
  const [compact, setCompact] = useState(() => !!document.querySelector('.compactRail'))
  const current = pref('theme', 'dark')
  return (
    <>
      {(!group || group === 'appearance') && (
        <>
          <h4>{ui('外观')}</h4>
          <div className="prefsCard">
            <Row name={ui('界面语言')}>
              <LanguagePicker />
            </Row>
            <Row name={ui('主题')}>
              <Dropdown
                label={ui('主题')}
                value={current}
                items={themes.map(([value, title, icon]) => ({
                  value,
                  label: value === 'system' ? ui('跟随系统') : ui(title),
                  icon,
                }))}
                onChange={(v) => {
                  theme(v as Theme)
                }}
              />
            </Row>
            <Row name={ui('强调色')}>
              <Dropdown
                label={ui('强调色')}
                value={pref('accent')}
                items={options({
                  '': ui('Bot 颜色'),
                  '#2588ff': ui('蓝色'),
                  '#08bca7': ui('青色'),
                  '#9866ff': ui('紫色'),
                  '#ffa413': ui('橙色'),
                  '#fa4261': ui('红色'),
                }).map((x) => ({
                  ...x,
                  icon: (
                    <i
                      className="dropSwatch"
                      style={{ background: paint(x.value || w.bot?.color || '#ffa413') }}
                    />
                  ),
                }))}
                onChange={(v) => savePref('accent', v)}
              />
            </Row>
            <SelectRow
              name={ui('窗口缩放')}
              id="zoom"
              initial="100"
              values={Object.fromEntries([80, 90, 100, 110, 120, 130, 140].map((v) => [v, v + '%']))}
            />
          </div>
        </>
      )}
      {(!group || group === 'input') && (
        <>
          <h4>{ui('输入')}</h4>
          <div className="prefsCard">
            <Toggle name={ui('输入时检查拼写')} id="spell" />
            <Toggle
              name={ui('发送消息快捷键')}
              id="ctrl"
              initial={false}
              extra={
                <>
                  <kbd>Ctrl</kbd>
                  <kbd>Enter</kbd>
                </>
              }
            />
            <SelectRow
              name={ui('退出电脑视图')}
              hint={ui('双击修饰键退出，Esc 始终可用。')}
              id="exitRemote"
              initial="Alt"
              values={{ Alt: ui('双击 Alt'), Shift: ui('双击 Shift'), Escape: ui('仅 Esc') }}
            />
            <Microphone />
            <Toggle
              name={ui('按住快捷键听写')}
              id="holdToTalk"
              extra={
                <>
                  <kbd>Ctrl</kbd>
                  <kbd>D</kbd>
                </>
              }
            />
          </div>
        </>
      )}
      {(!group || group === 'chat') && (
        <>
          <h4>{ui('聊天')}</h4>
          <div className="prefsCard">
            <SelectRow
              name={ui('消息字号')}
              id="font"
              initial="15"
              values={Object.fromEntries([13, 14, 15, 16, 17, 18].map((n) => [n, n + ' px']))}
            />
            <SelectRow
              name={ui('消息间距')}
              id="spacing"
              initial="normal"
              values={{ tight: ui('紧凑'), normal: ui('标准'), wide: ui('宽松') }}
            />
            <SelectRow
              name={ui('工作状态')}
              id="activityMode"
              initial="detailed"
              values={{ detailed: ui('精细'), smart: ui('智能') }}
              hint={
                w.smartActivity
                  ? ui('单聊由模型简述动作，最多 8 字。未提供时自动简写。')
                  : ui('根据工具进度显示具体操作和对象，不额外请求模型。')
              }
            />
            <Toggle
              name={ui('自然分段回复')}
              hint={ui('单聊优先分享已核实的结果，随后继续分析。实际分段取决于模型和网关。')}
              id="natural"
            />
            <Toggle
              name={ui('可视化消息模式')}
              hint={ui('新回复可生成图表、天气或清单。关闭后保留已有卡片，仍可单次指定。')}
              id="visual"
              initial={false}
            />
            <Toggle name={ui('预览 GitHub 链接')} id="github" />
            <Toggle name={ui('侧边栏显示消息摘要')} id="previews" />
            <Toggle name={ui('Bot 头像动效')} id="avatars" />
            <SelectRow
              name={ui('界面动效')}
              id="motion"
              initial="system"
              values={{ system: ui('跟随系统'), reduce: ui('减少动态效果') }}
            />
            <CacheSettings w={w} />
          </div>
        </>
      )}
      {(!group || group === 'layout') && (
        <>
          <h4>{ui('启动与布局')}</h4>
          <div className="prefsCard">
            <Row name={ui('启动时打开')}>
              <Dropdown
                label={ui('启动时打开')}
                value={w.startupBot || ''}
                items={[
                  { label: ui('自动选择'), value: '' },
                  ...bots
                    .filter((b) => !w.roster.state.hidden.includes(b.id))
                    .map((b) => ({ value: b.id, label: b.name })),
                ]}
                onChange={(id) => w.setStartupBot(id)}
              />
            </Row>
            <Toggle name={ui('启动时展开详情')} id="openDetails" initial={false} />
            <Toggle
              name={ui('最小化到系统托盘')}
              id="minimizeToTray"
              initial={false}
              hint={ui('最小化后隐藏任务栏按钮，点击托盘图标恢复窗口。')}
            />
            <Toggle
              name={ui('关闭时保留在托盘')}
              id="closeToTray"
              initial={false}
              hint={ui('关闭最后一个窗口时继续运行，右键托盘图标可完全退出。')}
            />
            {option(ui('紧凑侧边栏'), <i className={'switch ' + (compact ? 'on' : '')} />, () => {
              window.dispatchEvent(new CustomEvent('change-panes'))
              setCompact(!compact)
            })}
            {option(ui('恢复默认栏宽'), <RotateCw size={15} />, () => {
              window.dispatchEvent(new CustomEvent('change-panes', { detail: 'reset' }))
              setCompact(false)
            })}
          </div>
        </>
      )}
      {(!group || group === 'other') && (
        <>
          <h4>{ui('其他')}</h4>
          <div className="prefsCard">
            {link(ui('键盘快捷键'), () => show('help'))}
            {link(ui('版本信息'), () => show('version'))}
            {option(ui('刷新列表'), <RefreshCw size={15} />, () => {
              close()
              void w.refresh(true)
            })}
          </div>
        </>
      )}
    </>
  )
}
function VoiceDefaults({ w, bots }: { w: Workspace; bots: Bot[] }) {
  const [id, pick] = useState(w.bot?.id)
  const b = bots.find((t) => t.id === id) || bots[0]
  const [, update] = useState(0)
  const engines = Object.entries(engineNames).map(([value, label]) => ({ value, label: ui(label) }))
  return (
    <>
      <h4>{ui('本机语音')}</h4>
      <div className="prefsCard">
        <Microphone />
        <Row name={ui('默认通话引擎')}>
          <Dropdown
            label={ui('默认通话引擎')}
            value={pref('engine', 'gateway')}
            items={[{ value: 'gateway', label: ui('跟随 Hermes') }, ...engines]}
            onChange={(v) => savePref('engine', v)}
          />
        </Row>
        <SelectRow
          name={ui('分轮通话断句等待')}
          initial="820"
          id="pause"
          values={{ 500: ui('0.5 秒'), 820: ui('约 0.8 秒'), 1200: ui('1.2 秒'), 1800: ui('1.8 秒') }}
        />
        <SelectRow
          name={ui('语音挂断口令')}
          initial="default"
          id="stopMode"
          values={{
            default: ui('引擎默认'),
            custom: ui('自定义'),
            disabled: locale === 'en' ? 'Off' : ui('关闭'),
          }}
        />
        {pref('stopMode') === 'custom' && (
          <Row name={ui('自定义口令')} hint={ui('多个口令用逗号分隔，留空使用默认口令')}>
            <input
              aria-label={ui('自定义口令')}
              value={pref('stopWords')}
              placeholder={ui('结束通话')}
              onChange={(e) => savePref('stopWords', e.target.value)}
            />
          </Row>
        )}
      </div>
      {b && (
        <>
          <h4>{ui('单个 Bot 的本机偏好')}</h4>
          <div className="prefsCard">
            <Row name="Bot">
              <Dropdown
                label={ui('语音偏好 Bot')}
                value={b.id}
                items={bots.map((t) => ({ value: t.id, label: t.name }))}
                onChange={pick}
              />
            </Row>
            <Row name={ui('通话引擎')}>
              <Dropdown
                label={ui('此 Bot 的通话引擎')}
                value={localStorage.getItem(engineKey(w, b)) || ''}
                items={[
                  { value: '', label: ui('跟随本机默认') },
                  { value: 'gateway', label: ui('跟随 Hermes') },
                  ...engines,
                ]}
                onChange={(v) => {
                  localStorage.setItem(engineKey(w, b), v)
                  update((n) => n + 1)
                }}
              />
            </Row>
            <SidebarVoice w={w} b={b} key={b.id} />
          </div>
        </>
      )}
      <h4>{ui('Hermes 语音配置')}</h4>
    </>
  )
}
const keys = (combo: string) =>
  combo.split('+').map((key, i) => <kbd key={i}>{key.replace('ArrowUp', '↑').replace('ArrowDown', '↓')}</kbd>)
function Shortcuts({ close }: { close: () => void }) {
  const [editing, set] = useState<Command>(),
    [error, report] = useState('')
  useEffect(() => {
    if (!editing) return
    function input(e: KeyboardEvent) {
      if (e.isComposing || !editing) return
      e.stopImmediatePropagation()
      e.preventDefault()
      if (e.key === 'Escape') {
        set(undefined)
        report('')
        return
      }
      if (['Shift', 'Alt', 'Control', 'Meta'].includes(e.key)) return
      const next = chord(e)
      if (
        (!e.ctrlKey && !e.altKey && !/^F\d+$/.test(e.key)) ||
        [
          'Ctrl+D',
          'Ctrl+F',
          'Ctrl+0',
          'Ctrl+=',
          'Ctrl+-',
          'Ctrl+C',
          'Ctrl+V',
          'Ctrl+X',
          'Ctrl+A',
          'Ctrl+Z',
          'Ctrl+Y',
          'Ctrl+Enter',
          'Ctrl+R',
          'Alt+F4',
        ].includes(next) ||
        /^Ctrl\+\d$/.test(next) ||
        Object.keys(commands).some((k) => k !== editing && shortcut(k as Command) === next)
      ) {
        report(ui('该组合键已占用或不适用，请使用其他组合键。'))
        return
      }
      savePref('shortcut.' + editing, next)
      report('')
      set(undefined)
    }
    window.addEventListener('keydown', input, true)
    return () => window.removeEventListener('keydown', input, true)
  }, [editing])
  function group(title: string, items: (Command | [string, string])[]) {
    return (
      <section>
        <h4>{title}</h4>
        {items.map((item) => {
          if (Array.isArray(item))
            return (
              <div key={item[0]}>
                {item[0]}
                <span>{keys(item[1])}</span>
              </div>
            )
          return (
            <button
              key={item}
              aria-label={ui('修改快捷键 ') + ui(commands[item][0])}
              onClick={() => {
                set(item)
                report('')
              }}
            >
              {ui(commands[item][0])}
              <span>{editing === item ? ui('请按组合键') : keys(shortcut(item))}</span>
            </button>
          )
        })}
      </section>
    )
  }
  return (
    <Modal cls="shortcutSheet" title={ui('键盘快捷键')} close={close}>
      <div className="keyGrid">
        <div>
          {group(ui('常用'), [
            'search',
            'create',
            'group',
            [ui('发送'), enabled('ctrl', false) ? 'Ctrl+Enter' : 'Enter'],
            [ui('换行'), 'Shift+Enter'],
            'sidebar',
            'settings',
            'help',
          ])}
          {group(ui('聊天'), [
            'focus',
            [ui('查找'), 'Ctrl+F'],
            'read',
            ...(enabled('holdToTalk') ? [[ui('按住听写'), 'Ctrl+D'] as [string, string]] : []),
          ])}
        </div>
        <div>
          {group(ui('导航'), ['previous', 'next', [ui('转到 Bot'), 'Ctrl+1–9']])}
          {group(ui('面板'), ['details', 'apps', 'skills'])}
          {group(ui('窗口'), [
            'fullscreen',
            [ui('放大 / 缩小'), 'Ctrl+＝ / −'],
            [ui('恢复缩放'), 'Ctrl+0'],
            [ui('关闭'), 'Esc'],
          ])}
        </div>
      </div>
      <div className="keyBottom">
        <span>{error || ui('点击快捷键即可修改，按 Esc 取消。')}</span>
        <button
          onClick={() => {
            for (const k of Object.keys(commands)) localStorage.removeItem('hermesbot.shortcut.' + k)
            window.dispatchEvent(new Event('desktop-prefs'))
            set(undefined)
            report('')
          }}
        >
          {ui('恢复默认')}
        </button>
      </div>
    </Modal>
  )
}
export default function PersonalCenter({ w, panel, show, close, exit }: Props) {
  const [page, select] = useState<Panel>(panel === 'version' ? 'about' : panel)
  const [guard, block] = useState({ dirty: false, busy: false }),
    [discard, ask] = useState<Panel>()
  const [id, pick] = useState(w.bot?.id),
    [version, set] = useState(''),
    [status, note] = useState('')
  const bots = w.bots.filter((b) => !b.members),
    bot = bots.find((b) => b.id === id) || bots[0]
  useEffect(() => {
    void window.hermes.version().then(set)
  }, [])
  const navigation = useRef<HTMLElement>(null)
  useEffect(() => {
    const nav = navigation.current
    const selected = nav?.querySelector('button.selected')
    if (!nav || !selected) return
    const observer = new ResizeObserver(() => selected.scrollIntoView({ block: 'nearest' }))
    observer.observe(nav)
    observer.observe(selected)
    return () => observer.disconnect()
  }, [page])
  const move = (next: Panel) => {
    if (!next) close()
    else {
      select(next)
      note('')
    }
  }
  const navigate = (next: Panel) => {
    if (next === page || guard.busy) return
    if (guard.dirty) {
      ask(next)
      return
    }
    move(next)
  }
  if (panel === 'help') return <Shortcuts close={close} />
  if (panel === 'signout')
    return (
      <Modal title={w.demo ? ui('退出离线预览？') : ui('退出当前账户？')} cls="confirmSettings" close={close}>
        <p>
          {w.demo
            ? ui('退出后将清空演示数据。')
            : ui('退出后将清除本机登录状态，可以重新登录其他账户或网关。')}
        </p>
        <div className="actions">
          <ModalClose>{ui('取消')}</ModalClose>
          <button className="primary" onClick={exit}>
            {ui('确认退出')}
          </button>
        </div>
      </Modal>
    )
  if (panel === 'hidden')
    return (
      <Modal cls="membersModal" title={ui('已隐藏的 Bot')} close={close}>
        <div className="results">
          {!w.roster.state.hidden.length && <p>{ui('还没有隐藏的 Bot')}</p>}
          {w.bots
            .filter((b) => w.roster.state.hidden.includes(b.id))
            .map((b) => (
              <button
                key={b.id}
                onClick={() => {
                  w.roster.flag('hidden', b.id, false)
                  w.select(b)
                  close()
                }}
              >
                <Face w={w} b={b} size={32} />
                {b.name}
                <span />
                {ui('恢复')}
              </button>
            ))}
        </div>
      </Modal>
    )
  const open = (url: string) => void window.hermes.openWeb(url).catch(w.handle)
  const heading =
    pages.find(([tab]) => tab === page)?.[1] ||
    (
      { releaseNotes: ui('更新日志'), support: ui('帮助中心'), feedback: ui('发送反馈') } as Record<
        string,
        string
      >
    )[page]
  const owner = bot && (
    <Row name={ui('智能体')}>
      <Dropdown
        label={ui('智能体')}
        value={bot.id}
        items={bots.map((t) => ({ value: t.id, label: t.name, icon: <Face w={w} b={t} size={18} /> }))}
        onChange={pick}
      />
    </Row>
  )
  return (
    <Modal
      cls="prefs centerModal"
      title={ui('设置')}
      close={close}
      requestConfirmation={guard.dirty ? () => ask('') : undefined}
      busy={guard.busy}
    >
      <div className="prefsGrid">
        <nav ref={navigation} aria-label={ui('个人中心设置')}>
          {pages.map(([tab, label, icon]) => (
            <button
              key={tab}
              className={page === tab ? 'selected' : ''}
              aria-pressed={page === tab}
              onClick={() => navigate(tab)}
            >
              {icon}
              {ui(label)}
            </button>
          ))}
        </nav>
        <div className="centerPane">
          <h3 id="prefs-heading">{ui(heading)}</h3>
          <article aria-labelledby="prefs-heading" key={page}>
            {page === 'settings' && <General w={w} bots={bots} show={show} close={close} />}
            {page === 'account' && (
              <>
                <div className="prefsCard">
                  <Row
                    name={w.demo ? ui('离线预览') : w.username}
                    hint={w.demo ? ui('演示数据仅在本次预览可见') : w.url}
                  >
                    {w.demo ? ui('本机') : ui('已登录')}
                  </Row>
                  {link(ui('用量与计划'), () => navigate('usage'))}
                  {link(ui('管理网关'), () => navigate('gateway'))}
                </div>
                <h4>{ui('登录')}</h4>
                <div className="prefsCard">
                  {link(ui('切换账户'), () => show('signout'))}
                  <button className="option danger" onClick={exit}>
                    {w.demo ? ui('退出预览，返回登录') : ui('退出登录并清除本机登录状态')}
                  </button>
                </div>
              </>
            )}
            {page === 'usage' && <Usage w={w} bots={bots} />}
            {page === 'bots' && (
              <>
                <div className="prefsCard">
                  {option(ui('新建 Bot'), <Plus />, () => show('create'))}
                  {option(ui('创建群聊'), <Users />, () => show('group'))}
                  {option(
                    ui('已隐藏的 Bot'),
                    <>
                      <small>{w.roster.state.hidden.length}</small>
                      <EyeOff />
                    </>,
                    () => show('hidden'),
                  )}
                </div>
                <h4>{ui('所有智能体')}</h4>
                <div className="prefsCard">
                  {bots.map((b) => (
                    <button key={b.id} className="option identityRow" onClick={() => show('profile', b)}>
                      <Face w={w} b={b} size={28} />
                      <span className="rowCopy">
                        <span className="rowName" data-tip={b.name}>
                          {b.name}
                        </span>
                        <small data-tip={b.about || b.id}>{b.about || b.id}</small>
                      </span>
                      {b.id === w.startupBot && <small className="startupHint">{ui('启动时打开')}</small>}
                      <ChevronRight size={15} />
                    </button>
                  ))}
                </div>
              </>
            )}
            {page === 'voice' && <VoiceDefaults w={w} bots={bots} />}
            {['models', 'permissions', 'voice', 'advanced'].includes(page) && (
              <GlobalSettings
                key={page}
                w={w}
                panel={page}
                bots={bots}
                blocked={(dirty, busy) => block({ dirty, busy })}
                close={close}
                show={show}
              />
            )}
            {page === 'notifications' && <NotificationSettings />}
            {(page === 'vault' || page === 'sessions') && (
              <>
                <div className="prefsCard">{owner}</div>
                {bot && !w.demo ? (
                  page === 'sessions' ? (
                    <Sessions key={bot.id} bot={bot} w={w} />
                  ) : (
                    <div className="agentPage accountVault">
                      <Resources
                        key={bot.id}
                        w={w}
                        b={bot}
                        tab="browser"
                        close={close}
                        refresh={() => {}}
                        apps={() => show('apps', bot)}
                      />
                    </div>
                  )
                ) : (
                  <p className="centerNote">{ui('连接 Hermes 后可查看。')}</p>
                )}
              </>
            )}
            {page === 'gateway' && <SystemInfo w={w} id={bot?.id || 'default'} show={show} />}
            {page === 'about' && (
              <div className="aboutPage">
                <div className="aboutBrand">
                  <Avatar bot={{ role: 13, color: colors[4] }} size={88} active />
                  <strong>Hermes Bot</strong>
                  <div className="aboutMeta">
                    <span>{ui('Windows 桌面客户端')}</span>
                    {version && <span className="aboutVersion">v{version}</span>}
                  </div>
                  <div className="aboutActions">
                    <button className="aboutUpdate" onClick={() => show('version')}>
                      <RefreshCw size={15} aria-hidden="true" />
                      {ui('检查更新')}
                    </button>
                    <button className="aboutRepository" data-tip={projectSlug} aria-label={ui('GitHub 仓库')}
                      onClick={() => open(projectUrl)}>
                      <Github size={16} aria-hidden="true" />
                      GitHub
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </button>
                  </div>
                </div>
                <div className="prefsCard aboutLinks">
                  {([
                    ['releaseNotes', ui('更新日志'), History],
                    ['support', ui('帮助中心'), CircleHelp],
                    ['feedback', ui('发送反馈'), Mail],
                  ] as const).map(([target, label, Icon]) => (
                    <button key={target} className="option" onClick={() => navigate(target)}>
                      <Icon size={17} aria-hidden="true" />
                      <span>{label}</span>
                      <ChevronRight size={15} aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
            )}
            {page === 'releaseNotes' && (
              <>
                <h4>Hermes Bot {version}</h4>
                <div className="prefsCard">
                  <div className="option">{ui('自动检测配套插件，确认后安装并启用。')}</div>
                  <div className="option">{ui('软件更新统一从 GitHub Releases 获取。')}</div>
                  <div className="option">{ui('长对话按需加载更早的消息，向上翻页时保持阅读位置。')}</div>
                  <div className="option">{ui('新增本机加密聊天缓存，可在通用设置中调整上限或清空。')}</div>
                  <div className="option">{ui('重新设计「关于」页，修复小窗口下的布局问题。')}</div>
                </div>
              </>
            )}
            {page === 'support' && (
              <div className="prefsCard">
                {link(ui('键盘快捷键'), () => show('help'))}
                {option(ui('Hermes 使用文档'), <ArrowUpRight />, () =>
                  open('https://hermes-agent.nousresearch.com/docs/'),
                )}
                {link(ui('网关状态'), () => navigate('gateway'))}
                {link(ui('配置智能体'), () => navigate('advanced'))}
              </div>
            )}
            {page === 'feedback' && (
              <>
                <p className="centerNote">
                  {ui(
                    '请根据问题选择对应的项目。不要提交密码、密钥或私人聊天内容。',
                  )}
                </p>
                <div className="prefsCard">
                  {link(
                    ui('复制版本信息'),
                    () =>
                      void window.hermes
                        .copyText('Hermes Bot ' + version + ' · Windows')
                        .then(() => note(ui('已复制版本信息')))
                        .catch(w.handle),
                  )}
                  {option(ui('反馈 Hermes Bot 客户端问题'), <ArrowUpRight />, () =>
                    open(projectUrl + '/issues'),
                  )}
                  {option(ui('反馈 Hermes Agent 后端问题'), <ArrowUpRight />, () =>
                    open('https://github.com/NousResearch/hermes-agent/issues'),
                  )}
                </div>
                <p role="status">{status}</p>
              </>
            )}
          </article>
        </div>
      </div>
      {discard !== undefined && (
        <Modal cls="confirmSettings" title={ui('放弃未保存的更改？')} close={() => ask(undefined)}>
          <div className="actions">
            <ModalClose>{ui('继续编辑')}</ModalClose>
            <button
              className="destructive"
              onClick={() => {
                block({ dirty: false, busy: false })
                ask(undefined)
                move(discard)
              }}
            >
              {ui('放弃更改')}
            </button>
          </div>
        </Modal>
      )}
    </Modal>
  )
}
