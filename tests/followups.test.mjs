import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deliverFollowUp, restorePending } from '../src/gateway/followups.ts'
import { chatFromSnapshot, eventChat, endTurn } from '../src/gateway/protocol.ts'
import { isWriting } from '../src/gateway/activity.ts'

const submit = { profile: 'work', session_id: 's', submission_id: 'u', text: '再加八点' }
const user = (id, text, delivery) => ({ id, side: 'user', text, delivery })
const start = (chat, payload) => eventChat(chat, { type: 'message.start', payload })

test('同文消息按提交标识匹配，批量回显不会提前确认下一批', () => {
  const chat = {
    sid: 's',
    lines: [
      user('a', '相同', 'steered'),
      user('b', '相同', 'queued'),
      user('c', '追加', 'queued'),
      user('d', '以后的', 'queued'),
    ],
  }
  const next = start(chat, { user_submission_id: 'b', user_text: '相同\n\n追加', user_prompt_batch: true })
  assert.deepEqual(
    next.lines.map((l) => l.delivery),
    ['steered', undefined, undefined, 'queued'],
  )
  assert.equal(start(next, { user_submission_id: 'e', user_text: '相同' }).lines.length, 5)
  assert.equal(chat.lines[1].delivery, 'queued')
})

test('旧网关无标识时优先匹配当前发送，合并回显仍保留独立气泡', () => {
  const chat = {
    sid: 's',
    activeInput: 'a',
    lines: [
      user('h', '早上', 'steered'),
      user('a', '早上'),
      user('b', '早上', 'queued'),
      user('c', '晚上', 'queued'),
    ],
  }
  const first = start(chat, { user_text: '早上' })
  assert.equal(first.lines.length, 4)
  assert.deepEqual(
    first.lines.map((l) => !!l.echoed),
    [false, true, false, false],
  )
  const next = start(first, { user_text: '早上\n\n晚上' })
  assert.deepEqual(
    next.lines.map((l) => !!l.echoed),
    [false, true, true, true],
  )
})

test('无代次或带引用时只提交一次，强制排队并保留附加信息', async () => {
  for (const [generation, plain] of [
    [undefined, true],
    [2, false],
  ]) {
    const calls = []
    const request = { ...submit, reply_to: { message_id: 'r' }, api_text: '带引用的原文' }
    await deliverFollowUp(
      async (m, p) => {
        calls.push([m, p])
        return { status: 'queued' }
      },
      request,
      generation,
      plain,
      () => true,
    )
    assert.deepEqual(calls, [['prompt.submit', { ...request, queued: true }]])
  }
})

test('投递结果未知或超时时不重复提交，停止或切换会话后不补投', async () => {
  for (const status of ['timeout', 'unknown', 'rejected', 'stopped', 'invalid']) {
    const calls = []
    let valid = status !== 'invalid'
    const op = deliverFollowUp(
      async (m, p) => {
        calls.push(m)
        assert.equal(p.execution_generation, 7)
        if (status === 'timeout') throw Error('timeout')
        if (status === 'stopped') {
          valid = false
          return { status: 'rejected', delivered: false }
        }
        return { status }
      },
      submit,
      7,
      true,
      () => valid,
    )
    if (status === 'timeout') await assert.rejects(op, /timeout/)
    else await op
    assert.deepEqual(calls, status === 'invalid' ? [] : ['session.steer'])
  }
})

test('追加时原回复按偏移续写，审批暂停动效，停止后关闭原流', () => {
  const first = eventChat({ sid: 's', lines: [] }, { type: 'message.delta', payload: { text: '好的🙂' } })
  first.lines.push(user('a', '再加一个', 'steered'), user('b', '再加一个', 'sending'))
  assert.ok(isWriting(first))
  const next = eventChat(first, { type: 'message.delta', payload: { offset: 2, text: '🙂收到' } })
  assert.equal(next.lines[0].text, '好的🙂收到')
  assert.equal(next.lines.length, 3)
  const paused = eventChat(next, { type: 'approval.request', payload: { prompt_id: 'p' } })
  assert.equal(paused.lines[0].streamPaused, true)
  assert.equal(endTurn(paused).lines[0].live, false)
  assert.equal(paused.lines[2].text, '再加一个')
})

test('重连时去掉 steer 标记，按提交标识还原气泡，跳过隐藏和其他会话的内容', () => {
  const prev = {
    sid: 's',
    lines: [
      { ...user('a', '八点', 'steered'), submissionId: 'sa' },
      { ...user('b', '九点', 'steered'), submissionId: 'sb' },
      user('c', '晚上', 'queued'),
      user('d', '等一下', 'sending'),
    ],
  }
  const snap = chatFromSnapshot({
    session_id: 's',
    running: true,
    messages: [
      {
        role: 'user',
        row_id: 5,
        display_kind: 'steer',
        display_metadata: { submission_ids: ['sa', 'sb'] },
        content: '[OUT-OF-BAND USER MESSAGE test]\n八点\n九点\n[/OUT-OF-BAND USER MESSAGE]',
      },
    ],
    pending_submissions: [
      { input_id: 'c', status: 'queued', text: '晚上' },
      { input_id: 'e', status: 'queued', text: '不要显示', display_kind: 'hidden' },
    ],
  })
  assert.equal(snap.lines[0].text, '八点\n九点')
  assert.deepEqual(
    restorePending(snap, prev).lines.map((l) => l.text),
    ['八点', '九点', '晚上', '等一下'],
  )
  assert.equal(restorePending(snap, { ...prev, sid: 'other' }), snap)
  const mismatch = { ...prev, lines: [user('x', '其他', 'steered')] }
  assert.equal(restorePending(snap, mismatch).lines[0].text, '八点\n九点')
})
