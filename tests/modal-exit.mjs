import { start } from './helpers.mjs'
import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
export async function checkModalExit(p, app) {
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(15000)
  const reports = []
  if (app) await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1160, 790))
  await p.getByRole('button', { name: '离线预览', exact: true }).click()
  await p.locator('.nameplate').waitFor()
  const run = async (name, key, how, quick = false) => {
    await p.keyboard.press(key)
    const modal = p.locator('.modal').last()
    await modal.waitFor()
    if (!quick)
      await modal.evaluate((el) =>
        Promise.allSettled(
          el
            .getAnimations()
            .filter((a) => a instanceof CSSAnimation)
            .map((a) => a.finished),
        ),
      )
    await modal.evaluate((panel, quick) => {
      const veil = document.querySelector('.modalShade')
      const start = performance.now()
      const frames = []
      const opacity = (el) => Number(getComputedStyle(el).opacity)
      const sample = (type) => {
        if (!panel.isConnected) return
        frames.push([type, Math.round(performance.now() - start), opacity(panel), opacity(veil)])
      }
      window.exitFrames = frames
      const seen = new Set()
      const frame = () => {
        if (!panel.isConnected) return
        if (panel.inert) {
          sample('frame')
          for (const el of [panel, veil])
            for (const a of el.getAnimations()) {
              if (seen.has(a) || a instanceof CSSAnimation) continue
              seen.add(a)
              a.finished.then(
                () => sample(el === panel ? 'panel end' : 'veil end'),
                () => {},
              )
            }
        }
        requestAnimationFrame(frame)
      }
      const observe = new MutationObserver(() => {
        if (panel.inert) {
          observe.disconnect()
          frame()
        }
      })
      observe.observe(panel, { attributes: true, attributeFilter: ['inert'] })
      if (quick) {
        for (const el of [panel, veil])
          for (const a of el.getAnimations()) {
            a.pause()
            a.currentTime = 42
          }
        sample('interrupted')
        panel.querySelector('.dismiss').click()
      }
    }, quick)
    if (!quick) {
      if (how === 'escape') await p.keyboard.press('Escape')
      else if (how === 'outside') await p.mouse.click(44, 157)
      else if (how === 'cancel') await modal.getByRole('button', { name: '取消', exact: true }).click()
      else await modal.locator('.dismiss').click()
    }
    await p.locator('.modal,.modalShade').first().waitFor({ state: 'detached' })
    const frames = await p.evaluate(() => window.exitFrames)
    console.log(name, JSON.stringify(frames))
    reports.push({ name, how, frames })
  }
  await run('settings', 'Control+,', 'x')
  await run('create', 'Control+n', 'outside')
  await run('shortcut', 'Control+/', 'escape')
  await run('quick', 'Control+n', 'x', true)
  await run('cancel', 'Control+n', 'cancel')
  await p.evaluate(() => (document.documentElement.dataset.motion = 'reduce'))
  await run('reduced', 'Control+,', 'x')
  await writeFile('output/modal-exit.json', JSON.stringify(reports))
  for (const { name, frames } of reports) {
    if (name === 'reduced' || name === 'shortcut') {
      assert.equal(frames.length, 0)
      continue
    }
    assert.ok(frames.length, name + ' missing exit animation')
    if (name !== 'quick') assert.ok(frames[0][2] > 0.99 && frames[0][3] > 0.99, name + ' entrance unfinished')
    for (const i of [2, 3]) {
      for (let n = 1; n < frames.length; n++)
        assert.ok(frames[n][i] <= frames[n - 1][i] + 0.005, name + ' brightened during exit')
      assert.equal(frames.at(-1)[i], 0, name + ' must stay transparent through teardown')
    }
  }
  assert.deepEqual(errors, [])
  console.log('Modal exit, backdrop, keyboard, interrupted entrance, cancel and reduced motion passed')
}
if (import.meta.main) {
  const { app, page } = await start()
  try {
    await checkModalExit(page, app)
  } finally {
    await app.close()
  }
}
