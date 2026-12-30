// Copyright (c) 2026 peylen
// SPDX-License-Identifier: GPL-3.0-only

import { ui, locale } from './i18n/index.ts'
import { enabled, pref, savePref, updateAppearance, matchKey } from './desktopPrefs'
import { LightTheme, paint } from './characters/light'
import { createRoot } from 'react-dom/client'
import { useState, useEffect, useMemo, useSyncExternalStore, useRef } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'motion/react'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { LanguagePicker, LanguageContext, syncLanguage } from './LanguagePicker'
import { Avatar, colors } from './characters/Avatar'
import { WindowBar, type Panel, type Show } from './components'
import { Sidebar } from './Sidebar'
import { useTheme } from './palette'
import { Panels, Detail } from './panels'
import { ChatPane } from './chat'
import { Workspace } from './gateway/model'
import { clean } from './gateway/protocol'
import type { Bot, Connection } from './types'
import './styles.css'
import './polish.css'
import './conversation.css'
import './appearance.css'
import './files.css'
import './fileDesign.css'
import './dropdown.css'
import './drafts.css'
import './library.css'
import './panes.css'
import './composer.css'
import './details.css'
import './dialogs.css'
import './preferences.css'
import './visualCard.css'
import './language.css'
import { UpdatesPanel, UpdateEntry } from './UpdateCenter'
import { installTooltips } from './tooltips'
import { usePanes } from './usePanes'
const bridge = window.hermes
function Login({ state, demo }: { state: Connection; demo?: () => void }) {
  const [showUpdates, setShowUpdates] = useState(false)
  const [url, setUrl] = useState(state.url),
    [username, setUsername] = useState(state.username || ''),
    [password, setPassword] = useState(''),
    [remember, setRemember] = useState(true),
    [visible, setVisible] = useState(false),
    [error, setError] = useState('')
  const busy = ['connecting', 'reconnecting'].includes(state.status)
  useEffect(() => {
    if (state.url) setUrl(state.url)
  }, [state.url])
  useEffect(() => {
    if (state.username) setUsername(state.username)
  }, [state.username])
  useEffect(() => {
    if (state.status === 'failed') setPassword('')
  }, [state.status])
  return (
    <div className="login">
      <motion.form
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        onSubmit={async (e) => {
          e.preventDefault()
          setError('')
          try {
            await bridge.connect(url, username, password, remember)
            setPassword('')
            setVisible(false)
          } catch (err) {
            setError(clean(err))
          }
        }}
      >
        <div className="welcome">
          <Avatar bot={{ role: 13, color: colors[4] }} size={85} active mood={busy ? 'work' : 'idle'} />
          <h1>Hermes Bot</h1>
          <p>{ui('使用 Hermes 网关账号登录')}</p>
        </div>
        <label>
          {ui('网关地址')}
          <input
            autoFocus
            value={url}
            placeholder="https://hermes.example.com"
            onChange={(e) => setUrl(e.target.value)}
            disabled={busy}
          />
        </label>
        <label>
          {ui('账号')}
          <input
            autoComplete="username"
            value={username}
            placeholder={ui('输入账号')}
            disabled={busy}
            onChange={(e) => setUsername(e.target.value)}
          />
        </label>
        <label>
          {ui('密码')}
          <div className="secret">
            <input
              type={visible ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              placeholder={ui('输入密码')}
              onChange={(e) => setPassword(e.target.value)}
              disabled={busy}
            />
            <button type="button" aria-label={ui('切换密码可见性')} onClick={() => setVisible(!visible)}>
              {visible ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </label>
        <label className="remember">
          <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          {ui('在这台电脑上保持登录')}
        </label>
        {(state.error || error) && <p className="error">{error || state.error}</p>}
        <button className="primary wide" disabled={!url.trim() || !username.trim() || !password || busy}>
          {busy ? (state.status === 'reconnecting' ? ui('正在重新连接…') : ui('正在登录…')) : ui('登录')}
          <ArrowRight size={16} />
        </button>
        {busy ? (
          <button className="subtle" type="button" onClick={() => bridge.disconnect()}>
            {ui('取消连接')}
          </button>
        ) : demo ? (
          <button className="subtle" type="button" onClick={demo}>
            {ui('离线预览')}
          </button>
        ) : null}
      </motion.form>
      <UpdateEntry open={()=>setShowUpdates(true)} login expanded={showUpdates}/>
      {showUpdates&&<UpdatesPanel close={()=>setShowUpdates(false)}/>}
      <LanguagePicker login />
    </div>
  )
}
function Shell({ w, exit }: { w: Workspace; exit: () => void }) {
  useSyncExternalStore(w.subscribe, w.snapshot)
  const [detail, setDetail] = useState(() => enabled('openDetails', false)),
    [modal, open] = useState<{ panel: Panel; b?: Bot }>({ panel: '' })
  const show: Show = (panel, b) => open({ panel, b })
  useEffect(()=>{w.openUpdates=()=>show('version');return ()=>{w.openUpdates=undefined}},[w])
  const b = w.bot
  const profile = !w.demo && !b?.members ? b?.id : undefined
  const sid = w.chat.sid
  const companion = w.companion
  useEffect(() => {
    if (!companion) return
    let live = true
    const refresh = async () => {
      const settings = await bridge.updates('status').catch(() => undefined)
      if (live) void companion.detect(settings?.auto ? 'auto' : 'list')
    }
    void refresh()
    const timer = window.setInterval(refresh, 86400000)
    return () => {
      live = false
      clearInterval(timer)
      companion.cancelReview()
    }
  }, [companion])
  const unread = w.demo ? 0 : w.bots.filter((bot) => w.roster.isUnread(bot)).length
  useEffect(() => {
    bridge.trayUnread(unread)
  }, [unread])
  useEffect(() => () => bridge.trayUnread(0), [])
  useEffect(() => {
    bridge.viewing(profile && sid ? { profile, sid } : null)
    return () => bridge.viewing(null)
  }, [profile, sid, w])
  const panes = usePanes(detail && !!b, () => setDetail(false))
  w.showRoutine = (job) => {
    if (!b || b.members) return
    w.routineTarget = { profile: b.id, job }
    setDetail(true)
    w.emit()
  }
  w.inspect = (member, details) => {
    if (w.roster.state.hidden.includes(member.id)) w.roster.flag('hidden', member.id, false)
    w.select(member)
    setDetail(details)
  }
  useEffect(() => {
    w.start()
    return () => w.close()
  }, [w])
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (
        e.ctrlKey &&
        !e.shiftKey &&
        !e.altKey &&
        ['=', '-', '0'].includes(e.key) &&
        !document.querySelector('.desktopView')
      ) {
        e.preventDefault()
        const value =
          e.key === '0'
            ? 100
            : Math.max(80, Math.min(140, Number(pref('zoom', '100')) + (e.key === '-' ? -10 : 10)))
        savePref('zoom', String(value))
        return
      }
      if (
        e.defaultPrevented ||
        modal.panel ||
        e.isComposing ||
        document.querySelector(
          // Closed Base UI menus stay mounted briefly for their exit transition.
          '.personalMenu[data-open],.rosterMenu,.libraryMenu[data-open],.inlineName,.dropPopup[data-open],.movieVolume:popover-open,[role="dialog"]',
        )
      )
        return
      const cmd = matchKey(e)
      const bots = w.roster.visible
      if (e.ctrlKey && !e.shiftKey && !e.altKey && /^[1-9]$/.test(e.key)) {
        const target = bots[Number(e.key) - 1]
        if (target) {
          e.preventDefault()
          w.select(target)
        }
        return
      }
      if (cmd || (e.ctrlKey && e.key.toLowerCase() === 'f')) {
        e.preventDefault()
        switch (cmd) {
          case 'read':
            if (w.bot) w.roster.flag('unread', w.bot.id, !w.roster.isUnread(w.bot))
            break
          case 'details':
            if (w.bot) setDetail((x) => !x)
            break
          case 'sidebar':
            panes.toggleLeft()
            break
          case 'focus':
            document.querySelector<HTMLElement>('.ProseMirror')?.focus()
            break
          case 'skills':
          case 'apps':
            w.appArea = cmd === 'skills' ? 'skills' : 'apps'
            w.appFilter = ''
            show('apps', w.bot)
            break
          case 'previous':
          case 'next': {
            const i = bots.findIndex((x) => x.id === w.selected)
            if (bots.length) w.select(bots[(i + (cmd === 'next' ? 1 : -1) + bots.length) % bots.length])
            break
          }
          case 'fullscreen':
            bridge.fullscreen()
            break
          default:
            show(cmd || 'search')
        }
        return
      }
      if (e.key === 'Escape') setDetail(false)
    }
    window.addEventListener('keydown', keys)
    return () => window.removeEventListener('keydown', keys)
  }, [modal.panel, w, panes])
  return (
    <div
      ref={panes.shell}
      className={'shell ' + (detail && b ? 'split' : '')}
      style={
        {
          ...(!localStorage.getItem('hermesbot.accent') &&
          ['#fafafa', '#ffffff', '#000000'].includes(b?.color?.toLowerCase() || '')
            ? { '--tint': 'light-dark(#222,#3c3c3c)' }
            : {}),
          '--accent': paint(
            localStorage.getItem('hermesbot.accent') ||
              (b?.color === '#fafafa' ? 'light-dark(#000000,#ffa413)' : b?.color || colors[4]),
          ),
        } as React.CSSProperties
      }
    >
      <Sidebar w={w} show={show} compact={panes.compact} toggle={panes.toggleLeft} />
      {panes.divider('left')}
      {b ? (
        <ChatPane w={w} b={b} key={b.id} detail={detail} toggle={() => setDetail(!detail)} show={show} />
      ) : (
        <main className="empty">
          <Avatar bot={{ role: 13, color: colors[4] }} size={86} />
          <h2>{w.pending ? ui('正在读取 Bot…') : 'Hermes Bot'}</h2>
          {!w.pending && (
            <button className="pill" onClick={() => show('create')}>
              {ui('创建新 Bot')}
            </button>
          )}
        </main>
      )}
      <AnimatePresence>
        {detail && b && (
          <Detail divider={panes.divider('right')} w={w} b={b} close={() => setDetail(false)} show={show} />
        )}
      </AnimatePresence>
      {modal.panel && (
        <Panels
          key={modal.panel}
          w={w}
          panel={modal.panel}
          close={() => show('')}
          show={show}
          b={modal.b}
          exit={exit}
        />
      )}
      {(w.toast || w.error) && (
        <div className="toast">
          {w.toast || w.error}
          {w.error && <button onClick={() => w.refresh(true)}>{ui('重试')}</button>}
        </div>
      )}
    </div>
  )
}
async function boot() {
  const [initial, preferred, canPreview] = await Promise.all([bridge.initial(), bridge.systemLanguages(),bridge.canPreview()])
  syncLanguage(preferred)
  function App() {
    const theme = useTheme()
    useEffect(installTooltips, [])
    useEffect(()=>{requestAnimationFrame(()=>requestAnimationFrame(()=>{if(document.querySelector('.login form,.shell')) bridge.uiReady()}))},[])
    const [, redraw] = useState(0)
    const [state, setState] = useState<Connection>({ url: '', status: 'offline' }),
      [demo, setDemo] = useState(canPreview&&!!initial?.preview)
    const [address, setAddress] = useState('')
    const account = demo ? '' : state.username || ''
    const w = useMemo(() => new Workspace(address, demo, initial, account), [address, demo, account])
    const minimizeToTray = enabled('minimizeToTray', false)
    const closeToTray = enabled('closeToTray', false)
    useEffect(() => {
      let live = true
      bridge.trayPreferences(minimizeToTray, closeToTray).catch(() => {
        if (!live) return
        if (minimizeToTray) savePref('minimizeToTray', 'off')
        if (closeToTray) savePref('closeToTray', 'off')
        current.current.notify(ui('无法启用系统托盘，已恢复普通窗口模式'))
      })
      return () => {
        live = false
      }
    }, [minimizeToTray, closeToTray])
    const current = useRef(w)
    current.current = w
    useEffect(() => {
      const sync = () => {
        syncLanguage()
        updateAppearance()
        redraw((v) => v + 1)
        w.emit()
      }
      const changed = (e: StorageEvent) => {
        if (e.key === null || e.key.startsWith('hermesbot.')) sync()
      }
      updateAppearance()
      let listening = true
      const systemChanged = () => {
        if (pref('language', 'system') !== 'system') return
        void bridge.systemLanguages().then((languages) => {
          if (!listening) return
          const before = locale
          syncLanguage(languages)
          if (before !== locale) sync()
        })
      }
      window.addEventListener('focus', systemChanged)
      window.addEventListener('languagechange', systemChanged)
      window.addEventListener('desktop-prefs', sync)
      window.addEventListener('storage', changed)
      return () => {
        listening = false
        window.removeEventListener('focus', systemChanged)
        window.removeEventListener('languagechange', systemChanged)
        window.removeEventListener('desktop-prefs', sync)
        window.removeEventListener('storage', changed)
      }
    }, [w])
    useEffect(() => {
      const change = (s: Connection) => {
        setState(s)
        if (s.status === 'online') {
          if (current.current.url === s.url) void current.current.refresh(true)
          else setAddress(s.url)
        }
        if (s.status === 'offline' || s.status === 'failed') setAddress('')
        if (s.status === 'online' && s.error) current.current.notify(s.error)
      }
      const off = bridge.listen((p) => {
        if (p.kind === 'connection') {
          if (p.data.status !== 'online') current.current.setVault([])
          change(p.data)
        } else if (p.kind === 'vault') current.current.setVault(p.data)
        else if (p.kind === 'show-chat') {
          const w = current.current
          const { profile, sid } = p.data
          const bot = w.bots.find((item) => item.id === profile)
          if (bot && !w.demo && w.selected !== profile && w.chats[profile]?.sid === sid)
            w.inspect?.(bot, false)
        } else if (p.kind === 'settings') {
          const { profile, sid, token, intent } = p.data
          if (current.current.settings.offer(profile, sid, intent)) bridge.settingsShown(token)
        } else if (!current.current.demo) current.current.event(p.data)
      })
      void bridge.state().then(change)
      document.onvisibilitychange = () => document.body.classList.toggle('sleep', document.hidden)
      return off
    }, [])
    const exit = () => {
      setDemo(false)
      void bridge.disconnect()
    }
    return (
      <LanguageContext.Provider value={locale}>
        <MotionConfig reducedMotion={pref('motion') === 'reduce' ? 'always' : 'user'}>
          <LightTheme.Provider value={theme === 'light'}>
            <WindowBar />
            {(demo || address) && <Shell key={JSON.stringify([address, account, demo])} w={w} exit={exit} />}
            {!demo && state.status !== 'online' && (
              <Login
                state={state}
                demo={canPreview ? () => {
                  void bridge.disconnect()
                  setDemo(true)
                } : undefined}
              />
            )}
          </LightTheme.Provider>
        </MotionConfig>
      </LanguageContext.Provider>
    )
  }
  createRoot(document.getElementById('root')!).render(<App />)
}
void boot()
