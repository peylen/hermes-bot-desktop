import assert from 'node:assert/strict'
import { test } from 'node:test'
import { modelChoices, levels, switchParams } from '../src/gateway/picker.ts'
import { splitReferences, referencePreview } from '../src/gateway/references.ts'
import { chatFromSnapshot, eventChat } from '../src/gateway/protocol.ts'

test('引用在消息中只显示标签，不重复标识，普通文字和邮箱保留', () => {
  const input =
    '请 @「技能 · computer-use (skill:computer-use)」 和 @「例行任务 · 读书 (job42)」 联系 a@sample.cn'
  assert.equal(referencePreview(input), '请 @computer-use 和 @读书 联系 a@sample.cn')
  assert.deepEqual(splitReferences('@skill:search @「插件 · Notes (plugin:Notes)」'), [
    { text: 'search', kind: '技能' },
    { text: ' ' },
    { text: 'Notes', kind: '插件' },
  ])
  assert.equal(referencePreview('a@skill:word @「未结束'), 'a@skill:word @「未结束')
})
test('同名模型按供应商区分，过滤停用、重复及未登录的条目', () => {
  const rows = modelChoices({
    providers: [
      { slug: 'a', models: ['base', 'old', 'base'], unavailable_models: ['old'] },
      { slug: 'b', models: ['base'] },
      { slug: 'c', models: ['private'], authenticated: false },
    ],
  })
  assert.deepEqual(
    rows.map((r) => r.provider),
    ['a', 'b'],
  )
  assert.deepEqual(levels({ reasoning: false }), [])
  assert.deepEqual(
    levels({ reasoning: true, can_disable_reasoning: false, reasoning_efforts: ['low', 'high'] }),
    ['low', 'high'],
  )
  assert.ok(!levels().includes('persistent'))
})
test('切换请求仅限当前会话，拒绝缺失身份和额外开关', () => {
  const model = { key: 'model', model: 'vendor/model', provider: 'p' }
  assert.deepEqual(switchParams('a', 'sid', model), {
    profile: 'a',
    session_id: 'sid',
    key: 'model',
    value: 'vendor/model --provider p --session',
  })
  assert.equal(switchParams('a', 'sid', model, true).confirm_expensive_model, true)
  assert.equal(switchParams('a', 'sid', { key: 'reasoning', value: 'high' }).scope, 'session')
  for (const pick of [
    { ...model, model: 'test --global' },
    { ...model, provider: '--global' },
    { key: 'reasoning', value: 'show' },
  ])
    assert.throws(() => switchParams('a', 'sid', pick))
  assert.throws(() => switchParams('room:1', 'sid', model))
  assert.throws(() => switchParams('a', '', model))
})
test('恢复会话和切换事件采用网关实际档位，迟到事件不回退状态', () => {
  let c = chatFromSnapshot({
    session_id: 's',
    info: { model: 'm1', provider: 'a', reasoning_effort: 'medium', reasoning_effort_wire: 'low' },
    execution_generation: 3,
  })
  assert.equal(c.effort, 'low')
  c = { ...c, pendingPick: { key: 'model', model: 'm2', provider: 'b' } }
  const next = eventChat(c, {
    type: 'session.info',
    payload: { model: 'm2', provider: 'b', reasoning_effort: 'high' },
  })
  assert.equal(next.pendingPick, undefined)
  assert.equal(next.effort, 'high')
  assert.equal(
    eventChat(next, { type: 'session.info', execution_generation: 2, payload: { model: 'm1' } }).model,
    'm2',
  )
  assert.equal(eventChat(c, { type: 'message.start', payload: {} }).model, 'm2')
})
