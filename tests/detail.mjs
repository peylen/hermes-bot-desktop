import { start } from './helpers.mjs'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { constants, inflateSync } from 'node:zlib'
import { WebSocketServer } from 'ws'
import assert from 'node:assert/strict'

export async function checkDetails(p, shot, app) {
  const old = 'bot-b1896823-f'
  const rows = [
    {
      name: old,
      is_default: true,
      ui_meta: {
        'hermes-bot-desktop': { name: '项目小助手', role: 3, color: '#ff314c' },
        'hermes-bots': { shape: 'file', custom: 9 },
      },
      ui_meta_revisions: { 'hermes-bots': 4, 'hermes-bot-desktop': 2 },
    },
  ]
  const profile = {
    name: old,
    model: { provider: 'local', default: 'model-1' },
    soul: '协助安排会议，整理项目的进展和待办。',
    skills: [
      { name: '项目分析', enabled: true },
      { name: '文稿校对', enabled: false },
    ],
    toolsets: [
      { name: 'files', enabled: true },
      { name: 'web', enabled: true },
    ],
    mcp_servers: [{ name: 'workspace', transport: 'stdio', enabled: false }],
  }
  const writes = [],
    tasks = [],
    errors = []
  const desc =
    '整理项目进度，检查需要注意的细节。把本周的关键任务和负责人整理成表格，优先显示即将到期的事项。\n'
  const job = {
    id: 'job-a',
    name: '每日项目进度与会议简报',
    prompt: desc.repeat(9),
    schedule: { kind: 'cron', expr: '0 9 * * *' },
    enabled: true,
    deliver: 'local',
    next_run_at: '2026-12-29T09:00:00+08:00',
  }
  const channelWrites = [],
    pluginWrites = [],
    settingsWrites = []
  const config = {
    memory: {
      memory_enabled: false,
      user_profile_enabled: true,
      provider: 'builtin',
      memory_char_limit: 16000,
    },
    compression: { enabled: true },
    voice: { voice_chat_mode: 'auto', greeting: true, instructions: '自然简洁' },
    stt: { enabled: true },
    display: { show_reasoning: false },
    approvals: { mode: 'manual' },
    agent: { max_turns: 50 },
    private_value: 'do-not-forward',
  }
  const fields = Object.fromEntries(
    Object.entries(config).flatMap(([section, x]) =>
      typeof x !== 'object'
        ? []
        : Object.entries(x).map(([key, val]) => [section + '.' + key, { type: typeof val }]),
    ),
  )
  fields['voice.voice_chat_mode'].options = ['auto', 'chained', 'grok-live']
  fields['approvals.mode'].options = ['manual', 'smart', 'off']
  let exists = true
  const http = createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json')
    const send = (r) => res.end(JSON.stringify(r))
    if (req.url === '/api/messaging/platforms?profile=' + old)
      return send({
        platforms: [
          {
            name: 'Telegram',
            id: 'telegram',
            configured: true,
            enabled: true,
            env_vars: [
              {
                key: 'BOT_SECRET',
                prompt: '机器人密钥',
                is_password: true,
                is_set: true,
                required: true,
                value: 'do-not-forward',
              },
              { key: 'ALLOW_IDS', prompt: '允许用户', is_list: true, value: '123' },
            ],
          },
        ],
      })
    if (req.url === '/api/pairing?profile=' + old) return send({ pending: [], approved: [] })
    if (req.url === '/api/messaging/platforms/telegram?profile=' + old) {
      assert.match(req.headers.cookie, /hermes_session_at=fixture/)
      let raw = ''
      for await (const chunk of req) raw += chunk
      channelWrites.push(JSON.parse(raw))
      return send({ ok: true, live: { applied: true } })
    }
    if (req.url === '/api/providers/custom-endpoints/validate?profile=' + old)
      return send({ ok: true, reachable: true, models: ['demo-model'] })
    if (req.url === '/api/providers/custom-endpoints?profile=' + old) return send({ endpoints: [] })
    if (req.url === '/api/providers/oauth?profile=' + old) return send({ providers: [] })
    if (req.url === '/api/env?profile=' + old)
      return send({
        EXAMPLE_API_KEY: {
          provider: 'example',
          category: 'provider',
          is_password: true,
          is_set: false,
          value: 'do-not-forward',
        },
      })
    if (req.url === '/api/model/moa?profile=' + old)
      return send({
        default_preset: 'demo',
        active_preset: '',
        presets: {
          demo: {
            reference_models: [{ provider: 'sample', model: 'abc' }],
            aggregator: { provider: 'local', model: 'model-1' },
          },
        },
      })
    if (req.url === '/api/tools/toolsets/web/config?profile=' + old)
      return send({ providers: [{ name: '测试搜索服务', is_active: true }] })
    if (req.url === '/api/model/auxiliary?profile=' + old)
      return send({ tasks: [{ task: 'vision', model: 'demo', provider: 'test' }] })
    if (req.url === '/api/tools/toolsets?profile=' + old) return send([{ name: 'web', tools: ['web_search'] }])
    if (req.url === '/api/config/schema?profile=' + old) return send({ fields })
    if (req.url === '/api/config?profile=' + old) {
      if (req.method === 'PUT') {
        let raw = ''
        for await (const chunk of req) raw += chunk
        const body = JSON.parse(raw)
        settingsWrites.push(body)
        for (const [key, v] of Object.entries(body.config)) Object.assign(config[key], v)
        return send({ ok: true })
      }
      return send(config)
    }
    if (req.url === '/api/auth/providers')
      return send({ providers: [{ name: 'basic', supports_password: true }] })
    if (req.url === '/auth/password-login') {
      res.setHeader('Set-Cookie', 'hermes_session_at=fixture; Path=/; HttpOnly')
      return send({ ok: true })
    }
    if (req.url === '/api/auth/ws-ticket') return send({ ticket: 'ticket' })
    if (req.url === '/api/cron/jobs/job-a?profile=' + old) {
      assert.match(req.headers.cookie, /hermes_session_at=fixture/)
      if (req.method === 'PUT') {
        let text = ''
        for await (const part of req) text += part
        const { updates } = JSON.parse(text)
        tasks.push(updates)
        Object.assign(job, updates)
      }
      return send(job)
    }
    res.writeHead(404)
    res.end('{}')
  })
  const ws = new WebSocketServer({ server: http })
  const pasted = [], shortcuts = []
  const fixture = '你好，Hermes 👋\n第二行'
  let lease = { holder: 'agent', epoch: 0 },
    viewer = 'viewer-fixture',
    acquired = 0,
    released = 0
  const hash = createHash('sha256').update(viewer).digest('hex').slice(0, 12)
  ws.on('connection', (client, req) => {
    if (req.url.startsWith('/api/display/ws')) {
      assert.ok(req.url.includes('display_ticket=ticket'))
      let step = 0, capsEpoch = -1
      client.on('message', (packet) => {
        if (step >= 3 && packet[0] === 6 && packet.length >= 12) {
          // Hermes drops ClientCutText from watchers, including the initial Caps.
          if (lease.holder !== 'human') return
          const flags = packet.readUInt32BE(8)
          if (flags === 0x1f000001) capsEpoch = lease.epoch
          if (flags === 0x08000001) {
            assert.equal(capsEpoch, lease.epoch)
            const request = Buffer.alloc(12)
            request[0] = 3
            request.writeInt32BE(-4, 4)
            request.writeUInt32BE(0x02000001, 8)
            client.send(request)
          }
          if (flags === 0x10000001) {
            const data = inflateSync(packet.subarray(12), { finishFlush: constants.Z_SYNC_FLUSH })
            assert.equal(data.readUInt32BE(), data.length - 4)
            pasted.push(data.subarray(4,-1).toString('utf8').replaceAll('\r\n','\n'))
          }
        }
        if (step >= 3 && packet[0] === 4 && packet[1] && [86,118].includes(packet.readUInt32BE(4)))
          shortcuts.push(packet.readUInt32BE(4))
        if (step === 0) client.send(Buffer.from([1, 1]))
        if (step === 1) client.send(Buffer.alloc(4))
        if (step === 2) {
          const data = Buffer.alloc(24)
          data.writeUInt16BE(800)
          data.writeUInt16BE(500, 2)
          Buffer.from([32, 24, 0, 1, 0, 255, 0, 255, 0, 255, 16, 8, 0]).copy(data, 4)
          client.send(data)
          // A raw RFB frame with a taskbar at the very bottom, not just the handshake.
          const frame = Buffer.alloc(16 + 800 * 500 * 4)
          frame.writeUInt16BE(1, 2)
          frame.writeUInt16BE(800, 8)
          frame.writeUInt16BE(500, 10)
          frame.fill(Buffer.from([38, 49, 66, 255]), 16)
          frame.fill(Buffer.from([17, 22, 30, 255]), 16 + 800 * 472 * 4)
          for (let y = 478; y < 494; y++) {
            for (const x of [362, 392, 422]) {
              const start = 16 + (y * 800 + x) * 4
              frame.fill(Buffer.from([119, 177, 223, 255]), start, start + 64)
            }
          }
          client.send(frame)
          const caps = Buffer.alloc(16)
          caps[0] = 3
          caps.writeInt32BE(-8,4)
          caps.writeUInt32BE(0x1f000001,8)
          client.send(caps)
        }
        step++
      })
      client.send(Buffer.from('RFB 003.008\n'))
      return
    }
    const send = (data) => client.send(JSON.stringify({ jsonrpc: '2.0', ...data }))
    send({ method: 'event', params: { type: 'gateway.ready', payload: { session_authority: true } } })
    client.on('message', (raw) => {
      const { id, method, params: q } = JSON.parse(String(raw))
      const reply = (result) => send({ id, result })
      if (method === 'plugins.manage') {
        if (q.action === 'list' && q.profile !== old) {
          assert.ok(rows.some(row => row.name === q.profile))
          return reply({ plugins: [] })
        }
        assert.equal(q.profile, old)
        if (q.action === 'list')
          return reply({
            plugins: [
              {
                name: '文档插件',
                key: 'docs',
                source: 'bundled',
                status: 'enabled',
                settings_schema: [{ key: 'size', type: 'number', label: '分页大小', value: 6 }],
              },
            ],
          })
        pluginWrites.push(q)
        return reply({ ok: true })
      }
      if (method === 'connectors.accounts') return reply({ accounts: [] })
      if (method === 'mcp.servers.list') return reply({ servers: [{ name: 'workspace', transport: 'stdio' }] })
      if (method === 'vault.sources') return reply({ sources: [] })
      if (method === 'vault.list')
        return reply({ items: [{ id: 'example', kind: 'login', label: '开发环境', backend: 'local' }] })
      if (method === 'profiles.list') return reply({ profiles: rows })
      if (method === 'profiles.create') {
        rows.push({ name: q.name })
        return reply({ ok: true, name: q.name })
      }
      if (method === 'profiles.configure') {
        writes.push(q)
        if (q.ui_meta) {
          const row = rows.find((r) => r.name === q.name)
          row.ui_meta = { ...row.ui_meta, ...q.ui_meta }
          return reply({ applied: { ui_meta: true } })
        }
        if (q.model && !q.confirm_expensive_model)
          return reply({
            applied: { skills: true, toolsets: true, mcp_servers: true },
            confirm_required: true,
            confirm_message: '请确认切换。',
          })
        return reply({ ok: true, applied: { model: true, skills: true } })
      }
      if (method === 'model.options')
        return reply({
          providers: [{ slug: 'local', name: '本机', models: ['model-1', 'model-2'], authenticated: true }],
        })
      if (method === 'profiles.describe') return reply(profile)
      if (method === 'session.list') return reply({ sessions: [{ id: 'sid-' + q.profile, title: 'Bot Chat' }] })
      if (method === 'session.resume')
        return reply({
          session_id: q.session_id,
          execution_generation: 1,
          revision: 1,
          messages: [{ role: 'assistant', row_id: 1, text: '今天的工作安排已经整理好了。' }],
          info: {},
        })
      if (method === 'cron.manage') {
        if (q.action === 'list')
          return reply({
            jobs: exists
              ? [{ ...job, job_id: job.id, prompt: undefined, prompt_preview: '仅摘要', schedule: '0 9 * * *' }]
              : [],
            scoped: q.profile,
          })
        assert.equal(q.profile, old)
        if (q.action === 'remove') {
          exists = false
          return reply({ success: true, removed_job: { job_id: q.name } })
        }
        job.enabled = q.action === 'resume'
        return reply({ success: true, job })
      }
      if (method === 'display.status')
        return reply({ supported: true, installed: true, running: true, lease, profile_key: 'desktop' })
      if (method === 'display.observe') return reply({ viewer_id: viewer, lease, ticket: 'ticket' })
      if (method?.startsWith('display.lease.')) {
        assert.equal(q.viewer_id, viewer)
        const hand = method.endsWith('acquire')
        if (hand) acquired++
        else released++
        lease = { epoch: lease.epoch + 1, holder: hand ? 'human' : 'agent', viewer_hash: hand ? hash : null }
        return reply({ lease })
      }
      if (id != null) reply({})
    })
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  p.setDefaultTimeout(11000)
  p.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => p.getByRole('button', { name, exact: true })
  try {
    if (app)
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1320, 845))
    await p.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
    await p.getByPlaceholder('输入账号').fill('测试')
    await p.getByPlaceholder('输入密码').fill('demo')
    await btn('登录').click()
    await p.locator('.nameplate').click()
    await p.locator('.routineOpen').waitFor()
    if (process.argv.includes('--dialogs')) {
      await checkDialogs(p, shot, app)
      assert.deepEqual(errors, [])
      return
    }
    await shot('detail-sidebar')
    await p.locator('.voicePick').click()
    const speed = p.getByRole('slider', { name: '朗读速度' })
    await p.evaluate(() => {
      window.rateTicks = 0
      document.addEventListener('animationstart', (e) => {
        if (e.animationName === 'rateTick') window.rateTicks++
      })
    })
    await speed.press('ArrowRight')
    assert.equal(await p.locator('.voiceSettings output').innerText(), '1.15×')
    await p.waitForFunction(() => window.rateTicks > 0)
    assert.equal(await p.locator('.voiceChoices button:not(.voiceSelect)').count(), 0)
    await shot('detail-voices')
    await p.keyboard.press('Escape')
    await p.locator('.routineOpen').click()
    await p
      .locator('.runPrompt')
      .getByText(/整理项目进度/)
      .waitFor()
    await shot('detail-job')
    await btn('展开').click()
    await btn('收起').click()
    await btn('编辑').click()
    await p.getByLabel('名称', { exact: true }).fill('工作日报')
    await btn('保存').click()
    await p.locator('.routineModal h2').getByText('工作日报').waitFor()
    assert.deepEqual(tasks, [{ name: '工作日报' }])
    await btn('删除').click()
    await btn('确认删除此任务').click()
    await p.locator('.routineOpen').waitFor({ state: 'hidden' })
    const centered = async () => {
      await p.locator('.detail .quietStatus').first().waitFor()
      await p.waitForTimeout(350)
      const gap = await p
        .locator('.detail .quietStatus')
        .first()
        .evaluate((el) => {
          const a = el.getBoundingClientRect(),
            b = el.closest('.detailBody').getBoundingClientRect()
          return Math.abs(a.left + a.width / 2 - b.left - b.width / 2)
        })
      assert.ok(gap < 1, '空状态中心偏差 ' + gap)
    }
    const color = (el) => getComputedStyle(el).backgroundColor
    await centered()
    for (const name of ['.aboutEdit', '.screenOption']) {
      const card = p.locator('.detail ' + name)
      await p.mouse.move(10, 120)
      const before = await card.evaluate(color)
      await card.hover()
      await p.waitForTimeout(260)
      assert.notEqual(await card.evaluate(color), before)
    }
    await shot('detail-centered')
    await btn('资料库').click()
    await centered()
    await shot('detail-empty-library')
    await btn('动态').click()
    await p.locator('.screenOption').click()
    await btn('取得控制权').waitFor()
    await p.locator('.vnc canvas').first().waitFor()
    async function checkViewer() {
      await p.waitForTimeout(450)
      const check = await p.evaluate(() => {
        const canvas = document.querySelector('.vnc canvas'),
          r = canvas.getBoundingClientRect()
        const bar = document.querySelector('.screenBar').getBoundingClientRect()
        return {
          cursor: getComputedStyle(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
            .cursor,
          canvas: getComputedStyle(canvas).cursor,
          margin: bar.top - r.bottom,
          height: r.height,
        }
      })
      assert.ok(check.margin >= 0 && check.height > 120, JSON.stringify(check))
      assert.equal(check.cursor, 'default')
      assert.equal(check.canvas, 'default')
    }
    await checkViewer()
    assert.equal(await p.locator('[data-desktop-paste]').count(), 0)
    if (app) await app.evaluate(({clipboard}, sample) => {
      globalThis.pasteReads = 0
      clipboard.readText = () => { globalThis.pasteReads++; return sample }
      clipboard.writeText = () => { throw Error('No clipboard writeback allowed') }
    },fixture)
    async function checkCaptionGap() {
      await p.waitForFunction(
        () => {
          const r = document.querySelector('.desktopView .dismiss').getBoundingClientRect()
          return r.top >= (navigator.windowControlsOverlay?.getTitlebarAreaRect()?.bottom || 50) + 4
        },
        undefined,
        { timeout: 3000 },
      )
    }
    await checkCaptionGap()
    await shot('detail-view-only')
    await p.evaluate(() => (document.documentElement.dataset.theme = 'light'))
    await p.locator('[data-tip="全屏"]').hover()
    await p.locator('.appTip:popover-open').waitFor()
    await shot('tip-remote-light')
    const colors = await p
      .locator('.desktopView')
      .evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el.querySelector('h2')).color])
    assert.equal(colors[0], 'rgb(252, 252, 252)')
    assert.equal(colors[1], 'rgb(28, 28, 28)')
    await p.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
    if (app) {
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(790, 600))
      await checkCaptionGap()
      await shot('polish-remote-small')
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1320, 845))
    }
    await p.locator('[data-tip="全屏"]').click()
    await p.locator('[data-tip="退出全屏"]').waitFor()
    await p.mouse.move(26, 26)
    await p.locator('[data-tip="退出全屏"]').hover()
    await p.locator('.appTip:popover-open').filter({ hasText: '退出全屏' }).waitFor()
    await checkViewer()
    await p.locator('[data-tip="退出全屏"]').click()
    await p.locator('[data-tip="全屏"]').waitFor()
    await btn('取得控制权').click()
    await btn('交还控制权').waitFor()
    assert.ok(
      await p
        .locator('.vnc canvas')
        .first()
        .evaluate((canvas) => {
          const r = canvas.getBoundingClientRect()
          return document.elementFromPoint(r.left + r.width / 2, r.bottom - 2) === canvas
        }),
      '远程桌面底边应能接收鼠标操作',
    )
    assert.equal(
      await p
        .locator('.vnc canvas')
        .first()
        .evaluate((el) => getComputedStyle(el).pointerEvents),
      'auto',
    )
    if (app) {
      await app.evaluate(({BrowserWindow}) => BrowserWindow.getAllWindows()[0].focus())
      const paste = btn('粘贴本机文本')
      await paste.evaluate(el => el.click())
      assert.equal(await app.evaluate(() => globalThis.pasteReads),0)
      await paste.click()
      const awaitPaste = async count => {
        for (let i=0; i<60 && pasted.length<count; i++) await p.waitForTimeout(40)
        assert.equal(pasted.length,count, await p.locator('.desktopPasteHint').allTextContents().then(t=>t.join()))
        assert.equal(pasted.at(-1),fixture)
      }
      await awaitPaste(1)
      await p.keyboard.press('Control+v')
      await awaitPaste(2)
      await p.keyboard.press('Control+Shift+v')
      await awaitPaste(3)
      assert.deepEqual(shortcuts,[118,118,86])
      assert.equal(await app.evaluate(() => globalThis.pasteReads),3)
      await shot('desktop-paste')
    }
    await btn('交还控制权').click()
    await btn('取得控制权').waitFor()
    assert.equal(await p.locator('[data-desktop-paste]').count(), 0)
    await checkViewer()
    await btn('取得控制权').click()
    await btn('交还控制权').waitFor()
    await p.keyboard.press('Escape')
    await p.locator('.desktopView').waitFor({ state: 'hidden' })
    assert.equal(acquired, 2)
    assert.equal(released, 2)
    await p.locator('.detailTools [data-tip="设置"]').click()
    await p.getByLabel('角色指令').waitFor()
    await shot('detail-settings')
    await btn('高级设置').click()
    await p.locator('.agentSections nav').getByText('记忆与上下文').click()
    const memory = p.getByRole('switch', { name: '启用长期记忆' })
    await memory.click()
    await shot('detail-config')
    await btn('保存设置').click()
    await p.getByText('已保存到 项目小助手').waitFor()
    assert.deepEqual(settingsWrites, [{ profile: old, config: { memory: { memory_enabled: true } } }])
    assert.ok(
      !JSON.stringify(await p.evaluate((id) => window.hermes.agentFields(id), old)).includes('do-not-forward'),
    )
    await p.locator('.agentSections nav').getByText('语音', { exact: true }).click()
    await p.getByRole('combobox', { name: '通话引擎' }).click()
    await p.getByRole('option', { name: 'Grok Voice' }).click()
    await btn('保存设置').click()
    await p.getByText('已保存到 项目小助手').waitFor()
    assert.equal(settingsWrites[1].config.voice.voice_chat_mode, 'grok-live')
    await p.locator('.agentSections nav').getByText('安全与审批').click()
    await p.getByRole('combobox', { name: '命令审批模式' }).click()
    await p.getByRole('option', { name: '智能审批' }).click()
    await btn('保存设置').click()
    await btn('确认修改').waitFor()
    assert.equal(settingsWrites.length, 2)
    await btn('取消').click()
    await btn('还原').click()
    assert.equal(settingsWrites.length, 2)
    await p.locator('.agentSections nav').getByText('消息渠道').click()
    const advanced = (name) => p.locator('.agentSections nav').getByText(name, { exact: true }).click()
    const main = p.locator('.agentPage')
    const modal = p.locator('.agentEditor')
    await main.getByText('Telegram', { exact: true }).click()
    assert.equal(await modal.getByLabel('机器人密钥', { exact: true }).inputValue(), '')
    await modal.getByLabel('允许用户').fill('123,456')
    await shot('detail-channel')
    await modal.getByRole('button', { name: '保存' }).click()
    await modal.waitFor({ state: 'hidden' })
    assert.deepEqual(channelWrites, [
      { profile: old, enabled: true, env: { ALLOW_IDS: '123,456' }, clear_env: [] },
    ])
    await advanced('插件')
    await main.getByText('文档插件').click()
    await modal.getByRole('button', { name: '编辑配置' }).click()
    await modal.getByLabel('分页大小').fill('9')
    await modal.getByRole('button', { name: '保存' }).click()
    await modal.waitFor({ state: 'hidden' })
    assert.deepEqual(pluginWrites, [{ profile: old, action: 'settings', key: 'docs', values: { size: 9 } }])
    await advanced('模型供应商')
    await main.getByText('EXAMPLE_API_KEY', { exact: true }).click()
    assert.equal(await modal.getByLabel('新值', { exact: true }).getAttribute('type'), 'password')
    await modal.getByRole('button', { name: '取消' }).click()
    await advanced('角色指令')
    await main.getByLabel('角色指令').fill('临时草稿')
    await btn('还原').click()
    assert.equal(await main.getByLabel('角色指令').inputValue(), profile.soul)
    for (const [name, selector] of [
      ['模型', 'vision'],
      ['工具集', '可用工具'],
      ['技能', '技能文件'],
      ['连接应用', 'MCP 服务管理'],
      ['浏览器与保险库', '开发环境'],
      ['通用与身份', '复制智能体'],
    ]) {
      await advanced(name)
      await main.getByText(selector, { exact: false }).first().waitFor()
    }
    await advanced('模型')
    await main.locator('.agentCollection button.settingRow').filter({ hasText: /^demo/ }).click()
    await modal.getByText('编辑预设', { exact: true }).click()
    assert.equal(await modal.getByLabel('参考模型', { exact: true }).inputValue(), 'sample/abc')
    await modal.getByRole('button', { name: '取消' }).click()
    await advanced('工具集')
    await main.locator('.agentCollection button.settingRow').filter({ hasText: /^web/ }).click()
    await modal.getByText('测试搜索服务 · 当前').click()
    await modal.getByText('设为当前服务商').waitFor()
    await modal.getByRole('button', { name: '关闭', exact: true }).last().click()
    await advanced('智能体概览')
    assert.equal(await main.locator('.overviewTiles button').count(), 18)
    assert.equal(await p.evaluate(() => typeof window.hermes.nativeSettings), 'undefined')
    await shot('detail-advanced')
    assert.ok((await p.locator('.profileTabs').boundingBox()).y >= 0)
    exists = true
    await p.locator('.agentSections nav').getByText('例行任务').click()
    await p.locator('.agentPage .routineOpen').getByText('工作日报').waitFor()
    await p.locator('.agentPage .routineOpen').click()
    await p.locator('.routineModal h2').getByText('工作日报').waitFor()
    await p.keyboard.press('Escape')
    await p.locator('.routineModal').waitFor({ state: 'hidden' })
    await p.locator('.agentPage [data-tip="新建例行任务"]').click()
    await p.locator('.createRoutine').waitFor()
    await p.keyboard.press('Escape')
    await p.locator('.createRoutine').waitFor({ state: 'hidden' })
    await p.locator('.profileTabs').getByText('设置', { exact: true }).click()
    await btn('同步名称到网页版').click()
    await p.locator('.syncName').waitFor({ state: 'hidden' })
    assert.equal(writes[0].ui_meta['hermes-bots'].title, '项目小助手')
    assert.equal(writes[0].ui_meta['hermes-bots'].custom, 9)
    assert.equal(writes[0].ui_meta_expected_revisions['hermes-bots'], 4)
    await btn('选择模型').click()
    await p.getByPlaceholder('搜索供应商或模型').fill('model-2')
    await p.locator('.modelSearch button').first().click()
    assert.equal(await p.getByLabel('模型 ID').inputValue(), 'model-2')
    await btn('工具与 MCP 服务').click()
    await p.getByRole('switch', { name: /workspace/ }).click()
    await p.getByRole('switch', { name: /web/ }).click()
    await p.locator('.profileTabs').getByText('知识').click()
    await p.getByRole('switch', { name: '项目分析' }).click()
    await shot('detail-knowledge')
    await btn('保存更改').click()
    await btn('确认切换').click()
    await p.getByText('已保存到 Hermes').waitFor()
    assert.deepEqual(writes[1].disabled_skills, ['项目分析', '文稿校对'])
    assert.deepEqual(writes[1].enabled_toolsets, ['files'])
    assert.deepEqual(writes[1].enabled_mcp_servers, ['workspace'])
    assert.equal(writes[2].confirm_expensive_model, true)
    assert.ok(!writes[2].disabled_skills)
    await p.locator('.knowledgeFiles button').click()
    await p.locator('.libraryPane').waitFor()
    await btn('动态').click()
    {
      if (app) await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(825, 640))
      await p.evaluate(() => (document.documentElement.dataset.theme = 'light'))
      await p.locator('.detailTools [data-tip="设置"]').click()
      await p.getByLabel('角色指令').waitFor()
      await shot('detail-light')
      await btn('高级设置').click()
      await p.locator('.agentSections nav').getByText('语音', { exact: true }).click()
      await shot('detail-small-settings')
      assert.equal(await p.locator('.agentPage .switch.on').first().evaluate(color), 'rgb(23, 130, 250)')
      const size = await p
        .locator('.agentSections')
        .evaluate((el) => ({ width: el.clientWidth, scroll: el.scrollWidth, height: el.clientHeight }))
      assert.ok(size.scroll <= size.width + 1 && size.height > 200, JSON.stringify(size))
      await btn('关闭智能体设置').click()
      await p.evaluate(() => (document.documentElement.dataset.theme = 'dark'))
    }
    await p.keyboard.press('Control+n')
    await p.locator('.create input').fill('小红书运营')
    await p.locator('.create .primary').click()
    await p.locator('.nameplate').getByText('小红书运营').waitFor()
    assert.equal(rows[1].name, 'u5c0f-u7ea2-u4e66-u8fd0-u8425')
    assert.equal(rows[1].ui_meta['hermes-bots'].title, '小红书运营')
    assert.deepEqual(errors, [])
    console.log(
      'Both empty states centered, hover, noVNC cursor, fullscreen, control, profile config, native channel, plugin, provider and profile forms, voice, routines and CJK creation passed',
    )
  } catch (e) {
    console.log({ errors, writes, body: (await p.locator('body').innerText()).slice(-530) })
    await shot('detail-failed')
    throw e
  } finally {
    for (const client of ws.clients) client.terminate()
    ws.close()
    http.close()
  }
}
if (import.meta.main) {
  const { page, app, shot } = await start()
  try {
    await checkDetails(page, shot, app)
  } finally {
    await app.close()
  }
}

