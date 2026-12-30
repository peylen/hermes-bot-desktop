import { clarifyAnswers, answered } from '../src/gateway/content.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eventChat, openSession, roomLog, decodeBot, transcript } from '../src/gateway/protocol.ts'
test('读取隐藏 Bot Chat 并使用实时会话标识', async () => {
  const chat = await openSession(async (m, p) => {
    assert.equal(p.profile, 'work')
    if (m === 'session.list') {
      assert.ok(p.include_hidden)
      return { sessions: [{ id: 'old', title: 'Bot Chat', resolved_id: 'tip' }] }
    }
    assert.equal(m, 'session.resume')
    assert.equal(p.session_id, 'tip')
    return {
      session_id: 'runtime',
      messages: [
        { role: 'user', text: '中文测试' },
        { role: 'tool', content: 'omit' },
      ],
    }
  }, 'work')
  assert.equal(chat.sid, 'runtime')
  assert.equal(chat.lines.length, 1)
  assert.equal(chat.lines[0].text, '中文测试')
})
test('查询失败绝不创建会话', async () => {
  const calls = []
  await assert.rejects(() =>
    openSession(async (m) => {
      calls.push(m)
      throw Error('offline')
    }, 'work'),
  )
  assert.deepEqual(calls, ['session.list'])
})
test('并发创建冲突时采用已生成的 Bot Chat', async () => {
  let n = 0
  const chat = await openSession(async (m, p) => {
    if (m === 'session.list') return { sessions: n++ < 2 ? [] : [{ id: 'winner', title: 'Bot Chat' }] }
    if (m === 'session.create') {
      assert.equal(p.hidden, true)
      throw Error('conflict')
    }
    assert.equal(m, 'session.resume')
    return { session_id: p.session_id }
  }, 'default')
  assert.equal(chat.sid, 'winner')
})
test('流式文字按 UTF-16 偏移去重，结束后清除忙碌状态', () => {
  let c = { sid: '1', lines: [] }
  for (const [offset, text] of [
    [0, '你好'],
    [0, '你好'],
    [2, '，世界'],
  ])
    c = eventChat(c, { type: 'message.delta', payload: { offset, text } })
  assert.equal(c.lines[0].text, '你好，世界')
  c = eventChat(c, { type: 'message.complete', payload: { text: '完成' } })
  assert.equal(c.lines.length, 1)
  assert.equal(c.lines[0].text, '完成')
  assert.ok(!c.busy)
})
test('群聊游标连续，忽略内部事件', async () => {
  const c = await roomLog(
    async (m, p) => {
      assert.equal(m, 'groups.log')
      return {
        events: [
          {
            kind: p.since_seq ? 'message.member' : 'internal',
            event_id: 'r',
            actor: { id: 'agent' },
            payload: {
              text: '你好',
              thread_id: 't1',
              reactions: [{ emoji: '👍' }],
              attachments: [{ name: '图.png', attachment_id: 'a' }],
            },
          },
        ],
        has_more: !p.since_seq,
        cursor: p.since_seq + 1,
      }
    },
    'r',
    null,
    [],
  )
  assert.equal(c.lines.length, 1)
  assert.equal(c.cursor, 2)
  assert.equal(c.lines[0].thread, 't1')
  assert.equal(c.lines[0].files[0].event_id, 'r')
  assert.equal(c.lines[0].reactions, undefined)
})
test('保留已有名称并使用独立职业头像元数据', () => {
  const b = decodeBot({
    name: 'work',
    ui_meta: { 'hermes-bots': { title: '已有名字' }, 'hermes-bot-desktop': { role: 0, color: '#0088AA' } },
  })
  assert.equal(b.role, 0)
  assert.equal(b.name, '已有名字')
  assert.equal(b.color, '#0088AA')
})

test('恢复单聊引用和请求标识，兼容旧的消息记录', () => {
  const reply = { author: 'assistant', excerpt: '今天的安排', row_id: 9, message_id: '9' }
  const [line, old] = transcript([
    { role: 'user', row_id: 10, text: '明天呢？', display_metadata: { reply_to: reply, request_id: 'req-1' } },
    { role: 'assistant', text: '明天休息', display_metadata: { reply_to: { author: 'unknown' } } },
  ])
  assert.deepEqual(line.reply, reply)
  assert.equal(line.requestId, 'req-1')
  assert.equal(old.reply, undefined)
})

