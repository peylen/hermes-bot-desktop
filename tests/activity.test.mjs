import test from 'node:test'
import { stepCaption } from '../src/gateway/stepDetails.ts'
import assert from 'node:assert/strict'
import { workingText, interimPurpose, activityGuidance } from '../src/gateway/activity.ts'
import { eventChat, transcript, endTurn } from '../src/gateway/protocol.ts'
import { promptExtras } from '../src/gateway/mentions.ts'

const start = { sid: 'demo', busy: true, lines: [] }
const send = (chat, type, payload) => eventChat(chat, { type, payload })
const tool = (name, args) => send(start, 'tool.start', { name, args, tool_id: 'one' })

test('精细默认不带状态指令，智能与分段、提及相互独立', () => {
  const a = { id: 'main' },
    b = { id: 'books' }
  assert.deepEqual(promptExtras(a, [a], '检查账单', false), {})
  assert.ok(!promptExtras(a, [a], '检查账单', true).api_text.includes(activityGuidance))
  for (const natural of [false, true]) {
    const text = promptExtras(a, [a, b], '@books 检查账单', natural, true).api_text
    assert.ok(text.includes(activityGuidance))
    assert.ok(text.includes('agent profile "books"'))
    assert.equal(text.includes('单聊表达偏好'), natural)
  }
  for (const msg of ['/help', ' ', 'x'.repeat(1_000_000)])
    assert.deepEqual(promptExtras(a, [a], msg, false, true), {})
  assert.deepEqual(promptExtras({ members: ['books'] }, [b], '你好', false, true), {})
})
test('精细显示具体对象，避免把路径、查询参数、终端命令与凭证带到状态', () => {
  for (const [name, args, expected] of [
    ['read_file', { path: 'C:\\private\\清单.xlsx' }, '正在读取「清单.xlsx」'],
    ['write_file', { path: '/secret/报告.pdf' }, '正在写入「报告.pdf」'],
    ['patch', { path: 'src/main.tsx' }, '正在修改「main.tsx」'],
    ['browser_navigate', { url: 'https://user:pass@www.example.org/search?t=222' }, '正在打开 example.org'],
    ['web_search', { query: '上海明天的天气' }, '正在查询上海明天的天气'],
    ['cronjob_manage', { action: 'create', name: '每日早报' }, '正在创建「每日早报」'],
    ['terminal', { command: 'npm run build --password=abc' }, '正在构建项目'],
    ['terminal', { command: 'echo secret' }, '正在执行命令'],
    ['web_search', { query: 'test token=abcdefg' }, '正在搜索网页'],
    ['read_file', { path: '/secret/.env' }, '正在读取文件'],
    ['unknown', { text: '私密信息' }, '正在处理任务'],
  ]) {
    const c = tool(name, args)
    assert.equal(workingText(c, false), expected)
    assert.ok(Array.from(workingText(c, true)).length <= 8)
  }
  const lines = transcript([
    {
      role: 'assistant',
      tool_calls: [{ id: 'a', function: { name: 'read_file', arguments: '{"path":"/a/明细.csv"}' } }],
    },
    { role: 'tool', tool_call_id: 'a' },
    { role: 'assistant', content: '已读取' },
  ])
  assert.equal(lines[0].steps[0].specific, '读取「明细.csv」')
})
test('同一轮公开中间说明只关联一次，按工具 ID 保持精确进度，切换模式不影响正文', () => {
  const text = '好的，我来核对账单。'
  const p = { turn_id: 't', text, segment: 0 }
  let c = send(start, 'message.delta', p)
  assert.equal(c.pendingPurpose, undefined)
  c = send(c, 'message.interim', { ...p, already_streamed: true })
  assert.equal(c.pendingPurpose, '核对账单')
  c = send(c, 'tool.generating', { name: 'read_file' })
  c = send(c, 'tool.start', { name: 'read_file', tool_id: 'a', args: { path: '明细.csv' } })
  assert.equal(workingText(c, true), '正在核对账单')
  assert.equal(workingText(c, false), '正在读取「明细.csv」')
  c = send(c, 'tool.start', { tool_id: 'b', name: 'web_search', args: { query: '上海明天的天气' } })
  assert.equal(workingText(c, true), '正在查上海天气')
  c = send(c, 'tool.progress', { tool_id: 'a', message: '核对明细', percent: 60 })
  assert.equal(workingText(c, true), '正在查上海天气')
  c = send(c, 'tool.complete', { tool_id: 'b' })
  c = send(c, 'tool.progress', { tool_id: 'b', message: '过期' })
  assert.equal(workingText(c, true), '正在核对账单')
  assert.equal(c.steps[0].percent, 60)
  c = send(c, 'tool.complete', { tool_id: 'a', duration_s: 1 })
  c = send(c, 'message.complete', { turn_id: 't', segment: 1, text: '已有结果。' })
  assert.deepEqual(
    c.lines.map((l) => l.text),
    ['已有结果。'],
  )
  assert.equal(c.lines.at(-1).steps[0].specific, '读取「明细.csv」')
  assert.equal(c.busy, false)
  assert.equal(c.pendingPurpose, undefined)
  assert.equal(send(c, 'tool.progress', { tool_id: 'a' }).busy, false)
})
test('不使用推理文本、敏感短语、长句或上轮遗留说明，智能降级仍不超过八字', () => {
  for (const text of [
    '我来查密码。',
    '我来查看上海今天的天气。',
    '我来查邮箱地址@example.com',
    '我来已完成任务。',
    '我来执行 rm -rf。',
  ])
    assert.equal(interimPurpose(text), undefined)
  const c = send(start, 'reasoning.delta', { text: '我来核对账单。' })
  assert.equal(c.pendingPurpose, undefined)
  const old = send(start, 'message.interim', { text: '我来核对账单。' })
  for (const reset of [
    endTurn(old),
    send(old, 'error', { message: '失败' }),
    send(old, 'message.start', {}),
  ]) {
    assert.equal(reset.pendingPurpose, undefined)
    assert.equal(workingText(send(reset, 'tool.start', { name: 'read_file' }), true), '正在读取文件')
  }
  assert.equal(
    workingText(
      { steps: [{ id: 'abc', title: '超长的智能体正在执行工作', purpose: '超长的智能体正在执行工作' }] },
      true,
    ),
    '正在处理任务',
  )
})

