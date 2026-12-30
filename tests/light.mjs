import { start, choose } from './helpers.mjs'
import assert from 'node:assert/strict'
const { app, page: p, errors } = await start()
const look = async (n) => {
  await p.mouse.move(1110, 135)
  await p.waitForTimeout(690)
  await p.screenshot({ path: 'output/playwright/light-' + n + '.png', scale: 'device', timeout: 12000 })
}
const css = (selector, key) =>
  p
    .locator(selector)
    .first()
    .evaluate((el, key) => getComputedStyle(el)[key], key)
const key = (k) => p.keyboard.press(k)
const byName = (name) => p.getByRole('button', { name, exact: true })
p.setDefaultTimeout(12000)
try {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1184, 758))
  await byName('离线预览').click()
  await p.locator('.nameplate').waitFor()
  await key('Control+,')
  await choose(p, '主题', '浅色')
  await p.locator('html[data-theme=light]').waitFor()
  await look('settings')
  await key('Escape')
  const wing = '.pinned .r13 .body > .prop > path'
  const paths = (selector) =>
    p.locator(selector).evaluateAll((items) => items.map((el) => el.getAttribute('d')))
  const wings = await paths(wing)
  assert.ok(wings.length > 0 && wings.every(Boolean))
  assert.equal(await p.locator('.r13 circle').count(), 0)
  await look('chat')
  console.log(
    await p.evaluate(() => ({
      dpr: devicePixelRatio,
      geometry: ['.left', '.rowText span', '.nameplate', '.composeWrap', '.line.bot .bubble'].map((q) => {
        const e = document.querySelector(q),
          r = e.getBoundingClientRect()
        return [q, r.x, r.y, r.width, r.height, getComputedStyle(e).font]
      }),
    })),
  )
  assert.equal(await css('.left', 'backgroundColor'), 'rgb(245, 245, 245)')
  assert.equal(await css('main', 'backgroundColor'), 'rgb(252, 252, 252)')
  assert.equal(await css('.pinned .avatar', 'color'), 'rgb(245, 147, 18)')
  assert.equal(await css('.pinned .eyes', 'fill'), 'rgb(255, 255, 255)')
  assert.equal(await css('.bubble', 'fontSize'), '15px')
  assert.equal(await css('.rowText>span', 'fontSize'), '13px')
  await p.locator('.nameplate').click()
  await look('detail')
  await key('Control+n')
  await byName('颜色 7').click()
  await byName('综合助手').click()
  await p.locator('.big .r13 .prop path').first().waitFor()
  assert.deepEqual(await paths('.big .r13 .prop path'), wings)
  await look('create')
  assert.equal(await p.locator('.shapes .eyes').count(), 14)
  assert.equal(await css('.shapes .avatar', 'color'), 'rgb(19, 183, 162)')
  await byName('颜色 1').click()
  assert.equal(await css('.shapes .avatar', 'color'), 'rgb(0, 0, 0)')
  await key('Escape')
  await key('Control+k')
  await p.locator('.palette').waitFor()
  await look('search')
  await key('Escape')
  await p.locator('.foot .circle').click()
  await p.locator('.hubModal').waitFor()
  await look('apps')
  await key('Escape')
  await p.locator('[data-tip="收起详情"]').click()
  await p
    .locator('.rosterRow')
    .filter({ has: p.getByText('项目协作组', { exact: true }) })
    .click()
  await look('group')
  assert.equal(await p.locator('[data-tip="表情回应"]').count(), 0)
  await key('Control+,')
  await choose(p, '强调色', '蓝色')
  await p.getByText('输入时检查拼写').click()
  await p.getByText('发送消息快捷键').click()
  await choose(p, '主题', '深色')
  await key('Escape')
  assert.equal(await css('.pinned .avatar', 'color'), 'rgb(255, 164, 19)')
  assert.equal(await css('.pinned .eyes', 'fill'), 'rgb(21, 19, 25)')
  assert.deepEqual(await paths(wing), wings)
  const editor = p.locator('.ProseMirror')
  assert.equal(await editor.evaluate((el) => el.spellcheck), false)
  await editor.fill('快捷键测试')
  await key('Enter')
  assert.equal(await p.locator('.thread').getByText('快捷键测试').count(), 0)
  await key('Control+Enter')
  await p.locator('.thread').getByText('快捷键测试').waitFor()
  assert.deepEqual(errors, [])
  console.log('Light, dark and composer preferences passed')
} catch (e) {
  await look('failure')
  throw e
} finally {
  await app.close()
}
