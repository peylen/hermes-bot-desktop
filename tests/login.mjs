import { start } from './helpers.mjs'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { once } from 'node:events'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
let valid = true,
  loginCount = 0,
  issued = 0,
  connections = 0
const http = createServer((req, res) => {
  res.setHeader('content-type', 'application/json')
  if (req.url === '/api/auth/providers')
    return res.end(JSON.stringify({ providers: [{ name: 'basic', supports_password: true }] }))
  if (req.url === '/auth/password-login') {
    loginCount++
    res.setHeader('set-cookie', 'hermes_session_at=demo-only; HttpOnly; Path=/; Max-Age=1800')
    return res.end(JSON.stringify({ ok: true }))
  }
  if (req.url === '/api/auth/ws-ticket') {
    assert.equal(req.headers.cookie, 'hermes_session_at=demo-only')
    if (!valid) {
      res.writeHead(401)
      return res.end('{}')
    }
    return res.end(JSON.stringify({ ticket: 'session-' + ++issued }))
  }
  res.writeHead(404)
  res.end('{}')
})
const server = new WebSocketServer({ server: http })
server.on('connection', (ws, req) => {
  assert.equal(req.url, '/api/ws')
  connections++
  ws.send(JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { type: 'gateway.ready', payload: {} } }))
  ws.on('message', (raw) => {
    const { id, method } = JSON.parse(raw.toString())
    if (id !== undefined)
      ws.send(
        JSON.stringify({
          jsonrpc: '2.0',
          id,
          result: method === 'profiles.list' ? { profiles: [] } : { methods: [] },
        }),
      )
  })
})
http.listen(0, '127.0.0.1')
await once(http, 'listening')
let instance = await start()
const { home } = instance,
  store = join(home, 'gateway.bin')
const login = async (remember) => {
  const p = instance.page
  await p.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
  await p.getByPlaceholder('输入账号').fill('本机账号')
  await p.getByPlaceholder('输入密码').fill('local-fixture')
  await p.getByRole('checkbox').setChecked(remember)
  await p.getByRole('button', { name: '登录', exact: true }).click()
  await p.locator('.shell').waitFor({ timeout: 15000 })
}
try {
  // Startup must survive truncated state from a previous version.
  await instance.page.getByPlaceholder('输入账号').waitFor()
  await instance.page.evaluate(() => localStorage.setItem('hermesbot.order.' + JSON.stringify(['', '']), '{'))
  await instance.page.reload()
  await instance.page.getByPlaceholder('输入账号').waitFor()
  assert.deepEqual(instance.errors, [])
  await login(true)
  assert.ok(existsSync(store))
  await instance.app.close()
  instance = await start(home)
  await instance.page.locator('.shell').waitFor({ timeout: 15000 })
  assert.equal(loginCount, 1)
  assert.equal(connections, 2)
  valid = false
  await instance.app.close()
  instance = await start(home)
  await instance.page.getByText('登录已过期，请重新输入账号和密码').waitFor({ timeout: 15000 })
  assert.ok(!existsSync(store))
  valid = true
  await login(false)
  assert.equal(loginCount, 2)
  assert.ok(!existsSync(store))
  console.log('Session restart, expiration and opt-out OK')
} finally {
  await instance.app.close()
  server.close()
  http.close()
}
