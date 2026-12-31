import test from 'node:test'
import assert from 'node:assert/strict'
import { eventChat, transcript } from '../src/gateway/protocol.ts'
import { pasteDesktopText } from '../src/desktopPaste.ts'
import { promptExtras } from '../src/gateway/mentions.ts'

const actions = [
  '先给结论：我会先审阅样例清单，再核对各仓库的库存和配送时间，最后给出合适的补货方案。',
  '**结论：**我会先核对库存。',
  '调研结论：我先查看项目文档。',
  '**調研結論**：我會先審閱專案。',
  '我会先查阅项目文档。',
  '我来关闭提示并继续填写邮箱。',
  '我来填写已确认的注册邮箱。',
  '邮箱已填入，我来点击 Continue。',
  '我来确认是否进入邮箱验证页。',
  '邮箱已被网站接受，我再点击一次继续。',
  '我来查看下一步页面。',
  '我来确认按钮是否真的响应，避免重复点击。',
  '按钮仍启用且无错误，我点击准确中心继续。',
  '我来确认是否进入验证码页面。',
  '按钮没有响应，我来用键盘焦点提交，避免窗口缩放导致的坐标偏差。',
  '我确认焦点位置。',
  '我来查看提交后的页面。',
  '浏览器的标签搜索面板抢走了焦点，我先关闭它再提交。',
  '我来提取连接已有 Chrome 的官方说明。',
  '我来查看 `/browser connect` 的具体用法。',
  '我來確認是否進入驗證頁。',
  "I'll check the next page.",
  'Let me try again.',
]
const send = (c, type, p = {}) => eventChat(c, { type, payload: { turn_id: 't', ...p } })
const start = (user_text = '请完成登记') => send({ sid: 'one', lines: [] }, 'message.start', { user_text })
const replies = (c) => c.lines.filter((l) => l.side === 'bot').map((l) => l.text)

test('micro-actions never paint a bubble, including partial deltas, while real status and milestones survive', () => {
  let c = start()
  const result = '资料已核实，共有 8 份记录。'
  for (const [segment, text] of actions.entries()) {
    let offset = 0
    for (const char of text) {
      c = send(c, 'message.delta', { segment, text: char, offset })
      assert.deepEqual(replies(c), [], text.slice(0, offset + 1))
      offset += char.length
    }
    c = send(c, 'message.interim', { segment, text, already_streamed: true })
    c = send(c, 'tool.start', { name: 'browser_click', tool_id: 'a' + segment })
    c = send(c, 'tool.complete', { name: 'browser_click', tool_id: 'a' + segment })
    assert.deepEqual(replies(c), [])
  }
  assert.equal(c.steps.length, actions.length)
  c = send(c, 'message.interim', { segment: actions.length, text: result })
  assert.deepEqual(replies(c), [result])
  c = send(c, 'message.interim', { segment: actions.length + 1, text: actions[0] })
  c = send(c, 'approval.request', { request_id: 'approval-1' })
  assert.equal(c.prompt.body.request_id, 'approval-1')
  c = send(c, 'message.complete', { text: '登记完成。' })
  assert.deepEqual(replies(c), [result, '登记完成。'])
  assert.equal(c.lines.at(-1).steps.length, actions.length)
  assert.equal(c.progressDraft, undefined)
})

test('restore tool history without reviving chatter, keep requests, artifacts and standalone final text', () => {
  const rows = actions.flatMap((text, i) => [
    {
      role: 'assistant',
      content: text,
      tool_calls: [{ id: 'id' + i, function: { name: 'browser_click' } }],
    },
    { role: 'tool', tool_call_id: 'id' + i },
  ])
  const lines = transcript([...rows, { role: 'assistant', content: '登记完成。' }])
  assert.deepEqual(
    lines.map((l) => l.text),
    ['登记完成。'],
  )
  assert.equal(lines[0].steps.length, actions.length)
  for (const text of [
    '我来检查，需要你先登录。',
    '结论：我会先选北仓，那里的库存更充足。',
    '**调研结论**：建议从北仓发货。',
    '结论：我会先核对名单，建议推迟到明天发布。',
    '先给结论：我会先核对数据，需要你授权。',
    '先给结论：我会先审阅清单。已有两个仓库暂停发货。',
    '我先说明结论，成本下降了 20%。',
    '我先检查。请提供验证码。',
    '我来核对，可以吗？',
    '我先查阅 https://example.org/',
  ]) {
    assert.deepEqual(replies(send(start(), 'message.interim', { text })), [text])
  }
  const attachment = send(start(), 'message.interim', {
    text: actions[0],
    attachments: [{ name: 'a.pdf' }],
  })
  assert.equal(attachment.lines.at(-1).files[0].name, 'a.pdf')
  assert.deepEqual(replies(send(start('不要每一步都告诉我'), 'message.interim', { text: actions[0] })), [])
  assert.deepEqual(replies(send(start(), 'message.interim', { text: '我检查了合同，发现一处差异。' })), [
    '我检查了合同，发现一处差异。',
  ])
  const asked = send(start('每一步都告诉我'), 'message.interim', { text: actions[0] })
  assert.deepEqual(replies(asked), [actions[0]])
  assert.deepEqual(replies(send(start(), 'message.complete', { text: actions[0] })), [actions[0]])
})

test('hidden action retains cursor and cannot overwrite the previous finding on a transformed final', () => {
  const intro = '上月走势已经核实。'
  let c = send(start(), 'message.interim', { segment: 0, text: intro })
  c = send(c, 'message.delta', { segment: 1, offset: 0, text: '我来查证。' })
  c = send(c, 'message.interim', { segment: 1, text: '我来查证。', already_streamed: true })
  assert.deepEqual(replies(c), [intro])
  assert.deepEqual(
    replies(send(c, 'message.complete', { response_transformed: true, text: '核实完成。' })),
    [intro, '核实完成。'],
  )
  const first = send(start(), 'message.delta', { text: '我来查证。', offset: 0 })
  const paused = send(first, 'message.delta', { text: null })
  const resumed = send(paused, 'message.delta', { text: '核实完成。', offset: 5 })
  assert.deepEqual(replies(resumed), ['核实完成。'])
  assert.equal(send(resumed, 'message.delta', { text: '核实完成。', offset: 5 }), resumed)
})

test('no per-tool speech prompt in smart or detailed mode', () => {
  for (const smart of [true, false]) {
    const hint = promptExtras({ id: 'a' }, [], '处理登记', true, smart).api_text
    assert.doesNotMatch(hint, /我来＋|在同次工具调用前/)
    assert.match(hint, /像平时跟上级聊工作/)
    assert.doesNotMatch(hint, /先给结论|工作汇报/)
  }
})

test('paste only with control, normalize line endings, refuse oversize and lossy transfers', () => {
  const log = []
  const screen = {
    viewOnly: true,
    focus() {},
    clipboardPasteFrom: (text) => log.push(text),
    sendKey: (...a) => log.push(a),
  }
  pasteDesktopText(screen, 'private', false)
  screen.viewOnly = false
  for (const value of ['', null, 'abc\x00', 'abc'.repeat(100000), '中文']) {
    assert.ok(pasteDesktopText(screen, value, false))
    assert.equal(log.length, 0)
  }
  pasteDesktopText(screen, 'a\r\nb', false)
  assert.equal(log[0], 'a\nb')
  assert.deepEqual(log.at(-1), [0xffe3, 'ControlLeft', false])
  assert.equal(log.filter((a) => a[1] === 'KeyV').length, 1)
})
