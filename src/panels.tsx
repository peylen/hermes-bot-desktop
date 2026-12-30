import { ui } from './i18n/index.ts'
import { lazy, Suspense } from 'react'
import { RoutineForm, RoutineList } from './Routine'
const BotSettings = lazy(() => import('./BotSettings').then((m) => ({ default: m.BotSettings })))
import { paint } from './characters/light'
import { Library } from './Library'
import { Members, About } from './ConversationInfo'
import { SidebarVoice } from './Voice'
const Directory = lazy(() => import('./Directory'))
import { Palette, pages } from './palette'
const Preferences = lazy(() => import('./PersonalCenter'))
import { UpdatesPanel } from './UpdateCenter'
import { useEffect, useState, type FormEvent } from 'react'
import { motion, AnimatePresence } from 'motion/react'
import { Search, Copy, ChevronRight, Settings, Monitor, X, Mic, FileText, Users } from 'lucide-react'
import { Screen } from './media'
import { Avatar, roles, colors } from './characters/Avatar'
import { Modal, ModalClose, Choice, Face, Circle, type Panel, type Show } from './components'
import type { Bot } from './types'
import { clean } from './gateway/protocol'
import { Workspace } from './gateway/model'
type Props = { w: Workspace; close: () => void; show: Show; b?: Bot; panel: Panel }
export function Editor({ w, b, close, panel }: Props) {
  const [name, setName] = useState(b?.name || ''),
    [role, setRole] = useState(b?.role ?? Math.floor(Math.random() * roles.length)),
    [color, setColor] = useState(b?.color || colors[Math.floor(Math.random() * colors.length)]),
    [about, setAbout] = useState(b?.about || '')
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function save(e: FormEvent) {
    e.preventDefault()
    if (busy || !name.trim()) return
    setError('')
    setBusy(true)
    try {
      if (b) await w.edit({ ...b, name: name.trim(), color, role, about })
      else await w.create(name.trim(), role, color)
      close()
    } catch (err) {
      setError(clean(err))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title={panel === 'create' ? ui('创建新 Bot') : ui('编辑 Bot')}
      cls="create"
      busy={busy}
      close={close}
    >
      <form onSubmit={save}>
        <div className="big">
          <AnimatePresence mode="popLayout">
            <motion.div
              key={role + color}
              initial={{ opacity: 0, scale: 0.6, rotate: -10 }}
              animate={{ opacity: 1, scale: 1, rotate: 0 }}
              exit={{ opacity: 0, scale: 0.7 }}
              transition={{ type: 'spring', stiffness: 430, damping: 22 }}
            >
              <Avatar bot={{ role, color }} size={86} active />
            </motion.div>
          </AnimatePresence>
        </div>
        <label>
          {ui('名称')}
          <input
            autoFocus
            maxLength={48}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={ui('给你的 Bot 起个名字')}
          />
        </label>
        {b && (
          <label>
            {ui('关于')}
            <input
              maxLength={280}
              value={about}
              onChange={(e) => setAbout(e.target.value)}
              placeholder={ui('添加描述')}
            />
          </label>
        )}
        <label>{ui('头像')}</label>
        <div className="picker">
          <div className="shapes">
            {roles.map((title, i) => (
              <button
                type="button"
                data-tip={ui(title)}
                aria-label={ui(title)}
                aria-pressed={i === role}
                key={title}
                onClick={() => setRole(i)}
              >
                <Avatar bot={{ role: i, color }} size={39} />
              </button>
            ))}
          </div>
          <div className="colors">
            {colors.map((c, i) => (
              <button
                key={c}
                aria-label={ui('颜色 ') + (i + 1)}
                type="button"
                style={{ background: paint(c) }}
                aria-pressed={c === color}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
        </div>
        {error && <div className="error">{error}</div>}
        <div className="actions">
          <ModalClose disabled={busy}>{ui('取消')}</ModalClose>
          <button className="primary" disabled={!name.trim() || busy}>
            {busy ? ui('保存中…') : b ? ui('保存') : ui('创建')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
export function Panels(props: Props & { exit: () => void }) {
  const { panel, w, b, close, show, exit } = props
  const [q, setQ] = useState(''),
    [members, setMembers] = useState<string[]>([]),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const submit = async (fn: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try {
      await fn()
      close()
    } catch (e) {
      setError(clean(e))
    } finally {
      setBusy(false)
    }
  }
  const cancel = () => {
    if (!busy) close()
  }
  if (panel === 'profile' && b) {
    const current = w.bots.find((x) => x.id === b.id) ?? b
    return (
      <Suspense fallback={null}>
        <BotSettings
          key={current.id}
          w={w}
          b={current}
          close={close}
          overlay={(target, end) => <Panels {...props} b={current} panel={target} close={end} />}
        />
      </Suspense>
    )
  }
  if(panel==='version')return <UpdatesPanel w={w} close={close}/>
  if (panel === 'create' || panel === 'edit') return <Editor {...props} />
  if (panel === 'apps')
    return (
      <Suspense fallback={null}>
        <Directory w={w} b={b} close={close} />
      </Suspense>
    )
  if (panel === 'search') return <Palette w={w} show={show} close={close} />
  if (
    pages.some(([p]) => p === panel) ||
    ['help', 'hidden', 'support', 'feedback', 'releaseNotes', 'signout'].includes(panel)
  )
    return (
      <Suspense fallback={null}>
        <Preferences w={w} show={show} close={close} exit={exit} panel={panel} />
      </Suspense>
    )
  if (panel === 'group' || panel === 'members') {
    const group = panel === 'group',
      view = panel === 'members'
    const list = w.bots.filter((x) =>
      view
        ? b?.members?.includes(x.id)
        : !x.members &&
          (!w.capabilities.seatable_profiles || w.capabilities.seatable_profiles.includes(x.id)),
    )
    const allowed = w.demo || (w.can('groups.create') && w.capabilities.driver)
    return (
      <Modal
        busy={busy}
        cls="membersModal"
        title={group ? ui('新建群聊') : view ? ui('群聊成员') : ui('搜索')}
        close={cancel}
      >
        {!view && (
          <div className="search">
            {!group && <Search size={17} />}
            <input
              autoFocus
              placeholder={group ? ui('群聊名称') : ui('搜索 Bot、分组和已加载的消息')}
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        )}
        <div className="results">
          {list.map((x) => (
            <button
              key={x.id}
              onClick={() => {
                if (group) {
                  setMembers((m) => (m.includes(x.id) ? m.filter((i) => i !== x.id) : [...m, x.id]))
                  return
                }
                w.select(x)
                close()
              }}
            >
              <Face w={w} b={x} size={34} />
              <span>{x.name}</span>
              {group && <Choice checked={members.includes(x.id)} />}
            </button>
          ))}
          {!list.length && <p>{ui('没有匹配的结果')}</p>}
        </div>
        {group && (
          <>
            {!allowed && <p>{ui('此网关未启用持久群聊。')}</p>}
            <div className="error">{error}</div>
            <div className="actions">
              <ModalClose>{ui('取消')}</ModalClose>
              <button
                className="primary"
                disabled={!allowed || !q.trim() || members.length < 2 || busy}
                onClick={() => submit(() => w.create(q.trim(), 13, colors[4], members))}
              >
                {ui('创建群聊 ·')} {members.length}
              </button>
            </div>
          </>
        )}
      </Modal>
    )
  }
  if (!b) return null
  if (panel === 'share')
    return (
      <Modal cls="shareModal" title={ui('分享聊天')} close={close}>
        <p>{ui('将当前已加载的聊天记录复制到剪贴板。')}</p>
        <button
          className="option"
          aria-label={ui('复制为文本')}
          onClick={() =>
            window.hermes
              .copyText(
                w.chat.lines
                  .map((l) => (l.side === 'user' ? ui('我') : l.name || b.name) + '\n' + l.text)
                  .join('\n\n'),
              )
              .then(() => {
                w.notify(ui('已复制聊天记录'))
                close()
              })
              .catch(w.handle)
          }
        >
          <Face w={w} b={b} size={34} />
          <span>{b.name}</span>
          <Copy size={15} />
          {ui('复制为文本')}
        </button>
      </Modal>
    )
  if (panel === 'task')
    return (
      <Modal title={ui('新建例行任务')} cls="routineModal createRoutine" close={cancel}>
        <RoutineForm w={w} b={b} close={cancel} />
      </Modal>
    )
  return null
}
export function Detail({
  w,
  b,
  close,
  show,
  divider,
}: {
  w: Workspace
  b: Bot
  close: () => void
  show: Show
  divider: React.ReactNode
}) {
  const [mode, tab] = useState<Record<string, string>>({})
  const target = w.routineTarget
  useEffect(() => {
    if (w.libraryTarget === b.id) {
      w.libraryTarget = ''
      tab((prev) => ({ ...prev, [b.id]: '资料库' }))
      document.querySelector('.detail')?.scrollTo({ top: 0 })
      return
    }
    if (target?.profile === b.id) tab((prev) => ({ ...prev, [b.id]: '动态' }))
  }, [target, b.id, w, w.libraryTarget])
  const active = mode[b.id] ?? (b.members ? '资料库' : '动态')
  const sections = b.members ? ['详情', '资料库', '成员'] : ['动态', '资料库']
  return (
    <motion.aside
      className="right"
      initial={{ '--reveal': 0 }}
      animate={{ '--reveal': 1 }}
      exit={{ '--reveal': 0 }}
      transition={{ duration: 0.26, ease: [0.22, 0.85, 0.26, 1] }}
    >
      {divider}
      <div className="detailClip">
        <div className="detail" key={b.id}>
          <div className="detailTools">
            {!b.members && (
              <Circle title={ui('设置')} onClick={() => show('profile', b)}>
                <Settings size={17} />
              </Circle>
            )}
            <Circle title={ui('收起详情')} onClick={close}>
              <X size={18} />
            </Circle>
          </div>
          <div className="identity">
            <Face w={w} b={b} size={65} />
            <b>{b.name}</b>
          </div>
          <div className="tabs">
            {sections.map((title) => (
              <button
                key={title}
                aria-pressed={active === title}
                className={active === title ? 'sel' : ''}
                onClick={(e) => {
                  e.currentTarget.closest('.detail')?.scrollTo({ top: 0 })
                  tab((prev) => ({ ...prev, [b.id]: title }))
                }}
              >
                {active === title && (
                  <motion.i
                    layoutId={'detail-tab-' + b.id}
                    transition={{ type: 'spring', stiffness: 490, damping: 36 }}
                  />
                )}
                <span>{ui(title)}</span>
              </button>
            ))}
          </div>
          <motion.div
            className="detailBody"
            key={active}
            initial={{ opacity: 0, y: 7 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
          >
            {active === '资料库' ? (
              <Library w={w} b={b} />
            ) : active === '成员' ? (
              <Members w={w} b={b} />
            ) : b.members ? (
              <>
                <h4>{ui('群聊成员')}</h4>
                <button
                  className="option settingRow"
                  onClick={() => tab((prev) => ({ ...prev, [b.id]: '成员' }))}
                >
                  <Users size={17} />
                  <span>
                    {b.members.length} {ui('位成员')}
                  </span>
                  <ChevronRight size={15} />
                </button>
              </>
            ) : (
              <>
                <h4>{ui('关于')}</h4>
                <About w={w} b={b} />
                <RoutineList w={w} b={b} create={() => show('task', b)} />
                <h4>{ui('电脑')}</h4>
                <Screen w={w} b={b} />
                <h4>{ui('语音聊天')}</h4>
                <SidebarVoice w={w} b={b} />
              </>
            )}
          </motion.div>
        </div>
      </div>
    </motion.aside>
  )
}
