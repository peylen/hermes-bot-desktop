import { ui } from './i18n/index.ts'
import { shortcut, type Command } from './desktopPrefs'
import * as stylex from '@stylexjs/stylex'
import { X, Minus, Square, Check } from 'lucide-react'
import { type ReactNode, useRef } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { Avatar, type Mood } from './characters/Avatar'
import type { Workspace } from './gateway/model'
import type { Bot } from './types'
export type Panel =
  | 'search'
  | 'create'
  | 'group'
  | 'edit'
  | 'profile'
  | 'help'
  | 'version'
  | 'hidden'
  | 'account'
  | 'usage'
  | 'bots'
  | 'permissions'
  | 'vault'
  | 'apps'
  | 'settings'
  | 'models'
  | 'voice'
  | 'notifications'
  | 'advanced'
  | 'sessions'
  | 'gateway'
  | 'about'
  | 'support'
  | 'signout'
  | 'releaseNotes'
  | 'feedback'
  | 'share'
  | 'task'
  | 'members'
  | ''
export type Show = (panel: Panel, b?: Bot) => void
const s = stylex.create({
  controls: { position: 'absolute', top: 0, right: 0, display: 'flex', zIndex: 20 },
  round: {
    width: 36,
    height: 36,
    borderRadius: '50%',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    flexShrink: 0,
  },
})
export function WindowBar() {
  if (window.hermes.nativeWindowControls) return <div className="dragzone" />
  return (
    <>
      <div className="dragzone" />
      <div className={stylex.props(s.controls).className + ' controls'}>
        {(['minimize', 'maximize', 'close'] as const).map((cmd, i) => (
          <button
            key={cmd}
            aria-label={[ui('最小化'), ui('最大化'), ui('关闭窗口')][i]}
            onClick={() => window.hermes.window(cmd)}
          >
            {[<Minus size={15} />, <Square size={12} />, <X size={16} />][i]}
          </button>
        ))}
      </div>
    </>
  )
}
export function Circle({
  title,
  command,
  children,
  onClick,
  cls = '',
}: {
  title: string
  command?: Command
  children: ReactNode
  onClick?: () => void
  cls?: string
}) {
  const keys = command ? shortcut(command).replaceAll('+', ' ') : undefined
  return (
    <button
      data-tip={title}
      data-keys={keys}
      aria-label={keys ? title + ' (' + keys + ')' : title}
      className={'circle ' + stylex.props(s.round).className + ' ' + cls}
      onClick={onClick}
    >
      {children}
    </button>
  )
}
export const ModalClose = Dialog.Close

export function Modal({
  close,
  children,
  title,
  cls = '',
  caption,
  busy = false,
  requestConfirmation,
}: {
  close: () => void
  children: ReactNode
  title: string
  cls?: string
  caption?: ReactNode
  busy?: boolean
  requestConfirmation?: () => void
}) {
  const compact = !['desktopView', 'hubModal', 'prefs', 'palette', 'create'].includes(cls.split(' ')[0])
  const panel = useRef<HTMLDivElement>(null)
  const veil = useRef<HTMLDivElement>(null)
  const exiting = useRef(false)
  const dismiss = (keyboard: boolean) => {
    const node = panel.current
    if (exiting.current || busy) return
    if (requestConfirmation) {
      requestConfirmation()
      return
    }
    const shade = veil.current
    // Escape releases focus immediately for the next keyboard command.
    if (
      keyboard ||
      !node ||
      !shade ||
      document.documentElement.dataset.motion === 'reduce' ||
      matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      close()
      return
    }
    exiting.current = true
    // Sample both entrance animations before changing focus. Keep their final
    // transparent frame until React removes the portal, even on a delayed commit.
    const { opacity, scale, translate } = getComputedStyle(node)
    const shadeOpacity = getComputedStyle(shade).opacity
    const currentScale = parseFloat(scale) || 1
    const options = { duration: 125, easing: 'ease-in', fill: 'both' } as const
    node.inert = true
    const backdrop = shade.animate([{ opacity: shadeOpacity }, { opacity: 0 }], options)
    const popup = node.animate(
      [
        { opacity, scale: currentScale, translate },
        { opacity: 0, scale: currentScale * 0.975, translate },
      ],
      options,
    )
    void Promise.allSettled([popup.finished, backdrop.finished]).then(() => {
      if (panel.current === node) close()
    })
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open, details) => {
        if (!open) dismiss(details.event instanceof KeyboardEvent)
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop forceRender ref={veil} className="veil modalShade" />
        <Dialog.Popup
          ref={panel}
          initialFocus={
            cls.includes('centerModal') || (compact && !cls.includes('membersModal')) ? panel : undefined
          }
          className={'modal ' + cls}
        >
          {compact ? (
            <div className="dialogHeading">
              <Dialog.Title>{title}</Dialog.Title>
              {caption && <div className="dialogCaption">{caption}</div>}
            </div>
          ) : (
            <Dialog.Title>{title}</Dialog.Title>
          )}
          <Dialog.Close className="dismiss" disabled={busy} aria-label={ui('关闭')}>
            <X size={17} />
          </Dialog.Close>
          {children}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function Face({ w, b, size = 40 }: { w: Workspace; b: Bot; size?: number }) {
  const c = w.chats[b.id]
  const mood: Mood = c?.prompt ? 'wait' : c?.busy ? (c.tool ? 'work' : 'think') : w.moods[b.id] || 'idle'
  if (!b.members) return <Avatar bot={b} size={size} mood={mood} />
  return (
    <span className="groupface" style={{ width: size, height: size }}>
      {b.members.length === 3 && (
        <span
          className="selfMark"
          style={{ width: size * 0.5, height: size * 0.5, fontSize: Math.max(6, size * 0.15) }}
        >
          {ui('我')}
        </span>
      )}
      {b.members.slice(0, 4).map((id, i) => (
        <Avatar key={id + i} bot={w.bots.find((bot) => bot.id === id) ?? b} size={size * 0.52} mood={mood} />
      ))}
    </span>
  )
}
export function Choice({ checked }: { checked: boolean }) {
  return <span className={'check ' + (checked ? 'yes' : '')}>{checked && <Check size={14} />}</span>
}
