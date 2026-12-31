import { emojiText } from '../src/gateway/emoji.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { replyPieces, conversationalText } from '../src/gateway/replies.ts'
import { eventChat, transcript } from '../src/gateway/protocol.ts'
const line = (text) => transcript([{ row_id: 91, role: 'assistant', text }])[0]
test('单聊模型偏好保留原文和文件引用，跳过命令', () => {
  const original = '能看一下吗？\n@file:/tmp/data.csv'
  assert.ok(conversationalText(original).api_text.startsWith(original))
  assert.deepEqual(conversationalText('/help'), {})
})
test('按文件在原文中的位置展示，保留用于回复的行号', () => {
  const entry = line('打包好了。\nMEDIA:/tmp/test.zip\n里面有一份清单。\n::preview{file="/tmp/demo.html"}')
  const pieces = replyPieces(entry, true)
  assert.deepEqual(
    pieces.map((p) => p.text || p.files[0].name),
    ['打包好了。', 'test.zip', '里面有一份清单。', 'demo.html'],
  )
  assert.ok(pieces.every((p) => p.row === 91))
  assert.deepEqual(replyPieces(entry, false), [entry])
})
test('短段落按语意分开，代码、表格和公式保持完整', () => {
  assert.equal(replyPieces(line('明白了。\n\n你想先做哪个？'), true).length, 2)
  for (const text of [
    '~~~js\n\n## 1\n## 2\n~~~',
    '$$\nx\n\n+y\n$$',
    '|a|b|\n|-|-|\n|1|2|',
    '示例\n~~~\n::preview{file="x.html"}\n~~~',
  ]) {
    const l = line(text)
    assert.equal(replyPieces(l, true).length, 1)
    assert.ok(!l.files)
  }
})
test('连续分段和重复的中间事件不覆盖先发出的内容', () => {
  let chat = { sid: 'x', lines: [] }
  const emit = (type, segment, text) =>
    (chat = eventChat(chat, { type, payload: { turn_id: 't', segment, text, offset: 0 } }))
  emit('message.delta', 0, '首批数据已核实')
  emit('message.interim', 0, '首批数据已核实')
  emit('message.delta', 1, '文件就绪')
  emit('message.interim', 0, '首批数据已核实')
  emit('message.complete', 1, '完成')
  assert.deepEqual(
    chat.lines.map((l) => l.text),
    ['首批数据已核实', '完成'],
  )
  assert.equal(chat.busy, false)
})

