import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eventChat, transcript } from '../src/gateway/protocol.ts'
import { hydrateMail, mailBot, mailCaption } from '../src/gateway/agentMail.ts'

const first = { sid: 'chat', lines: [{ side: 'user', id: '1', text: '@ops 问候' }], busy: true }
const args = { target: 'ops', message: '你好' }
const accepted = { to: '@ops', status: 'queued', delivery_id: 'd1', process_id: 'proc_1' }
const reply = { delivery_id: 'd1', status: 'settled', reply: '你好！', outcome: '@ops answered.' }
function wake(payload) {
  return (
    '[IMPORTANT: Background process proc_1 completed normally (exit code 0).\nCommand: /opt/hermes/bots/dm_delivery.py --run-delivery\nOutput:\n' +
    JSON.stringify(payload) +
    '\n]'
  )
}
const call = (chat, result = accepted, type = 'tool.complete') =>
  eventChat(chat, { type, payload: { name: 'message_agent', tool_id: 'abc', args, result } })
const receive = (chat, result = reply) =>
  eventChat(chat, {
    type: 'message.start',
    payload: { display_kind: 'process_complete', text: wake(result) },
  })
const tags = (c) => c.lines.filter((l) => l.mail).map((l) => [mailCaption(l.mail), l.mail.peer, l.text])
test('只在 message_agent 确认交接后显示，回放不会重复', () => {
  const start = call(first, accepted, 'tool.start')
  assert.deepEqual(tags(start), [])
  for (const bad of [
    undefined,
    null,
    { error: 'not sent' },
    ...['failed', 'ambiguous', 'cancelled', 'refused'].map((status) => ({ ...accepted, status })),
  ]) {
    if (bad !== undefined) assert.deepEqual(tags(call(start, bad)), [])
  }
  const sent = call(call(start), accepted, 'tool.end')
  assert.deepEqual(tags(sent), [['已发消息给', 'ops', '你好']])
  assert.deepEqual(sent.steps, [])
  const done = receive(receive(sent))
  assert.deepEqual(tags(done), [
    ['已发消息给', 'ops', '你好'],
    ['消息来自', 'ops', '你好！'],
  ])
  assert.equal(first.lines.length, 1)
  assert.equal(JSON.stringify(done.lines).includes('dm_delivery.py'), false)
})

test('拒绝、未答、取消和空回复均不生成收到消息的提示', () => {
  for (const bad of [
    { reply: '' },
    { status: 'queued' },
    { status: 'ambiguous' },
    { status: 'failed' },
    { error: 'cancelled' },
  ]) {
    assert.equal(tags(receive(call(first), { ...reply, ...bad })).length, 1)
  }
  assert.deepEqual(
    tags(eventChat(first, { type: 'message.complete', payload: { text: '已发消息给 @ops' } })),
    [],
  )
})
test('多人投递逐一核对，部分失败不误报，历史与实时保持一致', () => {
  const ack = {
    status: 'queued',
    fan_out: [accepted, { ...accepted, to: '@dev', delivery_id: 'd2' }, { to: '@no', error: 'failed' }],
  }
  const all = {
    replies: [
      { ...reply, delivery_id: 'd2', reply: '开发收到' },
      { ...reply, status: 'failed' },
    ],
  }
  const live = tags(receive(call(first, ack), all))
  const archive = transcript([
    {
      role: 'assistant',
      tool_calls: [{ id: 't', function: { name: 'message_agent', arguments: JSON.stringify(args) } }],
    },
    { role: 'tool', tool_call_id: 't', content: JSON.stringify(ack) },
    { role: 'user', display_kind: 'internal_notification', content: wake(all) },
  ])
  assert.deepEqual(tags({ lines: archive }), live)
  assert.deepEqual(live, [
    ['已发消息给', 'ops', '你好'],
    ['已发消息给', 'dev', '你好'],
    ['消息来自', 'dev', '开发收到'],
  ])
})

test('收到的智能体消息和回信折叠，用户主动粘贴及面向用户的回复保留', () => {
  const signature = 'Message from 🤖 运营 (@ops): 你好吗'
  const from = {
    role: 'user',
    content: signature,
    display_kind: 'internal_notification',
    display_metadata: { presentation: 'user', submission_id: 'bot:d1' },
  }
  const bot = { role: 'assistant', content: '很好！' }
  const history = transcript([from, bot])
  assert.deepEqual(tags({ lines: history }), [
    ['消息来自', 'ops', '你好吗'],
    ['已发消息给', 'ops', '很好！'],
  ])
  assert.equal(
    transcript([{ role: 'user', content: signature, display_metadata: { submission_id: 'local' } }, bot])[1]
      .side,
    'bot',
  )
  assert.equal(
    transcript([{ role: 'tool', name: 'message_agent', content: accepted, result: accepted }, from, bot]).at(
      -1,
    ).side,
    'bot',
  )
  const live = [{ side: 'bot', id: 'bot1', text: '很好！' }]
  assert.deepEqual(tags({ lines: hydrateMail(live, history) }), tags({ lines: history }))
  const stale = [{ ...live[0], text: '另一个任务' }]
  assert.equal(hydrateMail(stale, history), stale)
  assert.equal(mailBot([{ id: 'default' }], { peer: 'hermes' }).id, 'default')
  assert.equal(mailBot([{ id: 'default' }, { id: 'hermes' }], { peer: 'hermes' }).id, 'hermes')
})

test('流式输出时穿插回执，后续文字仍接在原气泡', () => {
  const chat = eventChat(first, { type: 'message.delta', payload: { text: '已' } })
  const next = eventChat(call(chat), { type: 'message.delta', payload: { offset: 1, text: '发送' } })
  assert.equal(next.lines[1].text, '已发送')
  assert.equal(next.lines.length, 3)
  assert.equal(next.lines[2].mail.kind, 'sent')
})
