import { start, choose } from './helpers.mjs'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { once } from 'node:events'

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

const pending = new Map()
const history = { session_id: 'default', messages: [{ role: 'assistant', text: '这是上一轮同步的内容。' }] }
const room = {
  room_id: 'team',
  name: '项目协作组',
  revision: 1,
  members: [{ profile: 'default' }, { profile: 'office' }],
}
server.on('connection', (ws) => {
  const send = (packet) => ws.send(JSON.stringify({ jsonrpc: '2.0', ...packet }))
  send({ method: 'event', params: { type: 'gateway.ready', payload: {} } })
  ws.on('message', (raw) => {
    const { id, method, params } = JSON.parse(String(raw))
    const reply = (result) => send({ id, result })
    if (method === 'profiles.list')
      return reply({
        profiles: [
          { name: 'default' },
          {
            name: 'office',
            display_name: '办公助手',
            ui_meta: { 'hermes-bot-desktop': { role: 0, color: '#ff314c' } },
          },
        ],
      })
    if (method === 'groups.capabilities') return reply({ driver: true, methods: ['groups.list', 'groups.log'] })
    if (method === 'groups.list') return reply({ rooms: [room] })
    if (method === 'session.list') return reply({ sessions: [{ title: 'Bot Chat', id: params.profile }] })
    if (method === 'session.resume' || method === 'groups.log') {
      const name = params.profile || params.room_id
      pending.set(name, (result) => {
        pending.delete(name)
        if (result) reply(result)
        else send({ id, error: { code: -32000, message: '测试同步失败' } })
      })
      return
    }
    if (id != null) reply({})
  })
})
http.listen(0, '127.0.0.1')
await once(http, 'listening')
const { app, page: p, errors, shot } = await start()
p.setDefaultTimeout(16000)
const scene = p.locator('.syncScene')
const badge = p.locator('.syncBadge')
const open = async (name) => {
  await p.locator('.rosterRow').filter({ hasText: name }).click()
  await p.mouse.move(340, 100)
}
const release = async (name, result) => {
  for (let n = 0; !pending.has(name) && n < 100; n++) await p.waitForTimeout(50)
  assert.ok(pending.has(name), name)
  pending.get(name)(result)
}
try {
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1160, 760))
  await p.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
  await p.getByPlaceholder('输入账号').fill('演示')
  await p.getByPlaceholder('输入密码').fill('demo')
  await p.getByRole('button', { name: '登录', exact: true }).click()
  await scene.locator('.r13').waitFor()
  assert.equal(await p.locator('.empty').count(), 0)
  await shot('sync-dark')
  assert.ok(
    await scene.evaluate((el) =>
      el.getAnimations({ subtree: true }).some((a) => a.animationName === 'syncLetter'),
    ),
  )
  await release('default', history)
  const saved = p.locator('.thread').getByText(history.messages[0].text)
  await saved.waitFor()
  assert.equal(await scene.count(), 0)
  await open('Hermes 助手')
  await badge.waitFor()
  await saved.waitFor()
  assert.equal(await scene.count(), 0)
  const orbit = p.locator('.nameplate .syncOrbit')
  await orbit.waitFor()
  await shot('sync-cached')
  await orbit.evaluate((el) => {
    const spin = el.getAnimations().find((a) => a.animationName === 'syncOrbit')
    if (!spin) throw new Error('Missing sync animation')
    spin.pause()
    const rect = el.querySelector('rect')
    const { width, height } = el.parentElement.getBoundingClientRect()
    const perimeter = 2 * (width - height) + Math.PI * (height - 1)
    if (Math.abs(rect.getTotalLength() - perimeter) > 1) throw new Error('Orbit misses the border')
    for (const fraction of [0, 0.25, 0.5, 0.75, 0.99, 1]) {
      spin.currentTime = spin.effect.getTiming().duration * fraction
      const offset = parseFloat(getComputedStyle(rect).strokeDashoffset)
      if (Math.abs(offset + (fraction % 1) * 100) > 0.1) throw new Error('Orbit is not uniform')
    }
    spin.play()
  })
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await orbit.waitFor({ state: 'hidden' })
  await badge.waitFor()
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await release('default', history)
  await badge.waitFor({ state: 'hidden' })
  assert.equal(await orbit.count(), 0)
  await p.keyboard.press('Control+,')
  await choose(p, '主题', '浅色')
  await p.keyboard.press('Escape')
  await open('办公助手')
  await scene.locator('.r0').waitFor()
  await shot('sync-light')
  await open('项目协作组')
  await scene.locator('.groupface').waitFor()
  await release('office', { session_id: 'office', messages: [] })
  await shot('sync-group')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  assert.equal(
    await scene.evaluate(
      (el) => el.getAnimations({ subtree: true }).filter((a) => a.animationName?.startsWith('sync')).length,
    ),
    0,
  )
  await release('team', null)
  await p.locator('.thread .error').waitFor()
  assert.equal(await scene.count(), 0)
  await p.locator('.thread .error button').click()
  await scene.waitFor()
  await release('team', { events: [], cursor: 0 })
  await p.locator('.thread .empty').waitFor()
  // Wait for the next poll and check that it doesn't show a foreground indicator.
  for (let i = 0; !pending.has('team') && i < 90; i++) await p.waitForTimeout(50)
  assert.ok(pending.has('team'))
  assert.equal((await scene.count()) + (await badge.count()), 0)
  await open('办公助手')
  await release('team', { events: [], cursor: 0 })
  await release('office', { session_id: 'office', messages: [] })
  await p.locator('.thread .empty').waitFor()
  assert.equal((await scene.count()) + (await badge.count()), 0)
  assert.deepEqual(errors, [])
  console.log('First sync, cached refresh, theme, switching, group retry and reduced motion passed')
} catch (e) {
  console.log([...pending.keys()])
  await shot('sync-failure')
  throw e
} finally {
  await app.close()
  server.close()
  http.close()
}
