import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chatFromSnapshot, eventChat } from '../src/gateway/protocol.ts'
import { approvedNames, createdJob, mergeReceipts, toolJob } from '../src/gateway/routines.ts'
const job = { job_id: 'id-1', name: '早报', schedule: '0 9 * * *' }
const result = { success: true, ...job, job }
const payload = { name: 'cronjob_manage', tool_id: 'call', args: { action: 'create' }, result }
const chat = {
  sid: 'one',
  generation: 4,
  lines: [{ id: 'intro', side: 'bot', text: '我先查一下。' }],
  busy: true,
}
test('成功创建任务后在原位置提示一次，重复事件不影响后续回复', () => {
  let c = eventChat(chat, { type: 'tool.complete', payload })
  c = eventChat(c, { type: 'tool.end', payload })
  c = eventChat(c, { type: 'message.complete', payload: { text: '已安排。' } })
  assert.equal(c.lines.length, 2)
  assert.ok(!c.lines.at(-1).steps?.length)
  assert.deepEqual(c.routines, [
    { id: 'id-1', name: '早报', schedule: job.schedule, after: 1, anchor: 'intro' },
  ])
  assert.equal(mergeReceipts({ ...chat, sid: 'other' }, c).routines, undefined)
  assert.equal(mergeReceipts(chat, c).routines.length, 1)
  assert.equal(eventChat(chat, { type: 'tool.complete', execution_generation: 3, payload }), chat)
})
test('失败、取消、编辑、伪造文本和其他工具不触发创建提示', () => {
  for (const action of ['pause', 'resume', 'update', 'remove', 'list', 'run'])
    assert.equal(createdJob(result, { action }), undefined)
  for (const data of [
    { success: false, job },
    { ...result, error: '拒绝' },
    { message: '创建成功' },
    'saved a task',
  ])
    assert.equal(createdJob(data, { action: 'add' }), undefined)
  assert.equal(toolJob({ ...payload, name: 'read_file' }), undefined)
  assert.deepEqual(approvedNames({ command: '<cronjob_manage> (change "旧计划")' }), [])
  assert.deepEqual(
    approvedNames(
      {
        approval_kind: 'schedule',
        jobs: [
          { index: 1, name: 'A' },
          { index: 2, name: 'B' },
        ],
      },
      [2],
    ),
    ['B'],
  )
})
test('恢复历史时关联函数调用和工具回执，保留原消息顺序', () => {
  const snapshot = chatFromSnapshot({
    session_id: 'one',
    messages: [
      {
        role: 'assistant',
        text: '先核对计划。',
        row_id: 2,
        tool_calls: [{ id: 's', function: { name: 'cronjob_manage', arguments: '{"action":"create"}' } }],
      },
      { role: 'tool', tool_call_id: 's', content: JSON.stringify(result) },
      { role: 'assistant', text: '已经安排好了。', row_id: 3 },
    ],
  })
  assert.equal(snapshot.routines.length, 1)
  assert.equal(snapshot.routines[0].after, 0)
  assert.equal(snapshot.routines[0].name, '早报')
  assert.deepEqual(snapshot.lines.map(line => line.text), ['已经安排好了。'])
})
