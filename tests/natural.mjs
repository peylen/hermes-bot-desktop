import { start } from './helpers.mjs'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { once } from 'node:events'

import { readFileSync } from 'node:fs'
export async function checkNatural(p, shot, app) {
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const icon = readFileSync('build/icon.png')
  const fetched = new Set()
  let active = 0,
    maximum = 0
  const http = createServer((req, res) => {
    if (req.url.startsWith('/api/fs/download?')) {
      const file = new URL(req.url, 'http://localhost').searchParams.get('path')
      fetched.add(file)
      maximum = Math.max(maximum, ++active)
      res.setHeader('Content-Type', 'image/png')
      return setTimeout(() => {
        active--
        res.end(icon)
      }, 55)
    }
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

  let feed
  const query = '先用折线图展示上月走势，再分析下月趋势'
  const finding = '模拟数据中，上月由 100 升至 108，月中短暂回落。'
  const chart = '<h-card type="line" title="上月走势（示例）">月初|100;月中|96;月末|108</h-card>'
  const outlook = '下月若需求走弱，涨势可能放缓。'
  const submissions = []
  const history = Array.from({ length: 17 }, (_, i) => ({
    row_id: i + 1,
    role: 'assistant',
    text: 'MEDIA:/workspace/样例' + i + '.png',
  }))
  history.push({ role: 'assistant', row_id: 35, text: '[查阅示例](https://example.org/guide)' })
  server.on('connection', (ws) => {
    const send = (packet) => ws.send(JSON.stringify({ jsonrpc: '2.0', ...packet }))
    const event = (type, payload) =>
      send({
        method: 'event',
        params: { session_id: 'work', type, payload, execution_generation: submissions.length + 1 },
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
              display_name: '文件助手',
              ui_meta: { 'hermes-bot-desktop': { pinned: false } },
            },
          ],
        })
      if (method === 'session.list') return reply({ sessions: [{ id: 'work', title: 'Bot Chat' }] })
      if (method === 'session.resume')
        return reply({
          session_id: 'work',
          execution_generation: 1,
          revision: 1,
          messages: history,
          info: {},
        })
      if (method === 'prompt.submit') {
        submissions.push(q)
        if (q.text === '旧版网关' && q.api_text)
          return send({
            id,
            error: { code: 4000, message: 'invalid params for prompt.submit: api_text: extra field' },
          })
        reply({
          ref: { session_id: 'work' },
          admission_id: 'test' + submissions.length,
          status: 'started',
          submission_id: q.submission_id,
        })
        const turn_id = 'turn' + submissions.length
        event('message.start', { turn_id, user_submission_id: q.submission_id, user_text: q.text })
        if (q.text === '登记资料') {
          const actions = ['我来填写已确认的注册邮箱。','邮箱已填入，我来点击 Continue。','我来确认是否进入验证页。','按钮没有响应，我来用键盘焦点提交。']
          for (const [segment, text] of actions.entries()) {
            event('message.delta', { turn_id, segment, offset: 0, text })
            event('message.interim', { turn_id, segment, text, already_streamed: true })
            event('tool.start', { tool_id: String(segment), name: 'browser_click' })
            event('tool.complete', { tool_id: String(segment), name: 'browser_click' })
          }
          event('message.interim', { turn_id, segment: 4, text: '资料已提交，等待审核。' })
          event('tool.start', { tool_id: 'review', name: 'browser_snapshot' })
          feed = () => {
            event('tool.complete', { tool_id: 'review', name: 'browser_snapshot' })
            event('message.complete', { turn_id, segment: 5, text: '审核通过，登记完成。' })
          }
          return
        }
        if (q.text === query) {
          const previous = { turn_id, tool_id: 'prices', name: 'web_search', args: { query: '历史行情' } }
          const next = { turn_id, tool_id: 'news', name: 'web_search', args: { query: '市场消息' } }
          event('tool.start', previous)
          event('tool.complete', previous)
          const text = finding + '\n' + chart
          event('message.delta', { turn_id, segment: 0, offset: 0, text })
          event('message.interim', { turn_id, segment: 0, already_streamed: true, text })
          event('tool.start', next)
          // No forecast exists until the first result and chart are visibly delivered.
          feed = () => {
            event('tool.complete', next)
            event('message.delta', { turn_id, segment: 1, offset: 0, text: outlook })
            event('message.complete', { turn_id, text: outlook })
          }
          return
        }
        if (q.text === '状态同步') {
          const text = '我来调回保活。'
          const frames = [
            ['message.delta', { segment: 0, offset: 0, text }],
            ['message.interim', { segment: 0, already_streamed: true, text }],
            ['tool.start', { name: 'terminal', tool_id: 't' }],
            ['tool.complete', { name: 'terminal', tool_id: 't' }],
            ['message.delta', { segment: 1, offset: 0, text: '调回保活' }],
            ['message.complete', { segment: 1, text: '调回保活完成。' }],
          ]
          feed = () => {
            const [type, payload] = frames.shift()
            event(type, { turn_id, ...payload })
          }
          return event('reasoning.delta', { turn_id })
        }
        if (q.text === '精细进度' || q.text === '智能进度' || q.text === '简写回退') {
          const start = { tool_id: 'audit', name: 'read_file', args: { path: '/home/private/四月账单.xlsx' } }
          if (q.text !== '简写回退') {
            const text = '好的，我来核对支出。'
            event('message.delta', { turn_id, segment: 0, offset: 0, text })
            event('message.interim', { turn_id, segment: 0, already_streamed: true, text })
          }
          event('tool.start', start)
          if (q.text === '智能进度') {
            const complete = (name, args, result, duration_s) =>
              event('tool.complete', { name, args, result, duration_s, tool_id: name })
            complete('terminal', { command: 'git status --short' }, { exit_code: 0 }, 0.47)
            complete(
              'process_manage',
              { action: 'log' },
              { error: 'Permission denied /secret/private-path' },
              0.9,
            )
            complete('search_files', { pattern: 'invoice_total', path: 'src' }, { match_count: 8 }, 0.6)
            complete(
              'patch',
              { path: 'src/invoices.ts' },
              { success: true, diff: '--- a\n+++ b\n-const rate = 1\n+const rate = 2\n+token = hiddenTest' },
              0.31,
            )
            complete('execute_code', { code: 'print(123)\nprint(456)' }, { exit_code: 0 }, 3.12)
            complete('skill_view', { name: 'spreadsheet' }, { success: true }, 0.9)
          }
          event('tool.progress', { tool_id: 'audit', name: 'read_file', message: '核对第 2 页', percent: 51 })
          feed = () => {
            event('tool.complete', { ...start, duration_s: 2.1 })
            event('message.complete', { turn_id, segment: 1, text: '核对完毕。' })
          }
          return
        }
        if (q.text === '打包发我') {
          event('message.delta', { turn_id, segment: 0, text: '好，我把清单打个包。', offset: 0 })
          event('message.interim', {
            turn_id,
            segment: 0,
            text: '好，我把清单打个包。',
            already_streamed: true,
          })
          return setTimeout(
            () =>
              event('message.complete', {
                turn_id,
                text: 'MEDIA:/workspace/资料.zip\n发过去了，里面有一份清单。\n\n还需要一份 PDF 吗？',
              }),
            290,
          )
        }
        if (q.text === '查一下今天北京的天气怎么样') {
          feed = () =>
            event('message.complete', { turn_id, text: '我查一下北京时间和今天市区的气温、降水、风力。' })
          event('message.delta', {
            turn_id,
            offset: 0,
            text: '我查一下北京时间和今天市区的气温、降水、风力。',
          })
          event('reasoning.delta', { text: 'test' })
          return
        }
        if (q.text === '展示不同消息') {
          let raw = ''
          feed = (text) => {
            if (text == null) return event('message.complete', { turn_id, text: raw })
            event('message.delta', { turn_id, text, offset: raw.length, segment: 0 })
            raw += text
          }
          return feed('资料已整理完成。')
        }
        if (q.text === '每天早上九点整理项目进度') {
          event('message.interim', { turn_id, text: '收到，我先核对一下已有的计划，避免重复提醒。' })
          const saved = { success: true, job_id: 'abc123', name: '项目进度早报', schedule: '每天 09:00' }
          const payload = {
            name: 'cronjob_manage',
            tool_id: 'schedule',
            args: { action: 'create' },
            result: saved,
          }
          event('tool.complete', payload)
          event('tool.complete', payload)
          return event('message.complete', {
            turn_id,
            text: '已经安排好了。每天早上九点，我会把项目进度整理成一条消息发到这里。\n\n**早报重点**\n\n- 昨天完成了什么\n- 哪些问题需要你来决定\n- 今天最值得先处理的三件事',
          })
        }
        if (q.text === '排版')
          return event('message.complete', {
            turn_id,
            text: '# 使用说明\n\n先选好日期，再导出。\n\n## 第一步\n\n> [!TIP]\n> 可以只选一个月。\n\n## 第二步\n\n|格式|用途|\n|---|---|\n|PDF|打印|\n|CSV|分析|\n\n::preview{file="/tmp/sample.html"}',
          })
        return event('message.complete', { turn_id, text: '收到' + q.text })
      }
      if (id != null) reply({})
    })
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  p.setDefaultTimeout(14000)
  const button = (name) => p.getByRole('button', { name, exact: true })
  const editor = p.locator('.ProseMirror')
  const submit = async (text) => {
    await editor.fill(text)
    await button('发送').click()
  }
  try {
    await app?.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1290, 822))
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await p.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
    await p.getByPlaceholder('输入账号').fill('演示')
    await p.getByPlaceholder('输入密码').fill('demo')
    await button('登录').click()
    await p.locator('.thread').getByText('查阅示例').waitFor()
    await p.locator('.nameplate').click()
    await button('资料库').click()
    await p.waitForFunction(
      () => [...document.querySelectorAll('.libraryRow img')].filter((e) => e.naturalWidth).length === 17,
    )
    assert.equal(fetched.size, 17)
    assert.deepEqual(await p.locator('.libraryTab').allTextContents(), ['全部', '媒体', '网页'])
    await shot('natural-media')
    await p.locator('[data-tip="收起详情"]').click()
    await editor.fill('第一行')
    await editor.evaluate((el) => {
      window.transitions = []
      el.closest('.write').addEventListener('transitionrun', (e) => window.transitions.push(e.propertyName))
    })
    await editor.press('End')
    await editor.press('Shift+Enter')
    await p.waitForFunction(() => window.transitions.includes('height'))
    await p.waitForFunction(() => document.querySelector('.composeWrap').getBoundingClientRect().height > 56)
    const height = () => p.locator('.composeWrap').evaluate((el) => el.getBoundingClientRect().height)
    assert.ok((await height()) > 56)
    await editor.fill('连续自动换行'.repeat(42))
    await p.waitForFunction(() => document.querySelector('.composeWrap').getBoundingClientRect().height > 91)
    console.log('wrapped height', await height())
    await submit('打包发我')
    await p.locator('.thread').getByText('还需要一份 PDF 吗？').waitFor()
    assert.equal(await p.locator('.thread').getByText('好，我把清单打个包。').count(), 0)
    const rows = await p.locator('.line.bot .bubble').allTextContents()
    assert.ok(rows.at(-3).includes('资料.zip'), JSON.stringify(rows.slice(-4)))
    assert.ok(rows.at(-2).includes('发过去了'))
    assert.equal(submissions[0].text, '打包发我')
    assert.ok(submissions[0].api_text.startsWith('打包发我'))
    await p.waitForFunction(() => {
      const el = document.querySelector('.scroll')
      return el.scrollHeight - el.scrollTop - el.clientHeight < 5
    })
    assert.ok(maximum <= 4)
    await shot('natural-chat')
    await submit('排版')
    await p.locator('.fileMain').filter({ hasText: 'sample.html' }).waitFor()
    await p.locator('.callout[data-tone="TIP"]').waitFor()
    assert.equal(await p.locator('.thread .richTable').count(), 1)
    await shot('natural-format')
    await p.evaluate(() => {
      window.rawPaths = []
      new MutationObserver(() => {
        const text = document.querySelector('.thread')?.innerText ?? ''
        if (/MEDIA:|::preview|\/opt\/demo\//.test(text)) window.rawPaths.push(text.slice(-240))
      }).observe(document.querySelector('.thread'), { childList: true, subtree: true, characterData: true })
    })
    await submit('展示不同消息')
    const first = p.locator('.line.bot .bubble').filter({ hasText: '资料已整理完成。' })
    await first.waitFor()
    await first.evaluate((el) => (window.introBubble = el))
    feed('\n\n## 资料预览\n先看这个页面。\n::pre')
    await p.waitForTimeout(330)
    feed('view{file="/opt/demo/fruit.html"}\n')
    await p.locator('.fileMain').filter({ hasText: 'fruit.html' }).waitFor()
    feed('\n## 图片\nMED')
    await p.waitForTimeout(350)
    feed('IA:/opt/demo/orange')
    await p.waitForTimeout(350)
    feed('.png\nMEDIA:/opt/demo/apple.png\n')
    await p.locator('.pairedMedia img').first().waitFor()
    feed('\nMEDIA:/opt/demo/test.zip\n\n压缩包里有两张图片。')
    await p.locator('.fileMain').filter({ hasText: 'test.zip' }).waitFor()
    await p.locator('.thread').getByText('压缩包里有两张图片。').waitFor()
    await button('停止').waitFor()
    await shot('live-before-complete')
    const before = await p.locator('.line.bot .bubble').allTextContents()
    feed(null)
    await button('停止').waitFor({ state: 'hidden' })
    assert.deepEqual(await p.locator('.line.bot .bubble').allTextContents(), before)
    assert.ok(await first.evaluate((el) => el === window.introBubble))
    assert.deepEqual(await p.evaluate(() => window.rawPaths), [])
    console.log('Live boundaries, split attachment markers, paired media and no final reflow passed')
    await submit('每天早上九点整理项目进度')
    await p.locator('.thread').getByText('早报重点', { exact: true }).waitFor()
    const notice = p.locator('.routineNotice')
    assert.equal(await notice.count(), 1)
    assert.ok((await notice.innerText()).includes('项目进度早报'))
    const text = await p.locator('.thread').innerText()
    assert.ok(!text.includes('先核对一下已有的计划'))
    assert.ok(text.indexOf('已创建 例行任务') < text.indexOf('已经安排好了'))
    assert.equal(
      await p.locator('.line.bot .bubble').filter({ hasText: '已经安排好了' }).locator('li').count(),
      3,
    )
    await shot('routine-receipt')
    await submit('查一下今天北京的天气怎么样')
    const weather = p.locator('.bubble').filter({ hasText: '我查一下北京时间和今天市区的气温、降水、风力。' })
    await weather.waitFor()
    await p.locator('.activity.running').filter({ hasText: '分析任务' }).waitFor()
    assert.equal(await p.locator('.streamHead').count(), 0)
    assert.equal(await weather.evaluate((el) => getComputedStyle(el, '::after').animationName), 'none')
    await button('停止').waitFor()
    await shot('weather-no-glow')
    feed()
    await button('停止').waitFor({ state: 'hidden' })
    console.log('Weather reply has no glow while analysis continues')
    const status = p.locator('.activity.running .activityText')
    const preview = p.locator('.rosterRow.chosen .rowText > span')
    const synced = async (expected) => {
      await status.filter({ hasText: expected }).waitFor()
      assert.equal(await status.innerText(), expected)
      assert.equal(await preview.innerText(), expected)
    }
    const startCount = submissions.length
    await submit(query)
    await synced('正在查询市场消息')
    assert.equal(submissions.at(-1).text, query)
    assert.match(submissions.at(-1).api_text, /每个阶段最多一条/)
    assert.match(submissions.at(-1).api_text, /说过的内容不重复/)
    assert.doesNotMatch(submissions.at(-1).api_text, /先给结论/)
    const result = p.locator('.line.bot .bubble').filter({ hasText: finding })
    const graph = p.locator('.thread .messageViz').filter({ hasText: '上月走势' })
    await result.waitFor()
    await graph.waitFor()
    await graph.evaluate(el => { window.firstChart = el })
    await button('停止').waitFor()
    assert.ok(!(await p.locator('.thread').innerText()).includes(outlook))
    await shot('first-result-before-forecast')
    feed()
    await p.locator('.line.bot .bubble').filter({ hasText: outlook }).waitFor()
    await button('停止').waitFor({ state: 'hidden' })
    assert.equal(await result.count(), 1)
    assert.ok(await graph.evaluate(el => el === window.firstChart))
    assert.equal(submissions.length, startCount + 1)
    console.log('Verified first result and chart before the next tool finished, single submission')
    await submit('状态同步')
    await synced('分析任务')
    feed()
    await synced('正在思考')
    feed()
    await synced('正在思考')
    await status.click()
    await p.locator('.activity.running [aria-label="结束"]').waitFor()
    await shot('activity-synced')
    feed()
    await synced('正在执行命令')
    feed()
    await synced('正在思考')
    feed()
    await synced('正在输入…')
    feed()
    await status.waitFor({ state: 'detached' })
    assert.equal(await preview.innerText(), '调回保活完成。')
    console.log(
      'Chat and sidebar synchronized during analysis, typing, interim, tool, restart and completion',
    )
    const mode = p.getByRole('combobox', { name: '工作状态' })
    await submit('精细进度')
    await status.filter({ hasText: '正在读取「四月账单.xlsx」' }).waitFor()
    assert.ok(!submissions.at(-1).api_text?.includes('[单聊工作状态]'))
    assert.equal(await p.locator('.activity.running .activityPercent').innerText(), '51%')
    await shot('activity-detailed')
    await p.keyboard.press('Control+,')
    await mode.scrollIntoViewIfNeeded()
    assert.equal(await mode.innerText(), '精细')
    await mode.click()
    await p.getByRole('option', { name: '智能' }).click()
    await p.getByText(/优先显示简短的工作目的/).waitFor()
    await shot('activity-prefs')
    await p.keyboard.press('Escape')
    await status.filter({ hasText: '正在核对支出' }).waitFor()
    feed()
    await button('停止').waitFor({ state: 'hidden' })
    const count = submissions.length
    await submit('智能进度')
    await status.filter({ hasText: '正在核对支出' }).waitFor()
    assert.equal(submissions.length, count + 1)
    assert.equal(submissions.at(-1).text, '智能进度')
    assert.match(submissions.at(-1).api_text, /单聊工作状态/)
    assert.equal(await p.locator('.activity.running button').innerText(), '正在核对支出')
    assert.equal(await p.locator('.rosterRow.chosen .rowText > span').innerText(), '正在核对支出')
    assert.ok(!(await p.locator('.thread').innerText()).includes('[单聊工作状态]'))
    await shot('activity-smart')
    const live = p.locator('.activity.running')
    const fold = live.locator(':scope > .activityFold')
    await fold.evaluate((el) => {
      window.foldRuns = []
      el.addEventListener('transitionrun', (e) => {
        if (e.target === el) window.foldRuns.push(e.propertyName)
      })
    })
    await status.click()
    await p.locator('.activity.running ol').getByText('核对第 2 页').waitFor()
    await shot('steps-expanded')
    const labels = await live.locator('.stepCopy > span').allTextContents()
    assert.ok(labels.includes('核对支出 · 读取「四月账单.xlsx」'))
    assert.ok(labels.includes('查看仓库状态 · git status'))
    assert.ok(labels.every((v) => Array.from(v).length <= 30))
    assert.ok((await p.evaluate(() => window.foldRuns)).includes('grid-template-rows'))
    const failed = live.locator('[data-failed] .stepRow')
    await failed.click()
    await live.getByText('没有访问权限').waitFor()
    const edited = live.locator('button.stepRow').filter({ hasText: 'invoices.ts' })
    await edited.click()
    await live.getByText('+const rate = 2', { exact: true }).waitFor()
    assert.doesNotMatch(await live.textContent(), /hiddenTest|private-path/)
    await shot('step-evidence')
    await status.click()
    await fold.waitFor({ state: 'hidden' })
    assert.equal(await fold.evaluate((el) => el.getBoundingClientRect().height), 0)
    await status.evaluate((el) => {
      el.click()
      setTimeout(() => el.click(), 45)
      setTimeout(() => el.click(), 85)
    })
    await fold.waitFor()
    await p.waitForTimeout(350)
    assert.ok((await fold.boundingBox()).height > 100)
    feed()
    await button('停止').waitFor({ state: 'hidden' })
    const final = p.locator('.activity:not(.running)').last()
    await final.locator('ol').waitFor()
    await p.emulateMedia({ reducedMotion: 'reduce' })
    await final.locator('.activityToggle').click()
    assert.equal(
      await final.locator(':scope > .activityFold').evaluate((el) => el.getBoundingClientRect().height),
      0,
    )
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    console.log('Step list captions, motion, rapid reversal, details, redaction and completion passed')
    await submit('简写回退')
    await status.filter({ hasText: '正在读取四月账单' }).waitFor()
    assert.ok(Array.from(await status.innerText()).length <= 8)
    feed()
    await button('停止').waitFor({ state: 'hidden' })
    await p.keyboard.press('Control+,')
    assert.equal(await mode.innerText(), '智能')
    await mode.click()
    await p.getByRole('option', { name: '精细' }).click()
    await p.keyboard.press('Escape')
    console.log('Detailed, smart, fallback, switching, current tool and prompt isolation passed')
    const beforeRegistration = await p.locator('.line.bot .bubble').count()
    await submit('登记资料')
    await p.locator('.bubble').getByText('资料已提交，等待审核。').first().waitFor()
    assert.equal(await p.locator('.line.bot .bubble').count(), beforeRegistration + 1)
    await shot('milestone-in-progress')
    feed()
    await button('停止').waitFor({ state: 'hidden' })
    assert.equal(await p.locator('.line.bot .bubble').count(), beforeRegistration + 2)
    assert.doesNotMatch(await p.locator('.thread').innerText(), /填写已确认的注册邮箱|我来点击 Continue|我来确认是否进入验证页|键盘焦点提交/)
    await submit('旧版网关')
    await p.locator('.thread').getByText('收到旧版网关').waitFor()
    assert.equal(submissions.at(-1).submission_id, submissions.at(-2).submission_id)
    assert.equal(submissions.at(-1).api_text, undefined)
    await p.keyboard.press('Control+,')
    await p.getByText('自然分段回复', { exact: true }).click()
    await p.keyboard.press('Escape')
    await submit('普通模式')
    await p.locator('.thread').getByText('收到普通模式').waitFor()
    assert.equal(submissions.at(-1).api_text, undefined)
    assert.deepEqual(errors, [])
    console.log(
      'Remote posters',
      fetched.size,
      'peak simultaneous downloads including visible chat',
      maximum,
      'input animation, reply flow, callouts, fallback and preference passed',
    )
  } catch (e) {
    console.log((await p.locator('body').innerText()).slice(-500))
    await shot('natural-failure')
    throw e
  } finally {
    for (const client of server.clients) client.terminate()
    server.close()
    http.close()
  }
}
if (import.meta.main) {
  const { app, page, shot } = await start()
  try {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].showInactive())
    await checkNatural(page, shot, app)
  } finally {
    await app.close()
  }
}
