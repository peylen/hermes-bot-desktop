import { start } from './helpers.mjs'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { once } from 'node:events'

// 0.2 seconds of silence. No real microphone, accounts, browser windows or outbound messages.
const audio = Buffer.alloc(3244)
audio.write('RIFF')
audio.writeUInt32LE(audio.length - 8, 4)
audio.write('WAVEfmt ', 8)
audio.writeUInt32LE(16, 16)
audio.writeUInt16LE(1, 20)
audio.writeUInt16LE(1, 22)
audio.writeUInt32LE(8000, 24)
audio.writeUInt32LE(16000, 28)
audio.writeUInt16LE(2, 32)
audio.writeUInt16LE(16, 34)
audio.write('data', 36)
audio.writeUInt32LE(audio.length - 44, 40)
const github = 'https://github.com/nousresearch/hermes-agent'
export async function checkComposer(p, shot, app) {
  let deliverLate
  const sent = [],
    spoken = [],
    stt = [],
    errors = [],
    paths = []
  p.on('pageerror', (e) => errors.push(e.message))
  const http = createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json')
    const send = (data) => res.end(JSON.stringify(data))
    if (req.url === '/api/auth/providers')
      return send({ providers: [{ name: 'basic', supports_password: true }] })
    if (req.url === '/auth/password-login') {
      res.setHeader('set-cookie', 'hermes_session_at=demo; Path=/; HttpOnly')
      return send({ ok: true })
    }
    if (req.url === '/api/auth/ws-ticket') return send({ ticket: 'fixture' })
    if (req.url.startsWith('/api/audio/voice-live/status')) {
      res.writeHead(404)
      return send({})
    }
    if (req.url.startsWith('/api/audio/')) {
      let raw = ''
      for await (const chunk of req) raw += chunk
      const body = JSON.parse(raw)
      if (req.url.includes('/transcribe')) {
        stt.push(body)
        const n = stt.length
        if (n === 4) {
          deliverLate = () => send({ transcript: '迟到的文字' })
          return
        }
        return setTimeout(() => send({ transcript: ['听写内容', '你好', '再试一次'][n - 1] }), 25)
      }
      spoken.push(body.text)
      return send({ data_url: 'data:audio/wav;base64,' + audio.toString('base64') })
    }
    res.writeHead(404)
    send({})
  })
  const server = new WebSocketServer({ server: http })
  server.on('connection', (ws) => {
    const send = (data) => ws.send(JSON.stringify({ jsonrpc: '2.0', ...data }))
    const event = (type, payload) =>
      send({
        method: 'event',
        params: { type, payload, session_id: 'work', execution_generation: sent.length + 1 },
      })
    send({ method: 'event', params: { type: 'gateway.ready', payload: { session_authority: true } } })
    ws.on('message', (raw) => {
      const { id, method, params: q } = JSON.parse(String(raw))
      const reply = (result) => send({ id, result })
      if (method === 'profiles.list')
        return reply({
          profiles: [
            { name: 'default', display_name: '办公助手' },
            { name: 'books', display_name: '读书搭档' },
            { name: 'design', display_name: '设计师' },
          ],
        })
      if (method === 'session.list') return reply({ sessions: [{ id: 'work', title: 'Bot Chat' }] })
      if (method === 'session.resume')
        return reply({
          session_id: 'work',
          execution_generation: 1,
          revision: 1,
          messages: [
            {
              role: 'assistant',
              row_id: 1,
              text: '这里是[项目说明](https://example.com/资料) 和 [危险](javascript:alert(1))。',
            },
            { role: 'user', row_id: 2, text: github + '把这个项目拉取到云电脑然后发给我' },
            {
              role: 'assistant',
              row_id: 3,
              text: '收到，参考 https://example.org/a。另见https://example.net/b 和 www.example.org',
            },
          ],
          info: {},
        })
      if (method === 'complete.path') {
        paths.push(q)
        return reply({
          items:
            q.word === '@'
              ? [{ text: '@docs:', meta: '文档库' }]
              : q.word === '@docs:'
                ? [{ text: '@docs:guide', display: '使用指南' }]
                : q.word === '@file:'
                  ? [{ text: '@file:a b.ts', display: 'a b.ts' }]
                  : [],
        })
      }
      if (method === 'cron.manage') return reply({ jobs: [{ id: 'work1', name: '每天整理周报' }] })
      if (method === 'plugins.list') return reply({ plugins: [{ name: 'Notes', enabled: true }] })
      if (method === 'prompt.submit') {
        sent.push(q)
        reply({
          ref: { session_id: 'work' },
          status: 'started',
          admission_id: String(sent.length),
          submission_id: q.submission_id,
        })
        const turn_id = 'turn' + sent.length
        event('message.start', { turn_id, user_submission_id: q.submission_id, user_text: q.text })
        return setTimeout(() => event('message.complete', { turn_id, text: '收到' + sent.length }), 140)
      }
      if (id != null) reply({})
    })
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  p.setDefaultTimeout(13500)
  const button = (name) => p.getByRole('button', { name, exact: true })
  const editor = p.locator('.ProseMirror'),
    chip = p.locator('.mentionChip')
  const option = (name) => p.locator('.atMenu button').filter({ hasText: name })

  const listen = () => p.locator('.callStrip[data-phase=聆听中]').waitFor()
  const tone = () => p.evaluate(() => window.tone())
  try {
    if (app)
      await app.evaluate(({ shell, BrowserWindow }) => {
        BrowserWindow.getAllWindows()[0].setContentSize(1180, 788)
        globalThis.visited = []
        shell.openExternal = async (url) => {
          globalThis.visited.push(url)
        }
      })
    await p.evaluate(() => {
      const ctx = new AudioContext()
      window.tracks = []
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async () => {
          await ctx.resume()
          const node = ctx.createMediaStreamDestination()
          window.tracks.push(...node.stream.getTracks())
          window.tone = () => {
            const oscillator = ctx.createOscillator()
            oscillator.connect(node)
            oscillator.start()
            oscillator.stop(ctx.currentTime + 0.55)
          }
          return node.stream
        },
      })
    })
    await p.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
    await p.getByPlaceholder('输入账号').fill('演示')
    await p.getByPlaceholder('输入密码').fill('demo')
    await button('登录').click()
    const link = p.locator('.thread a[href*="github.com"]')
    await link.waitFor()
    assert.equal(await link.innerText(), github)
    assert.equal(await p.locator('.thread a').count(), 5)
    assert.equal(
      await p.locator('.thread a').first().getAttribute('href'),
      encodeURI('https://example.com/资料'),
    )
    if (app) {
      await link.click()
      await p.getByText('项目说明', { exact: true }).click()
      await p.waitForTimeout(140)
      assert.deepEqual(await app.evaluate(() => globalThis.visited), [
        github,
        encodeURI('https://example.com/资料'),
      ])
    }
    await link.hover()
    await p.locator('.repoCard').waitFor()
    if (process.env.CHECK_PUBLIC_GITHUB) await p.locator('.repoCard img').waitFor({ timeout: 8000 })
    await shot('composer-link')
    await editor.click()
    await p.keyboard.insertText('@')
    await option('文档库').waitFor()
    await option('每天整理周报').waitFor()
    await shot('composer-menu')
    await p.keyboard.press('Enter')
    await chip.waitFor()
    await p.keyboard.insertText('@')
    await option('设计师').click()
    assert.equal(await chip.count(), 2)
    await p.keyboard.insertText('@docs:')
    await option('使用指南').click()
    await p.keyboard.insertText('@file:')
    await option('a b.ts').click()
    assert.equal(await chip.count(), 4)
    assert.ok(paths.every((q) => q.profile === 'default' && q.session_id === 'work'))
    await p.keyboard.down('Control')
    await p.keyboard.down('d')
    await p.locator('.dictating time').waitFor()
    await tone()
    await shot('composer-dictate')
    await p.keyboard.up('d')
    await p.keyboard.up('Control')
    await editor
      .getByText(/听写内容/)
      .first()
      .waitFor()
    assert.equal(sent.length, 0)
    await button('发送').click()
    await p.locator('.thread').getByText('收到1', { exact: true }).waitFor()
    assert.match(sent[0].text, /@books @design @docs:guide @file:"a b.ts" 听写内容/)
    assert.ok(sent[0].api_text.includes('agent profile "books"'))
    await button('语音聊天').click()
    await listen()
    await button('显示字幕').click()
    await button('静音').click()
    await tone()
    await p.waitForTimeout(1450)
    assert.equal(stt.length, 1)
    await button('取消静音').click()
    for (let i = 2; i <= 3; i++) {
      await listen()
      await tone()
      await p
        .locator('.voiceLog')
        .getByText('收到' + i)
        .waitFor()
      await listen()
    }
    assert.deepEqual(spoken, ['收到2', '收到3'])
    assert.ok(stt.every((q) => q.mime_type.startsWith('audio/') && q.data_url.length > 512))
    await shot('composer-call')
    await button('通话设置').click()
    await p.getByRole('slider', { name: '朗读速度' }).press('ArrowRight')
    assert.equal(await p.locator('.voiceSettings output').innerText(), '1.15×')
    assert.equal(await p.locator('.voiceChoices button:not(.voiceSelect)').count(), 0)
    await shot('composer-settings')
    if (app) {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(800, 610))
      await p.evaluate(() => (document.documentElement.dataset.theme = 'light'))
      await shot('composer-compact')
      assert.ok(
        await p.locator('.voiceSettings').evaluate((el) => {
          const r = el.getBoundingClientRect()
          return r.top > 42 && r.right < innerWidth && r.left >= 0
        }),
      )
      await p.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
    }
    await button('通话设置').click()
    await button('挂断').click()
    await p.locator('.callReceipt').waitFor()
    assert.match(await p.locator('.callReceipt').innerText(), /^语音聊天 · \d{2,}:[0-5]\d$/)
    assert.equal(await p.locator('.callReceipt button,.callPaper').count(), 0)
    assert.equal(await p.locator('.thread').getByText('收到3', { exact: true }).count(), 1)
    await shot('composer-ended')
    await button('语音输入').click()
    await p.locator('.dictating time').waitFor()
    await p.waitForTimeout(380)
    await p.locator('[data-tip="停止听写并转写到草稿"]').click()
    for (let i = 0; i < 70 && !deliverLate; i++) await p.waitForTimeout(50)
    await p.locator('[data-tip="取消听写"]').click()
    deliverLate()
    await p.waitForTimeout(620)
    assert.equal((await editor.innerText()).trim(), '')
    assert.equal(sent.length, 3)
    assert.equal(stt.length, 4)
    assert.equal(await p.locator('.callReceipt').count(), 1)
    assert.ok(await p.evaluate(() => window.tracks.every((t) => t.readyState === 'ended')))
    if (app) {
      await editor.click()
      await p.keyboard.insertText('name@example.com')
      assert.equal(await p.locator('.atMenu').count(), 0)
      await p.keyboard.press('Control+a')
      await p.keyboard.insertText('请看资料')
      await p.keyboard.press('Home')
      await p.keyboard.press('ArrowRight')
      await p.keyboard.insertText('@')
      await option('读书搭档').waitFor()
      await p.keyboard.press('ArrowDown')
      await p.keyboard.press('Tab')
      await chip.getByText('设计师').waitFor()
      assert.match(await editor.innerText(), /看资料/)
      await p.keyboard.press('Backspace')
      await p.keyboard.press('Backspace')
      await chip.waitFor({ state: 'hidden' })
      assert.match(await editor.innerText(), /看资料/)
      await p.keyboard.press('Control+a')
      await p.keyboard.insertText('@')
      await option('设计师').waitFor()
      await p.keyboard.press('Escape')
      await p.locator('.atMenu').waitFor({ state: 'hidden' })
      await p.keyboard.press('Control+a')
      await p.keyboard.press('Backspace')
      await button('语音聊天').click()
      await listen()
      await p.locator('.rosterRow').filter({ hasText: '读书搭档' }).click()
      await p.locator('.callStrip').waitFor({ state: 'hidden' })
      assert.ok(await p.evaluate(() => window.tracks.every((t) => t.readyState === 'ended')))
      assert.equal(sent.length, 3)
    }
    assert.deepEqual(errors, [])
    console.log('网页跳转、GitHub 卡片、补全和提及、听写、静音、连续两轮自动收发和朗读、挂断与延迟取消通过')
  } catch (e) {
    console.log({
      errors,
      sent: sent.map((s) => s.text),
      spoken,
      stt: stt.length,
      paths: paths.map((q) => q.word),
      body: (await p.locator('body').innerText()).slice(-400),
    })
    await shot('composer-failure')
    throw e
  } finally {
    for (const ws of server.clients) ws.terminate()
    server.close()
    http.close()
  }
}
if (import.meta.main) {
  const { page, shot, app } = await start()
  try {
    await checkComposer(page, shot, app)
  } finally {
    await app.close()
  }
}
