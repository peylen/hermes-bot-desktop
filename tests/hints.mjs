import { start } from './helpers.mjs'
import assert from 'node:assert/strict'

export async function checkHints(p, shot, app) {
  const byTip = (text) => p.locator('[data-tip="' + text + '"]')
  const tip = p.locator('.appTip:popover-open')
  const moveAway = async () => {
    await p.mouse.move(330, 350)
    await tip.waitFor({ state: 'hidden' })
  }
  const showTip = async (el, text, keys) => {
    await el.hover()
    await tip.waitFor()
    assert.equal(await tip.locator('span').innerText(), text)
    if (keys) assert.equal(await tip.locator('kbd').innerText(), keys)
    assert.ok(
      await tip.evaluate((el) => {
        const rect = el.getBoundingClientRect()
        return (
          getComputedStyle(el).pointerEvents === 'none' &&
          rect.x >= 4 &&
          rect.y >= 4 &&
          rect.bottom <= innerHeight - 4 &&
          rect.right <= innerWidth - 4
        )
      }),
    )
    assert.equal(await p.locator('[title]').count(), 0)
  }
  if (app)
    await app.evaluate(({ BrowserWindow }) => {
      const win = BrowserWindow.getAllWindows()[0]
      win.setContentSize(1110, 768)
      // Keep the physical Windows cursor from displacing the CDP cursor
      // during a hover. Synthetic mouse events still use normal hit testing.
      win.setIgnoreMouseEvents(true)
      win.showInactive()
    })
  p.setDefaultTimeout(12000)
  await p.getByText('离线预览', { exact: true }).click()
  const name = p.locator('.nameplate')
  await name.waitFor()
  await moveAway()
  await p.evaluate(() => document.fonts.ready.then(() => undefined))
  await p.waitForFunction(() => {
    const arrow = document.querySelector('.nameplateArrow')
    return arrow && !arrow.getAnimations().length && getComputedStyle(arrow).opacity === '0'
  })
  const initial = await name.boundingBox()
  await name.hover()
  await p.waitForFunction(() => {
    const arrow = document.querySelector('.nameplate:hover .nameplateArrow')
    return arrow && !arrow.getAnimations().length && getComputedStyle(arrow).opacity === '1'
  })
  const end = await name.boundingBox()
  assert.ok(end.width - initial.width > 15 && end.width - initial.width < 24, JSON.stringify({ initial, end }))
  assert.ok(Math.abs(initial.x + initial.width / 2 - (end.x + end.width / 2)) < 1)
  assert.equal(await name.locator('.nameplateArrow').evaluate((el) => getComputedStyle(el).opacity), '1')
  await shot('tip-header')
  await moveAway()
  await p.waitForTimeout(260)
  assert.ok(Math.abs((await name.boundingBox()).width - initial.width) < 1)
  await showTip(byTip('搜索'), '搜索', 'Ctrl K')
  await shot('tip-dark')
  await moveAway()
  await p.locator('.line.bot').last().hover()
  await showTip(p.locator('.line.bot').last().locator('[aria-label="回复"]'), '回复')
  await moveAway()
  await showTip(p.locator('.dictate'), '语音输入', '按住 Ctrl D')
  await showTip(p.locator('.composer [aria-label="更多操作"]'), '更多操作')
  await moveAway()
  await name.click()
  await showTip(byTip('设置'), '设置')
  assert.equal(await name.locator('.nameplateArrow').count(), 0)
  await byTip('收起详情').click()
  await p.locator('.right').waitFor({ state: 'detached' })
  await p.keyboard.press('Control+,')
  await p.getByRole('combobox', { name: '主题' }).click()
  await p.getByRole('option', { name: '浅色' }).click()
  await p.locator('html[data-theme=light]').waitFor()
  const row = p.locator('button.option').filter({ hasText: '输入时检查拼写' })
  await row.hover()
  await shot('tip-setting')
  const paint = await row.evaluate((el) => [
    getComputedStyle(el).backgroundColor,
    getComputedStyle(el, '::before').borderRadius,
    getComputedStyle(el, '::before').opacity,
  ])
  assert.deepEqual(paint, ['rgba(0, 0, 0, 0)', '10px', '1'])
  await showTip(p.locator('.prefs .dismiss'), '关闭')
  await p.keyboard.press('Escape')
  await p.locator('.prefs').waitFor({ state: 'detached' })
  await byTip('收起侧栏').click()
  await p.locator('.compactRail').waitFor()
  await p.waitForTimeout(450)
  await showTip(byTip('搜索'), '搜索', 'Ctrl K')
  assert.equal(await tip.getAttribute('data-side'), 'right')
  await shot('tip-light')
  await byTip('搜索').click()
  await tip.waitFor({ state: 'hidden' })
  await p.locator('.palette').waitFor()
  await p.keyboard.press('Escape')
  await p.evaluate(() => {
    localStorage.setItem('hermesbot.shortcut.search', 'Alt+K')
    window.dispatchEvent(new Event('desktop-prefs'))
  })
  await moveAway()
  await showTip(byTip('搜索'), '搜索', 'Alt K')
  console.log('Header expansion, focus, light settings, icon hints, compact rail, modal and custom keys OK')
}
if (import.meta.main) {
  const { app, page, shot, errors } = await start()
  try {
    await checkHints(page, shot, app)
    assert.deepEqual(errors, [])
  } finally {
    await app.close()
  }
}
