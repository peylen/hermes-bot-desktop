import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const home = mkdtempSync(join(tmpdir(), 'hermes-installed-'))
const exe = resolve(
  process.argv[2] || join(process.env.LOCALAPPDATA, 'Programs', 'hermes-bot', 'Hermes Bot.exe'),
)
const child = spawn(
  exe,
  [
    '--user-data-dir=' + home,
    '--remote-debugging-port=0',
    '--disable-background-timer-throttling',
    '--disable-backgrounding-occluded-windows',
    '--disable-features=CalculateNativeWinOcclusion',
    '--disable-renderer-backgrounding',
  ],
  { windowsHide: true, stdio: 'ignore' },
)
const exit = once(child, 'exit')
let browser, page
try {
  let port
  for (let i = 0; i < 200 && child.exitCode === null; i++) {
    try {
      port = Number(readFileSync(join(home, 'DevToolsActivePort'), 'utf8').split('\n')[0])
    } catch {}
    if (port) break
    await delay(200)
  }
  assert.ok(port, '已安装的程序未启动')
  browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, { timeout: 10000 })
  const ctx = browser.contexts()[0]
  page = ctx.pages()[0] || (await ctx.waitForEvent('page', { timeout: 10000 }))
  await page.locator('.login').waitFor({ timeout: 12000 })
  await page.waitForFunction(
    () =>
      document.visibilityState === 'visible' &&
      Number(getComputedStyle(document.querySelector('.login form')).opacity) > 0.95,
    undefined,
    { timeout: 12000, polling: 100 },
  )
  if (process.argv.length > 3) await page.setViewportSize({ width: 1160, height: 790 })
  await page.screenshot({ path: 'output/playwright/installed-login.png', scale: 'css' })
  assert.equal(await page.locator('input[autocomplete=username]').count(), 1)
  assert.equal(await page.locator('input[type=password]').count(), 1)
  assert.equal(await page.getByText('离线预览', { exact: true }).count(), 0)
  if (process.argv.includes('--login')) {
    console.log('Installed client login OK')
  } else if (process.argv.includes('--center')) {
    const { checkCenter } = await import('./center.mjs')
    await checkCenter(page, async (name) => {
      await page.waitForTimeout(420)
      await page.screenshot({ path: 'output/playwright/installed-' + name + '.png', scale: 'css' })
    })
  } else if (process.argv.includes('--hub')) {
    const { checkHub } = await import('./hub.mjs')
    await checkHub(page, async (name) => {
      await page.waitForTimeout(550)
      await page.screenshot({ path: 'output/playwright/installed-' + name + '.png', scale: 'css' })
    })
  } else if (process.argv.includes('--picker')) {
    const { checkPicker } = await import('./picker.mjs')
    await checkPicker(page, async (name) => {
      await page.waitForTimeout(450)
      await page.screenshot({ path: 'output/playwright/installed-' + name + '.png', scale: 'css' })
    })
  } else if (process.argv.includes('--detail') || process.argv.includes('--dialogs')) {
    const { checkDetails } = await import('./detail.mjs')
    await checkDetails(page, async (name) => {
      await page.waitForTimeout(500)
      await page.screenshot({ path: 'output/playwright/installed-' + name + '.png', scale: 'css' })
    })
  } else if (process.argv.includes('--live')) {
    const { checkLive } = await import('./live.mjs')
    await checkLive(page, async (name) => {
      await page.waitForTimeout(400)
      await page.screenshot({ path: 'output/playwright/installed-' + name + '.png', scale: 'css' })
    })
  } else if (process.argv.includes('--chat-settings')) {
    const { checkChatSettings } = await import('./chat-settings.mjs')
    await checkChatSettings(page, async (name) => {
      await page.waitForTimeout(400)
      await page.screenshot({ path: 'output/playwright/installed-' + name + '.png', scale: 'css' })
    })
  } else if (process.argv.includes('--vault')) {
    const { checkVault } = await import('./vault.mjs')
    await checkVault(page, async (name) => {
      await page.waitForTimeout(400)
      await page.screenshot({ path: 'output/playwright/installed-' + name + '.png', scale: 'css' })
    })
  } else if (process.argv.includes('--continuous')) {
    const { checkContinuous } = await import('./continuous.mjs')
    await checkContinuous(page, async (name) => {
      await page.waitForTimeout(400)
      await page.screenshot({ path: 'output/playwright/installed-' + name + '.png', scale: 'css' })
    })
  } else if (process.argv.includes('--composer')) {
    const { checkComposer } = await import('./composer.mjs')
    await checkComposer(page, async (name) => {
      await page.waitForTimeout(400)
      await page.screenshot({ path: 'output/playwright/installed-' + name + '.png', scale: 'css' })
    })
  } else if (process.argv.includes('--natural')) {
    const { checkNatural } = await import('./natural.mjs')
    await checkNatural(page, async (name) => {
      await page.waitForTimeout(550)
      await page.screenshot({ path: 'output/playwright/installed-' + name + '.png', scale: 'css' })
    })
    console.log('Installed chat, library and composer OK')
  } else if (process.argv.includes('--controls')) {
    const { checkControls } = await import('./controls.mjs')
    await checkControls(page)
    console.log('Installed EXE control regression OK')
  } else {
    await page.locator('.loginUpdates').click()
    await page.locator('.updatesPanel').waitFor()
    console.log('Installed update controls OK')
  }
} finally {
  if (page && !page.isClosed()) await page.close().catch(() => {})
  await browser?.close().catch(() => {})
  const closed = await Promise.race([exit, delay(12000, false, { ref: false })])
  if (closed) rmSync(home, { recursive: true, force: true, maxRetries: 4, retryDelay: 200 })
  else {
    child.unref()
    throw Error('测试程序尚未退出')
  }
}