test('表情变体、组合字符和代理对只在显示时还原', () => {
  assert.equal(emojiText('☀\\ufe0f 晴天'), '☀️ 晴天')
  assert.equal(emojiText('\\u2600\\uFE0F \\ud83d\\ude03 \\u{1f34e}'), '☀️ 😃 🍎')
  assert.equal(emojiText('👨\\u200d💻'), '👨‍💻')
  assert.equal(emojiText('C:\\u1234\\u0041\\n'), 'C:\\u1234\\u0041\\n')
})
test('逐字接收就显示分段和附件，原始偏移去重，结束时不重排', () => {
  const text =
    '收到，我来准备。\n\n## 七、网页\n这里是预览。\n::preview{file="/opt/demo.html"}\n\n## 八、图片\nMEDIA:/opt/苹果.png\n\n资料打包好了。\nMEDIA:/opt/demo.zip\n'
  let c = { sid: 's', lines: [] },
    offset = 0
  for (const ch of text) {
    const e = { type: 'message.delta', payload: { offset, text: ch } }
    c = eventChat(c, e)
    const again = eventChat(c, e)
    assert.equal(again, c)
    offset += ch.length
    const l = c.lines.at(-1)
    if (!l) {
      assert.ok(c.progressDraft)
      continue
    }
    assert.doesNotMatch(l.text, /MEDIA|::preview|\/opt\//)
    if (offset > text.indexOf('图片') + 1) assert.ok(l.files?.length)
  }
  const live = c.lines.at(-1)
  const view = (l) => replyPieces(l, true).map((p) => p.files?.[0]?.name ?? p.text)
  assert.deepEqual(view(live), [
    '收到，我来准备。',
    '## 七、网页\n这里是预览。',
    'demo.html',
    '## 八、图片',
    '苹果.png',
    '资料打包好了。',
    'demo.zip',
  ])
  const done = eventChat(c, { type: 'message.complete', payload: { text: text } })
  assert.deepEqual(view(done.lines.at(-1)), view(live))
  assert.equal(live.files[0], done.lines.at(-1).files[0])
})
test('同一阶段的短段落放在一起，代码和表格仍独立', () => {
  const intro = Array.from({ length: 8 }, (_, i) => '第' + i + '段。')
  const make = (text) => replyPieces({ id: 'x', text, side: 'bot', live: true }, true).map((x) => x.text)
  const blocks = make(
    intro.join('\n\n') +
      '\n\n## 表格\n|A|B|\n|-|-|\n|1|2|\n\n## 示例\n~~~\nMEDIA:/tmp/demo.png\n\n## 保留\n~~~',
  )
  assert.equal(blocks[0], intro.join('\n\n'))
  assert.equal(blocks.length, 4)
  assert.equal(blocks[2], '|A|B|\n|-|-|\n|1|2|')
  assert.ok(blocks.at(-1).includes('## 保留'))
})

test('先交代动作，结论和依据连在一起，表格和后续说明各自独立', () => {
  const ack = '正在查项目文档。'
  const detail = '**结论**\n保留一个主入口。\n\n**依据**\n- 第一点\n- 第二点'
  const table = '|方案|取舍|\n|---|---|\n|甲|更简单|'
  const tail = '下一步先验证主流程。'
  const text = [ack, detail, table, tail].join('\n\n')
  for (const live of [true, false]) {
    assert.deepEqual(
      replyPieces({ side: 'bot', id: 'a', text, live }, true).map((p) => p.text),
      [ack, detail, table, tail],
    )
  }
})

test('同一问题的结论、解释和清单不按字数拆散', () => {
  const detail =
    '已经安排好了。每天早上九点，我会把项目进度整理成一条消息发到这里。\n\n**早报重点**\n\n- 昨天完成了什么\n- 今天最重要的事'
  assert.deepEqual(
    replyPieces(line(detail), true).map((p) => p.text),
    [detail],
  )
  const paragraph = '这是一个完整的分析段落，不按固定字数截断。'.repeat(10)
  assert.deepEqual(
    replyPieces(line(paragraph), true).map((p) => p.text),
    [paragraph],
  )
})

test('文件交付后简短说明和追问仍是两条', () => {
  const pieces = replyPieces(
    line('MEDIA:/tmp/list.zip\n发过去了，里面有一份清单。\n\n还需要一份 PDF 吗？'),
    true,
  )
  assert.deepEqual(
    pieces.map((p) => p.text || p.files?.[0]?.name),
    ['list.zip', '发过去了，里面有一份清单。', '还需要一份 PDF 吗？'],
  )
})

test('多步单聊只提示先交付核实结果，不要求额外工具或假进度', () => {
  const text = '先查上月走势，然后预测下月情况'
  const { api_text } = conversationalText(text)
  assert.ok(api_text.startsWith(text))
  assert.match(api_text, /每个阶段最多一条/)
  assert.match(api_text, /不套用“结论”“依据”等小标题/)
  assert.match(api_text, /说过的内容不重复/)
  assert.match(api_text, /用户本次要求优先/)
  assert.match(api_text, /默认静默执行/)
  assert.match(api_text, /不为分段额外调用工具/)
  assert.deepEqual(conversationalText('x'.repeat(1_000_000)), {})
})

test('仅收到空边界时，下一轮工具的回复保留前一阶段，重放按原始 UTF-16 偏移去重', () => {
  let chat = { sid: 'x', lines: [] }
  const send = (type, data) => {
    chat = eventChat(chat, { type, payload: { turn_id: 't', ...data } })
  }
  const delta = (text, offset) => send('message.delta', { text, segment: 0, offset })
  const result = '📈 上月走势已核实。\nMEDIA:/tmp/chart.png'
  delta(result, 0)
  send('message.delta', { text: null })
  assert.equal(chat.lines[0].streamPaused, true)
  send('tool.start', { name: 'web_search', tool_id: 'a' })
  send('tool.complete', { name: 'web_search', tool_id: 'a' })
  delta(result, 0)
  assert.equal(chat.lines.length, 1)
  const next = '下月走势取决于需求。'
  delta(next.slice(0, 3), result.length)
  assert.equal(chat.lines.length, 2)
  assert.equal(chat.lines[0].files[0].name, 'chart.png')
  assert.equal(chat.lines[0].live, false)
  assert.equal(chat.busy, true)
  delta(next, result.length)
  assert.deepEqual(chat.lines.map(l => l.text), ['📈 上月走势已核实。', next])
  send('message.interim', { segment: 0, text: next, already_streamed: true })
  send('message.delta', { text: null })
  send('message.complete', { text: next, response_reused: true })
  assert.equal(chat.lines.length, 2)
  assert.equal(chat.busy, false)
})

test('工具前空边界保留独立结果，完整回执和中途停止不会重复消息', () => {
  const start = { sid: 's', lines: [] }
  const send = (c, type, text) => eventChat(c, { type, payload: { text } })
  const first = '先给已核实的数据。'
  const open = send(start, 'message.delta', first)
  const sealed = send(open, 'message.delta', null)
  const tools = send(sealed, 'tool.start', '')
  for (const final of [first, first + '补充说明。']) {
    const closed = send(sealed, 'message.complete', final)
    assert.deepEqual(closed.lines.map(l => l.text), [final])
  }
  const next = '预测存在不确定性。'
  assert.deepEqual(send(tools, 'message.complete', next).lines.map(l => l.text), [first, next])
  const stopped = send(tools, 'message.complete', '')
  assert.equal(stopped.lines.length, 1)
  assert.equal(stopped.lines[0].live, false)
  assert.equal(stopped.lines[0].text, first)
})
