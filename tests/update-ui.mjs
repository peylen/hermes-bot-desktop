import { start } from './helpers.mjs'
import assert from 'node:assert/strict'
const { app, page, shot } = await start()
try {
  const b = (name) => page.getByRole('button', { name, exact: true })
  await page.locator('.loginUpdates').click()
  const dlg = page.locator('.updatesPanel')
  await dlg.waitFor()
  await page.waitForTimeout(380)
  const overlay = await page.evaluate(() =>
    [...document.elementsFromPoint(innerWidth / 2, innerHeight / 2)].map((el) => el.className).slice(0, 5),
  )
  assert.ok(overlay.includes('modal updatesPanel'))
  const toggle = page.getByRole('switch', { name: '自动更新' })
  await page.waitForFunction(
    () =>
      getComputedStyle(document.querySelector('.updatesPanel .switch')).backgroundColor ===
      'rgb(23, 130, 250)',
  )
  await toggle.click()
  await page.waitForFunction(async () => !(await window.hermes.updates('status')).auto)
  assert.equal(await dlg.getByRole('combobox').count(), 0)
  assert.equal(await dlg.getByRole('textbox').count(), 0)
  assert.match(await dlg.innerText(), /GitHub Releases/)
  assert.equal(await page.evaluate(async () => (await window.hermes.updates('status')).channel), 'stable')
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    window.setContentSize(760, 580)
    window.webContents.send('update-state', {
      current: '0.17.3',
      release: { version: '0.18.0', notes: '自动检测配套插件，确认后安装并启用。\n软件更新统一从 GitHub Releases 获取。' },
      progress: 100,
      phase: 'ready',
      auto: true,
      channel: 'stable',
      skipped: {},
      installed: true,
    })
  })
  await b('立即更新并重启').waitFor()
  assert.ok(await dlg.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await shot('update-ready-test')
  await dlg.getByText('更新日志', { exact: false }).first().click()
  await page.evaluate(() => {
    localStorage.setItem('hermesbot.theme', 'light')
    window.dispatchEvent(new Event('bot-theme'))
  })
  await page.locator('html[data-theme="light"]').waitFor()
  await shot('update-ready-test-light')
  await page.keyboard.press('Escape')
  await dlg.waitFor({ state: 'hidden' })
  console.log('Login overlay, switch, GitHub stable and ready state OK')
} finally {
  await app.close()
}
