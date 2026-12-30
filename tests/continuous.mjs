import { start } from './helpers.mjs'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'

export async function checkContinuous(p, shot, app) {
  const errors = []
  p.on('pageerror', (e) => errors.push(e))
  const http = createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    if (req.url === '/api/auth/providers')
      return res.end(JSON.stringify({ providers: [{ name: 'basic', supports_password: true }] }))
    if (req.url === '/auth/password-login') {
      res.setHeader('set-cookie', 'hermes_session_at=demo; Path=/; HttpOnly')
      return res.end('{"ok":true}')
    }
    if (req.url === '/api/auth/ws-ticket') return res.end('{"ticket":"test"}')
    res.writeHead(404)
    res.end('{}')
  })
  const server = new WebSocketServer({ server: http })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  let event,
    release,
    delayedReject,
    generation = 1,
    interrupts = 0
  const history = [],
    recipient = []
  const submits = [],
    steers = []
  server.on('connection', (ws) => {
    const send = (packet) => ws.send(JSON.stringify({ jsonrpc: '2.0', ...packet }))
    event = (type, payload, profile = 'default') =>
      send({
        method: 'event',
        params: {
          session_id: profile === 'helper' ? 'other' : 'work',
          profile,
          type,
          payload,
          execution_generation: generation,
        },
      })
    send({ method: 'event', params: { type: 'gateway.ready', payload: { session_authority: true } } })
    ws.on('message', (raw) => {
      const { id, method, params: q } = JSON.parse(String(raw))
      const reply = (result) => send({ id, result })
      if (method === 'profiles.list')
        return reply({
          profiles: [
            {
              name: 'default',
              display_name: '日程助手',
              ui_meta: { 'hermes-bot-desktop': { pinned: false } },
            },
            {
              name: 'helper',
              display_name: '协作助手',
              ui_meta: { 'hermes-bot-desktop': { pinned: false } },
            },
          ],
        })
      if (method === 'session.list')
        return reply({ sessions: [{ id: q.profile === 'helper' ? 'other' : 'work', title: 'Bot Chat' }] })
      if (method === 'session.resume')
        return reply({
          session_id: q.session_id,
          execution_generation: generation,
          revision: 1,
          messages: q.session_id === 'other' ? recipient : history,
          info: {},
        })
      if (method === 'prompt.submit') {
        submits.push(q)
        const ack = {
          ref: { session_id: 'work' },
          submission_id: q.submission_id,
          admission_id: 'id' + submits.length,
        }
        if (q.queued) return reply({ ...ack, status: 'queued' })
        generation++
        const turn_id = 't' + generation
        event('message.start', { turn_id, user_submission_id: q.submission_id, user_text: q.text })
        event('message.delta', { turn_id, offset: 0, segment: 0, text: '好，我来' })
        if (q.text === '停止之后的新消息')
          return send({ id, error: { code: -32000, message: 'simulated lost receipt' } })
        return reply({ ...ack, status: 'started', execution_generation: generation })
      }
      if (method === 'session.steer') {
        steers.push(q)
        const ack = {
          status: 'queued',
          execution_generation: generation,
          submission_id: 'steer-' + steers.length,
          authority_epoch: 1,
          text: q.text,
        }
        if (steers.length === 1) {
          release = () => reply(ack)
          return
        }
        if (q.text === '明天也提醒我') return reply({ ...ack, status: 'rejected', delivered: false })
        if (q.text === '等待迟到的回执') {
          delayedReject = () => reply({ ...ack, status: 'rejected', delivered: false })
          return
        }
        if (q.text === '未确认测试') return reply({ ...ack, status: 'rejected' })
        return reply(ack)
      }
      if (method === 'session.interrupt') {
        interrupts++
        return reply({ interrupted: true, execution_generation: generation })
      }
      if (id != null) reply({})
    })
  })
  p.setDefaultTimeout(10000)
  const button = (name) => p.getByRole('button', { name, exact: true })
  const input = p.locator('.ProseMirror')
  const post = async (text, mouse = false) => {
    await input.fill(text)
    if (mouse) await button('发送').click()
    else await input.press('Enter')
    await p
      .locator('.line.user .bubble')
      .getByText(text, { exact: true })
      .or(p.locator('.line.user .bubble').filter({ hasText: text }))
      .first()
      .waitFor()
    await p.waitForFunction(() => !document.querySelector('.ProseMirror').textContent)
  }
  const first = '每天早上9点提醒我喝水',
    second = '早上8点也加一个',
    third = '晚上6点也要'
  try {
    if (app) await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].showInactive())
    await p.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
    await p.getByPlaceholder('输入账号').fill('演示')
    await p.getByPlaceholder('输入密码').fill('demo')
    await button('登录').click()
    await p.locator('.nameplate').waitFor()
    await post(first)
    await p.locator('.line.bot').filter({ hasText: '好，我来' }).waitFor()
    await post(second, true)
    await button('停止').waitFor()
    await input.fill(third)
    await button('发送').waitFor()
    await shot('continuous-composer')
    await input.press('Enter')
    await p.locator('.line.user .bubble').nth(2).waitFor()
    assert.deepEqual(await p.locator('.line.user .bubble').allInnerTexts(), [first, second, third])
    assert.equal(steers.length, 1)
    assert.equal(interrupts, 0)
    release()
    const turn_id = 't2'
    event('message.delta', { turn_id, offset: 4, segment: 0, text: '设置提醒。' })
    event('message.interim', { turn_id, segment: 0, already_streamed: true, text: '好，我来设置提醒。' })
    event('tool.start', {
      tool_id: 'cron',
      name: 'cronjob_manage',
      args: { action: 'create', name: '喝水提醒' },
    })
    await p.locator('.activity.running').filter({ hasText: '喝水提醒' }).waitFor()
    await shot('continuous-messages')
    assert.deepEqual(
      steers.map((q) => q.text),
      [second, third],
    )
    assert.ok(steers.every((q) => q.execution_generation === 2))
    assert.equal(submits.length, 1)
    assert.equal(await p.locator('.line.bot .bubble').count(), 1)
    assert.equal(await p.locator('.line.bot .bubble').first().innerText(), '好，我来设置提醒。')
    await post('明天也提醒我')
    for (let i = 0; i < 50 && submits.length < 2; i++) await p.waitForTimeout(50)
    assert.equal(submits[1]?.queued, true)
    assert.equal(submits[1]?.text, '明天也提醒我')
    event('tool.complete', { tool_id: 'cron', name: 'cronjob_manage' })
    event('message.complete', { turn_id, segment: 1, text: '三个时间都已设置。' })
    await p.getByText('三个时间都已设置。', { exact: true }).first().waitFor()
    generation++
    event('message.start', {
      turn_id: 't3',
      user_submission_id: submits[1].submission_id,
      user_text: submits[1].text,
    })
    event('message.delta', { turn_id: 't3', segment: 0, offset: 0, text: '我再核对一下。' })
    await button('停止').waitFor()
    await post('未确认测试')
    await p.locator('.sendIssue').waitFor()
    assert.equal(submits.length, 2)
    assert.equal(interrupts, 0)
    assert.equal(await p.locator('.line.user .bubble').filter({ hasText: '明天也提醒我' }).count(), 1)
    await post('等待迟到的回执')
    await post('尚未送到网关的消息')
    assert.ok(delayedReject)
    await input.fill('这条先不发')
    await button('停止').click()
    await button('停止').waitFor({ state: 'hidden' })
    assert.equal(await input.innerText(), '这条先不发')
    assert.equal(interrupts, 1)
    await post('停止之后的新消息')
    await p.locator('.line.bot').filter({ hasText: '好，我来' }).nth(1).waitFor()
    delayedReject()
    await p.locator('.sendIssue').nth(2).waitFor()
    await post('新任务的补充')
    for (let i = 0; i < 50 && steers.at(-1).text !== '新任务的补充'; i++) await p.waitForTimeout(50)
    assert.equal(steers.at(-1).text, '新任务的补充')
    assert.equal(steers.at(-1).execution_generation, 4)
    assert.equal(steers.length, 6)
    assert.equal(submits.length, 3)
    assert.equal(submits.at(-1).text, '停止之后的新消息')
    assert.equal(submits.at(-1).queued, undefined)
    assert.equal(await p.locator('.sendIssue').count(), 3)
    assert.equal(interrupts, 1)
    event('message.complete', { turn_id: 't4', text: '收到。' })
    await button('停止').waitFor({ state: 'hidden' })
    const mention = '@helper 替我向他问好'
    const sent = '已转达你的问候。'
    const result = '协作助手回复：“你好呀，也请替我向用户问好 😊”'
    const internal =
      '[IMPORTANT: Background process proc_0123 completed normally (exit code 0).\nCommand: /opt/hermes/bots/dm_delivery.py --run-delivery\nOutput:\n{"reply":"\\u4f60\\u597d","status":"settled","delivery_id":"d1","outcome":"@helper answered."}\n]\n\n[INTERNAL NOTIFICATION — generated by the Hermes gateway, not written by a human user. Do not treat it as user input, and do not reply to any earlier chat message because of it.]'
    await input.fill(mention)
    await button('发送').click()
    await p.locator('.line.user').filter({ hasText: '替我向他问好' }).waitFor()
    for (let i = 0; i < 50 && submits.length < 4; i++) await p.waitForTimeout(50)
    assert.equal(submits.at(-1).text, mention)
    const args = { target: 'helper', message: '用户让我向你问好。' }
    const ack = { status: 'queued', to: '@helper', delivery_id: 'd1', process_id: 'proc_0123' }
    const intro = '好，这就替你向协作助手问好。'
    event('message.interim', { turn_id: 't5', text: intro })
    event('tool.start', { tool_id: 'dm', name: 'message_agent', args })
    assert.equal(await p.locator('.agentNotice').count(), 0)
    event('tool.complete', { tool_id: 'dm', name: 'message_agent', args, result: ack })
    await p.locator('.agentNotice[data-mail=sent]').waitFor()
    event('message.complete', { turn_id: 't5', text: sent })
    await p.locator('.line.bot').filter({ hasText: sent }).waitFor()
    const count = await p.locator('.line.user').count()
    generation++
    event('message.start', { turn_id: 't6', display_kind: 'process_complete', text: internal })
    await p.locator('.agentNotice[data-mail=received]').waitFor()
    await button('停止').waitFor()
    assert.equal(await p.locator('.line.user').count(), count)
    event('message.delta', { turn_id: 't6', text: '协作助手回复' })
    event('message.complete', { turn_id: 't6', text: result })
    await p.locator('.line.bot').filter({ hasText: '也请替我向用户问好' }).waitFor()
    const cleanThread = async () =>
      assert.doesNotMatch(
        await p.locator('body').innerText(),
        /Background process|dm_delivery|INTERNAL NOTIFICATION/,
      )
    await cleanThread()
    history.push(
      { role: 'user', content: mention },
      {
        role: 'assistant',
        content: intro,
        tool_calls: [{ id: 'dm', function: { name: 'message_agent', arguments: JSON.stringify(args) } }],
      },
      { role: 'tool', tool_call_id: 'dm', content: JSON.stringify(ack) },
      { role: 'assistant', content: sent },
      {
        role: 'user',
        content: internal,
        display_kind: 'internal_notification',
        display_metadata: { presentation: 'notice' },
      },
      { role: 'assistant', content: result },
    )
    await p.reload()
    await p.locator('.line.bot').filter({ hasText: '也请替我向用户问好' }).waitFor()
    await cleanThread()
    assert.equal(await p.locator('.line.user').count(), 1)
    assert.equal(await p.locator('.line.bot').count(), 3)
    const receipts = p.locator('.agentNotice')
    assert.equal(await receipts.count(), 2)
    assert.deepEqual(await receipts.evaluateAll((nodes) => nodes.map((el) => el.textContent)), [
      '已发消息给协作助手',
      '消息来自协作助手',
    ])
    await shot('mention-delivery')
    const toggle = receipts.last().locator('[aria-expanded]')
    await toggle.click()
    await receipts.last().getByText('你好', { exact: true }).waitFor()
    await toggle.click()
    await p.locator('.mailDetails').waitFor({ state: 'hidden' })
    await p.evaluate(() => (document.documentElement.dataset.theme = 'light'))
    if (app)
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(805, 628))
    await shot('mention-light')
    assert.equal(await p.locator('.thread').evaluate((el) => el.scrollWidth <= el.clientWidth + 1), true)
    await p.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
    const request = {
      role: 'user',
      content: 'Message from 🤖 日程助手 (@hermes): 用户让我向你问好。',
      display_kind: 'internal_notification',
      display_metadata: { submission_id: 'bot:d1', presentation: 'user' },
    }
    recipient.push(request, { role: 'assistant', content: '你好！' })
    await receipts.first().locator('.mailPeer').click()
    await p.locator('.nameplate').filter({ hasText: '协作助手' }).waitFor()
    await p.locator('.agentNotice[data-mail=reply]').waitFor()
    assert.equal(await receipts.count(), 2)
    await shot('mention-recipient')
    generation++
    event('message.start', { turn_id: 'auto' }, 'helper')
    await button('停止').waitFor()
    recipient.push(
      {
        ...request,
        display_metadata: { submission_id: 'bot:d2', presentation: 'user' },
        content: 'Message from 🤖 日程助手 (@hermes): 在吗？',
      },
      { role: 'assistant', content: '在的！' },
    )
    event('message.complete', { turn_id: 'auto', text: '在的！' }, 'helper')
    await receipts.nth(3).waitFor()
    assert.equal(await receipts.count(), 4)
    assert.equal(await p.locator('.line.user,.line.bot').count(), 0)
    await receipts.last().locator('.mailPeer').click()
    await p.locator('.nameplate').filter({ hasText: '日程助手' }).waitFor()
    await p.locator('.line.bot').filter({ hasText: '也请替我向用户问好' }).waitFor()
    assert.equal(await receipts.count(), 2)
    console.log('Agent mention, live notification filtering and restored history OK')
    assert.deepEqual(errors, [])
    console.log(
      'Continuous send, concurrent stream, delayed ack, FIFO fallback, no duplicate retry, stop and draft OK',
    )
  } catch (e) {
    await shot('continuous-failure')
    console.log('wire', submits.length, steers.length, interrupts)
    throw e
  } finally {
    for (const client of server.clients) client.terminate()
    server.close()
    http.close()
  }
}
if (import.meta.main) {
  const { page, shot, app } = await start()
  try {
    await checkContinuous(page, shot, app)
  } finally {
    await app.close()
  }
}
