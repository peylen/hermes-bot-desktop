import { start } from './helpers.mjs'
import assert from 'node:assert/strict'
const { app, page: p, errors, shot } = await start()
p.setDefaultTimeout(14000)
const resize = async (w, h) => {
  await app.evaluate(
    ({ BrowserWindow }, [w, h]) => BrowserWindow.getAllWindows()[0].setContentSize(w, h),
    [w, h],
  )
  await p.waitForTimeout(480)
}
const row = (name) => p.locator('.rosterRow').filter({ has: p.getByText(name, { exact: true }) })
const btn = (name) => p.getByRole('button', { name, exact: true })
const layout = async () => {
  const result = await p.evaluate(() => {
    const box = (s) => document.querySelector(s).getBoundingClientRect()
    const composer = box('.composeWrap'),
      line = box('.line.bot .bubble')
    return {
      window: innerWidth,
      composer: composer.width,
      left: composer.x,
      message: line.width,
      start: line.x,
      top: line.y,
      height: line.height,
      scroll: document.querySelector('.scroll').scrollWidth - document.querySelector('.scroll').clientWidth,
    }
  })
  console.log('geometry', result)
  assert.ok(Math.abs(result.composer - 768) < 2)
  assert.equal(result.scroll, 0)
  return result
}
try {
  await resize(1536, 816)
  await btn('离线预览').click()
  await row('财务分析').click()
  await p.locator('.nameplate').getByText('财务分析').waitFor()
  await shot('direct-v3')
  const single = await layout()
  assert.ok(Math.abs(single.top - 116) < 3)
  await row('项目协作组').click()
  await p.locator('.groupChat').waitFor()
  const speaker = p.locator('.speakerFace').last()
  const line = p.locator('.line.bot').last()
  await shot('team-v3')
  const wide = await layout()
  assert.ok(Math.abs(wide.message - 560) <= 2)
  await resize(1086, 754)
  await shot('team-narrow-v3')
  const narrow = await layout()
  assert.ok(Math.abs(narrow.message - wide.message) < 1)
  assert.equal(await p.locator('[data-tip="表情回应"]').count(), 0)
  await speaker.hover()
  await p.locator('.memberFloat').waitFor()
  await shot('profile-v3')
  await btn('编辑资料').click()
  await p.locator('.detail .aboutEdit').waitFor()
  await row('项目协作组').click()
  await p.locator('.fileSearch').waitFor()
  await resize(1536, 816)
  await shot('library-v3')
  await p.locator('.fileSearch input').fill('雾蓝')
  assert.equal(await p.locator('.fileGroup>div').count(), 1)
  await btn('成员').click()
  await btn('添加成员').click()
  await p.locator('.botPicker input').fill('程序')
  await shot('invite-v3')
  await p.locator('.botPicker button').first().click()
  await p.locator('.memberRow').getByText('程序开发').waitFor()
  const member = p.locator('.memberRow').filter({ hasText: '程序开发' })
  await member.hover()
  await member.locator('.removeMember').click()
  await p.locator('.destructive').click()
  await member.waitFor({ state: 'hidden' })
  await btn('收起详情').click()
  await line.locator('.bubble').click({ button: 'right' })
  await p.locator('.messageMenu').waitFor()
  assert.equal(await p.locator('.emojiBar').count(), 0)
  await shot('context-v3')
  await p.locator('.messageMenu').getByText('回复', { exact: true }).click()
  await p.locator('.replying').waitFor()
  await shot('reply-v3')
  await btn('取消回复').click()
  await p.locator('.replying').waitFor({ state: 'hidden' })
  await line.hover()
  await line.locator('[aria-label="更多消息操作"]').click()
  assert.equal(await p.locator('.emojiBar').count(), 0)
  await p.keyboard.press('Escape')
  await line.locator('.sender').click()
  await p.locator('main:not(.groupChat) .bubble').waitFor()
  await p.locator('.bubble').first().click({ button: 'right' })
  await p.locator('.messageMenu .emojiBar').waitFor()
  await shot('direct-actions-v3')
  await p.locator('[data-tip="更多表情"]').click()
  await p.locator('.emojiBar button').first().click()
  await p.locator('.reactions').waitFor()
  assert.deepEqual(errors, [])
  console.log('Chat window interaction and size checks passed')
} catch (e) {
  await shot('chat-failure')
  throw e
} finally {
  await app.close()
}
