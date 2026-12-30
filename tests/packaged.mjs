import { _electron } from 'playwright-core'
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve, join } from 'node:path'
import assert from 'node:assert/strict'
mkdirSync('output/playwright', { recursive: true })
// Browser clicks bypass Windows non-client hit testing. Check every native drag
// region, including the one behind the detail pane, against the real caption.
async function checkCaption(p) {
  const result = await p.evaluate(() => {
    const overlay = navigator.windowControlsOverlay
    const area = overlay?.getTitlebarAreaRect()
    const end = area?.right ?? innerWidth
    const conflicts = Array.from(document.querySelectorAll('*')).filter((node) => {
      const rect = node.getBoundingClientRect()
      if (rect.top >= area?.height || rect.right <= end + 1 || rect.bottom <= 0) return false
      return getComputedStyle(node).getPropertyValue('app-region') === 'drag' || node.matches('button')
    })
    return {
      visible: overlay?.visible,
      width: innerWidth - end,
      conflicts: conflicts.map((n) => n.outerHTML.slice(0, 80)),
    }
  })
  assert.ok(result.visible && result.width > 100, JSON.stringify(result))
  assert.deepEqual(result.conflicts, [])
}
for (const [scale, width, height] of [
  [1, 1042, 762],
  [1.25, 1280, 800],
  [1.5, 1920, 1080],
]) {
  const home = mkdtempSync(join(tmpdir(), 'bot-package-'))
  const app = await _electron.launch({
    executablePath: resolve(process.argv[2] || 'output/packaging/win-unpacked/Hermes Bot.exe'),
    args: [
      '--user-data-dir=' + home,
      '--force-device-scale-factor=' + scale,
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
    ],
  })
  try {
    const p = await app.firstWindow()
    p.setDefaultTimeout(15000)
    // Verify startup before any screenshot or resize can unblock a hidden renderer.
    await p.locator('.login').waitFor()
    const visible = () =>
      app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0]
        return win.isVisible() && !win.isMinimized()
      })
    assert.equal(await visible(), true, '窗口已创建，但启动后仍然隐藏')
    await p.waitForFunction(
      () =>
        document.visibilityState === 'visible' &&
        Number(getComputedStyle(document.querySelector('.login form')).opacity) > 0.95,
    )
    if (scale === 1) {
      const licenses = join(await app.evaluate(() => process.resourcesPath), 'licenses')
      assert.deepEqual(readFileSync(join(licenses, 'GPL-3.0.txt')), readFileSync('LICENSE'))
      for (const name of ['LICENSE-Hermes.txt', 'LICENSE-Inter.txt'])
        assert.deepEqual(readFileSync(join(licenses, name)), readFileSync(name))
      const notices = readFileSync(join(licenses, 'THIRD-PARTY-NOTICES.txt'), 'utf8')
      assert.ok(notices.includes('Copyright (c) 2026 peylen') && notices.includes('GPL-3.0-only'))
      assert.ok(notices.includes('noVNC') && notices.includes('Nous Research'))
      for (const action of ['hide', 'minimize']) {
        await app.evaluate(({ BrowserWindow }, action) => BrowserWindow.getAllWindows()[0][action](), action)
        for (let i = 0; i < 40 && (await visible()); i++) await p.waitForTimeout(50)
        assert.equal(await visible(), false)
        await app.evaluate(({ app }) => {
          app.emit('second-instance', {}, [], process.cwd(), {})
        })
        for (let i = 0; i < 40 && !(await visible()); i++) await p.waitForTimeout(50)
        assert.equal(await visible(), true, '重复启动没有恢复窗口')
      }
      console.log('Native startup, hidden and minimized window recovery OK')
      // Load the tray icon from the packaged resources and exercise native window events.
      await p.evaluate(() => window.hermes.trayPreferences(true, true))
      for (const action of ['minimize', 'close']) {
        await app.evaluate(({ BrowserWindow }, action) => {
          BrowserWindow.getAllWindows()[0][action]()
        }, action)
        const hidden = () =>
          app.evaluate(({ BrowserWindow }) => {
            const windows = BrowserWindow.getAllWindows()
            return windows.length === 1 && !windows[0].isVisible()
          })
        for (let i = 0; i < 50 && !(await hidden()); i++) await p.waitForTimeout(50)
        assert.equal(await hidden(), true, 'tray did not hide on ' + action)
        await app.evaluate(({ app }) => {
          app.emit('second-instance', {}, [], process.cwd(), {})
        })
        for (let i = 0; i < 50 && !(await visible()); i++) await p.waitForTimeout(50)
        assert.equal(await visible(), true, 'tray did not recover after ' + action)
      }
      await p.evaluate(() => window.hermes.trayPreferences(false, false))
      console.log('Packaged tray icon, minimize, close and recovery OK')
    }
    await app.evaluate(
      ({ BrowserWindow }, [w, h]) => {
        const win = BrowserWindow.getAllWindows()[0]
        win.webContents.setBackgroundThrottling(false)
        win.setSize(w, h)
      },
      [width, height],
    )
    await p.locator('.login').waitFor()
    await checkCaption(p)
    assert.equal(await p.getByText('离线预览', { exact: true }).count(), 0)
    assert.equal(await p.evaluate(() => window.hermes.canPreview()), false)
    await p.getByRole('button', { name: '检查更新', exact: true }).click()
    await p.locator('.updatesPanel').waitFor()
    await p.locator('.updatesPanel .updateFooter').getByText('GitHub Releases', { exact: false }).waitFor()
    assert.equal(await p.locator('.updatesPanel').getByRole('combobox').count(), 0)
    assert.equal(await p.evaluate(async () => (await window.hermes.updates('status')).channel), 'stable')
    await p.waitForFunction(
      () => Number(getComputedStyle(document.querySelector('.updatesPanel')).opacity) > 0.96,
    )
    await p.waitForTimeout(510)
    const toggle = p.getByRole('switch', { name: '自动更新' })
    await toggle.click()
    await p.waitForFunction(async () => !(await window.hermes.updates('status')).auto)
    await toggle.click()
    await p.waitForFunction(async () => (await window.hermes.updates('status')).auto)
    const topLayer = await p.locator('.updatesPanel').evaluate((el) => {
      const rect = el.getBoundingClientRect()
      return {
        visible: el.contains(document.elementFromPoint(rect.x + 40, rect.y + 45)),
        above:
          Number(getComputedStyle(el).zIndex) >
          Number(getComputedStyle(document.querySelector('.login')).zIndex),
      }
    })
    assert.deepEqual(topLayer, { visible: true, above: true })
    await p.mouse.move(48, 90)
    await checkCaption(p)
    await p.screenshot({ path: 'output/playwright/packaged-' + scale + '.png', scale: 'css' })
    console.log('Installer payload OK', scale, width, height)
  } finally {
    await app.close()
  }
}
