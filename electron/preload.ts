import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge, Push } from '../src/types'
const bridge: Bridge = {
  canPreview:()=>ipcRenderer.invoke('can-preview'),
  uiReady:()=>ipcRenderer.send('ui-ready'),
  updates:(action,patch)=>ipcRenderer.invoke('update-control',action,patch),
  onUpdates:cb=>{
    const handler=(_:unknown,data:import('../src/updates').UpdateState)=>cb(data)
    ipcRenderer.on('update-state',handler)
    return ()=>{ipcRenderer.removeListener('update-state',handler)}
  },
  systemLanguages: () => ipcRenderer.invoke('system-languages'),
  setLanguage: language => ipcRenderer.send('set-language',language),
  trayPreferences: (minimize, close) => ipcRenderer.invoke('tray-preferences', minimize, close),
  trayUnread: (count) => ipcRenderer.send('tray-unread', count),
  onApprovalMode: (fn) => {
    const handler = (_: unknown, profile: string, mode?: import('../src/gateway/settings').SettingField) =>
      fn(profile, mode)
    ipcRenderer.on('approval-mode', handler)
    return () => {
      ipcRenderer.removeListener('approval-mode', handler)
    }
  },
  settingsShown: (token) => ipcRenderer.send('settings-shown', token),
  answerVault: (...args) => ipcRenderer.invoke('vault-answer', ...args),
  mcpListen: () => ipcRenderer.invoke('hermes:mcp-oauth:listen'),
  mcpWait: (id) => ipcRenderer.invoke('hermes:mcp-oauth:wait', id),
  mcpCancel: (id) => ipcRenderer.invoke('hermes:mcp-oauth:cancel', id),
  market: (...args) => ipcRenderer.invoke('market', ...args),
  // No general clipboard reader is exposed. Only a native keypress on the
  // controlled canvas or a trusted click on its paste button can initiate a read.
  onDesktopPaste: (cb) => {
    let alive = true
    let pending = false
    const paste = async (target: Element, shift: boolean) => {
      const screen = target.closest('.desktopStage')?.querySelector('.vnc[data-view-only="false"]')
      if (!alive || pending || !screen || !document.hasFocus()) return
      pending = true
      const text = await ipcRenderer.invoke('desktop-paste').catch(() => null)
      pending = false
      if (alive && screen.isConnected && screen.matches('[data-view-only="false"]') && document.hasFocus())
        cb(text, shift)
    }
    const key = (e: KeyboardEvent) => {
      if (!e.isTrusted || e.isComposing || e.altKey || e.metaKey || !e.ctrlKey ||
          e.code !== 'KeyV' || !(e.target instanceof HTMLCanvasElement) ||
          !e.target.closest('.desktopStage .vnc')) return
      // Do not let noVNC paste the *previous* remote clipboard first.
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) void paste(e.target, e.shiftKey)
    }
    const click = (e: MouseEvent) => {
      if (e.isTrusted && e.target instanceof Element && e.target.closest('.screenBar [data-desktop-paste]'))
        void paste(e.target, false)
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('click', click, true)
    return () => {
      alive = false
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('click', click, true)
    }
  },
  copyText: (text) => ipcRenderer.invoke('copy-text', text),
  copyImage: (png) => ipcRenderer.invoke('copy-image', png),
  openWeb: (url) => ipcRenderer.invoke('open-web', url),
  agentAction: (...args) => ipcRenderer.invoke('agent-action', ...args),
  agentFields: (...args) => ipcRenderer.invoke('agent-fields', ...args),
  routine: (...args) => ipcRenderer.invoke('routine', ...args),
  githubCard: (url) => ipcRenderer.invoke('github-card', url),
  attachment: (profile, session, path) => ipcRenderer.invoke('attachment', profile, session, path),
  openWindow: (id, preview) => ipcRenderer.invoke('open-bot', id, preview),
  initial: () => ipcRenderer.invoke('initial'),
  historyCache: (op, data) => ipcRenderer.invoke('history-cache', op, data),
  search: (profile, q) => ipcRenderer.invoke('find-messages', profile, q),
  deleteBot: (profile) => ipcRenderer.invoke('delete-bot', profile),
  version: () => ipcRenderer.invoke('version'),
  setTheme: (dark) => ipcRenderer.send('theme', dark),
  nativeWindowControls: process.platform === 'win32',
  live: (...args) => ipcRenderer.invoke('voice-live', ...args),
  audio: (action, profile, body) => ipcRenderer.invoke('audio', action, profile, body),
  viewing: (chat) => ipcRenderer.send('viewing', chat),
  notify: (...args) => ipcRenderer.send('notify', ...args),
  zoom: (value) => ipcRenderer.send('zoom', value),
  fullscreen: () => ipcRenderer.send('toggle-fullscreen'),
  state: () => ipcRenderer.invoke('state'),
  connect: (url, username, password, remember) =>
    ipcRenderer.invoke('connect', url, username, password, remember),
  disconnect: () => ipcRenderer.invoke('disconnect'),
  call: (method, params) => ipcRenderer.invoke('call', method, params),
  listen: (cb) => {
    const fn = (_: unknown, event: Push) => cb(event)
    ipcRenderer.on('push', fn)
    return () => {
      ipcRenderer.removeListener('push', fn)
    }
  },
  window: (cmd) => ipcRenderer.send('window', cmd),
}
contextBridge.exposeInMainWorld('hermes', bridge)