test('历史消息与实时交付统一识别附件，代码示例和外部地址保持原样', () => {
  const text = [
    '已完成',
    'MEDIA:/workspace/报告.pdf',
    '[表格](sandbox:/workspace/清单.xlsx)',
    '~~~',
    'MEDIA:/tmp/example.mp4',
    '~~~',
    'MEDIA:https://example.org/remote.png',
  ].join('\n')
  const [line] = transcript([
    { role: 'assistant', text, attachments: [{ name: '报告.pdf', path: '/workspace/报告.pdf', size: 20 }] },
  ])
  assert.equal(line.files.length, 2)
  assert.equal(line.files[0].size, 20)
  assert.equal(line.files[1].path, '/workspace/清单.xlsx')
  assert.ok(line.text.includes('MEDIA:/tmp/example.mp4'))
  assert.ok(line.text.includes('https://'))
  const c = eventChat({ sid: '1', lines: [] }, { type: 'message.complete', payload: { text } })
  assert.deepEqual(
    c.lines[0].files.map((f) => f.name),
    ['报告.pdf', '清单.xlsx'],
  )
})
test('进度仅保留工具状态，重复思考事件不会写入内部文本', () => {
  let c = { sid: '1', lines: [] }
  for (const type of ['reasoning.delta', 'thinking.delta', 'tool.start', 'tool.progress', 'tool.complete']) {
    c = eventChat(c, {
      type,
      payload: { tool_id: 't1', name: 'read_file', text: '不可见内容', percent: 43, duration_s: 1.2 },
    })
  }
  c = eventChat(c, { type: 'message.complete', payload: { text: '完成' } })
  assert.equal(c.lines[0].steps.length, 2)
  assert.ok(c.lines[0].steps.every((x) => x.done))
  assert.equal(c.lines[0].steps[1].duration, 1.2)
  assert.ok(!JSON.stringify(c).includes('不可见内容'))
})

test('多选按 Hermes 格式编码，附加输入不覆盖已有选项', () => {
  const questions = [
    { qid: 'x', multi_select: true, choices: ['草稿 (Recommended)', '归档'] },
    { qid: 'y', choices: ['确认'] },
  ]
  const data = clarifyAnswers(questions, { x: ['草稿 (Recommended)', '归档'], y: '确认' }, { x: '导出' })
  assert.deepEqual(JSON.parse(data.x), ['草稿', '归档', '导出'])
  assert.equal(answered({ questions }, data)[0].answer, '草稿、归档、导出')
  assert.equal(answered({ questions }, data)[1].index, 0)
})

test('重复片段不会刷新文字，出错或开始下一轮后不再显示上一轮的流式状态', () => {
  const initial = { sid: 's', lines: [] }
  const fragment = { type: 'message.delta', payload: { text: '回答👩🏽‍💻', offset: 0 } }
  const live = eventChat(initial, fragment)
  assert.equal(eventChat(live, fragment), live)
  for (const type of ['error', 'session.error', 'message.start']) {
    const next = eventChat(live, { type, payload: {} })
    assert.equal(next.lines[0].live, false)
    assert.equal(next.lines[0].text, fragment.payload.text)
  }
  assert.equal(live.lines[0].live, true)
})

test('等待审批暂停文字光效，恢复输出仍使用原消息和偏移', () => {
  let c = { sid: '1', lines: [] }
  const apply = (type, payload) => (c = eventChat(c, { type, payload }))
  apply('message.delta', { text: '准备设置' })
  const id = c.lines[0].id
  apply('approval.request', { prompt_id: 'job' })
  assert.ok(c.lines[0].live && c.lines[0].streamPaused)
  apply('message.delta', { text: '提醒', offset: 4 })
  assert.ok(c.lines[0].streamPaused)
  apply('approval.settled', { prompt_id: 'job' })
  assert.ok(c.lines[0].streamPaused)
  apply('message.delta', { text: '，已保存', offset: 6 })
  assert.equal(c.lines[0].streamPaused, false)
  assert.equal(c.lines[0].text, '准备设置提醒，已保存')
  apply('message.complete', { text: '已完成' })
  assert.equal(c.lines.length, 1)
  assert.equal(c.lines[0].id, id)
  assert.equal(c.lines[0].live, false)
})

test('晚到的工具完成事件不能重新锁住输入框', () => {
  const c = eventChat(
    { sid: 's', lines: [], busy: true },
    { type: 'message.complete', payload: { text: '已完成' } },
  )
  for (const type of ['tool.end', 'tool.complete']) {
    const next = eventChat(c, { type, payload: { name: 'cronjob_manage' } })
    assert.equal(next.busy, false)
    assert.equal(next.steps, undefined)
  }
})

test('分析、工具事件和换行立即暂停流光，仅新文字恢复且保留流偏移', () => {
  const c = eventChat({ sid: 's', lines: [] }, { type: 'message.delta', payload: { text: '正在核对' } })
  for (const type of [
    'reasoning.delta',
    'thinking.delta',
    'reasoning.available',
    'tool.start',
    'tool.generating',
    'tool.progress',
    'tool.complete',
  ]) {
    const next = eventChat(c, { type, payload: { name: 'read_file' } })
    assert.equal(next.lines.at(-1).streamPaused, true)
    assert.ok(next.lines.at(-1).live && next.busy)
    const replay = eventChat(next, { type: 'message.delta', payload: { offset: 0, text: '正在核对' } })
    assert.equal(replay.lines.at(-1).streamPaused, true)
    const more = eventChat(replay, { type: 'message.delta', payload: { offset: 4, text: '结果' } })
    assert.equal(more.lines.at(-1).text, '正在核对结果')
    assert.equal(more.lines.at(-1).streamPaused, false)
  }
  assert.equal(eventChat(c, { type: 'message.delta', payload: { text: '\n' } }).lines.at(-1).streamPaused, true)
})
