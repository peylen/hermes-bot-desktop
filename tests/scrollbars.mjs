import assert from 'node:assert/strict'
import { start } from './helpers.mjs'

export async function checkScrollbars(p, shot) {
  await p.getByRole('button', { name: '离线预览', exact: true }).click()
  await p.locator('.nameplate').click()
  await p.locator('.detailTools [data-tip="设置"]').click()
  await p.getByRole('button', { name: '高级设置' }).click()
  await p.locator('.overviewTiles').waitFor()
  const panes = p.locator('.agentSections nav, .agentSections .agentPage')
  const widths = await panes.evaluateAll((nodes) => nodes.map((n) => n.clientWidth))
  async function check(active) {
    await p.waitForTimeout(310)
    const stats = await panes.evaluateAll((nodes) =>
      nodes.map((node) => ({
        width: node.clientWidth,
        overflow: node.scrollHeight > node.clientHeight,
        color: getComputedStyle(node).scrollbarColor,
        hover: node.matches(':hover'),
      })),
    )
    assert.equal(stats.length, 2)
    for (const [i, s] of stats.entries()) {
      assert.ok(s.overflow, JSON.stringify(stats))
      assert.equal(s.hover, i === active, JSON.stringify(stats))
      assert.equal(s.color.startsWith('rgba(0, 0, 0, 0)'), i !== active, JSON.stringify(stats))
      assert.equal(s.width, widths[i])
    }
  }
  for (const theme of ['dark', 'light']) {
    await p.evaluate((t) => {
      document.documentElement.dataset.theme = t
    }, theme)
    await p.mouse.move(10, 10)
    await check(-1)
    await shot('scrollbars-' + theme + '-idle')
    for (const i of [0, 1]) {
      const box = await panes.nth(i).boundingBox()
      await p.mouse.move(box.x + box.width - 24, box.y + 55)
      await check(i)
      if (theme === 'dark') await shot('scrollbars-' + theme + '-' + i)
      await p.mouse.wheel(0, 120)
      await p.waitForFunction(
        (index) =>
          document.querySelectorAll('.agentSections nav, .agentSections .agentPage')[index].scrollTop > 0,
        i,
      )
      await panes.nth(i).evaluate((el) => (el.scrollTop = 0))
    }
    await p.mouse.move(10, 10)
    await check(-1)
  }
  console.log('两种主题下导航区和内容区的滚动条独立显隐，滚轮可用，宽度不变')
}
if (import.meta.main) {
  const { app, page, shot } = await start()
  try {
    await checkScrollbars(page, shot)
  } finally {
    await app.close()
  }
}
