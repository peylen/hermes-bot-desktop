import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { start } from './helpers.mjs'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { once } from 'node:events'
export async function checkLive(p, shot) {
  const starts = [],
    ends = [],
    tasks = [],
    errors = [],
    steers = []
  let engine = 'grok-live',
    complete
  const http = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost')
    const send = (x) => {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(x))
    }
    if (url.pathname === '/api/auth/providers')
      return send({ providers: [{ name: 'basic', supports_password: true }] })
    if (url.pathname === '/auth/password-login') {
      res.setHeader('Set-Cookie', 'hermes_session_at=demo; Path=/; HttpOnly')
      return send({ ok: true })
    }
    if (url.pathname === '/api/auth/ws-ticket') return send({ ticket: 'fixture' })
    if (url.pathname.includes('/api/audio/voice-live/')) {
      assert.equal(url.searchParams.get('profile'), 'default')
      assert.match(req.headers.cookie, /hermes_session_at=demo/)
      if (url.pathname.endsWith('/status'))
        return send({
          ok: true,
          selected: 'auto',
          mode: engine,
          available: true,
          engines: Object.fromEntries(
            ['grok-live', 'gpt-live', 'gemini-live', 'elevenlabs-live'].map((k) => [
              k,
              { available: true, voice: 'Default', model: k },
            ]),
          ),
        })
      let raw = ''
      for await (const c of req) raw += c
      const body = JSON.parse(raw)
      if (url.pathname.endsWith('/release')) {
        ends.push(body)
        return send({ ok: true })
      }
      starts.push(body)
      const e = body.engine
      if (e === 'gpt-live')
        return send({
          ok: true,
          session: { id: 'test' },
          release_id: 'release-test',
          transport: { sdp: 'answer\r\n' },
        })
      if (e === 'gemini-live')
        return send({
          ok: true,
          model: 'gemini-fixture',
          token: 'temporary',
          voice: 'voice',
          ws_url:
            'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained',
        })
      return send({
        ok: true,
        token: 'temporary',
        url:
          e === 'grok-live'
            ? 'wss://api.x.ai/v1/realtime?model=fixture'
            : 'wss://api.elevenlabs.io/v1/convai/realtime',
        session_update: { type: 'session.update', session: {} },
      })
    }
    res.writeHead(404)
    res.end()
  })
  const ws = new WebSocketServer({ server: http })
  ws.on('connection', (client) => {
    const send = (data) => client.send(JSON.stringify({ jsonrpc: '2.0', ...data }))
    send({ method: 'event', params: { type: 'gateway.ready', payload: { session_authority: true } } })
    client.on('message', (frame) => {
      const { id, method, params: q } = JSON.parse(String(frame))
      const reply = (result) => send({ id, result })
      if (method === 'profiles.list')
        return reply({ profiles: [{ name: 'default', display_name: '办公室小助手' }] })
      if (method === 'session.list') return reply({ sessions: [{ id: 'room', title: 'Bot Chat' }] })
      if (method === 'session.resume')
        return reply({
          session_id: 'room',
          execution_generation: 1,
          revision: 1,
          messages: [{ row_id: 1, role: 'assistant', text: '有什么需要我帮忙的？' }],
          info: {},
        })
      if (method === 'prompt.submit') {
        tasks.push(q)
        const event = (type, extra) =>
          send({
            method: 'event',
            params: {
              session_id: 'room',
              type,
              execution_generation: 2,
              payload: { turn_id: 'task', ...extra },
            },
          })
        reply({
          status: 'started',
          submission_id: q.submission_id,
          execution_generation: 2,
          ref: { session_id: 'room' },
          admission_id: 'fixture',
        })
        event('message.start', { user_submission_id: q.submission_id, user_text: q.text })
        complete = () => event('message.complete', { text: '今天下午三点有一场设计评审。' })
        return
      }
      if (method === 'session.steer') {
        steers.push(q)
        return reply({ status: 'queued', text: q.text, execution_generation: 2, authority_epoch: 1 })
      }
      if (id != null) reply({})
    })
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(11000)
  const button = (name) => p.getByRole('button', { name, exact: true })
  const incoming = (events) => p.evaluate((events) => events.forEach((x) => window.incoming(x)), events)
  async function dial() {
    await button('语音聊天').click()
    await p.locator('.callStrip[data-engine="' + engine + '"][data-phase=聆听中]').waitFor()
    await button('显示字幕').click()
  }
  async function hang() {
    await button('挂断').click()
    await p.locator('.callStrip').waitFor({ state: 'hidden' })
    await p.waitForFunction(() =>
      window.streams.every((s) => s.getTracks().every((t) => t.readyState === 'ended')),
    )
  }
  const item = (name, call_id, args) => ({
    type: 'response.output_item.done',
    item: { type: 'function_call', status: 'completed', name, call_id, arguments: JSON.stringify(args) },
  })
  try {
    await p.evaluate(() => {
      const ctx = new AudioContext()
      window.streams = []
      window.outgoing = []
      window.frames = 0
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
        value: async () => {
          await ctx.resume()
          const dest = ctx.createMediaStreamDestination()
          window.streams.push(dest.stream)
          return dest.stream
        },
      })
      window.WebSocket = class {
        static OPEN = 1
        readyState = 1
        constructor(url, protocols) {
          window.incoming = (data) => this.onmessage?.({ data: JSON.stringify(data) })
          setTimeout(() => this.onopen?.(), 5)
        }
        send(raw) {
          const data = JSON.parse(raw)
          if (data.type === 'input_audio_buffer.append' || data.realtimeInput) {
            window.frames++
            return
          }
          window.outgoing.push(data)
          if (data.type === 'session.update') setTimeout(() => window.incoming({ type: 'session.updated' }), 15)
          if (data.setup) setTimeout(() => window.incoming({ setupComplete: {} }), 15)
        }
        close() {
          this.readyState = 3
          this.onclose?.({ code: 1000 })
        }
      }
      window.RTCPeerConnection = class extends EventTarget {
        iceGatheringState = 'complete'
        addTrack() {}
        createDataChannel() {
          const channel = new EventTarget()
          channel.readyState = 'open'
          channel.close = () => {}
          window.incoming = (data) =>
            channel.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) }))
          channel.send = (raw) => window.outgoing.push(JSON.parse(raw))
          return channel
        }
        createOffer() {
          return { sdp: 'offer\r\n', type: 'offer' }
        }
        setLocalDescription(desc) {
          this.localDescription = desc
        }
        setRemoteDescription() {
          window.incoming({ type: 'session.started', session: { id: 'rtc' } })
        }
        close() {}
      }
    })
    await p.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
    await p.getByPlaceholder('输入账号').fill('测试')
    await p.getByPlaceholder('输入密码').fill('demo')
    await button('登录').click()
    await p.locator('.thread').getByText('有什么需要我帮忙的？').waitFor()
    await button('语音聊天').click({ button: 'right' })
    await p.locator('.engineRow').filter({ hasText: 'Grok Voice' }).first().waitFor()
    await shot('live-engines')
    await p.keyboard.press('Escape')
    await dial()
    await p.waitForFunction(() => window.frames > 1)
    await incoming([{ type: 'conversation.item.input_audio_transcription.updated', transcript: '帮我查' }])
    await p.locator('.voiceLog').getByText('帮我查', { exact: true }).waitFor()
    const msg = {
      type: 'conversation.item.input_audio_transcription.completed',
      transcript: '帮我查一下今天的日程。',
      item_id: 'u1',
    }
    const ask = item('ask_hermes', 'task-1', { request: '查询日程' })
    await incoming([
      msg,
      { type: 'response.audio_transcript.delta', item_id: 'bot1', delta: '好的，' },
      { type: 'response.audio_transcript.delta', item_id: 'bot1', delta: '我来查一下。' },
      ask,
      ask,
    ])
    await p.locator('.thread').getByText('帮我查一下今天的日程。').waitFor()
    await p.locator('.voiceLog').getByText('帮我查一下今天的日程。', { exact: true }).waitFor()
    assert.equal(await p.locator('.voiceLog').getByText('帮我查', { exact: true }).count(), 0)
    assert.equal(tasks.length, 1)
    assert.equal(tasks[0].surface, 'voice-live')
    assert.match(tasks[0].voice_context, /查询日程/)
    await incoming([
      { type: 'response.created', response: { id: 'r0' } },
      { type: 'response.audio_transcript.delta', item_id: 'cut', delta: '这一句会被打断，后面的字不应保留。' },
      { type: 'response.audio.delta', item_id: 'cut', delta: Buffer.alloc(48000 * 8).toString('base64') },
    ])
    await p.locator('.callStrip[data-phase=正在说话]').waitFor()
    const before = await p.evaluate(() => window.frames)
    await p.waitForFunction((n) => window.frames > n, before)
    await incoming([
      { type: 'input_audio_buffer.speech_started' },
      { type: 'input_audio_buffer.speech_stopped' },
      { ...msg, item_id: 'u2', transcript: '只查下午就好。' },
      item('steer_hermes', 'adjust-1', { message: '只查下午就好。' }),
    ])
    await p.waitForFunction(() =>
      window.outgoing.some((e) => e.type === 'conversation.item.truncate' && e.item_id === 'cut'),
    )
    for (let i = 0; i < 50 && !steers.length; i++) await p.waitForTimeout(60)
    assert.equal(steers[0]?.execution_generation, 2)
    complete()
    await p.locator('.thread').getByText('今天下午三点有一场设计评审。').waitFor()
    await incoming([
      { type: 'response.done', response: { id: 'r0', status: 'cancelled' } },
      { type: 'response.created', response: { id: 'r1' } },
      { type: 'response.done', response: { id: 'r1', status: 'completed' } },
    ])
    await p.waitForFunction(() =>
      window.outgoing.some((e) => JSON.stringify(e).includes('今天下午三点有一场设计评审。')),
    )
    await incoming([
      {
        type: 'response.output_audio_transcript.delta',
        item_id: 'bot2',
        delta: '今天下午三点有一场设计评审。',
      },
    ])
    await p.locator('.voiceLog').getByText('今天下午三点有一场设计评审。').waitFor()
    await shot('live-speaking')
    await button('静音').click()
    await p.waitForTimeout(200)
    const frames = await p.evaluate(() => window.frames)
    await p.waitForTimeout(400)
    assert.equal(await p.evaluate(() => window.frames), frames)
    await button('取消静音').click()
    await p.waitForFunction((n) => window.frames > n, frames)
    await hang()
    const receipts = p.locator('.thread .callReceipt')
    await receipts.first().waitFor()
    assert.equal(await receipts.count(), 1)
    assert.match(await receipts.innerText(), /^语音聊天 · \d{2,}:[0-5]\d$/)
    assert.equal(await receipts.locator('button,[aria-expanded]').count(), 0)
    assert.equal(await p.locator('.voiceLog,.callPaper,.transcriptMenu').count(), 0)
    assert.equal(await p.locator('.thread').getByText('好的，我来查一下。').count(), 0)
    assert.equal(await p.locator('.thread').getByText('今天下午三点有一场设计评审。').count(), 1)
    assert.equal(await p.evaluate(() => typeof window.hermes.history), 'undefined')
    await shot('live-duration')
    for (engine of ['gemini-live', 'elevenlabs-live', 'gpt-live']) {
      await dial()
      await incoming([
        engine === 'gemini-live'
          ? { serverContent: { inputTranscription: { text: '你好' } } }
          : engine === 'gpt-live'
            ? { type: 'session.input_transcript.delta', delta: '你好', start_ms: 100, end_ms: 210 }
            : { ...msg, transcript: '你好' },
      ])
      await p.locator('.voiceLog').getByText('你好').waitFor()
      await hang()
    }
    assert.equal(await receipts.count(), 4)
    assert.ok((await receipts.allTextContents()).every((t) => /^语音聊天 · \d{2,}:[0-5]\d$/.test(t)))
    await p.reload()
    await p.locator('.thread').getByText('有什么需要我帮忙的？').waitFor()
    assert.equal(await receipts.count(), 0)
    assert.equal(starts.length, 4)
    assert.equal(starts.at(-1).sdp, 'offer\r\n')
    assert.deepEqual(ends, [{ engine: 'gpt-live', release_id: 'release-test' }])
    assert.equal(tasks.length, 1)
    assert.deepEqual(errors, [])
    console.log(
      'Four native transports, mic frames, mute, interim/final captions, single delegation, steer, duration-only notices, hangup and release OK',
    )
  } catch (e) {
    console.log({
      errors,
      engine,
      starts: starts.map((s) => s.engine),
      tasks,
      steers,
      ends,
      body: (await p.locator('body').innerText()).slice(-420),
    })
    await shot('live-failure')
    throw e
  } finally {
    for (const client of ws.clients) client.terminate()
    ws.close()
    http.close()
  }
}
if (import.meta.main) {
  const { page, shot, app, home } = await start()
  try {
    await checkLive(page, shot)
    assert.equal(existsSync(join(home, 'voice-calls')), false)
  } finally {
    await app.close()
  }
}
