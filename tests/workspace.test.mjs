import { WindowChats } from '../electron/windowChats.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { eventChat } from '../src/gateway/protocol.ts'

// Bundle the same workspace as Vite, but drive its gateway calls deterministically.
const { outputFiles } = await build({
  entryPoints: ['src/gateway/model.ts'],
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'esm',
  footer: { js: '//# sourceURL=workspace.bundle.js' },
})
const { Workspace } = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
)
const url = 'http://localhost'
const order = 'hermesbot.order.' + JSON.stringify([url, 'test'])
const roster = 'hermesbot.roster.v2.' + JSON.stringify([url, 'test', 'install'])
const bot = { id: 'work', section: '', pinned: false, name: '工作' }
const room = { ...bot, id: 'room:r', members: ['work', 'default'] }
const open = () => new Workspace(url, false, null, 'test')
let storage, alerts
test.beforeEach(() => {
  storage = new Map()
  alerts = []
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: (key) => storage.delete(key),
    },
  })
  globalThis.window = {
    hermes: { notify: (...args) => alerts.push(args), deleteBot: async () => {} },
    setTimeout: (...args) => setTimeout(...args).unref(),
  }
})

test('damaged order cannot prevent startup or sorting', () => {
  for (const value of ['{', 'null', '"work"', '{}', 'false']) {
    storage.set(order, value)
    const w = open()
    w.bots = [bot]
    w.sort()
    assert.deepEqual(w.order, [])
  }
  storage.set(order, '[null,"work",1,"work","default"]')
  assert.deepEqual(open().order, ['work', 'default'])
})

test('partial roster restores only valid fields and clears removed overrides', () => {
  storage.set(
    roster,
    JSON.stringify({
      names: ['旧分组', null],
      hidden: 'work',
      rooms: { 'room:r': { section: '旧分组', pinned: true, id: 'wrong', name: 'bad' } },
    }),
  )
  const w = open()
  w.bots = [{ ...room }, bot]
  w.roster.bind('install')
  w.roster.apply()
  assert.deepEqual(
    w.roster.visible.map((b) => b.id),
    ['room:r', 'work'],
  )
  assert.deepEqual(w.roster.state.names, ['旧分组'])
  assert.equal(w.roster.isUnread(bot), false)
  assert.equal(w.bots[0].pinned, true)
  storage.delete(roster)
  w.roster.changed({ key: roster })
  assert.equal(w.bots[0].pinned, false)
  assert.equal(w.bots[0].section, '')
  storage.set(roster, 'null')
  w.roster.changed({ key: roster })
  assert.equal(w.roster.visible.length, 2)
})

test('deleted profile cannot leak its draft, quote, files or pending sync into a new profile', async () => {
  const w = open()
  w.roster.bind('install')
  w.bots = [bot]
  w.order = [bot.id]
  w.selected = bot.id
  w.setStartupBot(bot.id)
  w.chats.work = { sid: 's', lines: [] }
  w.settings.command(bot, '打开通知设置')
  assert.ok(w.settings.card('work'))
  for (const map of [w.files, w.drafts, w.draftDocs, w.quotes, w.pinnedFiles]) map.work = { text: '旧内容' }
  const pending = Promise.withResolvers()
  const syncing = w.sync(bot.id, () => pending.promise)
  await w.roster.remove(bot)
  pending.resolve({ sid: 's', lines: [{ text: '旧记录' }] })
  await syncing
  for (const map of [w.chats, w.files, w.drafts, w.draftDocs, w.quotes, w.pinnedFiles])
    assert.equal(map.work, undefined)
  assert.deepEqual(w.order, [])
  assert.equal(w.startupBot, null)
  w.chats.work = { sid: 's', lines: [] }
  assert.equal(w.settings.card('work'), undefined)
})

