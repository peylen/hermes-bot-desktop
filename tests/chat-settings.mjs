import { start } from './helpers.mjs'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { unzipSync } from 'fflate'
import { readFileSync } from 'node:fs'

export async function checkChatSettings(p, shot, app) {
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const settings = {
    display: { show_reasoning: false },
    memory: { memory_enabled: true, user_profile_enabled: false },
    agent: { reasoning_effort: 'medium' },
  }
  const changes = []
  const http = createServer(async (req, res) => {
    res.setHeader('Content-Type', 'application/json')
    if (req.url === '/api/config/schema?profile=default')
      return res.end(
        JSON.stringify({
          fields: {
            'display.show_reasoning': { type: 'boolean' },
            'memory.memory_enabled': { type: 'boolean' },
            'memory.user_profile_enabled': { type: 'boolean' },
            'agent.reasoning_effort': { type: 'string', options: ['low', 'medium', 'high'] },
          },
        }),
      )
    if (req.url === '/api/config?profile=default') {
      if (req.method === 'PUT') {
        let raw = ''
        for await (const chunk of req) raw += chunk
        const body = JSON.parse(raw)
        changes.push(body)
        for (const [key, v] of Object.entries(body.config)) Object.assign(settings[key], v)
        return res.end('{"ok":true}')
      }
      return res.end(JSON.stringify(settings))
    }
    if (req.url === '/api/auth/providers')
      return res.end(JSON.stringify({ providers: [{ name: 'basic', supports_password: true }] }))
    if (req.url === '/auth/password-login') {
      res.setHeader('set-cookie', 'hermes_session_at=vault-test; Path=/; HttpOnly')
      return res.end('{"ok":true}')
    }
    if (req.url === '/api/auth/ws-ticket') return res.end('{"ticket":"test"}')
    res.writeHead(404)
    res.end('{}')
  })
  const server = new WebSocketServer({ server: http })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  const answers = [],
    calls = []
  let installed = false,
    inspections = 0,
    updated = false
  const commit = '7dc841ff6deebd8009ecacf671aca192e060dff5'
  const sid = 'site-chat'
  let send,
    client,
    open = [],
    running = false,
    generation = 1
  const event = (type, payload = {}) =>
    send({ method: 'event', params: { type, payload, session_id: sid, execution_generation: generation } })
  server.on('connection', (ws) => {
    client = ws
    send = (packet) => ws.send(JSON.stringify({ jsonrpc: '2.0', ...packet }))
    send({ method: 'event', params: { type: 'gateway.ready', payload: { session_authority: true } } })
    ws.on('message', (raw) => {
      const frame = JSON.parse(String(raw))
      const { id, method, params: q } = frame
      if (!method) {
        answers.push(frame)
        return
      }
      calls.push(frame)
      const reply = (result) => send({ id, result })
      if (method === 'plugins.manage') {
        if (q.action === 'list')
          return reply({
            plugins:
              q.profile === 'default'
                ? [{ name: 'hermes-bot-settings', status: 'enabled', version: updated ? '1.3.0' : '1.2.0' }]
                : installed
                  ? [{ name: 'hermes-bot-settings', status: 'enabled', version: '1.3.0' }]
                  : [],
          })
        if (q.profile === 'spare') {
          assert.equal(q.identifier, 'peylen/hermes-bot-desktop/plugins/hermes-bot-settings')
          if (q.action === 'inspect' && !inspections++)
            return reply({ ok: false, error: 'private-source-error' })
          if (q.action === 'inspect')
            return reply({
              ok: true,
              agent: true,
              agent_name: 'hermes-bot-settings',
              sha: commit,
              insecure: false,
            })
          assert.equal(q.action, 'install')
          assert.equal(q.inspected_sha, commit)
          assert.equal(q.enable, true)
          installed = true
          return reply({ ok: true, activation: { deferred: { tools: ['hermes_bot_settings'] } } })
        }
        assert.equal(q.profile, 'default')
        if (q.action === 'check')
          return reply({
            check_results: [
              { name: 'hermes-bot-settings', current: '1.2.0', latest: '1.3.0', update_available: true },
            ],
          })
        if (q.action === 'update' && q.accept_capabilities) updated = true
        if (q.action === 'update' && q.name === 'hermes-bot-settings')
          return reply(
            q.accept_capabilities
              ? { ok: true }
              : { ok: false, consent_required: true, delta_lines: ['hermes_bot_check_update'] },
          )
      }
      if (method === 'profiles.list')
        return reply({
          profiles: [
            { name: 'default', display_name: '办公助手' },
            { name: 'spare', display_name: '设计师' },
          ],
        })
      if (method === 'session.list')
        return reply({ sessions: [{ id: q.profile === 'spare' ? 'spare-chat' : sid, title: 'Bot Chat' }] })
      if (method === 'session.resume')
        return reply({
          session_id: q.session_id,
          revision: 1,
          execution_generation: generation,
          running: q.session_id === sid && running,
          open_requests: q.session_id === sid ? open : [],
          info: {},
          messages: [
            { role: 'assistant', content: q.session_id === sid ? '需要调整哪项设置？' : '另一个会话' },
          ],
        })
      if (method === 'prompt.submit') {
        running = true
        generation++
        reply({
          ref: { session_id: sid },
          admission_id: 'a',
          status: 'started',
          execution_generation: generation,
        })
        event('message.start', { turn_id: 't2', user_text: q.text, user_submission_id: q.submission_id })
        event('message.interim', { text: '我来看看通知有哪些选项。' })
        return
      }
      if (method === 'session.interrupt') {
        running = false
        return reply({ interrupted: true, execution_generation: generation })
      }
      if (id != null) reply({})
    })
  })

  const card = p.locator('.chatPrefs')
  const draft = p.locator('.ProseMirror')
  const btn = (name) => p.getByRole('button', { name, exact: true })
  const issue = async (text, title) => {
    await draft.fill(text)
    await draft.press('Enter')
    await p.locator('.settingQuestion').getByText(text, { exact: true }).waitFor()
    await card.getByText(title, { exact: true }).first().waitFor()
  }
  const ask = (id, payload) =>
    send({
      id: 'srq-' + id,
      method: 'plugin.request',
      params: { plugin: 'hermes-bot-settings', name: 'settings.open', session_id: sid, payload },
    })
  const lookup = async (id, query, session_id = sid, extra = {}) => {
    send({
      id: 'srq-' + id,
      method: 'plugin.request',
      params: {
        plugin: 'hermes-bot-settings',
        name: 'help.lookup',
        session_id,
        payload: { query, ...extra },
      },
    })
    return ack(id)
  }
  const ack = async (id) => {
    for (let i = 0; i < 120 && !answers.some((f) => f.id === 'srq-' + id); i++) await p.waitForTimeout(50)
    return answers.find((f) => f.id === 'srq-' + id)?.result
  }
  const pref = (k) => p.evaluate((key) => localStorage.getItem('hermesbot.' + key), k)
  p.setDefaultTimeout(14000)
  try {
    if (app) await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].showInactive())
    await p.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
    await p.getByPlaceholder('输入账号').fill('演示')
    await p.getByPlaceholder('输入密码').fill('test')
    await btn('登录').click()
    await p.locator('.thread').getByText('需要调整哪项设置？').waitFor()
    const rpcCheck = async (id, payload, session_id = sid) => {
      send({
        id: 'srq-' + id,
        method: 'plugin.request',
        params: { name: 'updates.check', plugin: 'hermes-bot-settings', session_id, payload },
      })
      return ack(id)
    }
    assert.equal((await rpcCheck('blocked', { install: true })).ok, false)
    assert.equal((await rpcCheck('wrong', {}, 'other-session')).ok, false)
    const ai = await rpcCheck('read-only', {})
    assert.equal(ai.ok, true)
    assert.deepEqual(Object.keys(ai.value).sort(), ['channel', 'current', 'status'])
    assert.equal(ai.value.status, 'failed')
    const panel = p.locator('.updatesPanel')
    await p.locator('.foot .updateEntry').click()
    await panel.waitFor()
    await panel.getByRole('switch', { name: '自动更新' }).click()
    await p.waitForFunction(async () => !(await window.hermes.updates('status')).auto)
    assert.equal(await panel.getByRole('combobox').count(), 0)
    assert.equal(ai.value.channel, 'stable')
    assert.ok(calls.some((f) => f.method === 'plugins.manage' && f.params.action === 'check'))
    await btn('更新插件').click()
    await panel.getByText('hermes_bot_check_update', { exact: true }).waitFor()
    await btn('同意并更新').click()
    await panel.getByText('插件已更新').waitFor()
    await shot('updates-center')
    await p.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    await draft.fill('帮我检查一下软件更新')
    await draft.press('Enter')
    await panel.waitFor()
    await p.keyboard.press('Escape')
    await panel.waitFor({ state: 'hidden' })
    assert.equal(
      calls.filter((f) => f.method === 'plugins.manage' && f.params.action === 'update').length,
      2,
    )
    const firstHelp = await lookup('tray-read', '最小化到系统托盘')
    assert.equal(firstHelp.ok, true)
    assert.equal(firstHelp.value.topics[0].state, 'supported')
    assert.match(firstHelp.value.topics[0].detail, /启动与布局.*当前已关闭/)
    assert.equal((await lookup('update', '自动升级')).value.topics[0].state, 'unavailable')
    assert.deepEqual((await lookup('unknown', '量子传送')).value.topics, [])
    assert.equal((await lookup('wrong-id', '托盘', 'other-session')).ok, false)
    assert.equal((await lookup('bad-keys', '托盘', sid, { profile: 'spare' })).ok, false)
    assert.equal(await card.count(), 0)
    await issue('开启最小化到系统托盘', '启动与布局')
    assert.equal(await pref('minimizeToTray'), 'on')
    await btn('撤销').click()
    assert.equal(await pref('minimizeToTray'), 'off')
    await issue('打开通知设置', '通知设置')
    assert.equal(await card.locator('button[aria-pressed]').count(), 4)
    assert.notEqual(await pref('notifications'), 'on')
    await issue('帮我开启软件的通知', '通知设置')
    assert.equal(await pref('notifications'), 'on')
    await shot('chat-notifications')
    if (app) {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(768, 580))
      await shot('chat-notifications-small')
      assert.ok(await card.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1042, 762))
    }
    await btn('撤销').click()
    assert.equal(await pref('notifications'), 'off')
    await card.getByText('桌面通知', { exact: true }).click()
    assert.equal(await pref('notifications'), 'on')
    await btn('在个人中心查看').click()
    await p.locator('.prefsGrid').getByText('桌面通知', { exact: true }).waitFor()
    await p.locator('.prefsGrid').getByText('通知声音', { exact: true }).click()
    await p.keyboard.press('Escape')
    await p.locator('.prefsGrid').waitFor({ state: 'hidden' })
    assert.equal(await card.locator('button[aria-pressed]').nth(1).getAttribute('aria-pressed'), 'false')
    await issue('请帮我切换到浅色模式', '外观设置')
    assert.equal(await pref('theme'), 'light')
    await issue('把消息字号改为17', '聊天设置')
    assert.equal(await pref('font'), '17')
    await shot('chat-appearance')
    await issue('打开当前智能体的设置', '智能体设置')
    await card.getByRole('switch', { name: '启用长期记忆' }).waitFor()
    await shot('chat-agent-overview')
    await issue('打开当前智能体的记忆设置', '智能体设置')
    await card.getByRole('switch', { name: '启用长期记忆' }).waitFor()
    assert.equal(changes.length, 0)
    await card.getByRole('switch', { name: '记住用户偏好' }).click()
    await card.getByText('已保存「记住用户偏好」').waitFor()
    assert.deepEqual(changes, [{ profile: 'default', config: { memory: { user_profile_enabled: true } } }])
    await p.mouse.move(5, 55)
    await shot('chat-agent-settings')
    await issue('把这个智能体的推理强度设为高', '智能体设置')
    await btn('撤销').waitFor()
    assert.equal(settings.agent.reasoning_effort, 'high')
    await btn('撤销').click()
    await card.getByText('已撤销修改').waitFor()
    assert.equal(settings.agent.reasoning_effort, 'medium')
    await issue('打开当前智能体的安全设置', '智能体设置')
    await btn('打开安全与审批').click()
    await p.locator('.agentSections nav [aria-pressed=true]').filter({ hasText: '安全与审批' }).waitFor()
    await p.keyboard.press('Escape')
    await p.locator('.agentSections').waitFor({ state: 'hidden' })
    await btn('关闭设置卡片').click()
    assert.equal(calls.filter((x) => x.method === 'prompt.submit').length, 0)
    const question = '现在有没有最小化到系统托盘的功能'
    await draft.fill(question)
    await draft.press('Enter')
    await p.locator('.thread').getByText('我来看看通知有哪些选项。').waitFor()
    const prompt = calls.find((x) => x.method === 'prompt.submit').params
    assert.equal(prompt.text, question)
    assert.match(prompt.api_text, /客户端功能核对/)
    assert.match(prompt.api_text, /启动与布局.*当前已关闭/)
    assert.doesNotMatch(await p.locator('.thread').innerText(), /客户端功能核对/)
    ask('tray', { panel: 'layout', key: 'minimizeToTray', value: 'on' })
    assert.equal((await ack('tray')).value.status, 'review_required')
    assert.equal(await pref('minimizeToTray'), 'off')
    await btn('应用').click()
    assert.equal(await pref('minimizeToTray'), 'on')
    await btn('撤销').waitFor()
    assert.match((await lookup('tray-confirm', 'minimizeToTray')).value.topics[0].detail, /当前已开启/)
    await btn('撤销').click()
    assert.equal(await pref('minimizeToTray'), 'off')
    ask('a', { panel: 'notifications' })
    assert.equal((await ack('a')).value.status, 'opened')
    await card.getByText('通知设置').waitFor()
    ask('b', { panel: 'notifications', key: 'notifications', value: 'off' })
    assert.equal((await ack('b')).value.status, 'review_required')
    assert.equal(await pref('notifications'), 'on')
    await btn('应用').click()
    assert.equal(await pref('notifications'), 'off')
    ask('c', { panel: 'agent', section: 'safety', key: 'approvals.mode', value: 'off' })
    assert.equal((await ack('c')).ok, false)
    running = false
    event('message.complete', { text: '可以在通知面板里调整。' })
    await p.locator('.thread').getByText('可以在通知面板里调整。').waitFor()
    await p.locator('[data-bot-id="spare"] .rosterRow').click()
    await card.waitFor({ state: 'hidden' })
    if (app) {
      await p.locator('.thread').getByText('另一个会话').waitFor()
      await p.locator('.companionPrompt button').first().waitFor()
      await shot('plugin-prompt')
      await p.locator('.companionPrompt button').first().click()
      const modal = p.locator('.companionModal')
      await modal.getByText(/无法验证插件来源/).waitFor()
      assert.doesNotMatch(await modal.innerText(), /private-source-error/)
      await modal.locator('.companionOffline summary').click()
      // Read the exported ZIP in memory without opening an OS save dialog.
      await p.evaluate(() => {
        window.pluginArchive = new Promise((resolve) => {
          const create = URL.createObjectURL,
            click = HTMLAnchorElement.prototype.click
          URL.createObjectURL = function (blob) {
            if (blob.type === 'application/zip') {
              URL.createObjectURL = create
              HTMLAnchorElement.prototype.click = function () {
                HTMLAnchorElement.prototype.click = click
                blob.arrayBuffer().then((bytes) => resolve(Array.from(new Uint8Array(bytes))))
              }
            }
            return create(blob)
          }
        })
      })
      await btn('导出插件 ZIP').click()
      const archive = unzipSync(
        Uint8Array.from(
          await p.evaluate(() =>
            Promise.race([
              window.pluginArchive,
              new Promise((resolve) => setTimeout(() => resolve([]), 5000)),
            ]),
          ),
        ),
      )
      assert.equal(Object.keys(archive).length, 4)
      for (const file of ['README.md', 'plugin.yaml', '__init__.py', 'LICENSE']) {
        const path = 'hermes-bot-settings/' + file
        assert.deepEqual(Buffer.from(archive[path]), readFileSync('plugins/' + path))
      }
      await btn('重新检查来源').click()
      await btn('安装并启用').waitFor()
      await shot('plugin-confirm')
      const origin = p.locator('.companionModal .pluginOrigin')
      assert.ok((await origin.innerText()).includes(commit.slice(0, 8)))
      await p.evaluate(() => {
        localStorage.setItem('hermesbot.theme', 'dark')
        window.dispatchEvent(new Event('bot-theme'))
      })
      await p.locator('html[data-theme="dark"]').waitFor()
      await shot('plugin-confirm-dark')
      assert.equal(await modal.locator('.actions button').count(), 2)
      assert.ok(
        await modal.evaluate((el) => {
          const [a, b] = [...el.querySelectorAll('.actions button')].map((node) =>
            node.getBoundingClientRect(),
          )
          return Math.abs(a.top - b.top) <= 1 && a.right < b.left && el.scrollWidth <= el.clientWidth + 1
        }),
      )
      assert.equal(await origin.locator('div').isVisible(), false)
      await origin.locator('summary').click()
      await origin.getByText('Git · ' + commit).waitFor()
      await origin.locator('summary').click()
      assert.equal(installed, false)
      await btn('安装并启用').click()
      await p
        .locator('.companionModal')
        .getByText(/新建会话后可使用新工具/)
        .waitFor()
      assert.equal(installed, true)
      await p.keyboard.press('Escape')
      await p.locator('.companionModal').waitFor({ state: 'hidden' })
      assert.equal(await p.locator('.companionPrompt').count(), 0)
      const created = app.waitForEvent('window')
      await p.evaluate(() => window.hermes.openWindow('default'))
      const second = await created
      try {
        await second.locator('.thread').getByText('需要调整哪项设置？').waitFor()
        ask('multi', { panel: 'notifications' })
        assert.equal((await ack('multi')).value?.status, 'opened')
        await second.locator('.chatPrefs').getByText('通知设置').waitFor()
        assert.equal(await card.count(), 0)
        console.log('Plugin found the matching chat in the secondary window')
        // Check both windows without constructing an OS notification or registering Electron.
        await app.evaluate(({ app, BrowserWindow }) => {
          const focus = BrowserWindow.getFocusedWindow
          globalThis.notices = []
          const collect = (options) => globalThis.notices.push(options)
          app.on('hermes-test-notification', collect)
          globalThis.restoreNotices = () => {
            app.off('hermes-test-notification', collect)
            BrowserWindow.getFocusedWindow = focus
          }
          BrowserWindow.getFocusedWindow = () => null
        })
        try {
          await p.evaluate(() => localStorage.setItem('hermesbot.notifications', 'on'))
          await second.waitForFunction(() => localStorage.getItem('hermesbot.notifications') === 'on')
          for (const text of ['第一条通知', '第二条通知']) {
            generation++
            event('message.start', { turn_id: 'batch-' + generation })
            event('message.complete', { text, turn_id: 'batch-' + generation })
            await second.locator('.thread').getByText(text, { exact: true }).waitFor()
          }
          await p.waitForTimeout(350)
          const notices = await app.evaluate(() => globalThis.notices)
          assert.equal(notices.length, 2)
          assert.ok(notices.every((n) => n.silent && n.body === '你的 Bot 已回复'))
          console.log('Two replies in two windows delivered exactly two muted desktop notifications')
        } finally {
          await app.evaluate(() => globalThis.restoreNotices())
        }
      } finally {
        await second.close()
      }
    }
    await p.locator('[data-bot-id="default"] .rosterRow').click()
    await card.waitFor()
    await shot('chat-settings-light')
    assert.deepEqual(errors, [])
    console.log(
      'Settings cards, local changes, undo, preferences sync, agent scope, plugin and rejected writes passed',
    )
  } catch (e) {
    await shot('chat-settings-failure')
    console.log(errors)
    throw e
  } finally {
    for (const ws of server.clients) ws.terminate()
    server.close()
    http.close()
  }
}
if (import.meta.main) {
  const { app, page, shot } = await start()
  try {
    await checkChatSettings(page, shot, app)
  } finally {
    await app.close()
  }
}
