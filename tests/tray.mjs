import assert from 'node:assert/strict'
import { start } from './helpers.mjs'
const { app, page: p, errors, shot } = await start()
const shortcut = async () => p.keyboard.press('Control+,')
const option = (title) => p.locator('.prefs .option').filter({ has: p.getByText(title, { exact: true }) })
async function check(fn, label) {
  for (let i = 0; i < 80; i++) {
    if (await app.evaluate(fn)) return
    await new Promise((resolve) => setTimeout(resolve, 60))
  }
  throw Error(label)
}
const hidden = ({ BrowserWindow }) => !BrowserWindow.getAllWindows()[0].isVisible()
const visible = ({ BrowserWindow }) => {
  const win = BrowserWindow.getAllWindows()[0]
  return win.isVisible() && !win.isMinimized()
}
let quit = false
try {
  await app.evaluate(({ Tray }) => {
    const original = Tray.prototype.setContextMenu
    Tray.prototype.setContextMenu = function (menu) {
      globalThis.testTray = this
      globalThis.trayMenu = menu
      return original.call(this, menu)
    }
  })
  await p.getByText('离线预览', { exact: true }).click()
  await p.locator('.ProseMirror').fill('最小化期间请保留草稿')
  await shortcut()
  const min = option('最小化到系统托盘'),
    close = option('关闭时保留在托盘')
  assert.equal(await min.getAttribute('aria-pressed'), 'false')
  assert.equal(await close.getAttribute('aria-pressed'), 'false')
  await min.click()
  await check(() => !!globalThis.testTray && !globalThis.testTray.isDestroyed(), 'tray not created')
  await close.click()
  await close.scrollIntoViewIfNeeded()
  await shot('tray-options')
  await p.keyboard.press('Escape')
  await p.locator('.prefs').waitFor({ state: 'detached' })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize())
  await check(hidden, 'not hidden on minimize')
  await app.evaluate(() => globalThis.testTray.emit('click'))
  await check(visible, 'tray click did not restore')
  assert.equal(await p.locator('.ProseMirror').innerText(), '最小化期间请保留草稿')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close())
  await check(hidden, 'not hidden on close')
  await app.evaluate(({ app }) => app.emit('second-instance', {}, [], process.cwd(), {}))
  await check(visible, 'second instance failed to show tray window')
  await shortcut()
  await min.click()
  await close.click()
  await check(() => globalThis.testTray.isDestroyed(), 'tray did not release')
  await p.keyboard.press('Escape')
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].minimize())
  await check(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized(), 'normal minimize broken')
  await app.evaluate(({ app }) => app.emit('second-instance', {}, [], process.cwd(), {}))
  await check(visible, 'ordinary minimize did not recover')
  await shortcut()
  await close.click()
  await check(() => !globalThis.testTray.isDestroyed(), 'second tray not created')
  await p.keyboard.press('Escape')
  const win = app.waitForEvent('window')
  await p.evaluate(() =>
    window.hermes.openWindow('0', {
      bots: [{ id: '0', name: '测试', role: 0, color: '#ff314c', section: '' }],
      chats: { 0: { sid: '0', lines: [] } },
    }),
  )
  const child = await win
  await child.locator('.shell').waitFor()
  await child.close()
  await check(
    ({ BrowserWindow }) => BrowserWindow.getAllWindows().length === 1,
    'secondary window was not closed',
  )
  assert.deepEqual(errors, [])
  const exited = app.waitForEvent('close', { timeout: 10000 })
  await app.evaluate(() => {
    const item = globalThis.trayMenu.items.find((i) => i.label === '退出 Hermes Bot')
    if (!item) throw Error('未找到退出菜单')
    setTimeout(() => item.click(), 80)
  })
  await exited
  quit = true
  console.log(
    'Native tray create, hide, click, last close, draft retention, second launch, disable, secondary window, full exit OK',
  )
} finally {
  if (!quit) await app.close().catch(() => {})
}