test('group send during an older poll waits for a fresh log without duplicated lines', async () => {
  const w = open()
  w.bots = [room]
  w.capabilities = { methods: ['groups.send', 'groups.log'] }
  w.chats[room.id] = { sid: 'r', lines: [] }
  const poll = Promise.withResolvers(),
    sent = Promise.withResolvers(),
    cursors = []
  w.rpc = async (method, q) => {
    if (method === 'groups.send') {
      sent.resolve()
      return { accepted: true }
    }
    assert.equal(method, 'groups.log')
    cursors.push(q.since_seq)
    if (cursors.length === 1) return poll.promise
    return {
      cursor: 2,
      events: [
        { kind: 'message.user', event_id: 'new', actor: { id: 'desktop' }, payload: { text: '刚发的消息' } },
      ],
    }
  }
  const polling = w.loadRoom(room)
  const send = w.send(room, '刚发的消息', [])
  await sent.promise
  await new Promise((resolve) => setImmediate(resolve))
  poll.resolve({ cursor: 1, events: [] })
  await Promise.all([polling, send])
  assert.deepEqual(cursors, [0, 1])
  assert.deepEqual(
    w.chats[room.id].lines.map((l) => l.text),
    ['刚发的消息'],
  )
})

test('vault approval respects mute, matching session and repeated broadcasts', () => {
  storage.set('hermesbot.notifications', 'on')
  storage.set('hermesbot.alert.sound', 'off')
  const w = open()
  w.chats.work = { sid: 's', lines: [] }
  const request = { profile: 'work', sid: 's', token: 'token-1' }
  w.setVault([{ ...request, sid: 'other', token: 'other' }])
  assert.equal(alerts.length, 0)
  w.setVault([request])
  w.setVault([request])
  assert.equal(alerts.length, 1)
  assert.deepEqual(alerts[0].slice(0, 2), ['approval', true])
  storage.set('hermesbot.alert.sound', 'on')
  w.setVault([{ ...request, token: 'token-2' }])
  assert.equal(alerts[1][1], false)
})

test('file-only message.start shows in another window and matches a local legacy echo', () => {
  const files = [{ name: '原图.jpg', path: 'attachments/a.jpg' }]
  const event = { type: 'message.start', payload: { user_attachment_refs: files } }
  const chat = eventChat({ sid: 's', lines: [] }, event)
  assert.equal(chat.lines.length, 1)
  assert.equal(chat.lines[0].files[0].name, '原图.jpg')
  const pending = { id: 'mine', side: 'user', text: '', files, delivery: 'sending' }
  const echoed = eventChat({ sid: 's', lines: [pending], activeInput: 'mine' }, event)
  assert.equal(echoed.lines.length, 1)
  assert.equal(echoed.lines[0].echoed, true)
  assert.equal(echoed.lines[0].files, files)
  assert.equal(
    eventChat({ sid: 's', lines: [] }, { ...event, payload: { ...event.payload, display_kind: 'hidden' } })
      .lines.length,
    0,
  )
  assert.equal(
    eventChat({ sid: 's', lines: [pending] }, { type: 'message.start', payload: {} }).lines[0].echoed,
    undefined,
  )
})

test('settings route to the matching conversation, notices deduplicate per event and session', () => {
  const routes = new WindowChats()
  const a = { profile: 'work', sid: 'chat' }
  const b = { profile: 'other', sid: 'chat' }
  routes.select(1, a)
  routes.select(2, b)
  assert.equal(routes.find(b, 1), 2)
  assert.equal(routes.find({ ...b, sid: 'stale' }, 2), undefined)
  routes.select(3, b)
  assert.equal(routes.find(b, 3), 3)
  assert.equal(routes.first('reply', b, '1'), true)
  assert.equal(routes.first('reply', b, '1'), false)
  assert.equal(routes.first('reply', b, '2'), true)
  assert.equal(routes.first('reply', a, '1'), true)
  routes.select(3, null)
  assert.equal(routes.find(b, 3), 2)
  routes.reset()
  assert.equal(routes.find(b, 2), undefined)
  assert.equal(routes.first('reply', b, '1'), true)
})

