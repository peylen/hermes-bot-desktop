import { start } from './helpers.mjs'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'
import { once } from 'node:events'

async function checkDraftAlignment(page, shot, narrow = false) {
  const editor = page.locator('.ProseMirror')
  const measure = () => page.locator('.composer').evaluate((el) => {
    const box = (selector) => el.querySelector(selector).getBoundingClientRect()
    const model = box('.sessionPick')
    const mic = box('.dictate')
    return {
      right: el.getBoundingClientRect().right - model.right,
      shield: el.getBoundingClientRect().right - box('.approvalPick').right,
      gap: mic.left - model.right,
      dy: mic.top - model.top,
    }
  })
  const baseline = await measure()
  const check = async () => {
    const current = await measure()
    for (const key of Object.keys(baseline))
      assert.ok(Math.abs(current[key] - baseline[key]) < 1, JSON.stringify({ baseline, current }))
  }
  const paste = () => editor.evaluate((el) => {
    const data = new DataTransfer()
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    const gradient = ctx.createLinearGradient(0, 0, canvas.width, canvas.height)
    gradient.addColorStop(0, '#11475f')
    gradient.addColorStop(1, '#8cdaca')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    const png = atob(canvas.toDataURL().split(',')[1])
    data.items.add(new File([Uint8Array.from(png, (c) => c.charCodeAt(0))], 'paste.png', { type: 'image/png' }))
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  await editor.click()
  await paste()
  await page.locator('.draftMedia').waitFor()
  await check()
  await editor.fill('这个是什么意思')
  await check()
  await shot(narrow ? 'picker-paste-narrow' : 'picker-paste')
  await paste()
  await page.locator('.draftMedia').nth(1).waitFor()
  await editor.fill('第一行\n第二行')
  await check()
  await page.locator('.line.bot .bubble').last().hover()
  await page.locator('.line.bot [aria-label="回复"]').last().click()
  await page.locator('.composeWrap.replying').waitFor()
  await check()
  for (let i = 0; i < 2; i++) {
    await page.locator('.draftMedia').first().hover()
    await page.locator('.draftRemove').first().click()
  }
  await check()
  await page.getByRole('button', { name: '取消回复' }).click()
  await editor.fill('')
  await check()
  console.log('Picker alignment with pasted images, multiline text, replies and removal', baseline)
}

export async function checkPicker(page, shot, app, canonical = true) {
  const http = createServer((req, res) => {
    res.setHeader('content-type', 'application/json')
    if (req.url === '/api/auth/providers')
      return res.end(JSON.stringify({ providers: [{ name: 'basic', supports_password: true }] }))
    if (req.url === '/auth/password-login') {
      res.setHeader('set-cookie', 'hermes_session_at=test; HttpOnly; Path=/')
      return res.end('{"ok":true}')
    }
    if (req.url === '/api/auth/ws-ticket') return res.end('{"ticket":"test"}')
    res.writeHead(404)
    res.end('{}')
  })
  const server = new WebSocketServer({ server: http })
  let model = 'atlas-chat',
    effort = 'medium',
    revision = 2
  const log = [],
    sent = [],
    errors = []
  const ref = '@「技能 · computer-use (skill:computer-use)」'
  const items = ['atlas-chat', 'atlas-pro', 'atlas-fast', 'unavailable']
  const info = () => ({ model, provider: 'local', reasoning_effort: effort })
  server.on('connection', (client) => {
    function send(data) {
      client.send(JSON.stringify({ jsonrpc: '2.0', ...data }))
    }
    const event = (type, payload) =>
      send({ method: 'event', params: { type, payload, session_id: 'work', profile: 'desk' } })
    event('gateway.ready', { session_authority: canonical })
    client.on('message', (raw) => {
      const { method, params: q, id } = JSON.parse(String(raw))
      const reply = (result) => send({ id, result })
      if (method === 'profiles.list')
        return reply({
          profiles: [
            {
              name: 'desk',
              display_name: '办公助手',
              ui_meta: { 'hermes-bot-desktop': { role: 0, color: '#ff7900' } },
            },
          ],
        })
      if (method === 'session.list') return reply({ sessions: [{ title: 'Bot Chat', id: 'work' }] })
      if (method === 'session.resume')
        return reply({
          session_id: 'work',
          revision,
          execution_generation: 1,
          info: info(),
          messages: [
            { role: 'user', text: ref + ' 刷一下 B 站，看看有关今天 AI 新闻', row_id: 1 },
            { role: 'assistant', text: '好的，我会先整理今天的热门动态。', row_id: 2 },
            {
              role: 'user',
              text: '**' + ref + '** @「插件 · Notes (plugin:Notes)」 查看 https://example.com',
              row_id: 3,
            },
            { role: 'assistant', text: '保留原始代码：`' + ref + '`', row_id: 4 },
          ],
        })
      if (method === 'model.options') {
        assert.equal(q.session_id, 'work')
        assert.equal(q.profile, 'desk')
        return reply({
          ...info(),
          providers: [
            {
              name: '本地模型',
              slug: 'local',
              authenticated: true,
              models: items,
              unavailable_models: ['unavailable'],
              capabilities: {
                'atlas-pro': {
                  reasoning: true,
                  reasoning_efforts: ['low', 'medium', 'high'],
                  can_disable_reasoning: false,
                  context_window: 131072,
                },
                'atlas-fast': { reasoning: false },
                'atlas-chat': { reasoning: true, context_window: 65536 },
              },
            },
            { name: '其他', slug: 'other', authenticated: false, models: ['not-ready'] },
          ],
        })
      }
      if (method === 'profiles.describe')
        return reply({ name: 'desk', skills: [{ name: 'computer-use', enabled: true }] })
      if (method === 'session.mutate' || method === 'config.set') {
        log.push(q)
        assert.equal(method, canonical ? 'session.mutate' : 'config.set')
        assert.equal(q.session_id, 'work')
        assert.equal(q.profile, 'desk')
        const op = q.operation || q.key
        if (canonical) assert.equal(q.expected_revision, revision)
        if (op === 'model') {
          const target = canonical ? q.payload.model : q.value.split(' ')[0]
          if (!canonical) assert.equal(q.value, target + ' --provider local --session')
          if (target === 'atlas-pro' && !(q.payload?.confirm || q.confirm_expensive_model)) {
            return reply(
              canonical
                ? {
                    status: 'confirmation_required',
                    confirm: 'one-time',
                    session_id: 'work',
                    operation: op,
                    revision,
                    confirm_message: '这次切换可能增加费用。',
                  }
                : { key: 'model', confirm_required: true, confirm_message: '这次切换可能增加费用。' },
            )
          }
          model = target
        } else {
          assert.equal(op, 'reasoning')
          effort = canonical ? q.payload.effort : q.value
        }
        revision++
        reply(
          canonical
            ? {
                operation: op,
                session_id: 'work',
                status: 'applied',
                revision,
                model,
                provider: 'local',
                effort,
              }
            : { key: op, value: op === 'model' ? model : effort },
        )
        event('session.info', { ...info(), revision })
        return
      }
      if (method === 'prompt.submit') {
        sent.push({ ...info(), text: q.text })
        reply({
          admission_id: 'm1',
          status: 'started',
          ref: { session_id: 'work' },
          submission_id: q.submission_id,
        })
        event('message.start', { user_submission_id: q.submission_id, user_text: q.text })
        event('message.complete', { text: '已经整理好了。' })
        return
      }
      if (id != null) reply({})
    })
  })
  http.listen(0, '127.0.0.1')
  await once(http, 'listening')
  page.setDefaultTimeout(11000)
  page.on('pageerror', (e) => errors.push(e.message))
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const pill = btn('模型与推理强度'),
    menu = page.locator('.sessionMenu')
  const select = (name) => menu.locator('button').filter({ hasText: name }).click()
  try {
    if (app)
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1120, 760))
    await page.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
    await page.getByPlaceholder('输入账号').fill('演示')
    await page.getByPlaceholder('输入密码').fill('demo')
    await btn('登录').click()
    await pill.waitFor()
    await page.locator('.thread .user .messageRef').first().waitFor()
    assert.equal(await page.locator('.thread .user .messageRef').count(), 3)
    assert.doesNotMatch(await page.locator('.thread .user').first().innerText(), /skill:|「技能/)
    assert.equal(await page.locator('.thread code').innerText(), ref)
    assert.equal(await page.locator('.thread a').count(), 1)
    const editor = page.locator('.ProseMirror')
    await checkDraftAlignment(page, shot)
    await editor.click()
    await page.keyboard.insertText('@computer')
    await page.locator('.atMenu button').filter({ hasText: 'computer-use' }).click()
    await page.keyboard.insertText(' 把新闻按主题分类')
    await shot('picker-tags')
    await pill.click()
    await menu.getByText('atlas-pro', { exact: false }).waitFor()
    assert.doesNotMatch(await menu.innerText(), /unavailable|not-ready/)
    await shot('picker-models')
    await menu.locator('input').fill('pro')
    await select('atlas-pro')
    await btn('取消').click()
    assert.equal(model, 'atlas-chat')
    await select('atlas-pro')
    await btn('确认切换').click()
    await menu.waitFor({ state: 'hidden' })
    assert.match(await pill.innerText(), /atlas-pro/)
    await pill.click()
    await select('推理强度')
    assert.equal(await menu.locator('.pickerList button').count(), 3)
    await shot('picker-effort')
    await select('适合复杂分析')
    await menu.waitFor({ state: 'hidden' })
    assert.equal(effort, 'high')
    await btn('发送').click()
    await page.locator('.thread').getByText('已经整理好了。').waitFor()
    assert.equal((await editor.innerText()).trim(), '')
    assert.equal(sent.length, 1)
    assert.equal(sent[0].model, 'atlas-pro')
    assert.equal(sent[0].reasoning_effort, 'high')
    assert.ok(sent[0].text.includes(ref))
    assert.equal(await page.locator('.thread .user .messageRef').count(), 4)
    await page.evaluate(() => (document.documentElement.dataset.theme = 'light'))
    await pill.click()
    await select('atlas-fast')
    await menu.waitFor({ state: 'hidden' })
    await pill.click()
    await menu.getByText('不支持', { exact: true }).waitFor()
    assert.ok(await menu.locator('.reasonRow').isDisabled())
    await shot('picker-light')
    await page.keyboard.press('Escape')
    await menu.waitFor({ state: 'hidden' })
    await page.locator('.nameplate').click()
    await page.waitForFunction(() => document.querySelector('.composer').getBoundingClientRect().width < 520)
    const size = await page.locator('.composer').evaluate((el) => ({
      width: el.offsetWidth,
      right: el.getBoundingClientRect().right - el.querySelector('.mini.send').getBoundingClientRect().right,
      write: el.querySelector('.write').offsetWidth,
    }))
    assert.ok(size.right >= 0 && size.write > 85, JSON.stringify(size))
    await shot('picker-small')
    await checkDraftAlignment(page, shot, true)
    assert.deepEqual(errors, [])
    console.log('Session picker + mentions passed', canonical ? 'canonical' : 'legacy', log.length, size)
  } catch (e) {
    console.log(errors, log)
    await shot('picker-failed')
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
    await checkPicker(page, shot, app, !process.argv.includes('--legacy'))
  } finally {
    await app.close()
  }
}
