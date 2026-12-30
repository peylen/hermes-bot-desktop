import { start, choose } from './helpers.mjs'
import assert from 'node:assert/strict'
const { app, page: p, shot, errors } = await start()
p.setDefaultTimeout(16000)
const resize = async (w, h) => {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [w, h],
  )
  await p.waitForTimeout(500)
}
const width = async (selector) => (await p.locator(selector).boundingBox()).width
const left = p.locator('.leftDivider'),
  right = p.locator('.rightDivider')
const waitWidth = async (selector, n) =>
  p.waitForFunction(
    ([s, n]) => Math.abs((document.querySelector(s)?.getBoundingClientRect().width ?? 0) - n) < 1.5,
    [selector, n],
  )
const drag = async (bar, dx, release = true) => {
  const rect = await bar.boundingBox()
  const x = rect.x + rect.width / 2,
    y = rect.y + rect.height * 0.38
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.mouse.move(x + dx, y + 8, { steps: 10 })
  if (release) await p.mouse.up()
}
const check = async () => {
  const m = await p.evaluate(() => {
    const bounds = (s) => document.querySelector(s)?.getBoundingClientRect()
    const center = bounds('main'),
      side = bounds('.right'),
      editor = bounds('.composeWrap'),
      nav = bounds('.left')
    return {
      nav: nav.width,
      chat: center.width,
      detail: side?.width,
      edge: Math.abs(center.left - nav.right) + Math.abs(center.right - (side?.left || innerWidth)),
      fits: editor.left >= center.left && editor.right <= center.right,
      overflow: document.body.scrollWidth - innerWidth,
    }
  })
  console.log(m)
  assert.ok(m.edge < 1.5 && m.chat >= 339 && m.fits && m.overflow < 2)
}
try {
  await resize(1360, 812)
  await p.getByText('离线预览', { exact: true }).click()
  await p.locator('.nameplate').waitFor()
  await waitWidth('.left', 282)
  await p.locator('.ProseMirror').fill('调整宽度时保留草稿')
  await p.locator('.nameplate').click()
  await waitWidth('.right', 484)
  await check()
  await drag(right, 107, false)
  await waitWidth('.right', 377)
  assert.equal(await p.locator('.shell').getAttribute('data-resizing'), 'right')
  await shot('panes-divider')
  await p.mouse.up()
  await drag(left, 69)
  await waitWidth('.left', 351)
  await check()
  await shot('panes-wide')
  await drag(right, -80, false)
  await waitWidth('.right', 457)
  await p.keyboard.press('Escape')
  await p.mouse.up()
  await waitWidth('.right', 377)
  await drag(left, -226)
  await waitWidth('.left', 84)
  await p.locator('.compactRail').waitFor()
  await check()
  await shot('panes-icons')
  await p
    .locator('.rosterRow')
    .filter({ has: p.getByText('办公助手', { exact: true }) })
    .click()
  await p.locator('.nameplate').getByText('办公助手').waitFor()
  await p.locator('.pins .rosterRow').first().click()
  assert.equal(await p.locator('.ProseMirror').textContent(), '调整宽度时保留草稿')
  await p.locator('[data-tip="展开侧栏"]').click()
  await waitWidth('.left', 351)
  await drag(right, 200)
  await p.locator('.right').waitFor({ state: 'detached' })
  await check()
  await p.locator('.nameplate').click()
  await waitWidth('.right', 377)
  await resize(766, 620)
  await waitWidth('.left', 84)
  await check()
  await shot('panes-small')
  const list = await p.locator('.roster').boundingBox()
  const tools = await p.locator('.leftTools').boundingBox()
  assert.ok(list.y + list.height <= tools.y + 1)
  await drag(left, 140)
  await p.locator('.right').waitFor({ state: 'detached' })
  await waitWidth('.left', 224)
  await resize(1360, 812)
  await drag(left, 127)
  await waitWidth('.left', 351)
  await p.locator('.nameplate').click()
  await waitWidth('.right', 377)
  await resize(766, 620)
  await waitWidth('.left', 84)
  await resize(1360, 812)
  await waitWidth('.left', 351)
  await waitWidth('.right', 377)
  await left.focus()
  await p.keyboard.press('ArrowLeft')
  await waitWidth('.left', 339)
  await p.reload()
  await p.getByText('离线预览', { exact: true }).click()
  await waitWidth('.left', 339)
  await p.locator('.nameplate').click()
  await waitWidth('.right', 377)
  await left.dblclick()
  await waitWidth('.left', 282)
  await right.dblclick()
  await waitWidth('.right', 484)
  await p.keyboard.press('Control+,')
  await choose(p, '主题', '浅色')
  await p.keyboard.press('Escape')
  await p.locator('[data-tip="收起侧栏"]').click()
  await waitWidth('.left', 84)
  await drag(left, 171, false)
  await waitWidth('.left', 255)
  await shot('panes-light')
  await p.mouse.up()
  await check()
  assert.deepEqual(errors, [])
  console.log('Both splitters, collapse, cancel, compact navigation, persistence, resizing and reset passed')
} catch (e) {
  console.error(e)
  console.log(
    await p
      .locator('.shell')
      .evaluate((el) => [
        el.dataset.resizing,
        ...['.left', '.leftDivider', 'main', '.right', '.rightDivider'].map((s) => [
          s,
          el.querySelector(s)?.getBoundingClientRect().width,
          el.querySelector(s)?.getAttribute('style'),
        ]),
      ]),
  )
  await shot('panes-failure')
  throw e
} finally {
  await app.close()
}
