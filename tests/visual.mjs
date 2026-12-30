import { start } from './helpers.mjs'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { once } from 'node:events'
import assert from 'node:assert/strict'

const http = createServer((req, res) => {
  res.setHeader('Content-Type', 'application/json')
  if (req.url === '/api/auth/providers')
    return res.end('{"providers":[{"name":"basic","supports_password":true}]}')
  if (req.url === '/auth/password-login') {
    res.setHeader('set-cookie', 'hermes_session_at=fixture; Path=/; HttpOnly')
    return res.end('{"ok":true}')
  }
  if (req.url === '/api/auth/ws-ticket') return res.end('{"ticket":"test"}')
  res.writeHead(404)
  res.end('{}')
})
const ws = new WebSocketServer({ server: http })
const received = [],
  history = []
let resumes = 0
const sample = '<h-card type="bar" title="候补人数" unit="人">周四|32;周五|56;周六|125;周日|68</h-card>'
const weather =
  '<h-card type="weather" title="杭州 · 未来四天">周四|小雨|17|21;周五|多云|18|24;周六|晴|18|26;周日|阴|17|23</h-card>'
const table =
  '<h-card type="table" title="各项目支出">项目|金额|负责人;差旅费|1600|小王;会议|900|小李;设备|2800|小陈;软件|750|小江;租金|6000|小张;运输|280|小何;餐费|340|小董</h-card>'