test('工作记录可保留更完整的公开目的，实时八字和明细三十字互相独立', () => {
  const a = send(start, 'message.interim', { text: '好的，我来检查侧栏拖拽卡顿的原因。' })
  const b = send(a, 'tool.start', {
    tool_id: 't',
    name: 'read_file',
    args: { path: 'C:\\Users\\Alice\\src\\SomethingThatTakesTime.tsx' },
  })
  const smart = stepCaption(b.steps[0], true)
  assert.ok(smart.startsWith('检查侧栏拖拽卡顿的原因 · '))
  assert.ok(smart.endsWith('.tsx」'))
  assert.ok(Array.from(smart).length <= 30)
  assert.doesNotMatch(stepCaption(b.steps[0], false), /拖拽/)
  assert.doesNotMatch(JSON.stringify(b.steps), /Alice/)
  assert.equal(workingText(b, true), '正在读取文件')
})

test('每个工具只保存脱敏后的操作和结果，失败原因与进度一一对应', () => {
  const a = send(start, 'tool.start', {
    tool_id: 'a',
    name: 'terminal',
    args: { command: 'npm run build --token=internal', workdir: '/home/bob/src/app' },
  })
  const b = send(a, 'tool.complete', {
    tool_id: 'a',
    name: 'terminal',
    result: { exit_code: 1, output: 'private-output', error: 'Permission denied /home/bob' },
    duration_s: 2.2,
  })
  assert.equal(b.steps[0].command, 'npm run build')
  assert.equal(b.steps[0].failure, '没有访问权限')
  assert.equal(b.steps[0].outcome, '退出码 1')
  assert.equal(b.steps[0].duration, 2.2)
  assert.doesNotMatch(JSON.stringify(b.steps), /internal|private-output|bob/)
  const c = send(b, 'tool.start', {
    tool_id: 'b',
    name: 'execute_code',
    args: { code: 'print(1)\nprint(2)' },
  })
  const d = send(c, 'tool.complete', { tool_id: 'b', name: 'execute_code', result: { exit_code: 0 } })
  assert.equal(stepCaption(d.steps[1], false), '运行 Python 代码 · 2 行')
  assert.ok(!d.steps[1].failed)
  assert.doesNotMatch(JSON.stringify(d.steps), /print\(/)
  const e = send(d, 'tool.start', { tool_id: 'c', name: 'process_manage', args: { action: 'poll' } })
  assert.equal(stepCaption(e.steps[2], false), '检查后台进程状态')
})

test('历史工具调用和结果按 ID 关联，过滤敏感行，缺少字段时不虚构差异', () => {
  const lines = transcript([
    {
      role: 'assistant',
      content: '我来修复排序。',
      tool_calls: [
        { id: 'edit', function: { name: 'patch', arguments: '{"path":"src/views.ts"}' } },
        { id: 'query', function: { name: 'web_search', arguments: { query: '界面动效' } } },
      ],
    },
    { role: 'tool', tool_call_id: 'query', content: '{"data":{"web":[{},{}]}}' },
    {
      role: 'tool',
      tool_call_id: 'edit',
      content: '{"success":true}',
      display_metadata: {
        tool_result_metadata: {
          inline_diff: '--- a\n+++ b\n-old\n\u001b[32m+new\u001b[0m\n+api_key = "example"',
        },
      },
    },
    { role: 'assistant', content: '已修改。' },
  ])
  const [query, edit] = lines.at(-1).steps
  assert.equal(query.outcome, '找到 2 条搜索结果')
  assert.equal(query.purpose, undefined)
  assert.equal(stepCaption(edit, true), '修复排序 · 修改「views.ts」')
  assert.deepEqual(edit.diff, ['-old', '+new', '+ [已隐藏]'])
  assert.equal(
    send(start, 'tool.complete', { name: 'write_file', args: { path: '.env' }, inline_diff: '+sensitive' })
      .steps[0].diff,
    undefined,
  )
  assert.equal(tool('unknown', {}).steps[0].operation, undefined)
})

test('活动状态只把正在输出的正文当作输入，已完成的分析和中途回复不会冒充新输出', () => {
  for (const smart of [false, true]) {
    let c = send(start, 'message.start', { user_text: '调回保活' })
    const check = (label) => assert.equal(workingText(c, smart), label)
    check('正在思考')
    c = send(c, 'reasoning.delta', {})
    check('分析任务')
    c = send(c, 'message.delta', { text: '我来调回保活。' })
    check('正在思考')
    assert.equal(c.lines.length, 1)
    assert.equal(c.steps[0].done, true)
    c = send(c, 'message.interim', { text: '我来调回保活。', already_streamed: true })
    check('正在思考')
    c = send(c, 'tool.start', { name: 'terminal', tool_id: 't' })
    check(smart ? '正在调回保活' : '正在执行命令')
    c = send(c, 'approval.request', { prompt_id: 'p' })
    check('等待你的确认')
    c = send(c, 'approval.settled', { prompt_id: 'p' })
    check(smart ? '正在调回保活' : '正在执行命令')
    c = send(c, 'tool.complete', { name: 'terminal', tool_id: 't' })
    check('正在思考')
    c = send(c, 'reasoning.delta', {})
    check('分析任务')
    c = send(c, 'message.delta', { text: '已经调回' })
    check('正在输入…')
    c = send(c, 'thinking.delta', {})
    check('分析任务')
    c = send(c, 'message.delta', { offset: 4, text: '保活。' })
    check('正在输入…')
    c = send(c, 'message.complete', { text: '已经调回保活。' })
    assert.equal(c.busy, false)
  }
})
