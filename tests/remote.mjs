import { WebSocketServer } from 'ws'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { start } from './helpers.mjs'
import { createServer } from 'node:http'
let issued = 0,
  logins = 0,
  loggedOut = false
const http = createServer(async (req, res) => {
  assert.equal(req.headers['x-hermes-session-token'], undefined)
  const address = new URL(req.url, 'http://localhost')
  res.setHeader('content-type', 'application/json')
  if (address.pathname === '/hermes/api/auth/providers')
    return res.end(
      JSON.stringify({
        providers: [
          { name: 'other', supports_password: false },
          { name: 'basic', supports_password: true },
        ],
      }),
    )
  if (address.pathname === '/hermes/auth/password-login') {
    assert.equal(req.method, 'POST')
    let raw = ''
    req.setEncoding('utf8')
    for await (const chunk of req) raw += chunk
    const body = JSON.parse(raw)
    assert.equal(body.provider, 'basic')
    assert.equal(body.username, '本机测试')
    if (body.password !== password) {
      res.writeHead(401)
      return res.end('{}')
    }
    logins++
    res.setHeader('Set-Cookie', [
      'hermes_session_at=first; HttpOnly; Path=/hermes; Max-Age=3600',
      'hermes_session_rt=refresh; Path=/hermes; HttpOnly; Max-Age=3600',
    ])
    return res.end('{"ok":true}')
  }
  assert.ok(req.headers.cookie?.includes('hermes_session_at=' + (issued ? 'rotated' : 'first')))
  assert.ok(req.headers.cookie?.includes('hermes_session_rt=refresh'))
  if (address.pathname === '/hermes/api/auth/ws-ticket') {
    assert.equal(req.method, 'POST')
    issued++
    res.setHeader('Set-Cookie', 'hermes_session_at=rotated; HttpOnly; Path=/hermes; Max-Age=3600')
    return res.end(JSON.stringify({ ticket: 'once-' + issued }))
  }
  if (address.pathname === '/hermes/auth/logout') {
    loggedOut = true
    res.writeHead(302, { location: '/login' })
    return res.end()
  }
  if (address.pathname === '/hermes/api/fs/download') {
    assert.equal(address.searchParams.get('profile'), 'default')
    assert.equal(address.searchParams.get('session_id'), 'sid-default')
    assert.equal(address.searchParams.get('path'), '/workspace/清单.json')
    calls.push('read-file')
    return res.end(JSON.stringify({ 文件: '测试清单', 条数: 2 }))
  }
  if (address.pathname === '/hermes/api/sessions/search') {
    const profile = address.searchParams.get('profile')
    assert.equal(profile, 'books')
    calls.push('search')
    return res.end(
      JSON.stringify({ results: [{ session_id: 'sid-books', snippet: '远端存档', role: 'assistant' }] }),
    )
  }
  if (req.method === 'DELETE' && address.pathname === '/hermes/api/profiles/books') {
    calls.push('delete')
    profiles.splice(
      profiles.findIndex((p) => p.name === 'books'),
      1,
    )
    return res.end('{"ok":true}')
  }
  res.writeHead(404)
  res.end('{}')
})
const server = new WebSocketServer({ server: http })
http.listen(0, '127.0.0.1')
await once(http, 'listening')
const url = 'http://127.0.0.1:' + http.address().port + '/hermes'
const calls = [],
  password = ' 测试密码 98 ',
  history = [{ role: 'assistant', text: '网关已就绪', row_id: 17, request_id: 'req-17' }]
const profiles = [
  { name: 'default', display_name: '测试助手' },
  { name: 'books', display_name: '读书助手', canonical_session: { id: 'sid-books' } },
]
let onMove
let client,
  links = 0,
  room,
  events = []
