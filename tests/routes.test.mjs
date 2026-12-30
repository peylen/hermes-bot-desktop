import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SessionRoutes } from '../electron/routes.ts'
import { chatFromSnapshot, eventChat, endTurn } from '../src/gateway/protocol.ts'

const session_id = 'same-id'
const request = {
  type: 'approval.request',
  session_id,
  execution_generation: 8,
  payload: { kind: 'approval', prompt_id: 'a' },
}
test('同名会话按回放标识分流，歧义、矛盾和重复帧不转交任何窗口', () => {
  const routes = new SessionRoutes()
  const finish = routes.begin(session_id, 'work')
  assert.equal(routes.resolve(request).profile, 'work')
  routes.attach({ session_id, replay_epoch: 'w', last_sequence: 4, info: { profile_id: 'work-id' } }, 'work')
  finish()
  routes.attach({ session_id, replay_epoch: 'd' }, 'default')
  assert.equal(routes.resolve(request), undefined)
  const frame = { ...request, seq: 5, replay_epoch: 'w' }
  assert.equal(routes.resolve({ ...frame, profile: 'default' }), undefined)
  assert.equal(routes.resolve({ ...frame, payload: { execution_generation: 9 } }), undefined)
  const routed = routes.resolve(frame)
  assert.equal(routed.profile, 'work')
  assert.equal(routed.payload.execution_generation, 8)
  assert.equal(routes.resolve(frame), undefined)
  assert.equal(routes.resolve({ ...request, profile: 'work-id' }).profile, 'work')
  assert.equal(routes.resolve({ ...request, replay_epoch: 'd' }).profile, 'default')
  assert.equal(routes.resolve({ ...request, replay_epoch: 'lost' }), undefined)
})
test('快照只恢复本轮有效审批，补齐代次，拒绝晚到的旧任务和旧回放', () => {
  const routes = new SessionRoutes()
  const snapshot = {
    session_id,
    execution_generation: 8,
    replay_epoch: 'e',
    last_sequence: 10,
    prompts: [request.payload, { ...request.payload, prompt_id: 'old', execution_generation: 7 }],
  }
  routes.attach(snapshot, 'work')
  const chat = chatFromSnapshot(snapshot)
  assert.equal(chat.prompt.body.execution_generation, 8)
  assert.equal(chat.prompts.length, 0)
  for (const extra of [{ execution_generation: 7 }, { replay_epoch: 'y' }, { seq: 10, replay_epoch: 'e' }])
    assert.equal(eventChat(chat, { type: 'message.complete', ...extra, payload: { text: '过期' } }), chat)
})
test('并行审批逐条处理，晚到的完成事件不清掉其他卡片', () => {
  let chat = eventChat({ sid: session_id, lines: [] }, request)
  chat = eventChat(chat, { ...request, payload: { prompt_id: 'b' } })
  assert.equal(chat.prompt.body.prompt_id, 'a')
  const settled = { type: 'approval.settled', payload: { prompt_id: 'a' } }
  chat = eventChat(chat, settled)
  assert.equal(chat.prompt.body.prompt_id, 'b')
  assert.equal(eventChat(chat, settled), chat)
  chat = eventChat(chat, { type: 'session.info', payload: { running: false, execution_generation: 8 } })
  assert.equal(chat.prompt, undefined)
  assert.equal(chat.busy, false)
})
test('停止、错误和重复结束帧清理流式尾巴和工具状态', () => {
  let chat = eventChat({ sid: session_id, lines: [] }, request)
  chat = eventChat(chat, { type: 'message.delta', payload: { text: '内容' } })
  chat = eventChat(chat, { type: 'tool.start', payload: { tool_id: 'work' } })
  for (const next of [
    endTurn(chat),
    eventChat(chat, { type: 'session.error' }),
    eventChat(endTurn(chat), { type: 'message.complete', payload: { already_streamed: true, text: '内容' } }),
  ]) {
    assert.equal(next.lines.length, 1)
    assert.equal(next.lines[0].live, false)
    assert.equal(next.busy, false)
    assert.ok(!next.tool && !next.prompt && !next.steps)
  }
})
