import { ui } from './i18n/index.ts'
import { readUsage } from './gateway/usage'
import { Menu } from '@base-ui/react/menu'
import { useEffect, useState } from 'react'
import {
  ChevronRight,
  CircleHelp,
  Ellipsis,
  Gauge,
  Info,
  Keyboard,
  LogOut,
  Mail,
  Settings,
  UserRound,
  History,
  RefreshCw,
} from 'lucide-react'
import type { Workspace } from './gateway/model'
import type { Show } from './components'
import type { Dict } from './types'
import './accountMenu.css'

export function AccountMenu({ w, show }: { w: Workspace; show: Show }) {
  const [open, set] = useState(false),
    [usage, load] = useState<Dict>()
  const profile = w.bot?.id,
    sid = w.chat.sid
  const account = w.demo ? 'Hermes' : w.username || ui('我的账户')
  useEffect(() => {
    let current = true
    load(undefined)
    if (open && !w.demo && profile && sid && !w.bot?.members) {
      void readUsage(w.rpc, profile, sid)
        .then((r) => {
          if (current) load(r)
        })
        .catch(() => {})
    }
    return () => {
      current = false
    }
  }, [open, profile, sid, w])
  const gauge = usage?.plan_gauge
  const percent =
    typeof gauge?.used_bp === 'number' ? Math.round(gauge.used_bp / 100) : usage?.context_percent
  return (
    <Menu.Root open={open} onOpenChange={set} modal={false}>
      <Menu.Trigger className="user" openOnHover delay={90} closeDelay={180} aria-label={ui('个人中心')}>
        <span>{Array.from(account)[0]?.toUpperCase() || ui('我')}</span>
        {account}
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner
          className="personalPosition"
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={10}
        >
          <Menu.Popup className="personalMenu">
            <Menu.Item className="menuAccount" onClick={() => show('account')}>
              <UserRound />
              <span>{account}</span>
            </Menu.Item>
            <Menu.Item onClick={() => show('usage')}>
              <Gauge />
              <span>{gauge?.label || ui('用量')}</span>
              <small>
                {Number.isFinite(percent)
                  ? (gauge ? ui('已用 ') : ui('上下文 ')) + Math.round(percent) + '%'
                  : w.demo
                    ? ui('离线预览')
                    : ui('查看详情')}
              </small>
            </Menu.Item>
            <Menu.Separator />
            <Menu.Item onClick={() => show('settings')}>
              <Settings />
              {ui('设置')}
            </Menu.Item>
            <Menu.Item onClick={()=>show('version')}><RefreshCw />{ui('检查更新')}</Menu.Item>
            <Menu.SubmenuRoot>
              <Menu.SubmenuTrigger>
                <Ellipsis />
                <span>{ui('更多')}</span>
                <ChevronRight />
              </Menu.SubmenuTrigger>
              <Menu.Portal>
                <Menu.Positioner
                  className="personalPosition"
                  side="right"
                  align="start"
                  sideOffset={6}
                  collisionPadding={9}
                >
                  <Menu.Popup className="personalMenu moreMenu">
                    <Menu.Item onClick={() => show('releaseNotes')}>
                      <History />
                      {ui('更新日志')}
                    </Menu.Item>
                    <Menu.Separator />
                    <Menu.Item onClick={() => show('support')}>
                      <CircleHelp />
                      {ui('帮助中心')}
                    </Menu.Item>
                    <Menu.Item onClick={() => show('help')}>
                      <Keyboard />
                      {ui('键盘快捷键')}
                    </Menu.Item>
                    <Menu.Item onClick={() => show('feedback')}>
                      <Mail />
                      {ui('发送反馈')}
                    </Menu.Item>
                    <Menu.Item onClick={() => show('about')}>
                      <Info />
                      {ui('关于')}
                    </Menu.Item>
                  </Menu.Popup>
                </Menu.Positioner>
              </Menu.Portal>
            </Menu.SubmenuRoot>
            <Menu.Separator />
            <Menu.Item onClick={() => show('signout')}>
              <UserRound />
              {ui('切换账户')}
            </Menu.Item>
            <Menu.Item onClick={() => show('signout')}>
              <LogOut />
              {w.demo ? ui('退出预览') : ui('退出登录')}
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  )
}
