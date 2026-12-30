import { start } from './helpers.mjs'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { once } from 'node:events'
import { setTimeout as delay } from 'node:timers/promises'
const http = createServer((req, res) => {
  res.setHeader('content-type', 'application/json')
  if (req.url === '/api/auth/providers')
    return res.end(JSON.stringify({ providers: [{ name: 'basic', supports_password: true }] }))
  if (req.url === '/auth/password-login') {
    res.setHeader('set-cookie', 'hermes_session_at=demo; Path=/; HttpOnly')
    return res.end('{"ok":true}')
  }
  if (req.url === '/api/auth/ws-ticket') return res.end('{"ticket":"fixture"}')
  res.writeHead(404)
  res.end('{}')
})
const server = new WebSocketServer({ server: http })
const paragraph = '清晨的第一班渡轮穿过薄雾，甲板上的旅客望着岸边逐渐亮起的灯。'
const history = paragraph.repeat(60)
let event
server.on('connection', (ws) => {
  const send = (v) => ws.send(JSON.stringify({ jsonrpc: '2.0', ...v }))
  event = (type, payload) =>
    send({ method: 'event', params: { type, payload, profile: 'default', session_id: 'sample' } })
  event('gateway.ready', {})
  ws.on('message', (raw) => {
    const { id, method } = JSON.parse(raw)
    const result =
      method === 'profiles.list'
        ? { profiles: [{ name: 'default' }] }
        : method === 'session.list'
          ? { sessions: [{ id: 'sample', title: 'Bot Chat' }] }
          : method === 'session.resume'
            ? {
                session_id: 'sample',
                messages: [
                  { role: 'user', text: '长消息'.repeat(810) },
                  { role: 'assistant', text: history },
                ],
              }
            : { methods: [] }
    if (id != null) send({ id, result })
  })
})
http.listen(0, '127.0.0.1')
await once(http, 'listening')
const { app, page: p, errors, shot } = await start()
p.setDefaultTimeout(14000)
try {
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await p.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
  await p.getByPlaceholder('输入账号').fill('演示')
  await p.getByPlaceholder('输入密码').fill('demo')
  await p.getByRole('button', { name: '登录', exact: true }).click()
  await p.locator('.line.user .expandText').waitFor()
  const historyBodies = p.locator('.line.bot .richBody')
  assert.equal((await historyBodies.allTextContents()).join(''), history)
  assert.ok(
    await historyBodies.evaluateAll(
      (nodes) => nodes.reduce((total, node) => total + node.getBoundingClientRect().height, 0) > 660,
    ),
  )
  assert.equal(await p.locator('.line.bot .expandText').count(), 0)
  event('message.start', { user_text: '接着写一段夜航的故事。', turn_id: 'story' })
  let raw = ''
  const delta = (text) => {
    event('message.delta', { offset: raw.length, text })
    raw += text
  }
  delta('**夜航**\n\n' + '最后一盏岸灯消失在船尾，海面渐渐变得安静。')
  const noLight = async () => {
    assert.deepEqual(
      await p
        .locator('.line.bot .bubble')
        .last()
        .evaluate((el) => ({
          head: !!el.querySelector('.streamHead'),
          sweep: getComputedStyle(el, '::after').animationName,
          light: getComputedStyle(el).getPropertyValue('--flux'),
          highlights: CSS.highlights.size,
        })),
      { head: false, sweep: 'none', light: '', highlights: 0 },
    )
  }
  await p.locator('.thread').getByText('最后一盏岸灯消失在船尾，海面渐渐变得安静。').waitFor()
  await noLight()
  await p.evaluate(() => {
    window.endFrames = []
    const watcher = new MutationObserver(() => {
      const body = document.querySelector('.line.streaming .richBody')
      if (body?.textContent.endsWith('流动。'))
        window.endFrames.push(!!document.querySelector('.streamHead') || CSS.highlights.size !== 0)
    })
    watcher.observe(document.querySelector('.thread'), { childList: true, subtree: true, characterData: true })
  })
  const part = Array.from(
    '远处的光一颗接一颗地亮了起来。站在甲板上望去，就像有一条银河落在了海面上，跟着船的航向缓缓流动。',
  )
  let capture
  let active = false
  for (const t of part) {
    delta(t)
    if (t === '银') capture = p.screenshot({ path: 'output/playwright/stream-glow.png', scale: 'device' })
    if (!active)
      active = await p.evaluate(
        () =>
          CSS.highlights.has('inkEdge') &&
          !!document.querySelector('.streamHead')?.getAnimations({ subtree: true }).length,
      )
    await delay(32)
  }
  await capture
  assert.ok(active)
  await p.waitForFunction(() => window.endFrames.length > 0)
  assert.ok(await p.evaluate(() => window.endFrames.every((x) => !x)))
  await noLight()
  delta('风又起了')
  await p.locator('.thread').getByText('风又起了', { exact: false }).last().waitFor()
  await p.locator('.streamHead').waitFor({ state: 'detached' })
  await noLight()
  event('reasoning.delta', { text: 'test' })
  await p.locator('.activity.running').waitFor()
  await noLight()
  console.log('Glow ends on the punctuation frame and stays off during an unpunctuated pause and reasoning')
  delta('\n\n' + paragraph.repeat(64) + '👩🏽‍💻')
  await p.waitForFunction(() => document.querySelector('.line.streaming .richBody')?.textContent.endsWith('👩🏽‍💻'))
  assert.equal(await p.locator('.line.bot .expandText,.line.bot .folded').count(), 0)
  const scroller = p.locator('.scroll')
  await p.waitForFunction(
    () => {
      const el = document.querySelector('.scroll')
      return el.scrollHeight - el.scrollTop - el.clientHeight < 4
    },
    undefined,
    { timeout: 2400 },
  )
  const gap = await scroller.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight)
  console.log('Scroll gap', gap)
  assert.ok(gap < 4)
  await scroller.evaluate((el) => (el.scrollTop = 100))
  await p.getByLabel('回到最新消息').waitFor()
  delta('继续输出。')
  await delay(440)
  assert.ok((await scroller.evaluate((el) => el.scrollTop)) < 135)
  await p.getByLabel('回到最新消息').click()
  event('message.complete', { text: raw + '\n\n~~~js\nconst done = true\n~~~' })
  await p.locator('.line.bot .snippet').waitFor()
  await p.locator('.streamHead').waitFor({ state: 'detached' })
  assert.equal(await p.evaluate(() => CSS.highlights.size), 0)
  assert.equal(await p.locator('.line.bot .expandText,.line.bot .folded').count(), 0)
  const allText = (await p.locator('.line.bot .richBody').allTextContents()).join('')
  assert.ok(allText.includes(paragraph.repeat(64) + '👩🏽‍💻继续输出。'))
  await shot('stream-done')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  event('message.start', { turn_id: 'reduce' })
  raw = ''
  delta('减少动态效果测试')
  await p.locator('.streaming').waitFor()
  assert.ok(
    await p.evaluate(
      () =>
        !document.querySelector('.streamHead') ||
        getComputedStyle(document.querySelector('.streamHead')).display === 'none',
    ),
  )
  await p.getByRole('button', { name: '停止', exact: true }).click()
  await p.locator('.streamHead').waitFor({ state: 'detached' })
  assert.deepEqual(errors, [])
  console.log('Full assistant replies, live tail, scroll, stop and reduced motion OK')
} catch (e) {
  await shot('stream-failed')
  throw e
} finally {
  await app.close()
  server.close()
  http.close()
}