async function checkDialogs(p, shot, app) {
  const modal = p.locator('.agentEditor')
  const click = async (locator) => locator.click()
  const advanced = (name) => click(p.locator('.agentSections nav').getByText(name, { exact: true }))
  const add = (name) =>
    click(
      p
        .locator('.agentPage .agentCollection')
        .filter({ hasText: name })
        .getByRole('button', { name: '添加', exact: true }),
    )
  const btn = (name) => modal.getByRole('button', { name, exact: true })
  const check = async (name) => {
    await modal.waitFor()
    await shot(name)
    const data = await modal.evaluate((el) => {
      const rect = el.getBoundingClientRect()
      const outside = Array.from(el.querySelectorAll('.editorField,.actions button,.editorOptions button'))
        .filter((e) => e.scrollWidth > e.clientWidth + 1)
        .map((e) => e.innerText)
      const head = el.querySelector('.dialogHeading').getBoundingClientRect()
      const content = el.querySelector('.editorScroll').getBoundingClientRect()
      const actions = el.querySelector('.actions')
      return {
        outside,
        head,
        content,
        fits:
          head.bottom <= content.top + 1 &&
          rect.top >= 0 &&
          rect.bottom <= innerHeight + 1 &&
          el.scrollHeight <= el.clientHeight + 1 &&
          !outside.length &&
          (!actions || actions.getBoundingClientRect().bottom <= rect.bottom + 1),
        shade: document.querySelector('.modalShade')?.getBoundingClientRect().width,
      }
    })
    assert.ok(data.fits && data.shade, JSON.stringify(data))
  }
  const close = async () => {
    await p.keyboard.press('Escape')
    await modal.waitFor({ state: 'hidden' })
  }
  await p.locator('.detailTools [data-tip="设置"]').click()
  await p.getByRole('button', { name: '高级设置' }).click()
  await advanced('浏览器与保险库')
  await add('保险库')
  await check('dialogs-vault')
  await btn('登录账号').click()
  await check('dialogs-login')
  await close()
  await advanced('模型供应商')
  await add('自定义端点')
  await check('dialogs-endpoint')
  await btn('测试连接').click()
  await modal.getByRole('alert').waitFor()
  await modal.getByLabel('名称', { exact: true }).fill('本地开发')
  await modal.getByLabel('默认模型', { exact: true }).fill('demo-model')
  await modal.getByLabel('服务地址', { exact: true }).fill('https://example.test/v1')
  const secret = modal.getByLabel('API 密钥', { exact: true })
  await secret.fill('hidden')
  await btn('显示API 密钥').click()
  assert.equal(await secret.getAttribute('type'), 'text')
  await btn('隐藏API 密钥').click()
  assert.equal(await secret.getAttribute('type'), 'password')
  await btn('测试连接').click()
  await modal.getByText('连接成功 demo-model').waitFor()
  if (app) await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(770, 590))
  await p.evaluate(() => {
    localStorage.setItem('hermesbot.theme', 'light')
    window.dispatchEvent(new Event('bot-theme'))
  })
  await p.waitForFunction(
    () =>
      getComputedStyle(document.querySelector('.agentEditor .actions .primary')).backgroundColor ===
      'rgb(28, 28, 28)',
  )
  await modal.locator('.editorScroll').evaluate((el) => (el.scrollTop = el.scrollHeight))
  await check('dialogs-small-light')
  await close()
  await add('自定义端点')
  await check('dialogs-light')
  await modal.getByRole('combobox', { name: '接口协议' }).click()
  await p.getByRole('option', { name: 'Responses', exact: true }).click()
  await close()
  await advanced('浏览器与保险库')
  await add('保险库')
  await check('dialogs-vault-light')
  await btn('付款信息').click()
  await check('dialogs-payment')
  await close()
  await p.keyboard.press('Escape')
  await p.locator('.botProfile').waitFor({ state: 'hidden' })
  await p.keyboard.press('Control+n')
  await p.locator('.create').waitFor()
  await shot('dialogs-create')
  await p.keyboard.press('Escape')
  await p.locator('.create').waitFor({ state: 'hidden' })
  await p.keyboard.press('Control+/')
  await p.locator('.shortcutSheet').waitFor()
  await shot('dialogs-keys')
  console.log(
    'Dialog layouts, vault options, secret visibility, validation, endpoint probe, themes and keyboard dismissal OK',
  )
}