test('temporary group list error preserves room until successful removal', async () => {
  const w = open()
  w.bots = [room]
  w.selected = room.id
  w.chats[room.id] = { sid: 'r', lines: [] }
  w.drafts[room.id] = '未发送'
  let available = false
  w.rpc = async (method) => {
    if (method === 'profiles.list') return { profiles: [] }
    if (method === 'groups.capabilities') return { methods: ['groups.list', 'groups.log'] }
    if (method === 'groups.list' && !available) throw Error('timeout')
    if (method === 'groups.list') return { rooms: [] }
    throw Error(method)
  }
  await w.refresh()
  assert.equal(w.bot.id, room.id)
  assert.equal(w.drafts[room.id], '未发送')
  available = true
  await w.refresh()
  assert.equal(w.selected, '')
  assert.equal(w.drafts[room.id], undefined)
  assert.equal(w.chats[room.id], undefined)
})

test('late group log cannot restore a deleted conversation', async () => {
  const w = open()
  const pending = Promise.withResolvers()
  w.capabilities = { methods: ['groups.log'] }
  w.rpc = () => pending.promise
  const load = w.loadRoom(room, true)
  w.forgetBot(room.id)
  pending.resolve({ cursor: 9, events: [] })
  await load
  assert.equal(w.chats[room.id], undefined)
})

test('unrelated attachment with same caption does not clear a pending upload', () => {
  const mine = {
    id: 'mine',
    side: 'user',
    text: '',
    files: [{ path: 'attachments/1.jpg' }],
    delivery: 'sending',
  }
  const other = eventChat(
    { sid: 's', lines: [mine], activeInput: 'mine' },
    {
      type: 'message.start',
      payload: { user_attachment_refs: ['attachments/2.jpg'] },
    },
  )
  assert.equal(other.lines.length, 2)
  assert.equal(other.lines[0].delivery, 'sending')
  assert.equal(other.lines[1].files[0].path, 'attachments/2.jpg')
})

test('gateway reuse after a tool does not duplicate a sealed reply or lose its steps', () => {
  let c = { sid: 's', lines: [] }
  const apply = (type, payload = {}) => (c = eventChat(c, { type, payload }))
  apply('message.start')
  apply('message.delta', { text: '已经整理好了。' })
  apply('message.interim', { text: '已经整理好了。', already_streamed: true })
  apply('tool.start', { name: 'memory', tool_id: 'one' })
  apply('tool.complete', { name: 'memory', tool_id: 'one', result: 'ok' })
  apply('message.complete', { text: '已经整理好了。', response_reused: true, response_previewed: true })
  assert.equal(c.lines.length, 1)
  assert.equal(c.busy, false)
  assert.ok(c.lines[0].steps?.length)
  apply('message.start')
  apply('message.complete', { text: '已经整理好了。', response_reused: true })
  assert.equal(c.lines.length, 2)
  apply('message.start')
  apply('message.interim', { text: '重复' })
  apply('message.complete', { text: '重复' })
  assert.equal(c.lines.length, 4)
})

test('a transformed final only replaces this turn’s interim, never another reply', () => {
  let c = { sid: 's', lines: [] }
  const apply = (type, payload = {}) => (c = eventChat(c, { type, payload }))
  apply('message.start')
  apply('message.interim', { text: '待处理占位内容' })
  apply('message.complete', { text: '正式内容', response_transformed: true })
  apply('message.complete', { text: '另一条', response_transformed: true })
  assert.deepEqual(
    c.lines.map((l) => l.text),
    ['正式内容', '另一条'],
  )
})