const agenda = '<h-card type="list" title="周六日程">09:30|设计评审|一楼会议室;14:30|看展|记得带票</h-card>'
let tail
ws.on('connection', (socket) => {
  const send = (packet) => socket.send(JSON.stringify({ jsonrpc: '2.0', ...packet }))
  send({ method: 'event', params: { type: 'gateway.ready', payload: { session_authority: true } } })
  socket.on('message', (raw) => {
    const { id, method, params: q } = JSON.parse(raw.toString())
    const reply = (result) => send({ id, result })
    if (method === 'profiles.list')
      return reply({
        profiles: [
          {
            name: 'default',
            display_name: '数据助手',
            ui_meta: { 'hermes-bot-desktop': { pinned: false, color: '#08bca7', role: 5 } },
          },
        ],
      })
    if (method === 'groups.capabilities')
      return reply({ methods: ['groups.list', 'groups.log', 'groups.send'] })
    if (method === 'groups.list')
      return reply({
        rooms: [
          {
            room_id: 'team',
            name: '周末活动',
            members: [
              { profile: 'default', handle: 'default' },
              { profile: 'design', handle: 'design' },
            ],
            revision: 1,
          },
        ],
      })
    if (method === 'groups.log')
      return reply({
        cursor: 2,
        events: q.since_seq
          ? []
          : [
              {
                event_id: 'question',
                kind: 'message.user',
                actor: { id: 'desktop' },
                payload: { text: '@default 哪天候补最多？' },
              },
              {
                event_id: 'response',
                kind: 'message.member',
                actor: { id: 'default', profile: 'default', display_name: '数据助手' },
                payload: { text: '周六最多，125 人。\n' + sample },
              },
            ],
      })
    if (method === 'session.list') return reply({ sessions: [{ id: 'fixture', title: 'Bot Chat' }] })
    if (method === 'session.resume') {
      resumes++
      return reply({
        session_id: 'fixture',
        revision: 1,
        execution_generation: received.length + 1,
        info: {},
        messages: history,
      })
    }
    if (method === 'prompt.submit') {
      received.push(q)
      const gen = received.length + 1,
        turn_id = 'v' + gen
      const event = (type, payload) =>
        send({
          method: 'event',
          params: {
            session_id: 'fixture',
            execution_generation: gen,
            type,
            payload: { turn_id, ...payload },
          },
        })
      reply({
        ref: { session_id: 'fixture' },
        admission_id: 'a' + gen,
        status: 'started',
        submission_id: q.submission_id,
        execution_generation: gen,
      })
      event('message.start', { user_submission_id: q.submission_id, user_text: q.text })
      const done = (text) => {
        history.push(
          { role: 'user', content: q.text, row_id: history.length + 1 },
          { role: 'assistant', content: text, row_id: history.length + 2 },
        )
        event('message.complete', { text })
      }
      if (q.text === '哪天候补最多？') {
        const header = '周六最多，125 人。\n'
        const one = header + sample.slice(0, 29)
        event('message.delta', { offset: 0, text: one })
        tail = () => {
          event('message.delta', { offset: one.length, text: sample.slice(29) })
          tail = () => done(header + sample)
        }
        return
      }
      if (q.text === '未来四天天气') return done(weather)
      if (q.text === '列一下项目支出') return done(table)
      if (q.text === '本周日程') return done(agenda)
      if (q.text === '安全测试')
        return done('<h-card type="list" onclick="alert(1)">a|<img src=x onerror="alert(2)"></h-card>')
      return done(sample)
    }
    if (id != null) reply({})
  })
})
http.listen(0, '127.0.0.1')
await once(http, 'listening')
let { app, page: p, shot, errors, home } = await start()
p.setDefaultTimeout(14000)
const btn = (name, root = p) => root.getByRole('button', { name, exact: true })
const editor = p.locator('.ProseMirror')
const post = async (text) => {
  await btn('停止').waitFor({ state: 'hidden' })
  await editor.fill(text)
  await editor.press('Enter')
  await p.locator('.line.user').getByText(text, { exact: true }).waitFor()
}
const checkSize = async () => {
  const geometry = await p.locator('.messageViz').evaluateAll((cards) =>
    cards.map((el) => {
      const r = el.getBoundingClientRect(),
        t = el.closest('.thread').getBoundingClientRect()
      return {
        width: r.width,
        height: r.height,
        overflow: el.scrollWidth - el.clientWidth,
        inside: r.x >= t.x - 1 && r.right <= t.right + 1,
      }
    }),
  )
  console.log(geometry)
  assert.ok(
    geometry.length &&
      geometry.every((g) => g.width >= 210 && g.inside && g.overflow <= 1 && g.height <= 480),
  )
}
try {
  await app.evaluate(({ BrowserWindow, clipboard }) => {
    BrowserWindow.getAllWindows()[0].setContentSize(1042, 818)
    clipboard.writeText = (t) => {
      globalThis.visualCopy = t
    }
  })
  await p.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
  await p.getByPlaceholder('输入账号').fill('测试')
  await p.getByPlaceholder('输入密码').fill('fixture')
  await p.locator('.remember input').uncheck()
  await btn('登录').click()
  await p.locator('.nameplate').waitFor()
  await btn('更多操作').click()
  const toggle = p.getByRole('switch', { name: '可视化消息模式' })
  assert.equal(await toggle.getAttribute('aria-checked'), 'false')
  await shot('viz-switch')
  await toggle.click()
  await post('哪天候补最多？')
  await p.locator('.vcPending').waitFor()
  assert.doesNotMatch(await p.locator('.thread').innerText(), /h-card|type="bar"/)
  assert.ok(received[0].api_text.includes('<h-card'))
  assert.equal(received[0].text, '哪天候补最多？')
  tail()
  const chart = p.locator('.vc-bar').first()
  await chart.waitFor()
  assert.equal(await chart.locator('.vcBar').count(), 4)
  await chart.locator('.vcPoint').first().click()
  assert.match(await chart.locator('.vcDetail').innerText(), /32人/)
  await btn('折线图', chart).click()
  await chart.locator('.vcPlot polyline').waitFor()
  tail()
  await btn('停止').waitFor({ state: 'hidden' })
  assert.equal(await chart.locator('.vcPlot polyline').count(), 1)
  await btn('数据表', chart).click()
  assert.equal(await chart.locator('tbody tr').count(), 4)
  await btn('柱状图', chart).click()
  await post('未来四天天气')
  const forecast = p.locator('.vc-weather')
  await forecast.getByRole('button', { name: /周六 晴/ }).click()
  assert.match(await forecast.locator('.vcForecast').innerText(), /18° – 26°/)
  await btn('切换到华氏度').click()
  assert.match(await forecast.locator('.vcForecast').innerText(), /64° – 79°/)
  await btn('切换到摄氏度').click()
  await p.mouse.move(25, 38)
  await checkSize()
  await shot('viz-dark')
  await p.evaluate(() => {
    localStorage.setItem('hermesbot.theme', 'light')
    window.dispatchEvent(new Event('bot-theme'))
  })
  await p.locator('html[data-theme="light"]').waitFor()
  await shot('viz-light')
  await p.locator('.nameplate').click()
  await p.waitForTimeout(600)
  await p.mouse.move(15, 42)
  await checkSize()
  await shot('viz-narrow')
  await p.locator('[data-tip="收起详情"]').click()
  await p.locator('.right').waitFor({ state: 'detached' })
  await post('列一下项目支出')
  const grid = p.locator('.vc-table').last()
  await btn('金额', grid).click()
  assert.equal(await grid.locator('tbody td').first().innerText(), '运输')
  await btn('复制表格', grid).click()
  assert.match(await app.evaluate(() => globalThis.visualCopy), /运输\t280/)
  await btn('下一页', grid).click()
  assert.equal(await grid.locator('tbody td').first().innerText(), '租金')
  await btn('上一页', grid).click()
  await post('本周日程')
  await p.locator('.vcList button').first().click()
  await p.locator('.vcMore[aria-hidden="false"]').getByText('一楼会议室').waitFor()
  await p.mouse.move(15, 42)
  await shot('viz-table')
  await checkSize()
  await post('安全测试')
  await p.locator('.visualPlain').filter({ hasText: 'onerror' }).waitFor()
  assert.equal(await p.locator('.visualPlain img,.messageViz script,.messageViz iframe').count(), 0)
  await p.keyboard.press('Control+,')
  const option = p.locator('.prefs .option').filter({ hasText: '可视化消息模式' })
  await option.scrollIntoViewIfNeeded()
  assert.equal(await option.getAttribute('aria-pressed'), 'true')
  await shot('viz-prefs')
  await option.click()
  await p.keyboard.press('Escape')
  await option.waitFor({ state: 'hidden' })
  assert.equal(await p.locator('.messageViz').count(), 4)
  await btn('切换到华氏度').click()
  await btn('切换到摄氏度').click()
  await post('普通回答')
  await btn('停止').waitFor({ state: 'hidden' })
  await p.locator('.visualPlain').filter({ hasText: '候补人数' }).waitFor()
  assert.equal(await p.locator('.messageViz').count(), 4)
  assert.ok(!received.at(-1).api_text?.includes('<h-card'))
  await post('用可视化消息展示候补人数')
  await p.locator('.vc-bar').nth(1).waitFor()
  assert.equal(await p.locator('.messageViz').count(), 5)
  assert.ok(received.at(-1).api_text.includes('<h-card'))
  assert.equal(await p.evaluate(() => localStorage.getItem('hermesbot.visual')), 'off')
  assert.equal(received.length, 7)
  const previous = resumes
  await p.locator('[data-bot-id="room:team"] .rosterRow').click()
  await p.locator('.groupChat .messageViz').waitFor()
  assert.equal(await p.locator('.groupChat .sender').count(), 1)
  assert.equal(await p.locator('.groupChat .speakerFace').count(), 1)
  const offset = await p
    .locator('.groupChat .bubble')
    .evaluateAll((els) => els.filter((el) => el.closest('.bot')).map((el) => el.getBoundingClientRect().left))
  assert.equal(offset.length, 2)
  assert.ok(Math.abs(offset[0] - offset[1]) < 1, JSON.stringify(offset))
  await p.mouse.move(24, 42)
  await checkSize()
  await shot('viz-group')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await btn('折线图').click()
  await p.locator('.vcPlot polyline').waitFor()
  await btn('柱状图').click()
  await p.locator('.vcBar').first().waitFor()
  assert.equal(
    await p
      .locator('.vcBar')
      .first()
      .evaluate((el) => el.getAnimations().length),
    0,
  )
  await p.locator('[data-bot-id="default"] .rosterRow').click()
  await p.locator('.vc-bar').nth(1).waitFor()
  await p.locator('.nameplate[aria-busy="false"]').waitFor()
  assert.ok(resumes > previous)
  assert.equal(await p.locator('.messageViz').count(), 5)
  await p.locator('.visualPlain').filter({ hasText: '候补人数' }).waitFor()
  await btn('折线图', chart).click()
  await chart.locator('.vcPlot polyline').waitFor()
  assert.deepEqual(errors, [])
  await app.close()
  const restarted = await start(home)
  app = restarted.app
  p = restarted.page
  shot = restarted.shot
  await p.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
  await p.getByPlaceholder('输入账号').fill('测试')
  await p.getByPlaceholder('输入密码').fill('fixture')
  await btn('登录').click()
  await p.locator('.vc-bar').nth(1).waitFor()
  await p.locator('.visualPlain').filter({ hasText: '候补人数' }).waitFor()
  assert.equal(await p.evaluate(() => localStorage.getItem('hermesbot.visual')), 'off')
  assert.equal(await p.locator('.messageViz').count(), 5)
  await btn('折线图', p.locator('.vc-bar').last()).click()
  await p.locator('.vcPlot polyline').waitFor()
  assert.equal(received.length, 7)
  assert.deepEqual(restarted.errors, [])
  console.log('Visual mode, streaming, controls, safety, themes, one-shot and full process restart OK')
} catch (e) {
  await shot('viz-failed')
  throw e
} finally {
  await app.close()
  for (const client of ws.clients) client.terminate()
  ws.close()
  http.close()
}
