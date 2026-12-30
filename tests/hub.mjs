import { start } from './helpers.mjs'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { once } from 'node:events'
import assert from 'node:assert/strict'

export async function checkHub(page, shot, app) {
  const calls = [],
    errors = []
  const http = createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json')
    const send = (data) => res.end(JSON.stringify(data))
    const url = new URL(req.url, 'http://127.0.0.1')
    if (url.pathname === '/api/auth/providers')
      return send({ providers: [{ name: 'basic', supports_password: true }] })
    if (url.pathname === '/auth/password-login') {
      res.setHeader('Set-Cookie', 'hermes_session_at=test; Path=/; HttpOnly')
      return send({ ok: true })
    }
    if (url.pathname === '/api/auth/ws-ticket') return send({ ticket: 'test' })
    let raw = ''
    for await (const buf of req) raw += buf
    const body = raw ? JSON.parse(raw) : {}
    calls.push([url.pathname, url.searchParams.get('profile'), body])
    switch (url.pathname) {
      case '/api/messaging/platforms':
        return send({
          platforms: [
            {
              name: 'Telegram',
              id: 'telegram',
              description: '管理 Telegram 消息',
              enabled: true,
              env_vars: [],
            },
            { name: 'Discord', id: 'discord', description: '连接社区与频道', enabled: false, env_vars: [] },
          ],
        })
      case '/api/messaging/telegram/onboarding/start':
        return send({
          pairing_id: 'pair',
          deep_link: 'https://example.test/setup',
          qr_payload: 'https://example.test/setup',
        })
      case '/api/messaging/telegram/onboarding/pair':
        return send({ status: 'ready', owner_user_id: '123' })
      case '/api/messaging/telegram/onboarding/pair/apply':
        return send({ ok: true })
      case '/api/pairing':
        return send({
          approved: [],
          pending: [{ platform: 'telegram', request_id: '1', user_id: '123', user_name: '新用户' }],
        })
      case '/api/providers/oauth':
        return send({
          providers: [
            { id: 'openai-codex', name: 'ChatGPT', subtitle: '使用你的订阅', status: { logged_in: false } },
          ],
        })
      case '/api/skills':
        return send([{ name: '工作日报', category: '效率办公', enabled: true, description: '日报技能' }])
      case '/api/skills/hub/official':
        return send({ skills: [{ name: '工作时钟', identifier: 'official/office/timer', source: 'official' }] })
      case '/api/skills/hub/sources':
        return send({ sources: [{ id: 'test', label: '本机测试' }] })
      case '/api/skills/hub/search':
        return send({ results: [{ name: '检索示例', identifier: 'test/example', source: 'test' }] })
      case '/api/skills/hub/scan':
        return send({ policy: 'block', summary: '安全检查未通过' })
      case '/api/skills/toggle':
        return send({ ok: true })
    }
    res.writeHead(404)
    return send({})
  })
  const server = new WebSocketServer({ server: http })
  const apps = [
    'Gmail',
    'Google Calendar',
    'Outlook',
    'Notion',
    'Slack',
    'GitHub',
    'Airtable',
    'Google Drive',
    'Figma',
    'Asana',
    'GitLab',
    'Stripe',
    'Spotify',
    'Zoom',
    'Vercel',
    'Zapier',
  ]
  const notes = [
    '搜索、阅读和管理邮件',
    '管理日历和日程安排',
    '查看电子邮件、联系人和会议',
    '查询工作区和团队文档',
    '浏览频道，搜索团队消息',
    '访问代码仓库、提交和拉取请求',
  ]
  let connected = false,
    callback = ''
  server.on('connection', (client) => {
    const send = (data) => client.send(JSON.stringify({ jsonrpc: '2.0', ...data }))
    send({ method: 'event', params: { type: 'gateway.ready', payload: { session_authority: true } } })
    client.on('message', (raw) => {
      const { id, method, params: q } = JSON.parse(String(raw)),
        reply = (result) => send({ id, result })
      calls.push([method, q?.profile, q])
      if (method === 'profiles.list')
        return reply({
          profiles: [
            { name: 'default', display_name: '办公助手' },
            { name: 'research', display_name: '调研助手' },
          ],
        })
      if (method === 'session.list') return reply({ sessions: [{ id: 'work', title: 'Bot Chat' }] })
      if (method === 'session.resume')
        return reply({ session_id: 'work', execution_generation: 1, revision: 2, messages: [], info: {} })
      if (method === 'connectors.catalog')
        return reply({
          connectors: apps.map((name, i) => ({
            name,
            slug: name.toLowerCase().replace(' ', ''),
            description: notes[i] || name + ' · 应用集成',
            category: '效率办公',
          })),
        })
      if (method === 'connectors.accounts')
        return reply({
          accounts: [{ active: true, label: '我的账号', connector: 'github', connection_id: 'a' }],
        })
      if (method === 'connectors.list')
        return reply({
          connectors: [
            { connector: 'github', connected: true, enabled: true },
            { connector: 'gmail', connected, enabled: true },
          ],
        })
      if (method === 'connectors.connect') {
        connected = true
        return reply({ targets: [{ name: 'gmail', state: 'connected' }], settled: true })
      }
      if (method === 'connectors.policy.get')
        return reply({ layers: [{ kind: 'member', revision: '7', body: { mode: 'unrestricted' } }] })
      if (method === 'connectors.tools')
        return reply({ tools: [{ name: '查看邮件', slug: 'read', description: '只读' }] })
      if (method === 'connectors.policy.set') return reply({ revision: '8' })
      if (method === 'mcp.servers.list')
        return reply({ servers: [{ name: 'workspace', enabled: true, transport: 'http' }] })
      if (method === 'mcp.servers.oauth.start') {
        callback = q.client_redirect_uri
        return reply({
          ok: true,
          session_id: 'session',
          auth_url: 'https://example.test/authorize?redirect_uri=' + encodeURIComponent(callback),
        })
      }
      if (method === 'mcp.servers.oauth.callback') return reply({ ok: true, session_id: 'session' })
      if (method === 'mcp.servers.oauth.poll') return reply({ ok: true, status: 'approved' })
      if (method === 'plugins.manage' && q.action === 'update')
        return reply(
          q.accept_capabilities
            ? { ok: true }
            : { ok: false, consent_required: true, delta_lines: ['新增工具'] },
        )
      if (method === 'plugins.manage')
        return reply({
          plugins: [
            {
              name: '文档助手',
              key: 'docs',
              status: 'enabled',
              source: 'user',
              description: '阅读与分析项目文档',
            },
          ],
        })
      if (id != null) reply({})
    })
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(16000)
  const hub = page.locator('.hubModal'),
    modal = page.locator('.agentEditor')
  const btn = (name) => hub.getByRole('button', { name, exact: true })
  const item = (name) => hub.locator('.hubRow').filter({ hasText: name }).first()
  const input = hub.getByLabel('搜索目录')
  try {
    if (app)
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1280, 840))
    await page.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
    await page.getByPlaceholder('输入账号').fill('测试')
    await page.getByPlaceholder('输入密码').fill('test')
    await page.getByRole('button', { name: '登录', exact: true }).click()
    await page.locator('[data-tip="连接应用"]').click()
    await item('GitHub').waitFor()
    await shot('hub-apps')
    await input.fill('Gmail')
    await item('Gmail').click()
    await hub.locator('.hubPrimary').click()
    await modal.getByText('继续', { exact: true }).click()
    await modal.waitFor({ state: 'hidden' })
    await btn('工具与权限').click()
    await modal.getByRole('switch', { name: '查看邮件' }).click()
    await modal.getByRole('button', { name: '保存' }).click()
    await modal.waitFor({ state: 'hidden' })
    assert.deepEqual(calls.find((c) => c[0] === 'connectors.policy.set')[2].change.disabled_tools, ['read'])
    await hub.locator('.hubBack').click()
    await hub.locator('.hubManage').click()
    await item('workspace').waitFor()
    await shot('hub-managed')
    await item('workspace').click()
    await btn('OAuth 登录').click()
    await btn('打开授权页面').waitFor()
    assert.match(callback, /^http:\/\/127\.0\.0\.1:\d+\/callback$/)
    await fetch(callback + '?code=test&state=nonce')
    await hub.getByText('授权成功', { exact: true }).waitFor()
    assert.equal(calls.find((c) => c[0] === 'mcp.servers.oauth.callback')[2].state, 'nonce')
    await hub.locator('.hubBack').click()
    await hub.locator('.hubBack').click()
    await btn('Hermes Market').click()
    await item('blender').waitFor()
    await shot('hub-market')
    assert.equal(await hub.getByText('MCP 服务', { exact: true }).count(), 0)
    await input.fill('文档助手')
    await item('文档助手').click()
    await hub.locator('.hubPrimary').click()
    await modal.getByText('停用插件', { exact: true }).waitFor()
    await modal.getByText('检查并更新', { exact: true }).click()
    await modal.getByText('确认', { exact: true }).click()
    await modal.getByText('同意并更新', { exact: true }).waitFor()
    assert.ok(!calls.some((c) => c[2]?.accept_capabilities))
    await page.keyboard.press('Escape')
    await hub.locator('.hubBack').click()
    await btn('技能').click()
    await input.fill('工作日报')
    await item('工作日报').waitFor()
    await input.fill('检索示例')
    await btn('在网关搜索').click()
    await item('检索示例').click()
    await hub.locator('.hubPrimary').click()
    await modal.getByText('网关已阻止安装').waitFor()
    assert.ok(!calls.some((c) => c[0] === '/api/skills/hub/install'))
    await page.keyboard.press('Escape')
    await hub.locator('.hubBack').click()
    await btn('插件').click()
    assert.equal(await input.inputValue(), '文档助手')
    await hub.locator('.hubTabs').getByText('连接', { exact: true }).click()
    await hub.getByRole('combobox', { name: '选择智能体' }).click()
    await page.getByRole('option', { name: '调研助手' }).click()
    await item('Telegram').click()
    await hub.locator('.hubPrimary').click()
    await modal.getByText('调研助手', { exact: true }).waitFor()
    assert.ok(calls.some((c) => c[0] === '/api/messaging/platforms' && c[1] === 'research'))
    await page.keyboard.press('Escape')
    await hub.locator('.hubBack').click()
    await item('Telegram').click()
    await btn('扫码配置 Telegram').click()
    await hub.getByLabel('Telegram 授权二维码').waitFor()
    await modal.getByText('保存并启用', { exact: true }).click()
    await modal.waitFor({ state: 'hidden' })
    const applied = calls.find((c) => c[0] === '/api/messaging/telegram/onboarding/pair/apply')
    assert.equal(applied[1], 'research')
    assert.deepEqual(applied[2], { profile: 'research', allowed_user_ids: ['123'] })
    await hub.locator('.hubBack').click()
    if (app) await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(790, 610))
    await page.evaluate(() => {
      localStorage.setItem('hermesbot.theme', 'light')
      window.dispatchEvent(new Event('bot-theme'))
    })
    await hub.locator('.hubScroller').evaluate((el) => (el.scrollTop = 0))
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector('.hubTabs button')).color === 'rgb(28, 28, 28)',
    )
    await shot('hub-light')
    const fits = await hub.evaluate((el) =>
      [el, ...el.querySelectorAll('.hubFilters,.hubLine,.hubBody')].every(
        (e) => e.scrollWidth <= e.clientWidth + 1,
      ),
    )
    assert.ok(fits)
    assert.deepEqual(errors, [])
    console.log(
      'Verified separate directories, account and tool policy, blocked install, plugin management, profile routing and small light window',
    )
  } catch (e) {
    console.log(errors, (await hub.innerText().catch(() => '')).slice(0, 420))
    await shot('hub-failed')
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
    await checkHub(page, shot, app)
  } finally {
    await app.close()
  }
}
