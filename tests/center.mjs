import { start } from './helpers.mjs'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
const version = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version
export async function checkCenter(p, shot, app) {
  const writes = [],
    errors = [],
    config = {
      default: {
        memory: { memory_enabled: false },
        timezone: 'Asia/Shanghai',
        approvals: { mode: 'manual' },
      },
      other: { memory: { memory_enabled: false }, timezone: 'UTC', approvals: { mode: 'smart' } },
    }
  const layout = process.argv.includes('--layout')
  const profiles = [
    { name: 'default', display_name: '小红书AI运营' },
    {
      name: 'other',
      display_name: 'Hermes问题修复智能体',
      description: '跟踪问题反馈、复现异常、修复客户端与网关的各类兼容性问题',
    },
    {
      name: 'buyer',
      display_name: '采购开发员',
      description: '供应商开发、询价比价、工艺调研、采购谈判准备与供应风险评估。',
    },
    { name: 'notes', display_name: '会议记录助手' },
    {
      name: 'archive',
      display_name: '杂活智能体 · 跨平台归档和历史记录整理助手（多项目协作）',
      description: '归档与整理',
    },
  ]
  const fixture = {
    display: { personality: '', show_reasoning: true },
    timezone: '',
    agent: {
      audio_input_mode: 'auto',
      image_input_mode: 'auto',
      video_input_mode: 'auto',
      reasoning_effort: 'high',
    },
    delegation: {
      provider: '',
      model: '',
      reasoning_effort: '',
      max_concurrent_children: 10,
      child_timeout_seconds: 0,
      max_spawn_depth: 1,
      max_summary_chars: 24000,
      inherit_mcp_toolsets: true,
      independent_completions: true,
    },
    fallback_providers: [{ model: 'demo-model', provider: 'demo' }],
    model_context_length: 0,
    voice: { instructions: '请使用中文。', barge_in: true },
    stt: { enabled: true, language: 'zh' },
    tts: { provider: 'edge' },
    memory: { memory_enabled: true },
  }
  const fields = Object.fromEntries(
    Object.entries(fixture).flatMap(([key, value]) =>
      typeof value === 'object' && !Array.isArray(value)
        ? Object.keys(value).map((k) => [key + '.' + k, {}])
        : [[key, {}]],
    ),
  )
  fields.timezone = { options: ['', 'Asia/Shanghai'] }
  fields['delegation.reasoning_effort'] = fields['agent.reasoning_effort'] = {
    options: ['', 'low', 'medium', 'high'],
  }
  const updates = [],
    models = { default: 'demo-model', other: 'demo-model' }
  const web = { default: true, other: true }
  let refused = true,
    archived = false
  let conflict = true,
    snapshotRevision = 4
  const http = createServer(async (req, res) => {
    res.setHeader('content-type', 'application/json')
    const send = (data) => res.end(JSON.stringify(data))
    const url = new URL(req.url, 'http://localhost'),
      profile = url.searchParams.get('profile')
    switch (url.pathname) {
      case '/api/auth/providers':
        return send({ providers: [{ name: 'basic', supports_password: true }] })
      case '/auth/password-login':
        res.setHeader('Set-Cookie', 'hermes_session_at=demo; Path=/; HttpOnly')
        return send({ ok: true })
      case '/api/auth/ws-ticket':
        return send({ ticket: 'test' })
      case '/api/config': {
        if (req.method === 'GET') return send(layout ? fixture : config[profile])
        let raw = ''
        for await (const chunk of req) raw += chunk
        const body = JSON.parse(raw)
        writes.push(body)
        if (profile === 'other' && refused) {
          res.writeHead(403)
          return send({})
        }
        Object.assign(config[profile], body.config)
        return send({ ok: true })
      }
      case '/api/config/schema':
        if (layout) return send({ fields })
        return send({
          fields: {
            timezone: {},
            'memory.memory_enabled': {},
            'approvals.mode': { options: ['manual', 'smart', 'off'] },
          },
        })
      case '/api/analytics/usage':
        return send({
          totals: {
            total_input: layout
              ? [1633503, 6494826, 1253246, 1536060, 166789][profiles.findIndex((b) => b.name === profile)]
              : profile === 'default'
                ? 8000
                : 1000,
            total_output: 500,
            total_sessions: 3,
            total_estimated_cost: 0.12,
          },
          by_model: [{ model: 'demo-model', input_tokens: 1000, output_tokens: 500 }],
        })
      case '/api/sessions/test/mutation-snapshot':
        assert.equal(profile, 'default')
        return send({
          session_id: 'test',
          exists: true,
          runtime_revision: snapshotRevision,
          runtime_generation: 2,
        })
      case '/api/sessions/test': {
        assert.equal(req.method, 'PATCH')
        let raw = ''
        for await (const chunk of req) raw += chunk
        const body = JSON.parse(raw)
        assert.equal(body.profile, 'default')
        assert.equal(body.expected_revision, snapshotRevision++)
        assert.equal(body.expected_generation, 2)
        assert.ok(body.request_id)
        if (conflict) {
          conflict = false
          res.writeHead(409)
          return send({ detail: 'revision_conflict' })
        }
        archived = body.archived
        return send({ ok: true })
      }
      case '/api/sessions':
        return send({
          sessions:
            archived === (url.searchParams.get('archived') === 'only')
              ? [{ id: 'test', title: '旧会话', archived }]
              : [],
          total: archived === (url.searchParams.get('archived') === 'only') ? 1 : 0,
        })
      case '/api/status':
        return send({ version: '1.5', gateway_state: 'running', active_sessions: 1 })
      case '/api/system/stats':
        return send({ system: 'Windows', cpu_percent: 23, memory: { percent: 67 }, disk: { percent: 42 } })
      case '/api/config/issues':
        return send({ issues: [] })
    }
    res.writeHead(404)
    send({})
  })
  const server = new WebSocketServer({ server: http })
  server.on('connection', (client) => {
    const send = (data) => client.send(JSON.stringify({ jsonrpc: '2.0', ...data }))
    send({ method: 'event', params: { type: 'gateway.ready', payload: { session_authority: true } } })
    client.on('message', (raw) => {
      const { id, method, params: q } = JSON.parse(raw.toString()),
        reply = (result) => send({ id, result })
      if (layout && method === 'profiles.list') return reply({ profiles })
      if (layout && method === 'session.usage')
        return send({ id, error: { code: -32601, message: 'unsupported' } })
      if (layout && method === 'session.stats')
        return reply({
          input_tokens: 23400,
          output_tokens: 139,
          model: 'Hermes · Demo',
          context_tokens: 1000,
          context_length: 4000,
          api_calls: 2,
        })
      if (method === 'profiles.list')
        return reply({
          profiles: [
            { name: 'default', display_name: '办公助手' },
            { name: 'other', display_name: '设计助手' },
          ],
        })
      if (method === 'session.list') return reply({ sessions: [{ id: 'active', title: 'Bot Chat' }] })
      if (method === 'session.resume')
        return reply({
          session_id: 'active',
          execution_generation: 1,
          messages: [{ role: 'assistant', text: '今天的会议已经整理好了。', row_id: 1 }],
          info: {},
        })
      if (method === 'session.usage')
        return reply({
          model: 'demo-model',
          context_max: 10000,
          context_used: 3500,
          input: 3000,
          output: 500,
          calls: 5,
          plan_gauge: { label: '团队额度', used_bp: 3800 },
        })
      if (method === 'profiles.describe')
        return reply({
          model: { provider: 'test', default: models[q.name] },
          toolsets: [
            { name: 'web', label: '浏览器工具', enabled: web[q.name] },
            { name: 'file', label: '文件工具', enabled: true },
          ],
        })
      if (method === 'model.options')
        return reply({
          providers: [
            {
              slug: 'test',
              name: 'Test',
              models: q.profile === 'other' ? ['demo-new'] : ['demo-new', 'only-default'],
            },
          ],
        })
      if (method === 'profiles.configure') {
        updates.push(q)
        if (q.enabled_toolsets) {
          web[q.name] = q.enabled_toolsets.includes('web')
          return reply({ applied: { toolsets: true } })
        }
        if (q.name === 'other' && !q.confirm_expensive_model)
          return reply({ confirm_required: true, confirm_message: '模型额外费用测试' })
        models[q.name] = q.model
        return reply({ applied: { model: true } })
      }
      if (method === 'vault.list') return reply({ items: [{ label: '办公邮箱', kind: 'login' }] })
      if (method === 'vault.sources') return reply({ sources: [] })
      if (id != null) reply({})
    })
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  p.on('pageerror', (e) => errors.push(e.message))
  p.setDefaultTimeout(13000)
  const button = (name) => p.getByRole('button', { name, exact: true })
  const nav = (name) => p.locator('.prefs nav').getByText(name, { exact: true }).click()
  try {
    if (app)
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1160, 790))
    await p.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
    await p.getByPlaceholder('输入账号').fill('测试用户')
    await p.getByPlaceholder('输入密码').fill('demo')
    await button('登录').click()
    await p.locator('.thread .bubble').first().waitFor()
    if (process.argv.includes('--about')) {
      await p.keyboard.press('Control+,')
      await nav('关于')
      const about = p.locator('.centerModal .aboutPage')
      const check = async (name) => {
        assert.equal(await about.locator('.aboutVersion').innerText(), 'v' + version)
        await p.waitForTimeout(320)
        const layout = await about.evaluate((root) => {
          const rect = (selector) => root.querySelector(selector).getBoundingClientRect()
          const avatar = rect('.avatar.r13')
          const update = rect('.aboutUpdate')
          const meta = rect('.aboutMeta')
          const links = rect('.aboutLinks')
          const article = root.closest('article')
          return {
            overflow: article.scrollWidth - article.clientWidth,
            bottom: article.scrollHeight - article.clientHeight,
            logo: avatar.width,
            center: Math.abs(avatar.x + avatar.width / 2 - (links.x + links.width / 2)),
            gap: links.top - update.bottom,
            titleGap: rect('strong').top - avatar.bottom,
            updateGap: update.top - meta.bottom,
          }
        })
        console.log(name, layout)
        const compact = name === 'about-en-zoom'
        assert.ok(layout.overflow <= 1 && layout.bottom <= 1)
        assert.ok(layout.gap >= 14 && layout.logo >= 55)
        if (!compact) assert.ok(layout.center <= 1 && layout.titleGap >= 7 && layout.updateGap >= 10)
        const selected = p.locator('.prefs nav button.selected')
        assert.ok(await selected.evaluate((button) => {
          const box = button.getBoundingClientRect()
          const nav = button.parentElement.getBoundingClientRect()
          return box.top >= nav.top - 1 && box.bottom <= nav.bottom + 1
        }))
        await shot(name)
      }
      await check('about-dark')
      await app.evaluate(({ ipcMain }) => {
        ipcMain.removeHandler('open-web')
        ipcMain.handle('open-web', (_event, url) => { globalThis.testProjectUrl = url })
      })
      await about.getByRole('button', { name: 'GitHub 仓库' }).click()
      for (let i = 0; i < 25 && !await app.evaluate(() => globalThis.testProjectUrl); i++)
        await p.waitForTimeout(40)
      assert.equal(await app.evaluate(() => globalThis.testProjectUrl), 'https://github.com/peylen/hermes-bot-desktop')
      for (const name of ['更新日志', '帮助中心', '发送反馈']) {
        await about.getByRole('button', { name, exact: true }).click()
        await p.locator('#prefs-heading').getByText(name, { exact: true }).waitFor()
        await nav('关于')
      }
      await p.evaluate(() => {
        localStorage.setItem('hermesbot.theme', 'light')
        window.dispatchEvent(new Event('bot-theme'))
      })
      await p.locator('html[data-theme=light]').waitFor()
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(766, 584))
      await check('about-light-small')
      await p.evaluate(() => {
        localStorage.setItem('hermesbot.language', 'en')
        localStorage.setItem('hermesbot.zoom', '140')
        window.dispatchEvent(new Event('desktop-prefs'))
      })
      await p.locator('html[lang=en]').waitFor()
      await check('about-en-zoom')
      await about.locator('.aboutUpdate').click()
      await p.locator('.updatesPanel').waitFor()
      assert.deepEqual(errors, [])
      return
    }
    if (process.argv.includes('--account-menu')) {
      await button('个人中心').hover()
      const row = p.locator('.menuAccount')
      await row.waitFor()
      assert.equal(await row.locator('svg').count(), 1)
      assert.equal(await row.locator('.lucide-chevron-right').count(), 0)
      assert.equal(await row.innerText(), '测试用户')
      await shot('account-menu-0171')
      await row.click()
      await p.locator('#prefs-heading').getByText('账户', { exact: true }).waitFor()
      await p
        .locator('.prefsCard')
        .filter({ hasText: '测试用户' })
        .getByText('已登录', { exact: true })
        .waitFor()
      await p.keyboard.press('Escape')
      await p.locator('.centerModal').waitFor({ state: 'hidden' })
      await button('个人中心').hover()
      const more = p.getByRole('menuitem', { name: '更多' })
      await more.waitFor()
      assert.equal(await more.locator('.lucide-chevron-right').count(), 1)
      await more.hover()
      await p.getByRole('menuitem', { name: '更新日志' }).click()
      await p.locator('.centerPane').getByText('Hermes Bot ' + version, { exact: true }).waitFor()
      await p.locator('.centerPane .prefsCard .option').first().waitFor()
      assert.deepEqual(errors, [])
      console.log('Account menu, account page, More submenu and release notes OK')
      return
    }
    if (process.argv.includes('--language-session')) {
      await p.keyboard.press('Control+,')
      await p.locator('.settingLanguage').click()
      await p.getByRole('option', { name: 'English', exact: true }).click()
      await p.locator('html[lang="en"]').waitFor()
      await nav('Advanced')
      const field = p.locator('.centerFields .settingRow').filter({ hasText: 'Time zone' })
      await field.waitFor()
      await shot('lang-advanced')
      await p.keyboard.press('Escape')
      await p.locator('.centerModal').waitFor({ state: 'hidden' })
      await p.locator('.approvalPick[data-mode="manual"]').waitFor()
      await button('Approvals').click()
      const menu = p.locator('.approvalMenu')
      await menu.locator('.pickerList button').filter({ hasText: 'Smart approval' }).waitFor()
      await menu.locator('.pickerList button').filter({ hasText: 'Approvals off' }).click()
      await menu.locator('.approvalWarning').waitFor()
      await shot('lang-approval')
      await button('Cancel').click()
      await menu.locator('.pickerList button').filter({ hasText: 'Smart approval' }).click()
      await button('Confirm change').click()
      await p.locator('.approvalPick[data-mode="smart"]').waitFor()
      assert.deepEqual(writes[0].config, { approvals: { mode: 'smart' } })
      await menu.waitFor({ state: 'detached' })
      await p.keyboard.press('Control+,')
      await p.locator('.settingLanguage').click()
      await p.getByRole('option', { name: '繁體中文', exact: true }).click()
      await p.locator('html[lang="zh-TW"]').waitFor()
      await p.keyboard.press('Escape')
      await p.locator('.centerModal').waitFor({ state: 'hidden' })
      await button('安全審批').click()
      await menu.locator('[aria-pressed=true]').filter({ hasText: '智慧審批' }).waitFor()
      await shot('lang-approval-tw')
      assert.equal(writes.length, 1)
      assert.deepEqual(errors, [])
      console.log('Localized remote settings and unchanged approval payload OK')
      return
    }
    if (process.argv.includes('--polish')) {
      const menu = p.locator('.approvalMenu')
      const symbol = (mode) =>
        p.locator('.approvalPick[data-mode=' + mode + '] svg').evaluate((el) => el.innerHTML)
      const manualIcon = await symbol('manual')
      await button('安全审批').click()
      await menu.locator('.pickerList button').filter({ hasText: '智能审批' }).waitFor()
      assert.equal(
        manualIcon,
        await menu
          .locator('[aria-pressed=true] svg')
          .first()
          .evaluate((el) => el.innerHTML),
      )
      await shot('polish-approval')
      assert.equal(await menu.locator('[aria-pressed=true]').count(), 1)
      await menu.locator('.pickerList button').filter({ hasText: '关闭审批' }).click()
      await menu.locator('.approvalWarning').waitFor()
      await button('取消').click()
      await menu.locator('.pickerList button').filter({ hasText: '智能审批' }).click()
      assert.equal(writes.length, 0)
      await button('确认更改').click()
      await menu.waitFor({ state: 'hidden' })
      assert.equal(writes.length, 1)
      assert.equal(writes[0].profile, 'default')
      assert.deepEqual(writes[0].config, { approvals: { mode: 'smart' } })
      const smartIcon = await symbol('smart')
      assert.notEqual(smartIcon, manualIcon)
      await button('安全审批').click()
      await menu.locator('[aria-pressed=true]').filter({ hasText: '智能审批' }).waitFor()
      await menu.locator('.pickerList button').filter({ hasText: '手动审批' }).click()
      config.default.approvals.mode = 'off'
      await button('确认更改').click()
      await menu.getByRole('alert').waitFor()
      assert.equal(writes.length, 1)
      await p.keyboard.press('Escape')
      await menu.waitFor({ state: 'hidden' })
      const offIcon = await symbol('off')
      assert.equal(new Set([offIcon, smartIcon, manualIcon]).size, 3)
      await shot('polish-approval-off')
      await p.locator('[data-bot-id="other"] .rosterRow').click()
      assert.equal(await symbol('smart'), smartIcon)
      await p.locator('[data-bot-id="default"] .rosterRow').click()
      assert.equal(await symbol('off'), offIcon)
      await button('个人中心').hover()
      await p.getByRole('menuitem', { name: '设置', exact: true }).waitFor()
      await p.mouse.move(500, 160)
      await p.locator('.personalMenu').waitFor({ state: 'hidden' })
      await button('个人中心').hover()
      await p.getByRole('menuitem', { name: '更多' }).hover()
      await p.getByRole('menuitem', { name: '键盘快捷键' }).waitFor()
      await shot('polish-menu')
      // Keep the closing menu mounted across Escape -> Ctrl+N. Open menus
      // must still consume global shortcuts, closed ones must not.
      await p.keyboard.press('Control+n')
      assert.equal(await p.locator('.create').count(), 0)
      const slowExit = await p.addStyleTag({
        content: '.personalMenu[data-ending-style]{transition-duration:1s !important}',
      })
      await p.getByRole('menuitem', { name: '键盘快捷键' }).click()
      await p.locator('.keyGrid').waitFor()
      await p.keyboard.press('Escape')
      await p.keyboard.press('Control+n')
      await p.locator('.shapes .r13').waitFor()
      await slowExit.evaluate((node) => node.remove())
      assert.equal(await p.locator('.shapes .eyes').count(), 14)
      await p.locator('.shapes').getByRole('button', { name: '办公助手', exact: true }).click()
      await button('颜色 5').click()
      await shot('polish-icons')
      await p.evaluate(() => {
        localStorage.setItem('hermesbot.theme', 'light')
        window.dispatchEvent(new Event('bot-theme'))
      })
      await p.locator('html[data-theme=light]').waitFor()
      await button('综合助手').click()
      await shot('polish-icons-light')
      assert.deepEqual(errors, [])
      console.log('Approval scope, cancel, stale write, hover menu and 14 icons passed')
      return
    }
    await button('个人中心').click()
    if (layout) {
      await p.getByRole('menuitem', { name: '设置', exact: true }).click()
      await verifyLayout(p, nav, button, app)
      assert.deepEqual(errors, [])
      return
    }
    await p.getByRole('menuitem', { name: '更多' }).hover()
    await p.getByRole('menuitem', { name: '键盘快捷键' }).waitFor()
    await shot('center-menu')
    await p.getByRole('menuitem', { name: '键盘快捷键' }).click()
    await p.locator('.keyGrid').waitFor()
    await shot('center-keys')
    await p.keyboard.press('Escape')
    await button('个人中心').click()
    await p.getByRole('menuitem', { name: '设置', exact: true }).click()
    await p.locator('.prefsCard').first().waitFor()
    await shot('center-general')
    await nav('用量')
    await p
      .locator('.prefs .option')
      .filter({ hasText: '输入与输出 Token' })
      .filter({ hasText: '10,000' })
      .waitFor()
    await shot('center-usage')
    await nav('高级设置')
    await p.getByText('各智能体的值不同', { exact: true }).waitFor()
    await button('记忆与上下文').click()
    await p.getByRole('switch', { name: '启用长期记忆' }).click()
    await shot('center-global')
    await p.locator('.centerModal > .dismiss').click()
    await button('继续编辑').waitFor()
    assert.equal(
      await p.locator('.centerModal').evaluate((el) => el.inert || getComputedStyle(el).opacity === '0'),
      false,
    )
    await p.locator('.confirmSettings .dismiss').click()
    await p.locator('.confirmSettings').waitFor({ state: 'detached' })
    assert.equal(
      await p.locator('.centerModal').evaluate((el) => el.inert || getComputedStyle(el).opacity === '0'),
      false,
    )
    await nav('模型')
    await button('继续编辑').click()
    assert.equal(writes.length, 0)
    await button('保存设置').click()
    await button('确认修改').waitFor()
    assert.equal(writes.length, 0)
    await button('确认修改').click()
    await p.getByText(/未完成的修改/).waitFor()
    assert.equal(writes.length, 2)
    assert.deepEqual(writes[0].config, { memory: { memory_enabled: true } })
    refused = false
    await button('保存设置').click()
    await button('确认修改').click()
    await p.getByText(/已保存，新会话|已保存，部分/).waitFor()
    assert.equal(writes.length, 3)
    assert.equal(writes.at(-1).profile, 'other')
    assert.equal(config.other.timezone, 'UTC')
    await nav('权限')
    await p.locator('.prefs .option').filter({ hasText: '浏览器工具' }).waitFor()
    await p.getByRole('switch', { name: '浏览器工具' }).click()
    await button('确认修改').click()
    await p.getByText('权限已更新').waitFor()
    assert.equal(updates.length, 1)
    assert.deepEqual(updates[0].enabled_toolsets, ['file'])
    assert.equal(web.other, true)
    await nav('模型')
    await p.locator('button.option').filter({ hasText: '默认模型' }).click()
    await p.locator('.modelSearch button').filter({ hasText: 'demo-new' }).waitFor()
    assert.equal(await p.locator('.modelSearch button').count(), 1)
    await p.locator('.modelSearch button').first().click()
    await button('确认切换').click()
    await p.getByText(/模型额外费用测试/).waitFor()
    await shot('center-model')
    assert.equal(updates.length, 3)
    assert.deepEqual(models, { default: 'demo-new', other: 'demo-model' })
    await button('确认切换').click()
    await p.getByText(/已保存，新会话使用该模型/).waitFor()
    assert.equal(updates.length, 4)
    assert.equal(updates.at(-1).name, 'other')
    assert.equal(updates.at(-1).confirm_expensive_model, true)
    assert.equal(models.other, 'demo-new')
    await nav('保险库')
    await p.getByText('办公邮箱').waitFor()
    await nav('会话')
    await p.locator('.prefs .option').filter({ hasText: '旧会话' }).waitFor()
    await p.locator('[data-tip="归档会话"]').click()
    await button('确认').click()
    await p.getByText(/会话已变化/).waitFor()
    assert.equal(archived, false)
    await p.locator('[data-tip="刷新会话"]').click()
    await p.locator('[data-tip="归档会话"]').click()
    await button('确认').click()
    await p.getByText('暂无会话', { exact: true }).waitFor()
    assert.equal(archived, true)
    await button('已归档').click()
    await p.locator('[data-tip="恢复会话"]').click()
    await button('确认').click()
    await p.getByText('暂无会话', { exact: true }).waitFor()
    assert.equal(archived, false)
    await nav('网关与系统')
    await p.getByText('67%').waitFor()
    await nav('通用')
    if (app) await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setSize(776, 586))
    await p.getByRole('combobox', { name: '主题' }).click()
    await p.getByRole('option', { name: '浅色' }).click()
    await p.locator('html[data-theme=light]').waitFor()
    await shot('center-light')
    for (const name of ['语音', '模型', '通知', 'Bot', '账户', '关于']) {
      await nav(name)
      assert.ok(await p.locator('.prefs article').evaluate((e) => e.scrollWidth <= e.clientWidth + 1), name)
    }
    assert.deepEqual(errors, [])
    console.log(
      'Personal menu, shortcuts, usage, scope, partial retry, privacy, navigation and small window passed',
    )
  } catch (e) {
    console.log(errors, (await p.locator('body').innerText()).slice(-430))
    await shot('center-failed')
    throw e
  } finally {
    for (const client of server.clients) client.terminate()
    server.close()
    http.close()
  }
}
if (import.meta.main) {
  const { page, app, shot } = await start()
  try {
    await checkCenter(page, shot, app)
  } finally {
    await app.close()
  }
}