test('late frames of a stopped turn cannot resume output or raise a false notification', () => {
  const w = open()
  storage.set('hermesbot.notifications', 'on')
  w.chats.work = { sid: 's', lines: [], generation: 2, stopped: true }
  const emit = (type, gen, seq, payload) =>
    w.event({
      type,
      execution_generation: gen,
      replay_epoch: 'r',
      seq,
      session_id: 's',
      profile: 'work',
      payload,
    })
  emit('approval.request', 2, 8, { request_id: 'obsolete' })
  emit('message.complete', 2, 9, { text: '迟到的回执', status: 'interrupted' })
  assert.equal(w.chats.work.sequence, 9)
  assert.equal(w.chats.work.lines.length, 0)
  assert.equal(w.chats.work.unread, undefined)
  assert.equal(alerts.length, 0)
  emit('message.start', 3, 10, { user_text: '继续' })
  assert.equal(w.chats.work.lines.length, 1)
  assert.equal(w.chats.work.busy, true)
})

test('history prepends only once while preserving streamed replies, receipts and a settings card', async () => {
  const w = open()
  w.bots = [bot]
  w.selected = bot.id
  w.chats.work = {
    sid: 'session',
    paged: true,
    older: 'a',
    lines: [{ id: '3', text: '已显示', side: 'user' }],
    calls: [{ after: 1, id: 'call' }],
    routines: [{ id: 'routine', after: 1 }],
  }
  w.settings.command(bot, '打开通知设置')
  const page = Promise.withResolvers()
  let requests = 0
  w.rpc = async () => {
    requests++
    return page.promise
  }
  const pending = w.older('work')
  await w.older('work')
  assert.equal(requests, 1)
  w.chats.work = eventChat(w.chats.work, { type: 'message.delta', payload: { text: '正在输出' } })
  page.resolve({
    rows: [
      { row_id: 2, role: 'assistant', text: '更早的消息' },
      { row_id: 3, role: 'user', text: '已显示' },
    ],
  })
  await pending
  const c = w.chats.work
  assert.deepEqual(
    c.lines.map((l) => l.text),
    ['更早的消息', '已显示', '正在输出'],
  )
  assert.equal(c.lines.at(-1).live, true)
  assert.equal(c.calls[0].after, 2)
  assert.equal(c.routines[0].after, 2)
  assert.equal(w.settings.card('work').after, 2)
  assert.equal(w.loadingOlder('work'), false)
  assert.equal(c.older, undefined)
})

test('backfill arriving after session replacement cannot cross into another chat', async () => {
  const w = open()
  const page = Promise.withResolvers()
  w.rpc = () => page.promise
  w.chats.work = { sid: 'session', older: 'cursor', lines: [] }
  const pending = w.older('work')
  w.chats.work = { sid: 'another', older: 'cursor', lines: [] }
  page.resolve({ rows: [{ row_id: 1, text: 'old', role: 'assistant' }] })
  await pending
  assert.equal(w.chats.work.lines.length, 0)
})

test('LRU drops idle histories, retains drafts, live tasks, pending approvals and queued messages', () => {
  const w = open()
  for (const id of ['old', 'busy', 'pending', 'queued', 'one', 'two', 'three', 'selected']) {
    w.chats[id] = { sid: id, lines: [{ id: '1', side: 'user', text: 'text' }] }
    w.visits.set(id, Date.now())
  }
  w.selected = 'selected'
  w.chats.busy.busy = true
  w.chats.pending.prompt = { kind: 'approval', body: {} }
  w.chats.queued.lines[0].delivery = 'queued'
  w.drafts.old = 'draft'
  w.trimIdle()
  assert.equal(w.chats.old.lines.length, 0)
  assert.equal(w.drafts.old, 'draft')
  for (const id of ['one', 'two', 'three', 'busy', 'pending', 'queued', 'selected'])
    assert.equal(w.chats[id].lines.length, 1)
  w.visits.set('two', Date.now() - 601000)
  w.trimIdle()
  assert.equal(w.chats.two.lines.length, 0)
})
