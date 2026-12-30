import { _electron } from 'playwright-core'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
export async function start(home = mkdtempSync(join(tmpdir(), 'hermes-test-'))) {
  const app = await _electron.launch({
    args: [
      '.',
      '--no-sandbox',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-features=CalculateNativeWinOcclusion',
      '--disable-renderer-backgrounding',
    ],
    env: { ...process.env, BOT_TEST_HOME: home },
  })
  const page = await app.firstWindow()
  // A hidden BrowserWindow can freeze Chromium's stability checks before the first click.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].showInactive())
  page.setDefaultTimeout(10000)
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e)
    console.error(e.message)
  })
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text().slice(0, 280))
  })
  const out = 'output/playwright'
  mkdirSync(out, { recursive: true })
  async function shot(name) {
    await page.waitForTimeout(750)
    // CDP screenshots at fractional DPI can send lostpointercapture and
    // synthetic mouse moves. Capture the existing surface without resizing.
    const png = await app.evaluate(async ({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows().find((w) => !w.isDestroyed() && w.isVisible())
      if (!win) throw Error('No visible desktop window')
      const frame = await win.webContents.capturePage()
      if (frame.isEmpty()) throw Error('Desktop capture is empty')
      return frame.toPNG().toString('base64')
    })
    writeFileSync(out + '/' + name + '.png', Buffer.from(png, 'base64'))
  }
  return { app, page, errors, shot, home }
}

export async function choose(page, label, option, root = page) {
  await root.getByRole('combobox', { name: label, exact: true }).click()
  await page.getByRole('option', { name: option, exact: true }).click()
}