async function verifyLayout(p, nav, button, app) {
  if (app) await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].showInactive())
  const article = p.locator('.centerModal article')
  const check = async (name, expected = 0, scroll = false) => {
    if (expected)
      await article
        .locator('.identityRow')
        .nth(expected - 1)
        .waitFor()
    await article.evaluate((el, scroll) => {
      el.scrollTop = scroll ? el.scrollHeight : 0
    }, scroll)
    await p.mouse.move(32, 60)
    await p.waitForTimeout(400)
    const failures = await article.evaluate((el) => {
      const issues = []
      const rect = (e) => e.getBoundingClientRect()
      if (el.scrollWidth > el.clientWidth + 1) issues.push('article overflow')
      const modal = rect(el.closest('.centerModal'))
      if (modal.left < -1 || modal.top < -1 || modal.right > innerWidth + 1 || modal.bottom > innerHeight + 1)
        issues.push('modal outside viewport: ' + JSON.stringify([modal, innerWidth, innerHeight]))
      const bars = []
      for (const row of el.querySelectorAll('.identityRow')) {
        const logo = row.querySelector('.avatar'),
          text = row.querySelector('.rowCopy'),
          bar = row.querySelector('progress')
        if (logo) {
          const gap = rect(text).left - rect(logo).right
          if (Math.abs(rect(logo).left - rect(row).left) > 1 || rect(logo).width > 30 || gap > 14 || gap < 6)
            issues.push('avatar ' + gap)
        }
        if (bar) bars.push(rect(bar).left)
      }
      if (Math.max(...bars) - Math.min(...bars) > 1) issues.push('progress alignment')
      for (const item of el.querySelectorAll('.centerField > .settingRow')) {
        const card = rect(item.closest('fieldset')),
          desc = rect(item.firstElementChild),
          ctl = rect(item.querySelector('.dropTrigger') || item.lastElementChild)
        if (
          desc.left - card.left < 11 ||
          card.right - ctl.right < 11 ||
          Math.abs(desc.left - card.left - (card.right - ctl.right)) > 1
        )
          issues.push(
            item.innerText + ' uneven inset ' + (desc.left - card.left) + ' ' + (card.right - ctl.right),
          )
      }
      // The hover wash extends beyond each button, into the card padding.
      // Check it against the card, then measure content without that decoration.
      for (const row of el.querySelectorAll('.prefsCard button.option,.centerFields button.settingRow')) {
        const group = row.closest('.prefsCard, fieldset.centerFields')
        if (!group) continue
        const style = getComputedStyle(row, '::before')
        const left = rect(row).left + parseFloat(style.left)
        const right = rect(row).right - parseFloat(style.right)
        if (left < rect(group).left - 1 || right > rect(group).right + 1)
          issues.push('highlight outside card')
      }
      const measure = document.createElement('style')
      measure.textContent =
        '.centerModal :is(.prefsCard button.option,.centerFields button.settingRow)::before {content:none !important}'
      document.head.append(measure)
      for (const row of el.querySelectorAll(
        '.option,.settingRow,.centerTabs,.fallbackRows,.scopeRow,.prefsCard,.centerFields',
      )) {
        if (row.scrollWidth > row.clientWidth + 1)
          issues.push('overflow ' + row.className + ' ' + row.innerText.slice(0, 28))
      }
      measure.remove()
      return issues
    })
    const target = name.startsWith('compact') ? p : p.locator('.centerModal')
    const path = 'output/playwright/prefs-' + name + '.png'
    if (app && name.startsWith('compact')) {
      const bytes = await app.evaluate(async ({ BrowserWindow }) =>
        Array.from((await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG()),
      )
      const { writeFile } = await import('node:fs/promises')
      await writeFile(path, Buffer.from(bytes))
    } else await target.screenshot({ path, scale: name.startsWith('compact') ? 'device' : 'css' })
    assert.deepEqual(failures, [], name)
    console.log('OK', name)
  }
  await nav('Bot')
  await check('bots', 5)
  await nav('高级设置')
  await article.getByRole('combobox', { name: '图片输入方式' }).waitFor()
  await check('chat')
  await button('角色指令').click()
  await check('instructions', 5)
  await nav('模型')
  await check('model', 5)
  await article
    .locator('input[aria-label="并行子任务上限"]')
    .evaluate((e) => e.scrollIntoView({ block: 'center' }))
  await p
    .locator('.centerModal')
    .screenshot({ path: 'output/playwright/prefs-model-fields.png', scale: 'css' })
  await check('model-end', 5, true)
  await nav('用量')
  await p.getByText('23,400 / 139', { exact: true }).waitFor()
  await check('usage', 5, true)
  await nav('通用')
  await p.getByRole('combobox', { name: '主题' }).click()
  await p.getByRole('option', { name: '浅色' }).click()
  if (app)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(766, 584))
  else await p.setViewportSize({ width: 766, height: 584 })
  await check('general-light')
  await nav('Bot')
  await check('bots-light', 5)
  await nav('模型')
  await check('models-light', 5)
  await nav('语音')
  await check('voice-light', 0, true)
  await nav('用量')
  await check('usage-light', 5, true)
  await nav('高级设置')
  await article.getByRole('combobox', { name: '图片输入方式' }).waitFor()
  await check('chat-light', 0, true)
  for (const name of ['权限', '账户', '通知', '会话', '网关与系统', '保险库', '关于']) {
    await nav(name)
    await check('section-' + name)
  }
  await nav('高级设置')
  await article.getByRole('combobox', { name: '图片输入方式' }).waitFor()
  await p.evaluate(() => {
    localStorage.setItem('hermesbot.zoom', '140')
    window.dispatchEvent(new Event('desktop-prefs'))
  })
  await p.waitForTimeout(600)
  await check('compact', 0, true)
  await nav('模型')
  await check('compact-model', 5)
  await nav('用量')
  await check('compact-usage', 5, true)
}
