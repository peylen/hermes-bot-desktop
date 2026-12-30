import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VaultRequests } from '../electron/vaultRequests.ts'
import { eventChat } from '../src/gateway/protocol.ts'

function fixture(t) {
  const f = { cards: [], replies: [], errors: [] }
  f.vault = new VaultRequests((cards) => {
    f.cards = cards
  })
  f.ask = (id, method, extra = {}, profile = 'work', gen = 1) =>
    f.vault.offer(
      {
        id,
        method,
        params: { session_id: 's', ...extra },
        respond: (result) => {
          f.replies.push({ id, result })
        },
        fail: (code) => {
          f.errors.push(code)
        },
      },
      profile,
      gen,
    )
  t.after(() => f.vault.clear())
  return f
}
test('网站来源与会话绑定，密码保留首尾空格且只有原请求收到一次', (t) => {
  const f = fixture(t)
  f.ask('one', 'vault.save_login', { site: 'wrong.example', origin: 'https://login.example:8443' })
  const [card] = f.cards
  assert.equal(card.target, 'https://login.example:8443')
  const a = { identifier: '  demo  ', value: '  test value  ' }
  const send = (profile, sid) => f.vault.answer(card.token, profile, sid, a)
  assert.equal(send('spare', 's'), false)
  assert.equal(send('work', 's2'), false)
  assert.equal(send('work', 's'), true)
  assert.equal(send('work', 's'), false)
  assert.deepEqual(f.replies, [
    { id: 'one', result: { value: JSON.stringify({ identifier: 'demo', password: '  test value  ' }) } },
  ])
  assert.equal(f.cards.length, 0)
})
test('错误的网站、陌生的解锁来源和异常协议不展示密码输入框', (t) => {
  const f = fixture(t)
  for (const origin of [
    'http://public.example',
    'data:text/html,test',
    'https://a@b.example',
    'https://fake.example/path',
    'javascript:alert(1)',
  ])
    f.ask('bad', 'vault.save_login', { origin })
  f.ask('bad', 'vault.unlock_prompt', { backend: 'other', display_name: '1Password' })
  assert.equal(f.errors.length, 6)
  assert.equal(f.cards.length, 0)
  assert.equal(f.replies.length, 0)
})
test('重复投递、并发窗口回答和取消只清理指定的请求', (t) => {
  const f = fixture(t)
  f.ask('one', 'vault.code', { site: 'site.example' })
  const [first] = f.cards
  f.ask('one', 'vault.code', { site: 'site.example' })
  f.ask('two', 'vault.unlock_prompt', { backend: 'onepassword', display_name: 'wrong' })
  assert.equal(f.cards.length, 2)
  const second = f.cards[1]
  assert.equal(second.target, '1Password')
  f.vault.cancel('one', 'vault.code', 's')
  assert.equal(f.vault.answer(first.token, 'work', 's', { value: '0001' }), false)
  assert.equal(f.vault.answer(second.token, 'work', 's', null), true)
  assert.deepEqual(f.replies, [{ id: 'two', result: { value: '' } }])
})
test('任务替换、停止、连接关闭、超时及会话快照撤回后均拒绝旧表单', (t) => {
  const f = fixture(t)
  t.mock.timers.enable({ apis: ['setTimeout'] })
  for (const clear of [
    () => f.vault.event({ profile: 'work', session_id: 's', execution_generation: 2, type: 'message.start' }),
    () => f.vault.event({ profile: 'work', session_id: 's', type: 'message.complete' }),
    () => f.vault.clear(),
    () => t.mock.timers.tick(180001),
    () => f.vault.attach('work', { session_id: 's', open_requests: [] }),
  ]) {
    f.ask('one', 'vault.code', { site: 'site.example' })
    const [card] = f.cards
    clear()
    assert.equal(f.cards.length, 0)
    assert.equal(f.vault.answer(card.token, 'work', 's', { value: '0001' }), false)
  }
  assert.equal(f.replies.length, 0)
})
test('网关无法提示时引导到保险库，新的对话轮次清除旧提示', () => {
  const chat = eventChat(
    { sid: 's', busy: true, lines: [] },
    {
      type: 'tool.complete',
      payload: { name: 'browser_vault', result_text: '{"error_type":"prompt_unavailable"}' },
    },
  )
  assert.equal(chat.vaultUnavailable, true)
  assert.equal(eventChat(chat, { type: 'message.start', payload: { turn_id: 't' } }).vaultUnavailable, false)
})
