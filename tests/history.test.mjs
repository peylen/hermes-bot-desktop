import test from 'node:test'
import assert from 'node:assert/strict'
import { HistoryCache } from '../electron/historyCache.ts'
import { roomLog, historyPage, resumeSession, chatFromSnapshot } from '../src/gateway/protocol.ts'

test('latest first: one page with live approvals, no historical tool content leaked', async () => {
  const calls = []
  const data = await resumeSession(
    async (method, q) => {
      calls.push(method)
      if (method === 'session.resume') {
        assert.equal(q.omit_messages, true)
        return {
          session_id: 'live',
          messages_omitted: true,
          execution_generation: 4,
          pending_approval: { request_id: 'ask' },
        }
      }
      assert.equal(q.session_id, 'live')
      assert.equal(q.order, 'latest')
      assert.equal(q.limit, 50)
      return {
        session_id: 'live',
        reset: true,
        rows: [
          { row_id: 1, role: 'user', text: '问题' },
          { row_id: 2, role: 'assistant', display_kind: 'hidden', text: 'internal' },
          { row_id: 3, role: 'assistant', text: '结果' },
        ],
        next_cursor: 'older',
      }
    },
    'work',
    'old',
  )
  const c = chatFromSnapshot(data)
  assert.deepEqual(calls, ['session.resume', 'session.transcript'])
  assert.equal(c.older, 'older')
  assert.equal(c.prompt.body.request_id, 'ask')
  assert.deepEqual(
    c.lines.map((x) => x.text),
    ['问题', '结果'],
  )
  await assert.rejects(() =>
    historyPage(async () => ({ rows: [], next_cursor: 'older' }), 'work', 'live', 'older'),
  )
})
test('legacy unsupported page method resumes normally; transport errors do not force bulk reads', async () => {
  for (const [error, fallback] of [
    ['Method not found', true],
    ['network offline', false],
  ]) {
    let n = 0
    const read = resumeSession(
      async (m, q) => {
        if (m === 'session.transcript') throw Error(error)
        n++
        return q.omit_messages
          ? { session_id: 's', messages_omitted: true }
          : { session_id: 's', messages: [{ text: 'ok' }] }
      },
      'work',
      's',
    )
    if (fallback) assert.equal((await read).messages[0].text, 'ok')
    else await assert.rejects(read)
    assert.equal(n, fallback ? 2 : 1)
  }
})
test('jump to the room tail; backfill never rewinds the forward cursor', async () => {
  const calls = []
  const rpc = async (m, { since_seq, limit }) => {
    calls.push(since_seq)
    const cursor = Math.min(10000, since_seq + limit)
    return {
      events: Array.from({ length: cursor - since_seq }, (_, i) => ({
        event_id: String(since_seq + i + 1),
        seq: since_seq + i + 1,
        actor: {},
        kind: 'message.member',
        payload: { text: 'ok' },
      })),
      has_more: cursor < 10000,
      latest_seq: 10000,
      cursor,
    }
  }
  const c = await roomLog(rpc, 'room', undefined, [])
  assert.deepEqual(calls, [0, 9950])
  assert.equal(c.lines.length, 50)
  const older = await roomLog(rpc, 'room', undefined, [], 20, 0, c.older)
  assert.equal(older.older, 9900)
  assert.equal(older.lines.at(-1).id, '9950')
  assert.equal(c.lines[0].id, '9951')
  assert.equal((await roomLog(rpc, 'room', c, [])).cursor, 10000)
})
test('preview cache isolates accounts, installations and sessions, and never stores pending or tool payloads', (t) => {
  const cache = new HistoryCache(':memory:', {
    isEncryptionAvailable: () => true,
    encryptString: (s) => Buffer.from(s),
    decryptString: (b) => b.toString(),
  })
  t.after(() => cache.close())
  const state = { username: 'one', url: 'https://gateway.example', status: 'online', saved: true }
  const data = { install: 'i', profile: 'p', sid: 's' }
  const rows = Array.from({ length: 55 }, (_, i) => ({
    id: String(i),
    side: 'bot',
    text: 'message' + i,
    steps: ['private'],
    live: i === 54,
    delivery: i === 53 ? 'queued' : undefined,
  }))
  cache.handle(state, 'write', { ...data, lines: rows })
  const get = (s = {}, d = {}) => cache.handle({ ...state, ...s }, 'read', { ...data, ...d }).lines
  assert.equal(get().length, 48)
  assert.equal(get().at(-1).text, 'message52')
  assert.ok(get().every((row) => !row.steps))
  for (const arg of [{ username: 'two' }, { url: 'other' }, { saved: false }, { status: 'offline' }])
    assert.equal(get(arg), undefined)
  for (const arg of [{ profile: 'other' }, { sid: 'else' }, { install: 'another' }])
    assert.equal(get({}, arg), undefined)
  cache.handle(state, 'limit', { limit: 0 })
  assert.equal(get(), undefined)
  cache.handle(state, 'limit', { limit: 8 })
  assert.equal(get(), undefined)
  cache.handle(state, 'write', { ...data, lines: rows })
  assert.equal(cache.handle(state, 'clear').bytes, 0)
  assert.equal(get(), undefined)
})
