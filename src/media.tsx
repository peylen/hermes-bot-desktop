import { pasteDesktopText } from './desktopPaste'
import { ui } from './i18n/index.ts'
import { useEffect, useRef, useState } from 'react'
import {
  Volume2,
  Monitor,
  Eye,
  Maximize2,
  Minimize2,
  RefreshCw,
  MousePointer2,
  ClipboardPaste,
  LoaderCircle,
} from 'lucide-react'
import type { Workspace } from './gateway/model'
import type { Bot, Dict } from './types'
import { Modal, Face } from './components'
import { clean } from './gateway/protocol'

export function Screen({ w, b }: { w: Workspace; b: Bot }) {
  const [status, update] = useState<Dict>({}),
    [thumb, poster] = useState(''),
    [open, toggle] = useState(false)
  const profile = b.id
  useEffect(() => {
    if (w.demo) return
    let live = true,
      busy = false
    const poll = async () => {
      if (busy || document.hidden || open) return
      busy = true
      try {
        const r = await w.rpc('display.status', { profile })
        if (!live) return
        update(r)
        if (!r.running || r.lease?.holder === 'human') {
          poster('')
          return
        }
        const t = await w.rpc('display.thumbnail', { profile }).catch(() => ({ data_url: '' }))
        if (live) poster(/^data:image\/(?:jpeg|png|webp);base64,/.test(t.data_url) ? t.data_url : '')
      } catch {
        if (live) {
          poster('')
          update({ supported: false })
        }
      } finally {
        busy = false
      }
    }
    void poll()
    const timer = setInterval(poll, 7000)
    const off = window.hermes.listen((push) => {
      if (push.kind !== 'event' || !live) return
      const e = push.data
      if (e.type === 'display.lease' && e.payload?.lease?.holder === 'human') poster('')
      if (['display.lease', 'display.status'].includes(e.type)) void poll()
    })
    return () => {
      live = false
      clearInterval(timer)
      off()
    }
  }, [profile, w, open])
  const available = !!(status.supported && status.installed)
  return (
    <>
      <button className="option screenOption" disabled={!available} onClick={() => toggle(true)}>
        <span>
          {ui('Bot 的电脑')}
          <small>
            {w.demo
              ? ui('离线预览')
              : status.running
                ? status.lease?.holder === 'human'
                  ? ui('用户控制中')
                  : ui('运行中')
                : available
                  ? ui('休眠中')
                  : status.blocker || ui('远程桌面不可用')}
          </small>
        </span>
        <i className="screenPreview" data-active={!!status.running}>
          {thumb ? (
            <img src={thumb} alt={ui('远程桌面缩略图')} />
          ) : (
            <>
              <Face w={w} b={b} size={20} />
              {!status.running && <em>z</em>}
            </>
          )}
        </i>
      </button>
      {open && <RemoteViewer w={w} b={b} initial={status} close={() => toggle(false)} />}
    </>
  )
}
function RemoteViewer({ w, b, initial, close }: { w: Workspace; b: Bot; initial: Dict; close: () => void }) {
  const profile = b.id,
    host = useRef<HTMLDivElement>(null),
    client = useRef<import('@novnc/novnc').default | null>(null)
  const [phase, state] = useState(ui('准备连接…')),
    [error, issue] = useState(''),
    [attempt, retry] = useState(0),
    [live, connected] = useState(false),
    [control, hold] = useState(false),
    [busy, wait] = useState(false),
    [full, expand] = useState(false),
    [supported, enable] = useState(false)
  const [pasteHint, hint] = useState('')
  const action = useRef<() => void>(() => {})
  useEffect(() => {
    let alive = true,
      ws: WebSocket | undefined,
      owner = false,
      key = '',
      hash = '',
      epoch = -1,
      ready = false,
      timeout: number | undefined
    let offPaste: (() => void) | undefined
    let hintTimer: number | undefined
    const clearPaste = () => {
      offPaste?.()
      offPaste = undefined
      if (client.current) client.current._clipboardText = null
      clearTimeout(hintTimer)
      if (alive) hint('')
    }
    const bindPaste = () => {
      if (offPaste || !ready || !owner || !client.current) return
      const rfb = client.current
      const leaseEpoch = epoch
      offPaste = window.hermes.onDesktopPaste((text, shift) => {
        if (!alive || !ready || !owner || epoch !== leaseEpoch || rfb.viewOnly || client.current !== rfb) return
        const result = pasteDesktopText(rfb, text, shift)
        clearTimeout(hintTimer)
        hint(result)
        hintTimer = window.setTimeout(() => hint(''), 2700)
      })
    }
    const release = () => w.rpc('display.lease.release', { profile, viewer_id: key })
    const apply = (lease?: Dict) => {
      if (!alive || !lease || !hash || lease.epoch < epoch) return
      const nextOwner = lease.holder === 'human' && lease.viewer_hash === hash
      if (epoch !== lease.epoch || nextOwner !== owner) clearPaste()
      epoch = lease.epoch
      owner = nextOwner
      if (client.current) client.current.viewOnly = !owner
      hold(owner)
      bindPaste()
    }
    const fail = (message: string) => {
      if (!alive) return
      clearTimeout(timeout)
      ready = false
      clearPaste()
      if (client.current) client.current.viewOnly = true
      if (owner) {
        owner = false
        void release().catch(() => {})
      }
      hold(false)
      issue(message)
      connected(false)
    }
    const off = window.hermes.listen((push) => {
      if (push.kind === 'connection' && push.data.status !== 'online') {
        fail(ui('网关连接已断开'))
        ws?.close()
      }
      if (push.kind !== 'event' || !alive) return
      const { type, payload, profile: id } = push.data
      if (type !== 'display.lease') return
      if (
        (id && id === profile) ||
        payload?.profile === profile ||
        (initial.profile_key && payload?.profile_key === initial.profile_key)
      )
        apply(payload?.lease)
    })
    action.current = async () => {
      if (!ready || !key) return
      const acquiring = !owner
      wait(true)
      issue('')
      try {
        const r = acquiring
          ? await w.rpc('display.lease.acquire', { profile, viewer_id: key })
          : await release()
        if (!alive || !ready) {
          if (acquiring && r.lease?.viewer_hash === hash) void release().catch(() => {})
          return
        }
        apply(r.lease)
        if (acquiring && !owner) w.notify(ui('没有获得控制权，仍为仅观看模式'))
      } catch (e) {
        if (alive) w.handle(e)
      } finally {
        if (alive) wait(false)
      }
    }
    const run = async () => {
      connected(false)
      hold(false)
      wait(false)
      issue('')
      state(ui('正在连接电脑…'))
      const status = attempt ? await w.rpc('display.status', { profile }) : initial
      if (!alive) return
      if (!status.running) {
        state(ui('正在唤醒电脑…'))
        const r = await w.rpc('display.start', { profile })
        if (!alive) return
        if (!r.running) throw Error(r.blocker || ui('远程桌面无法启动'))
      }
      const { default: RFB } = await import('@novnc/novnc')
      if (!alive) return
      state(ui('正在获取画面…'))
      const r = await w.rpc('display.observe', { profile })
      if (!alive || !host.current) return
      if (!r.ticket) throw Error(ui('网关未返回屏幕连接凭据'))
      key = r.viewer_id || ''
      if (key && r.lease) {
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key))
        hash = Array.from(new Uint8Array(digest).slice(0, 6), (n) => n.toString(16).padStart(2, '0')).join('')
      }
      if (!alive || !host.current) return
      enable(!!hash)
      const url = new URL(w.url.replace(/^http/, 'ws') + '/api/display/ws')
      url.searchParams.set('profile', profile)
      url.searchParams.set('display_ticket', r.ticket)
      ws = new WebSocket(url)
      ws.binaryType = 'arraybuffer'
      const rfb = (client.current = new RFB(host.current, ws, { shared: true }))
      rfb.viewOnly = true
      rfb.showDotCursor = true
      rfb.scaleViewport = true
      rfb.resizeSession = false
      apply(r.lease)
      timeout = window.setTimeout(() => {
        fail(ui('连接超时'))
        ws?.close()
      }, 18000)
      rfb.addEventListener('connect', () => {
        if (alive) {
          clearTimeout(timeout)
          ready = true
          bindPaste()
          connected(true)
          state('')
        }
      })
      rfb.addEventListener('disconnect', () => fail(ui('远程屏幕连接已关闭')))
    }
    void run().catch((e) => fail(clean(e)))
    const timer = setInterval(async () => {
      if (!ready || !hash) return
      try {
        const r = await w.rpc('display.status', { profile })
        if (ready) apply(r.lease)
      } catch {
        if (alive && owner) fail(ui('无法确认控制权，请重新连接'))
      }
    }, 4000)
    return () => {
      alive = false
      ready = false
      clearPaste()
      off()
      clearTimeout(timeout)
      clearInterval(timer)
      if (owner) void release().catch(() => {})
      client.current?.disconnect()
      client.current = null
      ws?.close()
    }
  }, [profile, w, attempt])
  useEffect(() => {
    let last = 0
    const shortcut = (e: KeyboardEvent) => {
      if (e.repeat || e.isComposing) return
      const key = localStorage.getItem('hermesbot.exitRemote') || 'Alt'
      if (key === 'Escape') return
      if (e.key !== key) {
        last = 0
        return
      }
      const now = Date.now()
      if (last && now - last < 420) {
        e.preventDefault()
        e.stopPropagation()
        close()
      }
      last = now
    }
    document.addEventListener('keydown', shortcut, true)
    const on = () => expand(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', on)
    return () => {
      document.removeEventListener('keydown', shortcut, true)
      document.removeEventListener('fullscreenchange', on)
    }
  }, [])
  return (
    <Modal cls="desktopView" title={b.name + ui(' · 远程电脑')} close={close}>
      <div className="desktopStage">
        <div className="vnc" data-view-only={!control} key={attempt} ref={host} />
        {!live && (
          <div className="screenWaiting">
            <Face b={b} w={w} size={54} />
            <span>{error || phase}</span>
            {error ? (
              <button onClick={() => retry((n) => n + 1)}>
                <RefreshCw size={15} />
                {ui('重新连接')}
              </button>
            ) : (
              <LoaderCircle className="spin" size={18} />
            )}
          </div>
        )}
        {pasteHint && <div className="desktopPasteHint" role="status">{pasteHint}</div>}
        <div className="screenBar">
          {control ? <MousePointer2 size={15} /> : <Eye size={15} />}
          {control ? ui('正在控制') : ui('仅观看')}
          {live && control && (
            <button type="button" data-desktop-paste disabled={busy}
              aria-label={ui('粘贴本机文本')} data-tip={ui('粘贴本机文本') + ' · Ctrl+V'}>
              <ClipboardPaste size={15} />
            </button>
          )}
          <button onClick={close}>
            <kbd>Esc</kbd>
            {ui('退出')}
          </button>
          {supported && (
            <button className="takeDesk" disabled={!live || busy} onClick={() => action.current()}>
              {busy ? ui('切换中…') : control ? ui('交还控制权') : ui('取得控制权')}
            </button>
          )}
          <button
            data-tip={full ? ui('退出全屏') : ui('全屏')}
            aria-label={full ? ui('退出全屏') : ui('全屏')}
            onClick={(e) => {
              const node = e.currentTarget.closest('.desktopStage')!
              void (full ? document.exitFullscreen() : node.requestFullscreen()).catch(w.handle)
            }}
          >
            {full ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </div>
    </Modal>
  )
}
export function VoiceInfo() {
  return (
    <div className="option">
      <Volume2 />
      <span>
        {ui('语音对话')}
        <small>{ui('使用远程 Hermes 的转写与朗读配置')}</small>
      </span>
    </div>
  )
}
