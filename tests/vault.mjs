import { start } from './helpers.mjs'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { WebSocketServer } from 'ws'

export async function checkVault(p, shot, app) {
  const errors = []
  p.on('pageerror', (e) => errors.push(e.message))
  const http = createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json')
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
  const sid = 'site-chat'
  let send,
    client,
    open = [],
    running = false,
    generation = 1
  const event = (type, payload = {}) =>
    send({ method: 'event', params: { type, payload, session_id: sid, execution_generation: generation } })
  const request = (key, method, params = {}) => ({
    id: 'srq-' + key,
    method: 'vault.' + method,
    params: { session_id: sid, ...params },
  })
  const login = request('login', 'save_login', {
    site: 'wrong.example',
    origin: 'https://accounts.example.com',
  })
  const code = request('otp', 'code', { site: 'accounts.example.com', hint: '查看邮箱中的验证码' })
  const master = request('unlock', 'unlock_prompt', { backend: 'bitwarden', display_name: 'untrusted' })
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
            { role: 'assistant', content: q.session_id === sid ? '可以帮你处理网页任务。' : '另一个会话' },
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
        event('message.interim', { text: '已打开登录页，请核对网站后填写。' })
        return
      }
      if (method === 'session.interrupt') {
        running = false
        return reply({ interrupted: true, execution_generation: generation })
      }
      if (id != null) reply({})
    })
  })
  const form = p.locator('.vaultPrompt')
  const field = (name) => form.getByLabel(name, { exact: true })
  const button = (name) => p.getByRole('button', { name, exact: true })
  const draft = p.locator('.ProseMirror')
  const verify = async (id, expected) => {
    for (let i = 0; i < 100 && !answers.some((a) => a.id === 'srq-' + id); i++) await p.waitForTimeout(40)
    const frames = answers.filter((a) => a.id === 'srq-' + id)
    assert.equal(frames.length, 1)
    assert.ok(frames[0].result?.value === expected, 'Unexpected vault response')
    await form.waitFor({ state: 'hidden' })
  }
  p.setDefaultTimeout(14000)
  try {
    if (app) await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].showInactive())
    await p.getByPlaceholder('https://hermes.example.com').fill('http://127.0.0.1:' + http.address().port)
    await p.getByPlaceholder('输入账号').fill('演示')
    await p.getByPlaceholder('输入密码').fill('test')
    await button('登录').click()
    await p.getByText('可以帮你处理网页任务。', { exact: true }).last().waitFor()
    await draft.fill('帮我登录示例网站')
    await draft.press('Enter')
    await p.locator('.thread').getByText('已打开登录页，请核对网站后填写。').waitFor()
    await draft.fill('未发送草稿')
    event('tool.start', { name: 'browser_vault', tool_id: 'v', args: { action: 'save_login' } })
    send(login)
    await form.waitFor()
    assert.equal(await draft.isVisible(), false)
    assert.equal(await form.locator('.vaultSite').innerText(), 'https://accounts.example.com')
    assert.equal(await field('网站密码').getAttribute('type'), 'password')
    await shot('vault-login')
    await button('保存并填充').click()
    assert.equal(answers.length, 0)
    await field('网站账号').fill('person@example.com')
    await field('网站密码').fill('  test-only-vault-349!  ')
    send(login)
    await field('网站密码').press('Enter')
    await verify(
      'login',
      JSON.stringify({ identifier: 'person@example.com', password: '  test-only-vault-349!  ' }),
    )
    assert.equal(await draft.innerText(), '未发送草稿')
    send(code)
    await form.waitFor()
    await p.evaluate(() => (document.documentElement.dataset.theme = 'light'))
    if (app)
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(768, 585))
    await shot('vault-code')
    await field('验证码').fill('017529')
    await button('填入验证码').click()
    await verify('otp', '017529')
    send(master)
    await form.getByText('解锁 Bitwarden').waitFor()
    await shot('vault-unlock')
    await field('主密码').fill('test-master-230!')
    await button('解锁').click()
    await verify('unlock', 'test-master-230!')
    send(request('cancel', 'unlock_prompt', { backend: 'onepassword' }))
    await field('主密码').fill('do-not-send-349')
    await field('主密码').press('Escape')
    await verify('cancel', '')
    send(request('expire', 'code', { site: 'accounts.example.com' }))
    await field('验证码').fill('019287')
    event('request.cancel', { id: 'srq-expire', method: 'vault.code', reason: 'resolved' })
    await form.waitFor({ state: 'hidden' })
    assert.equal(answers.length, 4)
    const again = request('replay', 'save_login', login.params)
    open = [again]
    send(again)
    await field('网站密码').fill('do-not-send-349')
    await p.locator('[data-bot-id="spare"] .rosterRow').click()
    await form.waitFor({ state: 'hidden' })
    await p.locator('[data-bot-id="default"] .rosterRow').click()
    await field('网站密码').waitFor()
    assert.equal(await field('网站密码').inputValue(), '')
    await field('网站密码').fill('do-not-send-349')
    client.terminate()
    await form.waitFor({ state: 'hidden' })
    await field('网站密码').waitFor()
    assert.equal(await field('网站密码').inputValue(), '')
    open = []
    await form.getByRole('button', { name: '取消' }).click()
    await verify('replay', '')
    event('tool.complete', {
      name: 'browser_vault',
      tool_id: 'v',
      result: { error_type: 'prompt_unavailable', success: false },
    })
    await p.locator('.vaultFallback').waitFor()
    await button('打开保险库').click()
    await p.locator('.accountVault').waitFor()
    await p.keyboard.press('Escape')
    await p.locator('.accountVault').waitFor({ state: 'hidden' })
    send(request('stop', 'code', { site: 'accounts.example.com' }))
    await field('验证码').fill('019287')
    await button('停止当前任务').click()
    await form.waitFor({ state: 'hidden' })
    assert.equal(answers.length, 5)
    assert.equal(calls.filter((x) => x.method === 'prompt.submit').length, 1)
    const leak = /test-only-vault|test-master|person@example\.com|do-not-send|019287|017529/
    assert.ok(!leak.test(JSON.stringify(calls)))
    assert.ok(
      !leak.test(
        await p.evaluate(() => JSON.stringify([localStorage, sessionStorage, document.body.innerText])),
      ),
    )
    assert.deepEqual(errors, [])
    console.log(
      'Vault login, OTP, unlock, decline, cancellation, draft, switching, reconnect, fallback and stop OK',
    )
  } catch (e) {
    console.log('Vault flow stopped after', answers.length, 'replies', errors.length, 'page errors')
    throw e
  } finally {
    for (const socket of server.clients) socket.terminate()
    server.close()
    http.close()
  }
}
if (import.meta.main) {
  const { page, shot, app } = await start()
  try {
    await checkVault(page, shot, app)
  } finally {
    await app.close()
  }
}
