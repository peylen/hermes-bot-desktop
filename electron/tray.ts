import { ui } from '../src/i18n/index.ts'
import { app, BrowserWindow, Menu, nativeImage, Tray } from 'electron'
import { join } from 'node:path'

export class DesktopTray {
  private tray?: Tray
  private minimize = false
  private close = false
  private quitting = false
  private hidden = new Set<BrowserWindow>()
  private unread = new Map<BrowserWindow, number>()
  constructor(private reveal: (window: BrowserWindow) => void) {
    app.on('before-quit', () => {
      this.quitting = true
    })
    app.on('will-quit', () => this.dispose())
  }
  get preferences() {
    return { minimize: this.minimize, close: this.close }
  }
  private windows() {
    return BrowserWindow.getAllWindows().filter((w) => !w.isDestroyed())
  }
  private showAll() {
    const list = this.windows()
    const last = Array.from(this.hidden).at(-1) ?? list[0]
    for (const w of list) if (w !== last && !w.isVisible()) this.reveal(w)
    if (last) this.reveal(last)
  }
  update() {
    const tray = this.tray
    if (!tray) return
    const unread = Math.max(0, ...this.unread.values())
    const count = unread === 1 ? ui('1 个未读会话') : unread + ui(' 个未读会话')
    const title = unread ? 'Hermes Bot · ' + count : 'Hermes Bot'
    tray.setToolTip(title)
    const windows = this.windows()
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: ui('显示 Hermes Bot'), click: () => this.restore() },
        ...(windows.length > 1 ? [{ label: ui('显示全部窗口'), click: () => this.showAll() }] : []),
        ...(unread ? [{ label: count, enabled: false }] : []),
        { type: 'separator' },
        { label: ui('退出 Hermes Bot'), click: () => app.quit() },
      ]),
    )
  }
  private dispose() {
    this.tray?.destroy()
    this.tray = undefined
  }
  restore(preferred?: BrowserWindow) {
    const last = Array.from(this.hidden).at(-1)
    const target = last ?? (preferred && !preferred.isDestroyed() ? preferred : this.windows()[0])
    if (target) this.reveal(target)
  }
  configure(minimize: boolean, close: boolean) {
    if (!this.tray && (minimize || close)) {
      const image = nativeImage.createFromPath(join(__dirname, 'icon.png'))
      if (image.isEmpty()) throw Error(ui('无法读取托盘图标'))
      try {
        this.tray = new Tray(image.resize({ width: 32, height: 32, quality: 'best' }))
        this.tray.on('click', () => this.restore())
        this.update()
      } catch (e) {
        this.dispose()
        throw e
      }
    }
    this.minimize = minimize
    this.close = close
    if (!minimize && !close && this.tray) {
      for (const win of [...this.hidden]) this.reveal(win)
      this.dispose()
    }
  }
  setUnread(win: BrowserWindow, count: number) {
    if (this.unread.get(win) === count) return
    this.unread.set(win, count)
    this.update()
  }
  attach(win: BrowserWindow) {
    const hide = () => {
      if (this.quitting || !this.tray || this.tray.isDestroyed() || win.isDestroyed()) return false
      this.hidden.delete(win)
      this.hidden.add(win)
      win.hide()
      return true
    }
    win.on('minimize', () => {
      if (this.minimize) hide()
    })
    win.on('close', (e) => {
      if (this.close && this.windows().length === 1 && !win.webContents.isCrashed() && hide())
        e.preventDefault()
    })
    win.on('query-session-end', () => {
      this.quitting = true
    })
    const shown = () => {
      this.hidden.delete(win)
    }
    win.on('show', shown)
    win.on('restore', shown)
    win.once('closed', () => {
      this.hidden.delete(win)
      this.unread.delete(win)
      if (!this.quitting) this.update()
    })
    this.update()
  }
}
