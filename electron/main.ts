// Copyright (c) 2026 peylen
// SPDX-License-Identifier: GPL-3.0-only

import { ui } from '../src/i18n/index.ts'
import { activateLocale, isLocale, resolveLocale } from '../src/i18n/index'
import { HistoryCache } from './historyCache'
import { startUpdates } from './updateHost'
import { DesktopTray } from './tray'
import { WindowChats } from './windowChats'
import type { ChatRef } from '../src/types'
import { registerMcpOauthCallbackIpc } from '../../hermes-agent-main/apps/desktop/electron/mcp-oauth-callback-ipc'
import { market } from './market'
import { webUrl } from '../src/links'
import { githubCard } from './github'
import {
  app,
  shell,
  Notification,
  BrowserWindow,
  clipboard,
  nativeImage,
  ipcMain,
  safeStorage,
  session,
  dialog,
} from 'electron'
import { pathToFileURL } from 'node:url'
import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { Gateway } from './gateway'
app.setName('Hermes Bot')
const testHome = !app.isPackaged && process.env.BOT_TEST_HOME
// Windows groups taskbar entries by AppUserModelID, even across different executables.
app.setAppUserModelId(
  app.isPackaged ? 'io.hermesbot.desktop' : testHome ? 'io.hermesbot.test' : 'io.hermesbot.dev',
)
if (testHome) app.setPath('userData', testHome)
const showOnLaunch = !testHome
let win: BrowserWindow | undefined
function reveal(target: BrowserWindow) {
  if (target.isDestroyed()) return
  if (target.isMinimized()) target.restore()
  if (!target.isVisible()) target.show()
  target.focus()
  if (target.webContents.isCrashed()) target.webContents.reload()
  else target.webContents.invalidate()
}
const store = join(app.getPath('userData'), 'gateway.bin')
const chats = new WindowChats()
let loginEpoch = 0
let notice = 0
function chatWindow(chat: ChatRef) {
  const id = chats.find(chat, BrowserWindow.getFocusedWindow()?.webContents.id)
  if (id != null)
    return BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.webContents.id === id)
}
const tray = new DesktopTray(reveal)
let updates: ReturnType<typeof startUpdates> | undefined
const gateway = new Gateway(
  (data) => {
    if (data.kind === 'connection' && ['offline', 'failed'].includes(data.data.status)) {
      chats.reset()
      loginEpoch++
    }
    if (data.kind === 'settings') {
      const target =
        chatWindow(data.data) ??
        BrowserWindow.getFocusedWindow() ??
        (win && !win.isDestroyed() ? win : BrowserWindow.getAllWindows()[0])
      target?.webContents.send('push', data)
      return
    }
    // One broadcast can be received by several windows. Give even legacy
    // gateways without turn/sequence IDs a single desktop notification ID.
    if (data.kind === 'event' && ['message.complete', 'approval.request'].includes(data.data.type))
      data = { ...data, data: { ...data.data, desktopNoticeId: 'event:' + ++notice } }
    for (const target of BrowserWindow.getAllWindows()) {
      if (!target.isDestroyed()) target.webContents.send('push', data)
    }
  },
  (saved) => {
    if (!saved) {
      rmSync(store, { force: true })
      return
    }
    if (!safeStorage.isEncryptionAvailable()) throw Error(ui('无法加密'))
    writeFileSync(store, safeStorage.encryptString(JSON.stringify(saved)))
  },
  () => ({ version: app.getVersion(), updates: updates?.state.installed, ...tray.preferences }),
  async () => updates ? updates.forAgent() : {status:'unavailable'},
)
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => tray.restore(win))
  app.whenReady().then(() => {
    session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
      cb(
        !!BrowserWindow.fromWebContents(wc) &&
          (permission === 'fullscreen' ||
            (permission === 'media' &&
              'mediaTypes' in details &&
              details.mediaTypes?.length === 1 &&
              details.mediaTypes[0] === 'audio' &&
              gateway.state.status === 'online')),
      )
    })
    session.defaultSession.webRequest.onBeforeRequest({ urls: ['ws://*/*', 'wss://*/*'] }, (req, cb) => {
      const allowed = gateway.state.url.replace(/^http/, 'ws') + '/api/display/ws?'
      cb({
        cancel:
          gateway.state.status !== 'online' ||
          (!req.url.startsWith(allowed) && !gateway.live.socket(req.webContentsId, req.url)),
      })
    })
    const interfacePath = join(__dirname, '../dist/index.html')
    const interfaceUrl = pathToFileURL(interfacePath).href
    const systemLanguages = () => {
      if (testHome && process.env.BOT_TEST_LANGUAGES) return process.env.BOT_TEST_LANGUAGES.split(',')
      const preferred = app.getPreferredSystemLanguages()
      return preferred.length ? preferred : [app.getLocale(), app.getSystemLocale()]
    }
    activateLocale(resolveLocale('system', systemLanguages()))
    ipcMain.handle('system-languages', systemLanguages)
    ipcMain.on('set-language', (e, language) => {
      if (e.senderFrame !== e.sender.mainFrame || e.senderFrame?.url !== interfaceUrl || !isLocale(language))
        return
      activateLocale(language)
      tray.update()
    })
    const starts = new Map<number, { id: string; preview?: object }>()
    function createWindow(start?: { id: string; preview?: object }) {
      const win = new BrowserWindow({
        title: 'Hermes Bot',
        width: 1042,
        height: 762,
        minWidth: 760,
        minHeight: 580,
        backgroundColor: '#121212',
        ...(process.platform === 'win32'
          ? {
              titleBarStyle: 'hidden' as const,
              titleBarOverlay: { color: '#121212', symbolColor: '#f1f1f1', height: 50 },
            }
          : { frame: false }),
        // A hidden Chromium surface can wait indefinitely for its first paint on Windows.
        // Only the isolated Electron test harness starts hidden.
        show: showOnLaunch,
        icon: join(__dirname, 'icon.png'),
        webPreferences: {
          backgroundThrottling: !testHome,
          preload: join(__dirname, 'preload.cjs'),
          sandbox: true,
          nodeIntegration: false,
          contextIsolation: true,
        },
      })
      tray.attach(win)
      const key = win.webContents.id
      if (start) starts.set(key, start)
      win.once('closed', () => {
        void gateway.live.close(key)
        starts.delete(key)
        chats.select(key, null)
      })
      win.webContents.on('render-process-gone', () => {
        chats.select(key, null)
        void gateway.live.close(key)
      })
      win.removeMenu()
      win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      win.webContents.on('will-navigate', (e) => e.preventDefault())
      win.webContents.once('dom-ready', () => {
        if (!showOnLaunch || win.isDestroyed() || win.isMinimized()) return
        if (!win.isVisible()) win.show()
        win.webContents.invalidate()
      })
      function loadInterface() {
        void win.loadFile(interfacePath).catch(async () => {
          if (win.isDestroyed() || !showOnLaunch) return
          const { response } = await dialog.showMessageBox(win, {
            type: 'error',
            message: ui('无法加载 Hermes Bot 界面'),
            detail: ui('请重试。如果问题持续，请重新打开应用。'),
            buttons: [ui('重试'), ui('关闭窗口')],
            cancelId: 1,
          })
          if (win.isDestroyed()) return
          if (response === 0) loadInterface()
          else win.close()
        })
      }
      loadInterface()
      return win
    }
    registerMcpOauthCallbackIpc()
    updates=startUpdates(interfaceUrl, !!testHome)
    const history = new HistoryCache(join(app.getPath('userData'), 'history-cache.sqlite'), safeStorage)
    app.once('will-quit', () => history.close())
    ipcMain.handle('history-cache', ({ sender, senderFrame }, op, data) => {
      if (!senderFrame || senderFrame !== sender.mainFrame || senderFrame.url !== interfaceUrl) return {}
      return history.handle(gateway.state, op, data)
    })
    win = createWindow()
    // Only the local top-level UI can write. The isolated preload owns paste gestures.
    const canCopy = ({ sender, senderFrame }: Electron.IpcMainInvokeEvent) =>
      !!BrowserWindow.fromWebContents(sender) && !!senderFrame &&
      senderFrame === sender.mainFrame && senderFrame.url === interfaceUrl
    ipcMain.handle('copy-image', (event, bytes: unknown) => {
      if (!canCopy(event) || !(bytes instanceof Uint8Array) || bytes.byteLength < 33 || bytes.byteLength > 64 * 1024 * 1024)
        throw Error(ui('无效的复制请求'))
      const png = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      if (png.toString('hex', 0, 16) !== '89504e470d0a1a0a0000000d49484452')
        throw Error(ui('无效的复制请求'))
      const width = png.readUInt32BE(16), height = png.readUInt32BE(20)
      if (!width || !height || width * height > 32 * 1024 * 1024)
        throw Error(ui('图片过大，无法复制，请下载原文件'))
      const image = nativeImage.createFromBuffer(png)
      if (image.isEmpty() || image.getSize().width !== width || image.getSize().height !== height)
        throw Error(ui('无法复制这张图片'))
      try {
        clipboard.writeImage(image)
      } catch {
        throw Error(ui('无法写入剪贴板，请稍后重试'))
      }
    })
    ipcMain.handle('desktop-paste', (event) => {
      if (!canCopy(event) || !event.sender.isFocused()) return null
      const text = clipboard.readText()
      // Bound the IPC payload before crossing into the renderer.
      return text.length > 256 * 1024 ? null : text
    })
    ipcMain.handle('copy-text', (event, text: unknown) => {
      if (!canCopy(event) || typeof text !== 'string') throw Error(ui('无效的复制请求'))
      try {
        clipboard.writeText(text)
      } catch {
        throw Error(ui('无法写入剪贴板，请稍后重试'))
      }
    })
    ipcMain.on('settings-shown', ({ sender, senderFrame }, token) => {
      if (senderFrame && senderFrame === sender.mainFrame && senderFrame.url === interfaceUrl)
        gateway.settingsShown(token)
    })
    ipcMain.handle('vault-answer', ({ sender, senderFrame }, token, profile, sid, answer) => {
      if (
        !BrowserWindow.fromWebContents(sender) ||
        !senderFrame ||
        senderFrame !== sender.mainFrame ||
        senderFrame.url !== interfaceUrl
      )
        return false
      return gateway.answerVault(token, profile, sid, answer)
    })
    ipcMain.handle('open-web', async (event, input) => {
      const url = webUrl(input)
      if (!url || event.senderFrame !== event.sender.mainFrame) throw Error(ui('无法打开此链接'))
      await shell.openExternal(url.href)
    })
    ipcMain.handle('market', (e, kind, online, refresh) => {
      if (e.senderFrame !== e.sender.mainFrame) throw Error(ui('请求来源无效'))
      return market(kind, online === true, refresh === true)
    })
    ipcMain.handle('agent-action', (e, profile, action, input) => {
      if (e.senderFrame !== e.sender.mainFrame) throw Error(ui('请求来源无效'))
      return gateway.agentAction(profile, action, input)
    })
    ipcMain.handle('tray-preferences', (e, minimize, close) => {
      if (e.senderFrame !== e.sender.mainFrame || typeof minimize !== 'boolean' || typeof close !== 'boolean')
        throw Error(ui('无效的托盘设置'))
      tray.configure(minimize, close)
    })
    ipcMain.on('tray-unread', (e, count) => {
      const source = BrowserWindow.fromWebContents(e.sender)
      if (source && e.senderFrame === e.sender.mainFrame && Number.isSafeInteger(count) && count >= 0)
        tray.setUnread(source, count)
    })
    ipcMain.handle('agent-fields', async (e, profile, changes) => {
      if (e.senderFrame !== e.sender.mainFrame) throw Error(ui('无效的设置窗口'))
      const fields = await gateway.agentFields(profile, changes)
      if (changes?.some((item: { key: string }) => item.key === 'approvals.mode')) {
        const mode = fields.find((field) => field.key === 'approvals.mode')
        for (const target of BrowserWindow.getAllWindows())
          if (!target.isDestroyed()) target.webContents.send('approval-mode', profile, mode)
      }
      return fields
    })
    ipcMain.handle('routine', (e, profile, id, updates) => {
      if (e.senderFrame !== e.sender.mainFrame) throw Error(ui('请求来源无效'))
      return gateway.routine(profile, id, updates)
    })
    ipcMain.handle('github-card', (event, input) => {
      if (event.senderFrame !== event.sender.mainFrame) throw Error(ui('无法预览'))
      return githubCard(input)
    })
    ipcMain.handle('version', () => app.getVersion())
    ipcMain.handle('initial', ({ sender }) => starts.get(sender.id) ?? null)
    ipcMain.handle('open-bot', (_, id, preview) => {
      if (typeof id === 'string' && id.length <= 512) createWindow({ id, preview: testHome ? preview : undefined })
    })
    ipcMain.handle('attachment', (_, profile, session, path) => gateway.attachment(profile, session, path))
    ipcMain.handle('find-messages', (_, profile, q) => gateway.search(profile, q))
    ipcMain.handle('delete-bot', async (_, profile) => {
      await gateway.deleteBot(profile)
      for (const target of BrowserWindow.getAllWindows())
        target.webContents.send('push', { kind: 'event', data: { type: 'profiles.changed' } })
    })
    ipcMain.on('theme', ({ sender }, dark) => {
      if (process.platform === 'win32')
        BrowserWindow.fromWebContents(sender)?.setTitleBarOverlay({
          color: dark ? '#121212' : '#fcfcfc',
          symbolColor: dark ? '#f1f1f1' : '#151515',
        })
    })
    ipcMain.on('zoom', ({ sender, senderFrame }, factor) => {
      if (senderFrame === sender.mainFrame && typeof factor === 'number' && factor >= 0.8 && factor <= 1.4)
        sender.setZoomFactor(factor)
    })
    ipcMain.on('toggle-fullscreen', ({ sender, senderFrame }) => {
      const win = BrowserWindow.fromWebContents(sender)
      if (win && senderFrame === sender.mainFrame) win.setFullScreen(!win.isFullScreen())
    })
    ipcMain.on('viewing', ({ sender, senderFrame }, chat: ChatRef | null) => {
      if (senderFrame && senderFrame === sender.mainFrame && senderFrame.url === interfaceUrl)
        chats.select(sender.id, chat)
    })
    ipcMain.on('notify', ({ sender, senderFrame }, kind, silent, chat: ChatRef, eventId) => {
      const owner = BrowserWindow.fromWebContents(sender)
      if (
        !owner ||
        !senderFrame ||
        senderFrame !== sender.mainFrame ||
        senderFrame.url !== interfaceUrl ||
        !['approval', 'reply'].includes(kind) ||
        typeof chat?.profile !== 'string' ||
        typeof chat.sid !== 'string' ||
        typeof eventId !== 'string' ||
        gateway.state.status !== 'online' ||
        !chats.first(kind, chat, eventId) ||
        BrowserWindow.getFocusedWindow()
      )
        return
      const options = {
        title: 'Hermes Bot',
        silent: silent === true,
        body: kind === 'approval' ? ui('有一项操作等待确认') : ui('你的 Bot 已回复'),
      }
      // Constructing Notification on Windows may register a Start Menu shortcut,
      // even when the test replaces show(). Capture the request before construction.
      if (testHome) {
        app.emit('hermes-test-notification', options)
        return
      }
      if (!Notification.isSupported()) return
      const epoch = loginEpoch
      const n = new Notification(options)
      n.on('click', () => {
        if (loginEpoch !== epoch || gateway.state.status !== 'online') return
        const target = chatWindow(chat) ?? owner
        if (target.isDestroyed()) return
        reveal(target)
        target.webContents.send('push', { kind: 'show-chat', data: chat })
      })
      n.show()
    })
    ipcMain.handle('state', () => gateway.state)
    ipcMain.handle('connect', (_, url, username, password, remember) =>
      gateway.connect(url, username, password, remember),
    )
    ipcMain.handle('disconnect', () => gateway.disconnect())
    ipcMain.handle('voice-live', (event, route, profile, id, body) => {
      if (event.senderFrame !== event.sender.mainFrame) throw Error(ui('通话来源无效'))
      return gateway.voiceRequest(event.sender.id, route, profile, id, body)
    })
    ipcMain.handle('audio', (_, action, profile, body) => gateway.audio(action, profile, body))
    ipcMain.handle('call', (_, method, params) => gateway.call(method, params))
    ipcMain.on('window', ({ sender }, cmd) => {
      const win = BrowserWindow.fromWebContents(sender)
      if (!win) return
      if (cmd === 'minimize') win.minimize()
      if (cmd === 'maximize') win.isMaximized() ? win.unmaximize() : win.maximize()
      if (cmd === 'close') win.close()
    })
    try {
      gateway.restore(JSON.parse(safeStorage.decryptString(readFileSync(store))))
    } catch {}
  })
  app.on('window-all-closed', () => app.quit())
}