server.on('connection', (ws, req) => {
  if (
    req.url !== '/hermes/api/ws' ||
    ws.protocol !== 'hermes-gateway-v1' ||
    !req.headers['sec-websocket-protocol'].includes('hermes-gateway-ticket.once-' + (links + 1))
  ) {
    ws.close(4401)
    return
  }
  client = ws
  links++
  const send = (v) => ws.send(JSON.stringify({ jsonrpc: '2.0', ...v }))
  const event = (type, payload, profile = 'default') =>
    send({
      method: 'event',
      params: { type, payload, profile, session_id: 'sid-' + profile, execution_generation: 1 },
    })
  ws.on('message', (raw) => {
    const { id, method, params: p } = JSON.parse(String(raw))
    if (id === 'request-text' && !method) {
      assert.deepEqual(JSON.parse(String(raw)).result, {
        answers: { scope: '请先看附件里的第二页' }, outcome: 'submitted',
      })
      calls.push('clarified-text')
      return
    }
    if (id === 'request-qa' && !method) {
      assert.equal(JSON.parse(String(raw)).result.answers.task, '检查文档')
      calls.push('clarified')
      event('tool.start', { tool_id: 't2', name: 'read_file' })
      event('tool.progress', { tool_id: 't2', name: 'read_file', message: '检查目录', percent: 65 })
      return
    }
    calls.push(method)
    const result = (r) => send({ id, result: r })
    switch (method) {
      case 'profiles.describe':
        return result({
          skills: [{ name: '文档整理', enabled: true }],
          toolsets: [{ name: '文档工具', enabled: true }],
        })
      case 'plugins.list':
        return result({ plugins: [{ name: '知识检索', version: '1.2', enabled: true }] })
      case 'connectors.catalog':
        return result({ connectors: [{ name: '应用检索', slug: 'search', category: '搜索' }] })
      case 'connectors.list':
        return result({ connectors: [] })
      case 'vault.list':
        return result({ items: [{ label: '测试保险库条目', kind: 'login' }] })
      case 'session.usage':
        return result({ model: 'Hermes Mock', input: 120, output: 80, calls: 2 })
      case 'message.react':
        return result({ row_id: 42, reactions: [{ author: 'user', emoji: p.emoji }] })
      case 'profiles.list':
        return result({ profiles })
      case 'profiles.create':
        profiles.push({ name: p.name })
        return result({ name: p.name, ok: true })
      case 'profiles.configure':
        if (onMove && p.name === 'books') {
          onMove({
            params: p,
            finish: (accept) => {
              if (accept) profiles.find((r) => r.name === p.name).ui_meta = p.ui_meta
              result({ applied: { ui_meta: accept } })
            },
          })
          return
        }
        profiles.find((r) => r.name === p.name).ui_meta = p.ui_meta
        return result({ applied: { ui_meta: true } })
      case 'session.list':
        return result({ sessions: [{ id: 'sid-' + p.profile, title: 'Bot Chat' }] })
      case 'session.resume':
        return result({
          session_id: p.session_id,
          revision: 1,
          execution_generation: 1,
          messages:
            p.profile === 'default'
              ? history
              : p.profile === 'books'
                ? [{ role: 'assistant', text: '远端存档', row_id: 42 }]
                : [],
          info: {},
        })
      case 'groups.capabilities':
        return result({
          driver: true,
          persistent_process: true,
          methods: [
            'groups.list',
            'groups.send',
            'groups.create',
            'groups.state',
            'groups.log',
            'groups.members.update',
            'groups.attachment.download',
          ],
        })
      case 'groups.list':
        return result({ rooms: room ? [room] : [] })
      case 'groups.create':
        room = { ...p, revision: 3 }
        return result({ room })
      case 'groups.log':
        return result({ events: events.slice(p.since_seq), cursor: events.length })
      case 'groups.state':
        return result({ room, driver_status: { working: false } })
      case 'groups.members.update':
        assert.equal(p.expected_revision, room.revision)
        assert.ok(p.event_id)
        assert.deepEqual(p.members.slice(0, 2), room.members.slice(0, 2))
        room = { ...room, members: p.members, revision: room.revision + 1 }
        return result({ room })
      case 'groups.attachment.download':
        assert.equal(p.room_id, room.room_id)
        assert.equal(p.attachment_id, 'sheet-1')
        assert.equal(p.event_id, 'member-event-1')
        calls.push('read-group')
        return result({
          data_base64: Buffer.from(
            '项目,结果\\n目录,已更新'.replace('\\n', String.fromCharCode(10)),
          ).toString('base64'),
        })
      case 'groups.send':
        events.push({
          event_id: p.event_id,
          kind: 'message.user',
          actor: { id: 'desktop' },
          payload: p.payload,
        })
        if (events.length === 1)
          events.push({
            event_id: 'member-event-1',
            kind: 'message.member',
            actor: { id: 'books', profile: 'books', display_name: '读书助手' },
            payload: {
              thread_id: 'thread-a',
              text: '需要我做什么？',
              attachments: [{ attachment_id: 'sheet-1', name: '目录.csv', size: 31 }],
            },
          })
        return result({ accepted: true })
      case 'file.attach':
        return result({ attached: true, ref_text: '[资料.txt]' })
      case 'prompt.submit':
        assert.ok(p.api_text.startsWith(p.text + '\n\n'))
        assert.ok(!p.text.includes('桌面聊天表达偏好'))
        if (p.text === '继续核对') {
          assert.equal(p.reply_to?.excerpt, '清单.json')
          calls.push('file-reply')
          result({
            ref: { session_id: p.session_id },
            admission_id: 'accepted2',
            status: 'streaming',
            submission_id: p.submission_id,
          })
          event('message.start', { user_submission_id: p.submission_id, user_text: p.text })
          event('message.complete', { text: '已完成核对' })
          return
        }
        assert.equal(p.reply_to?.row_id, 17)
        assert.equal(p.reply_to?.excerpt, '网关已就绪')
        assert.equal(p.reply_to?.author, 'assistant')
        assert.ok(!p.text.includes('网关已就绪'))
        history.push({ role: 'user', text: p.text, display_metadata: { reply_to: p.reply_to } })
        result({
          ref: { session_id: p.session_id },
          admission_id: 'accepted',
          status: 'streaming',
          submission_id: p.submission_id,
        })
        event('message.start', { user_submission_id: p.submission_id, user_text: p.text })
        event('message.delta', { offset: 0, text: '正在处理' })
        event('approval.request', {
          prompt_id: 'permission',
          choices: ['once', 'deny'],
          command: '测试命令',
          execution_generation: 1,
        })
        return
      case 'approval.respond':
        assert.equal(p.choice, 'deny')
        result({ resolved: 1 })
        history.push({ role: 'assistant', text: '已拒绝操作' })
        event('message.complete', { text: '已拒绝操作' })
        return
      default:
        return result({})
    }
  })
  send({ method: 'event', params: { type: 'gateway.ready', payload: { session_authority: true } } })
})
const { page: p, app, errors, shot, home } = await start()
p.setDefaultTimeout(12000)
try {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1160, 790))
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].showInactive())
  await p.getByPlaceholder('https://hermes.example.com').fill(url)
  await p.getByPlaceholder('输入账号').fill('本机测试')
  const secret = p.getByPlaceholder('输入密码')
  const submit = p.getByRole('button', { name: '登录', exact: true })
  await secret.fill('wrong')
  await submit.click()
  await p.getByText('账号或密码不正确').waitFor()
  assert.equal(issued, 0)
  await secret.fill(password)
  await submit.click()
  await p.locator('.thread').getByText('网关已就绪').waitFor()
  assert.ok(!readFileSync(join(home, 'gateway.bin')).includes(password))
  const saved = await app.evaluate(
    ({ safeStorage }, bytes) => JSON.parse(safeStorage.decryptString(Buffer.from(bytes))),
    Array.from(readFileSync(join(home, 'gateway.bin'))),
  )
  assert.equal(saved.username, '本机测试')
  assert.ok(!JSON.stringify(saved).includes(password))
  assert.ok(saved.cookies.includes('rotated'))

  // Hold the first remote write while the user drags the bot back.
  const books = p.locator('[data-bot-id="books"]')
  const pin = p.locator('.pins [data-bot-id="books"]')
  const nextMove = () =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('未收到分组更新请求')), 12000)
      onMove = (write) => {
        clearTimeout(timer)
        resolve(write)
      }
    })
  const dragBooks = async (destination) => {
    await books.hover()
    await p.mouse.down()
    const box = await books.boundingBox()
    await p.mouse.move(box.x + 15, box.y + 16)
    await p.locator('.ghost').waitFor()
    await destination.hover()
    await p.mouse.up()
    await p.locator('.ghost').waitFor({ state: 'detached' })
  }
  const first = nextMove()
  await dragBooks(p.locator('[data-bot-id="default"]'))
  await pin.waitFor()
  const save = await first
  assert.equal(save.params.ui_meta['hermes-bot-desktop'].pinned, true)
  const reverse = nextMove()
  await dragBooks(p.locator('.folder .foldTitle'))
  await pin.waitFor({ state: 'detached' })
  save.finish(true)
  const undo = await reverse
  assert.equal(undo.params.ui_meta['hermes-bot-desktop'].pinned, false)
  undo.finish(false)
  await pin.waitFor()
  await p.getByText(/资料有冲突或未完整保存/).waitFor()
  onMove = undefined
  await dragBooks(p.locator('.folder .foldTitle'))
  await pin.waitFor({ state: 'detached' })
  await p.locator('.folder [data-bot-id="books"]').waitFor()
  await p.locator('.line.bot').hover()
  await p.locator('.line.bot [aria-label="回复"]').click()
  await p.locator('.replying').waitFor()
  await p
    .locator('input[type=file]')
    .setInputFiles({ name: '资料.txt', mimeType: 'text/plain', buffer: Buffer.from('demo') })
  await p.locator('.ProseMirror').fill('请检查附件')
  await p.getByRole('button', { name: '发送', exact: true }).click()
  await p.getByText('拒绝', { exact: true }).click()
  await p.locator('.thread').getByText('已拒绝操作').waitFor()
  assert.ok(calls.includes('file.attach'))
  const push = (type, payload) =>
    client.send(
      JSON.stringify({
        jsonrpc: '2.0',
        method: 'event',
        params: { type, payload, profile: 'default', execution_generation: 1, session_id: 'sid-default' },
      }),
    )
  push('message.start', { turn_id: 'next' })
  push('reasoning.delta', { text: '不应在界面出现的文本' })
  client.send(
    JSON.stringify({
      jsonrpc: '2.0',
      id: 'request-qa',
      method: 'clarify',
      params: {
        session_id: 'sid-default',
        profile: 'default',
        questions: [
          { qid: 'task', question: '希望先处理哪一项？', choices: ['生成图表', '检查文档', '整理归档'] },
        ],
      },
    }),
  )
  await p.locator('.askCard').waitFor()
  await shot('choices')
  await p.locator('.answerChoice').nth(1).click()
  await p.locator('.answered').waitFor()
  await p.locator('.activity.running button').click()
  await p.getByText('检查目录', { exact: true }).waitFor()
  assert.equal(await p.getByText('不应在界面出现的文本').count(), 0)
  await shot('steps')
  client.send(JSON.stringify({
    jsonrpc: '2.0', id: 'request-text', method: 'clarify',
    params: {
      session_id: 'sid-default', profile: 'default',
      questions: [{ qid: 'scope', question: '先看哪一页？', choices: ['首页', '末页'] }],
    },
  }))
  await p.locator('.askCard.promptGlow').waitFor()
  await p.locator('.ProseMirror').fill('请先看附件里的第二页')
  await p.getByRole('button', { name: '发送', exact: true }).click()
  await p.locator('.answered').getByText('请先看附件里的第二页').waitFor()
  assert.equal(calls.filter(c => c === 'clarified-text').length, 1)
  push('tool.complete', { tool_id: 't2', name: 'read_file', duration_s: 1.8 })
  push('message.complete', { text: '已检查，文件如下。\nMEDIA:/workspace/清单.json' })
  await p.locator('.fileMain').filter({ hasText: '清单.json' }).click()
  await p.locator('.textFile').filter({ hasText: '测试清单' }).waitFor()
  assert.ok(calls.includes('read-file') && calls.includes('clarified'))
  await p.locator('.ProseMirror').fill('继续核对')
  await p.keyboard.press('Enter')
  await p.locator('.raised .thread').getByText('已完成核对').waitFor()
  assert.ok(calls.includes('file-reply'))
  await p.locator('[data-tip="关闭预览"]').click()
  client.terminate()
  await p.getByText('正在重新连接…').waitFor()
  await p.locator('.login').waitFor({ state: 'hidden', timeout: 10000 })
  assert.equal(links, 2)
  await p.keyboard.press('Control+n')
  await p.locator('.create input').fill('远程新成员')
  await p.locator('.actions .primary').click()
  await p.locator('.nameplate').getByText('远程新成员').waitFor()
  await p.keyboard.press('Control+Shift+n')
  await p.locator('.search input').fill('远程讨论组')
  for (let i = 0; i < 2; i++) await p.locator('.results button').nth(i).click()
  await p.locator('.actions .primary').click()
  await p.locator('.nameplate').getByText('远程讨论组').waitFor()
  await p.locator('.ProseMirror').click()
  await p.keyboard.insertText('@')
  await p.locator('.atMenu').waitFor()
  assert.equal(await p.locator('.atMenu button').count(), room.members.length)
  await p.locator('.atMenu button').filter({ hasText: '读书助手' }).click()
  await p.locator('.mentionChip').waitFor()
  await p.keyboard.insertText('群聊测试')
  await p.keyboard.press('Enter')
  await p.locator('.thread').getByText('群聊测试').waitFor()
  assert.equal(events[0].payload.text, '@books 群聊测试')
  assert.ok(calls.includes('groups.send'))
  await p.locator('.thread').getByText('需要我做什么？').waitFor()
  assert.equal(await p.locator('[data-tip="表情回应"]').count(), 0)
  await p.locator('.fileMain').filter({ hasText: '目录.csv' }).click()
  await p.locator('.gridScroll td').filter({ hasText: '已更新' }).waitFor()
  await p.locator('[data-tip="关闭预览"]').click()
  assert.ok(calls.includes('read-group'))
  await p.locator('.line.bot .bubble').click({ button: 'right' })
  assert.equal(await p.locator('.messageMenu .emojiBar').count(), 0)
  await p.locator('.messageMenu').getByText('回复', { exact: true }).click()
  await p.locator('.ProseMirror').fill('列出目录')
  await p.keyboard.press('Enter')
  await p.locator('.thread .line.user').last().getByText('列出目录', { exact: false }).waitFor()
  assert.equal(events.at(-1).payload.thread_id, 'thread-a')
  assert.equal(events.at(-1).payload.text, '@books 列出目录')
  assert.ok(!calls.includes('message.react'))
  await p.locator('.nameplate').click()
  await p.locator('.tabs').getByText('成员', { exact: true }).click()
  await p.locator('.memberAdd').click()
  await p.locator('.botPicker button').first().click()
  const extra = p.locator('.memberRow').filter({ hasText: '远程新成员' })
  await extra.waitFor()
  assert.equal(room.members.length, 3)
  await extra.hover()
  await extra.locator('.removeMember').click()
  await p.locator('.destructive').click()
  await extra.waitFor({ state: 'hidden' })
  assert.equal(room.members.length, 2)
  assert.equal(room.revision, 5)
  await p.locator('[data-tip="收起详情"]').click()
  const search = async (text) => {
    await p.keyboard.press('Control+k')
    await p.locator('.palette input').fill(text)
  }
  await search('知识检索')
  await p.getByRole('option').filter({ hasText: '知识检索' }).click()
  await p.locator('.catalog').getByText('知识检索').waitFor()
  await p.keyboard.press('Escape')
  await search('远端存档')
  await p.getByRole('option').filter({ hasText: '远端存档' }).click()
  await p.locator('.thread').getByText('远端存档').waitFor()
  await p.locator('.line.bot').hover()
  await p.locator('[data-tip="表情回应"]').click()
  await p.locator('.emojiBar button').first().click()
  await p.locator('.reactions').waitFor()
  await search('设置')
  await p.getByRole('option').filter({ hasText: '用量' }).click()
  await p.locator('.prefs article .option').filter({ hasText: 'Hermes Mock' }).waitFor()
  await p.locator('nav').getByText('权限').click()
  await p.locator('.prefs article .option').filter({ hasText: '文档工具' }).waitFor()
  await p.locator('nav').getByText('保险库').click()
  await p
    .locator('.prefs article .agentCollection .settingRow')
    .filter({ hasText: '测试保险库条目' })
    .waitFor()
  await p.keyboard.press('Escape')
  await p.locator('.rosterRow').filter({ hasText: '读书助手' }).click({ button: 'right' })
  await p.getByRole('menuitem', { name: '删除' }).click()
  assert.ok(!calls.includes('delete'))
  await p.locator('.destructive').click()
  await p.locator('.rosterRow').filter({ hasText: '读书助手' }).waitFor({ state: 'hidden' })
  assert.ok(calls.includes('delete') && calls.includes('search') && calls.includes('message.react'))
  assert.equal(logins, 1)
  assert.equal(issued, 2)
  await p.keyboard.press('Control+,')
  await p.locator('.prefs nav').getByText('账户').click()
  await p.getByText('退出登录并清除本机登录状态').click()
  await p.getByPlaceholder('输入密码').waitFor()
  assert.ok(!existsSync(join(home, 'gateway.bin')))
  await p.waitForTimeout(250)
  assert.ok(loggedOut)
  assert.deepEqual(errors, [])
  console.log('WebSocket / Electron integration OK', links, 'connections', calls.length, 'requests')
} catch (e) {
  await shot('remote-failure')
  console.error(calls)
  throw e
} finally {
  await app.close()
  server.close()
  http.close()
}
