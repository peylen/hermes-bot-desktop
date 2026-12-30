import { ui } from './i18n/index.ts'
import { visualText } from './gateway/visual'
import { mailBot, mailCaption } from './gateway/agentMail'
import { workingText } from './gateway/activity'
import { shortcut } from './desktopPrefs'
import { UpdateEntry } from './UpdateCenter'
import { AccountMenu } from './AccountMenu'
import { referencePreview } from './gateway/references'
import { paint } from './characters/light'
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { AnimatePresence, motion } from 'motion/react'
import { useRosterDrag } from './useRosterDrag'
import {
  ArrowDown,
  ArrowUp,
  BellDot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Ellipsis,
  EyeOff,
  Folder,
  FolderPlus,
  LayoutGrid,
  PanelsTopLeft,
  PanelLeft,
  PenLine,
  Pin,
  Plus,
  Search,
  Star,
  Trash2,
  Users,
} from 'lucide-react'
import { Face, Circle, Modal, ModalClose, type Show } from './components'
import type { Bot } from './types'
import type { Workspace } from './gateway/model'
import { clean } from './gateway/protocol'

type Menu = { x: number; y: number; bot?: Bot; section?: string }
type Open = (e: MouseEvent, bot?: Bot, section?: string) => void
type Props = { w: Workspace; show: Show }
const spring = { type: 'spring', stiffness: 510, damping: 38 } as const
function Row({
  w,
  b,
  open,
  quiet,
  lifting,
  landing,
}: {
  w: Workspace
  b: Bot
  open: Open
  quiet: boolean
  lifting: boolean
  landing: boolean
}) {
  const [tip, setTip] = useState<DOMRect>()
  const timer = useRef<number>(0)
  const hide = () => {
    clearTimeout(timer.current)
    setTip(undefined)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  useEffect(() => {
    if (quiet) hide()
  }, [quiet])
  const c = w.chats[b.id],
    active = w.selected === b.id
  const latest = c?.lines.at(-1)
  const mail = latest?.mail
  const vault = w.vaultFor(b.id)
  const text = vault
    ? vault.method === 'vault.code'
      ? ui('等待输入验证码')
      : vault.method === 'vault.save_login'
        ? ui('等待填写登录信息')
        : ui('等待解锁密码管理器')
    : c?.busy || c?.prompt
      ? workingText(c, w.smartActivity)
      : mail
        ? ui(mailCaption(mail)) + ' ' + (mailBot(w.bots, mail)?.name || mail.label || mail.peer)
        : referencePreview(
            latest?.side === 'user' ? latest.text : visualText(latest?.text || b.preview || ui('开始聊天')),
          )
            .replace(/\*\*|\x60/g, '')
            .replace(/\s+/g, ' ')
  return (
    <motion.div
      layout="position"
      transition={landing ? { duration: 0 } : spring}
      className={'rowWrap ' + (b.pinned ? 'pinned' : '') + (lifting ? ' lifting' : '')}
      data-bot-id={b.id}
      data-section={b.section}
      data-landing={landing ? '' : undefined}
      onPointerEnter={(e) => {
        const el = e.currentTarget
        if (quiet || (!b.pinned && !el.closest('.compactRail'))) return
        timer.current = window.setTimeout(() => setTip(el.getBoundingClientRect()), 345)
      }}
      onPointerLeave={hide}
      onPointerDown={hide}
      onContextMenu={(e) => open(e, b)}
    >
      <button
        aria-current={active ? 'true' : undefined}
        className={'rosterRow ' + (active ? 'chosen' : '')}
        onClick={() => {
          hide()
          w.select(b)
        }}
      >
        {active && <motion.span className="highlight" layoutId="row" transition={spring} />}
        <span className="iconbox">
          <Face w={w} b={b} size={b.pinned ? 60 : 39} />
          {b.pinned && (
            <i style={{ background: paint(b.color) }}>
              <Star fill="#fff" stroke="#fff" size={11} />
            </i>
          )}
        </span>
        <span className="rowText">
          <strong>{b.name}</strong>
          {!b.pinned && <span>{text}</span>}
        </span>
        {w.roster.isUnread(b) && <i className="unread" aria-label={ui('未读')} />}
      </button>
      <button
        className="more"
        onPointerEnter={hide}
        aria-label={b.name + ui('菜单')}
        onClick={(e) => open(e, b)}
      >
        <Ellipsis size={16} />
      </button>
      {createPortal(
        <AnimatePresence>
          {tip && !quiet && (
            <motion.div
              role="tooltip"
              className="pinTip"
              style={{
                left: Math.max(8, Math.min(tip.right + 8, innerWidth - 268)),
                top: Math.max(8, Math.min(tip.top + 6, innerHeight - 110)),
              }}
              initial={{ x: -5, opacity: 0, scale: 0.97 }}
              animate={{ x: 0, opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
            >
              <strong>
                <Face b={b} w={w} size={17} />
                {b.name}
              </strong>
              <span>{text}</span>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </motion.div>
  )
}
function FolderRows({
  w,
  name,
  open,
  children,
  over,
  empty,
}: {
  w: Workspace
  name: string
  open: Open
  children: ReactNode
  over: boolean
  empty: boolean
}) {
  const folded = w.roster.state.folded.includes(name) && !w.movingInto(name),
    editing = name !== '' && name === w.sectionEdit
  const input = useRef<HTMLInputElement>(null),
    saving = useRef(false)
  useEffect(() => {
    if (editing) {
      input.current?.focus()
      input.current?.select()
      input.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [editing])
  const finish = async (save: boolean) => {
    if (saving.current || !editing) return
    const val = input.current?.value.trim()
    saving.current = true
    try {
      if (save && val && val !== name) await w.roster.changeGroup(name, val)
      w.sectionEdit = ''
    } catch (e) {
      w.handle(e)
      input.current?.focus()
      input.current?.select()
    } finally {
      saving.current = false
      w.emit()
    }
  }
  return (
    <motion.section
      data-folder={name}
      layout="position"
      transition={spring}
      className={'folder ' + (over ? 'target' : '')}
      onContextMenu={(e) => open(e, undefined, name)}
    >
      {editing ? (
        <input
          ref={input}
          className="inlineName"
          defaultValue={name}
          maxLength={40}
          onBlur={() => void finish(true)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter' || e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              void finish(e.key === 'Enter')
            }
          }}
        />
      ) : (
        <button
          className={'foldTitle ' + (folded ? 'collapsed' : '')}
          data-tip={name || ui('未分组')}
          aria-expanded={!folded}
          onClick={() => w.roster.flag('folded', name, !folded)}
        >
          <span>{name || ui('未分组')}</span>
          <ChevronDown size={13} />
        </button>
      )}
      <AnimatePresence initial={false}>
        {(!folded || over) && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.19, ease: [0.23, 0.8, 0.25, 1] }}
            className="folderRows"
          >
            {empty ? <div className="dropHere">{ui('将 Bot 拖到这里')}</div> : children}
          </motion.div>
        )}
      </AnimatePresence>
    </motion.section>
  )
}
function RosterMenu({
  w,
  show,
  menu,
  close,
  remove,
}: { menu: Menu; close: () => void; remove: (b: Bot | string) => void } & Props) {
  const [sub, setSub] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const b = menu.bot,
    n = menu.section,
    r = w.roster,
    names = r.state.names
  useEffect(() => {
    const outside = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        sub ? setSub(false) : close()
      }
    }
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('keydown', key)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', close)
    }
  }, [sub, close])
  const item = (label: string, icon: ReactNode, fn: () => unknown, disabled = false, danger = false) => (
    <button
      role="menuitem"
      key={label}
      disabled={disabled}
      className={danger ? 'danger' : ''}
      onPointerEnter={() => setSub(false)}
      onClick={() => {
        close()
        Promise.resolve().then(fn).catch(w.handle)
      }}
    >
      {icon}
      {label}
    </button>
  )
  const create = async () => {
    const name = r.createName()
    try {
      if (b) await r.place(b, name)
      w.sectionEdit = name
      w.emit()
    } catch (e) {
      r.state.names = r.state.names.filter((n) => n !== name)
      r.save()
      throw e
    }
  }
  const at = n ? names.indexOf(n) : -1
  const top = Math.min(menu.y, innerHeight - (b ? 284 : n ? 216 : 100))
  const left = Math.min(menu.x, innerWidth - 214)
  const unread = b && r.isUnread(b)
  return (
    <motion.div
      ref={ref}
      role="menu"
      className="context rosterMenu"
      style={{ top: Math.max(8, top), left }}
      initial={{ opacity: 0, scale: 0.94, y: -3 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      transition={{ duration: 0.13 }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {b ? (
        <>
          {item(b.pinned ? ui('取消置顶') : ui('置顶'), <Pin />, () => r.place(b, b.section, !b.pinned))}
          <div className="sendTo" onPointerEnter={() => setSub(true)} onPointerLeave={() => setSub(false)}>
            <button
              role="menuitem"
              aria-expanded={sub}
              onFocus={() => setSub(true)}
              onClick={() => setSub(true)}
            >
              {' '}
              <Folder />
              {ui('移至')}
              <ChevronRight />
            </button>
            {sub && (
              <motion.div
                className="context flyout"
                style={{
                  left: left + 402 < innerWidth ? 'calc(100% + 9px)' : 'auto',
                  right: left + 402 < innerWidth ? 'auto' : '100%',
                  top: Math.min(0, innerHeight - top - 100 - Math.min(names.length + 1, 8) * 35),
                }}
                initial={{ opacity: 0, x: -3 }}
                animate={{ opacity: 1, x: 0 }}
              >
                {[...names, ''].map((name) => (
                  <button
                    key={name}
                    role="menuitem"
                    onClick={() => {
                      close()
                      void r.place(b, name).catch(w.handle)
                    }}
                  >
                    {name === b.section ? <Check /> : <Folder />}
                    {name || ui('未分组')}
                  </button>
                ))}
                <hr />
                <button
                  role="menuitem"
                  onClick={() => {
                    close()
                    void create().catch(w.handle)
                  }}
                >
                  <FolderPlus />
                  {ui('创建分组')}
                </button>
              </motion.div>
            )}
          </div>
          {item(unread ? ui('标为已读') : ui('标为未读'), <BellDot />, () => r.flag('unread', b.id, !unread))}
          {item(ui('新窗口'), <PanelsTopLeft />, () => r.open(b))}
          <hr />
          {item(ui('复制对话 ID'), <Copy />, () => r.copyId(b))}
          <hr />
          {item(ui('从侧边栏隐藏'), <EyeOff />, () => r.flag('hidden', b.id, true))}
          {!b.members &&
            item(ui('删除'), <Trash2 />, () => remove(b), !!b.defaultProfile || !!w.chats[b.id]?.busy, true)}
        </>
      ) : (
        <>
          {n && (
            <>
              {item(ui('重命名'), <PenLine />, () => {
                w.sectionEdit = n
                w.emit()
              })}
              {item(ui('上移'), <ArrowUp />, () => r.shift(n, -1), at <= 0)}
              {item(ui('下移'), <ArrowDown />, () => r.shift(n, 1), at < 0 || at >= names.length - 1)}
              <hr />
              {item(ui('删除'), <Trash2 />, () => remove(n), false, true)}
              <hr />
            </>
          )}
          {item(ui('创建分组'), <FolderPlus />, create)}
          {!n && item(ui('创建群聊'), <Users />, () => show('group'))}
        </>
      )}
    </motion.div>
  )
}
export function Sidebar({ w, show, compact, toggle }: Props & { compact: boolean; toggle: () => void }) {
  const [menu, setMenu] = useState<Menu>(),
    [remove, setRemove] = useState<string | Bot>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const { drag, target, landing, ghost, events } = useRosterDrag(w)
  const open: Open = (e, bot, section) => {
    e.stopPropagation()
    e.preventDefault()
    const box = e.currentTarget.getBoundingClientRect()
    setMenu({ x: e.clientX || box.right, y: e.clientY || box.top, bot, section })
  }
  const r = w.roster,
    visible = w.sidebarBots,
    pins = visible.filter((b) => b.pinned),
    rest = visible.filter((b) => !b.pinned)
  const row = (b: Bot) => (
    <Row
      key={b.id}
      b={b}
      w={w}
      open={open}
      quiet={!!menu || !!drag}
      lifting={drag?.id === b.id}
      landing={landing === b.id}
    />
  )
  const close = () => {
    if (!busy) {
      setRemove(undefined)
      setError('')
    }
  }
  const confirm = async () => {
    if (busy || !remove) return
    setBusy(true)
    try {
      if (typeof remove === 'string') await r.changeGroup(remove, '')
      else await r.remove(remove)
      setRemove(undefined)
      setError('')
    } catch (e) {
      setError(clean(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <aside className={compact ? 'left compactRail' : 'left'}>
      <div className="leftTools">
        {w.demo && <small>{ui('离线预览')}</small>}
        <button
          className="toggleRail"
          data-keys={shortcut('sidebar').replaceAll('+', ' ')}
          data-tip={compact ? ui('展开侧栏') : ui('收起侧栏')}
          aria-label={compact ? ui('展开侧栏') : ui('收起侧栏')}
          aria-expanded={!compact}
          onClick={toggle}
        >
          <PanelLeft size={16} />
        </button>
        <Circle title={ui('搜索')} command="search" onClick={() => show('search')}>
          <Search size={16} />
        </Circle>
        <Circle title={ui('新建 Bot')} command="create" onClick={() => show('create')}>
          <Plus size={21} />
        </Circle>
      </div>
      <div
        className="roster"
        data-dragging={drag ? '' : undefined}
        {...events}
        onContextMenu={(e) => open(e)}
      >
        {!!pins.length && <div className="pins">{pins.map(row)}</div>}
        {[...r.state.names, ''].map((name) => {
          const list = rest.filter((b) => b.section === name)
          return name || list.length || drag ? (
            <FolderRows key={name} w={w} name={name} open={open} over={target === name} empty={!list.length}>
              {list.map(row)}
            </FolderRows>
          ) : null
        })}
        {drag &&
          createPortal(
            <div className="ghost" aria-hidden inert ref={ghost}>
              <Face w={w} b={drag} size={62} />
              <strong>{drag.name}</strong>
            </div>,
            document.body,
          )}
        {r.state.hidden.length > 0 && (
          <button
            className="hiddenList"
            data-tip={ui('已隐藏的 Bot')}
            aria-label={ui('已隐藏的 Bot')}
            onClick={() => show('hidden')}
          >
            <EyeOff size={15} />
            {ui('已隐藏的 Bot')} <span>{r.state.hidden.length}</span>
          </button>
        )}
        {!visible.length && !w.pending && (
          <button className="emptyLink" onClick={() => show('create')}>
            {ui('＋ 创建新 Bot')}
          </button>
        )}
      </div>
      <div className="foot">
        <AccountMenu w={w} show={show} />
        {!compact && <UpdateEntry open={()=>show('version')} pluginUpdate={w.companion?.available} />}
        <Circle
          title={ui('连接应用')}
          command="apps"
          onClick={() => {
            w.appArea = 'apps'
            w.appFilter = ''
            show('apps', w.bot)
          }}
        >
          <LayoutGrid size={17} />
        </Circle>
      </div>
      {menu &&
        createPortal(
          <RosterMenu menu={menu} w={w} show={show} remove={setRemove} close={() => setMenu(undefined)} />,
          document.body,
        )}
      {remove && (
        <Modal
          busy={busy}
          cls="confirmRemove"
          title={ui('删除“') + (typeof remove === 'string' ? remove : remove.name) + '”'}
          close={close}
        >
          <p>
            {typeof remove === 'string'
              ? ui('其中的 Bot 会移至未分组，不会删除任何 Bot。')
              : w.demo
                ? ui('这会从当前预览中移除该 Bot。')
                : ui('这会永久删除远程 Profile「') +
                  remove.id +
                  ui('」及其数据。只想整理列表时，可改用从侧边栏隐藏。')}
          </p>
          <div className="error">{error}</div>
          <div className="actions">
            <ModalClose disabled={busy}>{ui('取消')}</ModalClose>
            <button disabled={busy} className="destructive" onClick={confirm}>
              {busy ? ui('删除中…') : ui('删除')}
            </button>
          </div>
        </Modal>
      )}
    </aside>
  )
}
