import { start, choose } from './helpers.mjs'
import assert from 'node:assert/strict'

const { app, page: p, errors, shot } = await start()
p.setDefaultTimeout(12000)
const list = p.locator('.roster')
const row = (id) => list.locator('[data-bot-id="' + id + '"]')
const ghost = p.locator('.ghost')
const order = (name) =>
  list
    .locator('[data-folder="' + name + '"] .rowWrap')
    .evaluateAll((nodes) => nodes.map((n) => n.dataset.botId))
async function point(el, fraction = 0.5) {
  const r = await el.boundingBox()
  return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height * fraction)]
}
async function grab(id) {
  const start = await point(row(id))
  await p.mouse.move(...start)
  await p.mouse.down()
  return start
}
async function release() {
  await p.mouse.up()
  await ghost.waitFor({ state: 'detached' })
  assert.equal(await list.locator('.lifting, .target, [data-insert]').count(), 0)
}
async function atCursor(x, y) {
  await p.waitForFunction(
    ([x, y]) => {
      const rect = document.querySelector('.ghost')?.getBoundingClientRect()
      return rect && Math.abs(rect.x + rect.width / 2 - x) < 1 && Math.abs(rect.y + rect.height / 2 - y) < 1
    },
    [x, y],
  )
}
try {
  await app.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]
    win.setContentSize(1160, 785)
    win.showInactive()
  })
  await p.getByText('离线预览', { exact: true }).click()
  await row(1).waitFor()
  if (process.argv.includes('--light')) {
    await p.keyboard.press('Control+,')
    await choose(p, '主题', '浅色')
    await p.locator('html[data-theme=light]').waitFor()
    await p.keyboard.press('Escape')
    await p.locator('.prefs').waitFor({ state: 'detached' })
  }
  await p.waitForTimeout(450)
  const [x, y] = await grab(1)
  await p.mouse.move(x + 2, y)
  assert.equal(await ghost.count(), 0)
  // First motion past the threshold must already use the current coordinate.
  await p.mouse.move(x + 76, y + 15)
  await atCursor(x + 76, y + 15)
  await p.evaluate(() => {
    const samples = (window.dragErrors = [])
    const controller = new AbortController()
    let frame = 0
    window.addEventListener(
      'pointermove',
      (e) => {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => {
          const rect = document.querySelector('.ghost')?.getBoundingClientRect()
          if (rect)
            samples.push(
              Math.hypot(rect.x + rect.width / 2 - e.clientX, rect.y + rect.height / 2 - e.clientY),
            )
        })
      },
      { signal: controller.signal },
    )
    window.addEventListener('pointerup', () => controller.abort(), { once: true })
  })
  for (const [dx, dy] of [
    [-62, 138],
    [30, 315],
    [-35, 36],
    [80, 100],
    [0, 115],
  ]) {
    await p.mouse.move(x + dx, y + dy, { steps: 16 })
    await atCursor(x + dx, y + dy)
  }
  const errorsPx = await p.evaluate(() => window.dragErrors)
  assert.ok(errorsPx.length > 0 && Math.max(...errorsPx) < 1, JSON.stringify(errorsPx))
  console.log('Drag samples:', errorsPx.length, 'max cursor offset:', Math.max(...errorsPx), 'CSS px')
  await p.keyboard.press('Escape')
  await release()
  assert.deepEqual(await order('日常工作'), ['1', '2', '3', '4'])
  await grab(1)
  const below = await point(row(3), 0.8)
  await p.mouse.move(...below)
  await atCursor(...below)
  await row(3).locator('..').locator('[data-insert=after]').waitFor()
  await shot(process.argv.includes('--light') ? 'roster-insert-light' : 'roster-insert')
  await release()
  assert.deepEqual(await order('日常工作'), ['2', '3', '1', '4'])
  await p.waitForTimeout(430)
  await grab(1)
  const above = await point(row(5), 0.2)
  await p.mouse.move(...above, { steps: 8 })
  await atCursor(...above)
  await release()
  assert.deepEqual(await order('技术团队'), ['1', '5', '6', '7'])
  assert.equal(await list.locator('.chosen').count(), 1)
  assert.ok(await row(0).locator('.chosen').count())
  await p.waitForTimeout(430)
  await grab(1)
  const dest = await point(row(2), 0.15)
  await p.mouse.move(...dest)
  await release()
  assert.deepEqual(await order('日常工作'), ['1', '2', '3', '4'])
  await p.waitForTimeout(430)
  await grab(2)
  await p.mouse.move(517, 305)
  await release()
  assert.deepEqual(await order('日常工作'), ['1', '2', '3', '4'])
  await grab(2)
  const box = await list.boundingBox()
  await p.mouse.move(110, Math.floor(box.y + box.height - 8))
  await p.waitForFunction(() => document.querySelector('.roster').scrollTop > 40)
  await p.keyboard.press('Escape')
  await release()
  await list.evaluate((el) => (el.scrollTop = 0))
  const folder = list.locator('[data-folder="技术团队"] .foldTitle')
  await folder.click()
  await row(5).waitFor({ state: 'hidden' })
  await grab(2)
  await p.mouse.move(...(await point(folder)))
  await row(5).waitFor()
  await release()
  await list.locator('[data-folder="技术团队"] [data-bot-id="2"]').waitFor()
  await list.evaluate((el) => (el.scrollTop = 0))
  await p.locator('.toggleRail').click()
  await p.locator('.compactRail').waitFor()
  await p.waitForTimeout(420)
  await grab(1)
  await p.mouse.move(...(await point(row(4), 0.85)), { steps: 9 })
  await p.locator('.compactRail [data-bot-id="4"][data-insert="after"]').waitFor()
  await release()
  assert.deepEqual(await order('日常工作'), ['3', '4', '1'])
  await p.waitForTimeout(430)
  await grab(3)
  await p.mouse.move(...(await point(row(4))), { steps: 3 })
  await ghost.waitFor()
  await p.evaluate(() => window.dispatchEvent(new Event('blur')))
  await release()
  assert.deepEqual(await order('日常工作'), ['3', '4', '1'])
  await row(3).locator('.rosterRow').click()
  await row(3).locator('.chosen').waitFor()
  assert.deepEqual(errors, [])
  console.log('Roster drag tracking, cancellation, order, reverse, scrolling and folded groups passed')
} catch (e) {
  await shot('roster-drag-failure')
  throw e
} finally {
  await app.close()
}
