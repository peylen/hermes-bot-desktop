import { start } from './helpers.mjs'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { once } from 'node:events'

export async function checkControls(p) {
  const errors = []
  p.on('pageerror', (error) => errors.push(error.message))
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

  const submissions = []
  const requests = [],
    sid = 'bot-chores',
    profile = 'chores',
    epoch = 'replay-chores'
  let generation = 14,
    sequence = 0,
    client,
    pending,
    running = false,
    mode = '',
    resumes = 0,
    groupAction,
    groupWorking = false
  const job = { job_id: 'water', name: '喝水提醒', schedule: '每天 22:00', enabled: true }
  let jobs = [],
    holdList = false,
    releaseList
  const changed = () =>
    client.send(
      JSON.stringify({ jsonrpc: '2.0', method: 'event', params: { type: 'cron.changed', payload: {} } }),
    )
  const history = [{ role: 'assistant', text: '杂活任务就绪' }]
  const push = (type, payload = {}, extra = {}) =>
    client.send(
      JSON.stringify({
        jsonrpc: '2.0',
        method: 'event',
        params: {
          session_id: sid,
          replay_epoch: epoch,
          seq: ++sequence,
          execution_generation: generation,
          type,
          payload,
          ...extra,
        },
      }),
    )
  const begin = () => {
    generation++
    running = true
    push('message.start', { turn_id: 't' + generation })
    push('message.delta', {
      text: generation === 15 ? '已准备好喝水提醒，请确认保存。' : '正在执行' + generation,
    })
  }
  const ask = (id = 'confirm-' + generation) => {
    pending = { kind: 'approval', prompt_id: id, choices: ['once', 'deny'], command: 'cronjob_manage ' + id }
    if (generation === 15) {
      pending.command = '<cronjob_manage> (schedule "喝水提醒")'
      pending.description = '每天 22:00 提醒喝水，发送到当前聊天。'
    }
    push('approval.request', pending)
  }
  const finish = (text) => {
    running = false
    pending = undefined
    history.push({ role: 'assistant', text })
    push('message.complete', { text })
  }
  server.on('connection', (ws) => {
    client = ws
    const send = (packet) => ws.send(JSON.stringify({ jsonrpc: '2.0', ...packet }))
    send({ method: 'event', params: { type: 'gateway.ready', payload: { session_authority: true } } })
    ws.on('message', (raw) => {
      const { id, method, params: p } = JSON.parse(String(raw))
      const reply = (result) => send({ id, result })
      const stale = () =>
        send({
          id,
          error: {
            code: -32000,
            message: 'stale_generation',
            data: { reason: 'stale_generation', execution_generation: generation },
          },
        })
      if (method === 'cron.manage') {
        assert.equal(p.profile, profile)
        if (p.action === 'list') {
          assert.equal(p.include_disabled, true)
          const data = { jobs, scoped: profile }
          if (holdList) {
            holdList = false
            releaseList = () => reply(data)
            return
          }
          return reply(data)
        }
        if (p.action === 'add') {
          const manual = { name: p.name, schedule: p.schedule, enabled: true, job_id: 'manual111' }
          jobs = [...jobs, manual]
          return reply({ success: true, ...manual, job: manual })
        }
        assert.equal(p.action, 'pause')
        assert.equal(p.name, 'water')
        jobs = [{ ...job, enabled: false }]
        return reply({ success: true })
      }
      if (method === 'profiles.list')
        return reply({ profiles: [{ name: 'default' }, { name: profile, display_name: '杂活智能体' }] })
      if (method === 'groups.capabilities')
        return reply({
          methods: ['groups.list', 'groups.log', 'groups.state', 'groups.approve', 'groups.stop'],
        })
      if (method === 'groups.list')
        return reply({
          rooms: [{ room_id: 'g', name: '联调群聊', members: [{ profile: 'default' }, { profile }] }],
        })
      if (method === 'groups.log') return reply({ events: [], cursor: 0 })
      if (method === 'groups.state')
        return reply({
          driver_status: { working: groupWorking, pending_actions: groupAction ? [groupAction] : [] },
        })
      if (method === 'groups.approve' || method === 'groups.stop') {
        requests.push([method, p])
        groupAction = undefined
        if (method === 'groups.stop') groupWorking = false
        return reply(method === 'groups.stop' ? { cancelled: true } : { approved: true })
      }
      if (method === 'session.list')
        return reply({ sessions: [{ title: 'Bot Chat', id: p.profile === profile ? sid : 'default' }] })
      if (method === 'session.resume') {
        const other = p.profile !== profile
        if (!other) resumes++
        if (!other && mode === 'race') {
          mode = ''
          const snapshot = {
            session_id: sid,
            revision: 1,
            execution_generation: generation,
            replay_epoch: epoch,
            last_sequence: sequence,
            running: false,
            messages: history,
            prompts: [],
          }
          begin()
          ask('during-resume')
          return setTimeout(() => reply(snapshot), 100)
        }
        return reply({
          session_id: p.session_id,
          revision: 1,
          info: { profile_name: p.profile },
          execution_generation: other ? 1 : generation,
          replay_epoch: other ? 'default-epoch' : epoch,
          last_sequence: other ? 0 : sequence,
          running: !other && running,
          messages: other ? [{ role: 'assistant', text: '默认任务就绪' }] : history,
          prompts: !other && pending ? [pending] : [],
        })
      }
      if (method === 'prompt.submit' || method === 'session.steer') submissions.push(method)
      if (method === 'prompt.submit') {
        if (mode === 'started') {
          mode = ''
          running = true
          generation++
          return reply({
            ref: { session_id: sid },
            admission_id: 'started',
            status: 'started',
            submission_id: p.submission_id,
            execution_generation: generation,
          })
        }
        reply({
          ref: { session_id: p.session_id },
          admission_id: 'a' + generation,
          status: 'streaming',
          submission_id: p.submission_id,
        })
        begin()
        ask()
        return
      }
      if (['approval.respond', 'session.interrupt', 'clarify.respond'].includes(method)) {
        requests.push([method, p])
        if (p.execution_generation !== generation) return stale()
        const scenario = mode
        mode = ''
        if (scenario === 'stale') {
          generation++
          pending = { kind: 'approval', prompt_id: 'next', command: '后续任务', choices: ['once', 'deny'] }
          return stale()
        }
        if (scenario === 'already') {
          pending = undefined
          running = false
          history.push({ role: 'assistant', text: '其他窗口已处理' })
          return reply({ status: 'already_resolved', prompt_id: p.prompt_id })
        }
        if (scenario === 'late') {
          begin()
          ask('after-stop')
          return setTimeout(
            () => reply({ execution_state: 'running', execution_generation: p.execution_generation }),
            250,
          )
        }
        if (scenario === 'drop') {
          pending = undefined
          running = false
          history.push({ role: 'assistant', text: '重连后已完成' })
          return ws.terminate()
        }
        if (method === 'session.interrupt') {
          running = false
          pending = undefined
          return reply({ interrupted: true })
        }
        reply({ resolved: 1 })
        if (generation === 15) {
          pending = undefined
          setTimeout(() => {
            jobs = [job]
          }, 220)
          return
        }
        finish('已处理' + generation)
        return
      }
      if (id != null) reply({})
    })
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  p.setDefaultTimeout(7000)
  const button = (name) => p.getByRole('button', { name, exact: true })
  const seen = (text) => p.locator('.thread').getByText(text, { exact: true }).first().waitFor()
  const submit = async () => {
    await p.locator('.ProseMirror').fill('设置测试提醒')
    await button('发送').click()
    await button('允许一次').waitFor()
  }
  const stop = button('停止')
  try {
    await p.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
    await p.getByPlaceholder('输入账号').fill('演示')
    await p.getByPlaceholder('输入密码').fill('demo')
    await button('登录').click()
    await seen('默认任务就绪')
    await p.locator('.rosterRow').filter({ hasText: '杂活智能体' }).click()
    await seen('杂活任务就绪')
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    await p.locator('.nameplate').click()
    await p.locator('.taskList').waitFor({ state: 'attached' })
    await submit()
    const card = p.locator('.approval.promptGlow')
    await card.waitFor()
    await seen('已准备好喝水提醒，请确认保存。')
    assert.equal(await p.locator('.streamHead,.line.streaming').count(), 0)
    assert.equal(await card.evaluate((el) => getComputedStyle(el, '::before').animationName), 'promptOrbit')
    if (process.env.CAPTURE_TASKS) {
      await p.waitForTimeout(540)
      await p.screenshot({ path: 'output/playwright/prompt-glow.png', scale: 'css' })
    }
    await p.emulateMedia({ reducedMotion: 'reduce' })
    assert.equal(await card.evaluate((el) => getComputedStyle(el, '::before').animationName), 'none')
    await p.emulateMedia({ reducedMotion: 'no-preference' })
    assert.equal(await p.locator('.routineNotice').count(), 0)
    await button('允许一次').click()
    const row = p.locator('.taskList .option').filter({ hasText: '喝水提醒' })
    await row.waitFor({ timeout: 3600 })
    const receipt = p.locator('.routineNotice').filter({ hasText: '喝水提醒' })
    await receipt.waitFor()
    assert.equal(await receipt.count(), 1)
    await card.waitFor({ state: 'detached' })
    assert.equal(await p.locator('.streamHead').count(), 0)
    // The edge is transient. Observe its first frame, even between Playwright polls.
    await p.evaluate(() => {
      window.edgeResumed = false
      const observer = new MutationObserver(() => {
        if (document.querySelector('.line.streaming .streamHead')) {
          window.edgeResumed = true
          observer.disconnect()
        }
      })
      observer.observe(document.querySelector('.thread'), { childList: true, subtree: true })
    })
    push('message.delta', { text: '，保存成功' })
    await p.waitForFunction(() => window.edgeResumed)
    await p.locator('.streamHead').waitFor({ state: 'detached' })
    finish('已保存喝水提醒，每天 22:00 提醒你。')
    await seen('已保存喝水提醒，每天 22:00 提醒你。')
    if (process.env.CAPTURE_TASKS) {
      await p.waitForTimeout(350)
      await p.screenshot({ path: 'output/playwright/cron-live.png', scale: 'css' })
    }
    await receipt.getByRole('button').click()
    await p.locator('.taskList .routineFocus').waitFor()
    await row.locator('[data-tip="暂停"]').click()
    await row.locator('[data-tip="启用"]').waitFor({ timeout: 2200 })
    // A stale list reply must not overwrite a deletion signalled during the read.
    holdList = true
    changed()
    for (let n = 0; !releaseList && n < 80; n++) await p.waitForTimeout(35)
    assert.ok(releaseList)
    jobs = []
    changed()
    await p.waitForTimeout(160)
    releaseList()
    await row.waitFor({ state: 'detached', timeout: 2200 })
    jobs = [job]
    changed()
    await row.waitFor({ timeout: 2200 })
    jobs = []
    push('tool.complete', { name: 'cronjob_manage', tool_id: 'delete' })
    await row.waitFor({ state: 'detached', timeout: 2200 })
    assert.equal(await stop.count(), 0)
    // No change event or chat activity on an older gateway.
    jobs = [job]
    await row.waitFor({ timeout: 7500 })
    jobs = []
    await row.waitFor({ state: 'detached', timeout: 7500 })
    console.log('Silent gateway fallback and reduced motion passed')
    assert.equal(await p.locator('.routineNotice').count(), 1)
    await p.locator('[data-tip="新建例行任务"]').click()
    await p.getByLabel('名称', { exact: true }).fill('晨间简报')
    await p.getByLabel('任务内容', { exact: true }).fill('整理未读消息')
    await button('创建').click()
    await p.locator('.routineNotice').filter({ hasText: '晨间简报' }).waitFor()
    assert.equal(await p.locator('.routineNotice').count(), 2)
    console.log('Approved schedule fallback, deep link and sidebar creation passed')
    await p.locator('[data-tip="收起详情"]').click()
    await p.locator('.taskList').waitFor({ state: 'detached' })
    console.log(
      'Approval glow handoff, delayed job creation, toggle, change broadcast, stale read and tool deletion passed',
    )
    assert.deepEqual(requests.at(-1), [
      'approval.respond',
      { session_id: sid, profile, execution_generation: 15, prompt_id: 'confirm-15', choice: 'once' },
    ])
    await submit()
    await stop.click()
    await stop.waitFor({ state: 'hidden' })
    assert.deepEqual(requests.at(-1), [
      'session.interrupt',
      { session_id: sid, profile, execution_generation: 16 },
    ])
    assert.equal(await p.locator('.approval').count(), 0)
    // Payload-only generation, stale interrupt and a fresh snapshot. Never retry against its successor.
    generation++
    running = true
    pending = {
      kind: 'approval',
      prompt_id: 'payload',
      execution_generation: generation,
      command: '待处理',
      choices: ['once', 'deny'],
    }
    push('approval.request', pending, { execution_generation: undefined })
    await seen('待处理')
    mode = 'stale'
    await stop.click()
    await seen('后续任务')
    assert.equal(resumes, 2)
    assert.equal(requests.length, 3)
    assert.equal(requests.at(-1)[1].execution_generation, 17)
    push('message.complete', { text: '已过期' }, { execution_generation: 17 })
    push('approval.settled', { prompt_id: 'payload' })
    mode = 'already'
    await button('拒绝').click()
    await seen('其他窗口已处理')
    assert.equal(requests.at(-1)[1].prompt_id, 'next')
    assert.equal(requests.at(-1)[1].choice, 'deny')
    assert.equal(await p.locator('.approval').count(), 0)
    await submit()
    mode = 'late'
    await stop.click()
    await seen('cronjob_manage after-stop')
    await p.waitForTimeout(440)
    assert.equal(await stop.count(), 1)
    await button('拒绝').click()
    await seen('已处理20')
    begin()
    pending = {
      kind: 'clarify',
      prompt_id: 'question',
      question: '单选测试 · 选一个天气图标',
      choices: ['☀\\ufe0f 晴天', '多云'],
    }
    push('clarify.request', pending)
    await p.locator('.answerChoice').filter({ hasText: '☀️ 晴天' }).click()
    await seen('已处理21')
    const weather = p.locator('.answered').filter({ hasText: '☀️ 晴天' })
    await weather.waitFor()
    assert.ok(!(await weather.innerText()).includes('\\ufe0f'))
    if (process.argv.includes('--controls')) {
      await p.waitForTimeout(310)
      await weather.screenshot({ path: 'output/playwright/emoji-weather.png', scale: 'css' })
    }
    assert.deepEqual(requests.at(-1), [
      'clarify.respond',
      { profile, session_id: sid, prompt_id: 'question', answer: '☀\\ufe0f 晴天', execution_generation: 21 },
    ])
    begin()
    pending = {
      kind: 'approval',
      prompt_id: 'batch',
      command: '批量提醒',
      choices: ['once', 'deny'],
      jobs: [
        { index: 1, name: '喝水', summary: '明早' },
        { index: 2, name: '散步', summary: '下午' },
      ],
    }
    push('approval.request', pending)
    await p.locator('.scheduleJobs').waitFor()
    assert.ok(await button('允许一次').isDisabled())
    await p.locator('.scheduleJobs input').last().check()
    await button('允许一次').click()
    await seen('已处理22')
    assert.deepEqual(requests.at(-1)[1].include, [2])
    await submit()
    const count = requests.length
    mode = 'drop'
    await button('允许一次').click()
    await seen('重连后已完成')
    assert.equal(requests.length, count + 1)
    assert.equal(await p.locator('.approval').count(), 0)
    begin()
    ask('before-gap')
    await seen('cronjob_manage before-gap')
    pending = { kind: 'approval', prompt_id: 'after-gap', command: '重新接入', choices: ['once', 'deny'] }
    push('session.replay_gap', { replay_epoch: epoch })
    await seen('重新接入')
    await button('拒绝').click()
    await seen('已处理24')
    assert.equal(requests.at(-1)[1].prompt_id, 'after-gap')
    mode = 'started'
    await p.locator('.ProseMirror').fill('回执先到')
    await button('发送').click()
    await stop.click()
    await stop.waitFor({ state: 'hidden' })
    assert.equal(requests.at(-1)[1].execution_generation, 25)
    mode = 'race'
    await p.locator('.rosterRow').filter({ hasText: 'Hermes 助手' }).click()
    await seen('默认任务就绪')
    await p.locator('.rosterRow').filter({ hasText: '杂活智能体' }).click()
    await seen('cronjob_manage during-resume')
    await button('允许一次').click()
    await seen('已处理26')
    assert.equal(requests.at(-1)[1].execution_generation, 26)
    // Text under a clarification must unblock this exact turn, never enqueue a follow-up.
    const before = submissions.length
    const editor = p.locator('.ProseMirror')
    const question = (id) => {
      begin()
      pending = { kind: 'clarify', prompt_id: id, question: '选择导出范围', choices: ['本页', '全部'] }
      push('clarify.request', pending)
    }
    question('export')
    await p.getByText('回答上方问题…', { exact: true }).waitFor()
    await editor.fill('可以只导出前两页吗？')
    await editor.press('Enter')
    await seen('已处理27')
    await p.locator('.answered').getByText('可以只导出前两页吗？').waitFor()
    assert.equal(await p.locator('.line.user').filter({ hasText: '可以只导出前两页吗？' }).count(), 0)
    assert.deepEqual(requests.at(-1), [
      'clarify.respond',
      { profile, session_id: sid, prompt_id: 'export', answer: '可以只导出前两页吗？', execution_generation: 27 },
    ])
    await p.waitForFunction(() => !document.querySelector('.ProseMirror').textContent)
    question('outdated')
    await p.locator('.askCard.promptGlow').waitFor()
    mode = 'already'
    await editor.fill('保留这条草稿')
    await button('发送').click()
    await p.locator('.askCard.promptGlow').waitFor({ state: 'detached' })
    assert.equal(await editor.textContent(), '保留这条草稿')
    assert.equal(requests.at(-1)[1].prompt_id, 'outdated')
    assert.equal(submissions.length, before)
    await editor.fill('')
    groupWorking = true
    groupAction = {
      kind: 'approval',
      request_id: 'g1',
      task_id: 'job-g',
      member_id: profile,
      execution_generation: 4,
      approval: { request_id: 'g1', command: '检查群聊任务', choices: ['once', 'deny'] },
    }
    await p.locator('.rosterRow').filter({ hasText: '联调群聊' }).click()
    await seen('检查群聊任务')
    await button('允许一次').click()
    await p.locator('.approval').waitFor({ state: 'hidden' })
    assert.deepEqual(requests.at(-1), [
      'groups.approve',
      {
        request_id: 'g1',
        room_id: 'g',
        task_id: 'job-g',
        member_id: profile,
        execution_generation: 4,
        choice: 'once',
      },
    ])
    await stop.click()
    await stop.waitFor({ state: 'hidden' })
    assert.equal(requests.at(-1)[0], 'groups.stop')
    assert.ok(requests.at(-1)[1].cancel_id)
    assert.deepEqual(errors, [])
    console.log(
      'Approval, stop, stale recovery, late reply, clarify, batch, reconnect, gap and group controls passed',
    )
  } catch (e) {
    console.log((await p.locator('body').innerText()).slice(-360), requests)
    throw e
  } finally {
    for (const socket of server.clients) socket.terminate()
    server.close()
    http.close()
  }
}
if (import.meta.main) {
  const { app, page } = await start()
  try {
    await checkControls(page)
  } finally {
    await app.close()
  }
}
