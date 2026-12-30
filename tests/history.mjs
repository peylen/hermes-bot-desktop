// End-to-end long conversations with an isolated mock Hermes gateway.
import { start, choose } from './helpers.mjs'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { WebSocketServer } from 'ws'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const http = createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json')
  if (req.url === '/api/auth/providers')
    return res.end('{"providers":[{"name":"basic","supports_password":true}]}')
  if (req.url === '/auth/password-login') {
    res.setHeader('set-cookie', 'hermes_session_at=demo; Path=/; HttpOnly')
    return res.end('{"ok":true}')
  }
  if (req.url === '/api/auth/ws-ticket') return res.end('{"ticket":"fixture"}')
  if (req.url.startsWith('/api/sessions/search?'))
    return res.end(
      JSON.stringify({ results: [{ session_id: 'large', snippet: '测试消息 99653', role: 'user' }] }),
    )
  res.writeHead(404).end('{}')
})
const server = new WebSocketServer({ server: http })
const reads = []
let hold = false,
  release
const counts = { default: 10000, large: 100000, legacy: 100000 }
const row = (n) => ({
  row_id: n,
  role: n % 2 ? 'user' : 'assistant',
  timestamp: 1700000000 + n * 30,
  text:
    '测试消息 ' +
    n +
    ' · ' +
    (n % 13 === 0
      ? '较长的内容换行。'.repeat(34)
      : n % 10 === 0
        ? '**汇总**\n\n|项目|数据|\n|---|---|\n|甲|16|\n|乙|12|'
        : n % 7 === 0
          ? '\n~~~js\nconst n = 42\n~~~'
          : n % 5 === 0
            ? '这条是包含多行数据的模拟说明。'.repeat(6)
            : '普通消息'),
})
server.on('connection', (ws) => {
  const send = (data) => ws.send(JSON.stringify({ jsonrpc: '2.0', ...data }))
  send({ method: 'event', params: { type: 'gateway.ready', payload: { session_authority: true } } })
  ws.on('message', (raw) => {
    const { method, id, params: q } = JSON.parse(String(raw))
    const reply = (result) => send({ id, result })
    if (method === 'profiles.list')
      return reply({
        install_id: 'local',
        profiles: Object.keys(counts).map((name) => ({
          name,
          display_name: name,
          canonical_session: { id: name },
        })),
      })
    if (method === 'session.list') return reply({ sessions: [{ id: q.profile, title: 'Bot Chat' }] })
    if (method === 'session.resume') {
      const n = counts[q.profile]
      const legacy = q.profile === 'legacy'
      return reply({
        session_id: q.profile,
        revision: 1,
        execution_generation: 1,
        message_count: n,
        messages_omitted: !legacy && q.omit_messages,
        messages: legacy ? Array.from({ length: n }, (_, i) => row(i + 1)) : [],
        info: {},
      })
    }
    if (method === 'session.transcript') {
      assert.equal(q.order, 'latest')
      const end = Number(q.cursor ?? counts[q.profile])
      const begin = Math.max(0, end - q.limit)
      reads.push([q.profile, begin, end])
      const page = {
        session_id: q.profile,
        rows: Array.from({ length: end - begin }, (_, i) => row(begin + i + 1)),
        reset: !q.cursor,
        next_cursor: begin ? String(begin) : null,
      }
      if (hold && q.profile === 'default' && !q.cursor) {
        release = () => {
          page.rows.at(-1).text = '服务器同步完成'
          reply(page)
        }
        return
      }
      return setTimeout(
        () => {
          if (ws.readyState === 1) reply(page)
        },
        q.cursor ? 250 : 0,
      )
    }
    if (id != null) reply({})
  })
})
http.listen(0, '127.0.0.1')
await once(http, 'listening')
const { app, page: p, shot, errors, home } = await start()
try {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1150, 780))
  p.setDefaultTimeout(20000)
  await p.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
  await p.getByPlaceholder('输入账号').fill('演示')
  await p.getByPlaceholder('输入密码').fill('demo')
  const scroll = p.locator('.scroll')
  const cdp = await p.context().newCDPSession(p)
  for (const [id, n] of Object.entries(counts)) {
    const tick = performance.now()
    const btn =
      id === 'default'
        ? p.getByRole('button', { name: '登录' })
        : p.locator('[data-bot-id="' + id + '"] .rosterRow')
    await btn.click()
    await p
      .locator('.thread [data-line="' + n + '"]')
      .last()
      .waitFor()
    await p.waitForFunction(
      () => {
        const e = document.querySelector('.scroll')
        return e && Math.abs(e.scrollHeight - e.clientHeight - e.scrollTop) < 3
      },
      undefined,
      { timeout: 4000 },
    )
    const ms = Math.round(performance.now() - tick)
    await p.waitForTimeout(300)
    const distance = await scroll.evaluate((e) => e.scrollHeight - e.clientHeight - e.scrollTop)
    assert.ok(Math.abs(distance) < 3, 'distance ' + distance)
    const mounted = await p.locator('.historyRow').count()
    assert.ok(mounted > 0 && mounted < 70)
    if (id !== 'legacy')
      assert.deepEqual(
        reads.filter((x) => x[0] === id),
        [[id, n - 50, n]],
      )
    await cdp.send('HeapProfiler.collectGarbage')
    const memory = Math.round((await cdp.send('Runtime.getHeapUsage')).usedSize / 1048576)
    const stats = await scroll.evaluate(async (el) => {
      const frames = []
      let last = 0
      for (let i = 0; i < 45; i++) {
        const t = await new Promise((resolve) => requestAnimationFrame(resolve))
        if (last) frames.push(t - last)
        last = t
        el.scrollTop -= 22
      }
      return {
        fps: Math.round((1000 * frames.length) / frames.reduce((a, b) => a + b)),
        maxGap: Math.round(Math.max(...frames)),
      }
    })
    console.log({ id, n, ms, mounted, heapMiB: memory, ...stats })
    if (id === 'legacy') {
      await scroll.evaluate((e) => (e.scrollTop = e.scrollHeight / 2))
      await p.waitForTimeout(400)
      const mid = await p.locator('.historyRow').first().getAttribute('data-index')
      assert.ok(+mid > 30000 && +mid < 70000)
      break
    }
    await p.getByRole('button', { name: '回到最新消息' }).click()
    await p.waitForTimeout(280)
    await shot('history-' + id)
    await scroll.evaluate((e) => (e.scrollTop = 185))
    await p.locator('.thread .historyMore:disabled').waitFor()
    const anchor = p.locator('.thread [data-line="' + (n - 46) + '"]')
    await p.waitForTimeout(60)
    const y = (await anchor.boundingBox()).y
    await p.locator('.thread .historyMore:disabled').waitFor({ state: 'detached' })
    await p.waitForTimeout(380)
    const drift = (await anchor.boundingBox()).y - y
    console.log('prepend drift', drift, reads.length)
    assert.ok(Math.abs(drift) < 6)
    await p.getByRole('button', { name: '回到最新消息' }).click()
    await p
      .locator('.thread [data-line="' + n + '"]')
      .last()
      .waitFor()
    await p.waitForTimeout(300)
    const status = await p.evaluate(() => window.hermes.historyCache('status'))
    console.log('encrypted cache', status)
    assert.ok(status.enabled && status.bytes > 0)
    assert.ok(!readFileSync(join(home, 'history-cache.sqlite')).includes('测试消息'))
    if (id === 'default') {
      hold = true
      await p.reload()
      await p.locator('.thread [data-line="10000"]').last().waitFor({ timeout: 7500 })
      await p.waitForTimeout(250)
      assert.ok(release)
      hold = false
      release()
      await p.locator('.thread').getByText('服务器同步完成').waitFor()
      console.log('Cached preview while remote response held, then fresh result')
    }
    if (id === 'large') {
      await p.keyboard.press('Control+k')
      await p.locator('.palette input').fill('测试消息 99653')
      await p.getByRole('option').filter({ hasText: '测试消息 99653' }).click()
      const found = p.locator('.thread [data-line="99653"]')
      await found.first().waitFor()
      await p.waitForTimeout(500)
      await p.waitForFunction(() => {
        const el = document.querySelector('.thread [data-line="99653"]')
        if (!el) return false
        const box = el.getBoundingClientRect()
        return box.y > 48 && box.y < innerHeight - 90
      })
      console.log('Remote search reached row 99653')
    }
  }
  await p.keyboard.press('Control+,')
  await choose(p, '主题', '浅色')
  await p.locator('html[data-theme=light]').waitFor()
  const clear = p.locator('.option').filter({ hasText: '清空本机聊天缓存' }).last()
  await clear.scrollIntoViewIfNeeded()
  await choose(p, '本机聊天缓存', '8 MiB')
  await shot('history-cache-light')
  await clear.click()
  await p.waitForFunction(async () => (await window.hermes.historyCache('status')).bytes === 0)
  const cleared = await p.evaluate(() => window.hermes.historyCache('status'))
  assert.equal(cleared.limit, 8)
  await p.keyboard.press('Escape')
  assert.equal(cleared.bytes, 0)
  assert.deepEqual(errors, [])
} catch (e) {
  console.log(
    'reads',
    reads.slice(-6),
    await p
      .locator('.thread')
      .innerText({ timeout: 1000 })
      .then((t) => t.slice(-170))
      .catch(() => ''),
  )
  await shot('history-failure')
  throw e
} finally {
  await app.close()
  for (const client of server.clients) client.terminate()
  server.close()
  http.close()
}
