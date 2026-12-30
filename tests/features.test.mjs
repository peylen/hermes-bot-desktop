import test from 'node:test'
import assert from 'node:assert/strict'
import { commands } from '../src/desktopPrefs.ts'
import { clientGuidance, guide } from '../src/gateway/capabilities.ts'
import { localSetting, rules } from '../src/gateway/settingActions.ts'
import { quickFields, sections } from '../src/gateway/settings.ts'
import { displayHistory } from '../src/gateway/visualHistory.ts'
import { wantsVisual } from '../src/gateway/visual.ts'
import { eventChat } from '../src/gateway/protocol.ts'
import { replyPieces } from '../src/gateway/replies.ts'

const runtime = { version: '0.15.0', minimize: false, close: true }
test('catalog enumerates every command, editable card preference and advanced setting', () => {
  const entries = []
  let page = 0
  do {
    const data = guide('all', runtime, page)
    assert.ok(data.areas.includes('托盘'))
    assert.ok(data.topics.length <= 8)
    entries.push(...data.topics)
    if (data.next !== null) assert.equal(data.next, page + 1)
    page = data.next
  } while (page !== null && page < 101)
  assert.equal(page, null)
  for (const key of Object.keys(rules))
    assert.ok(
      entries.some((t) => t.setting?.key === key),
      key,
    )
  for (const [name] of Object.values(commands))
    assert.ok(
      entries.some((t) => t.title === '快捷键 · ' + name),
      name,
    )
  for (const section of Object.values(sections))
    assert.ok(
      entries.some((t) => t.title === '智能体 · ' + section),
      section,
    )
  for (const [id, row] of Object.entries(quickFields))
    for (const label of Object.values(row))
      assert.ok(
        entries.some((t) => t.title === label && t.detail.includes(sections[id])),
        label,
      )
  console.log(entries.length, 'help entries, including conditional and unavailable operations')
})
test('current tray states, unknown and unavailable capabilities are distinct', () => {
  assert.match(guide('最小化到托盘', runtime).topics[0].detail, /启动与布局.*当前已关闭/)
  assert.match(guide('关闭时保留在托盘', runtime).topics[0].detail, /当前已开启/)
  for (const q of ['自动升级', '群聊有没有表情回应', '开机自启', '公开链接', '保存通话记录', '手机版'])
    assert.equal(guide(q, runtime).topics[0].state, 'unavailable', q)
  assert.deepEqual(guide('量子传送', runtime).topics, [])
  assert.match(clientGuidance('这个软件有没有量子传送的功能', runtime), /没有匹配/)
  assert.match(clientGuidance('现在有没有最小化到系统托盘的功能', runtime), /当前已关闭/)
  assert.match(clientGuidance('这个软件支持哪些功能', runtime), /窗口和托盘/)
  assert.match(clientGuidance('能自动更新吗', runtime), /unavailable · 应用内更新/)
  for (const q of ['今天天气怎么样', '/help 托盘', '后天提醒我开会'])
    assert.equal(clientGuidance(q, runtime), '')
})
test('per-session capability checks do not infer unrelated group or agent permissions', () => {
  const info = {
    ...runtime,
    groups: ['groups.create', 'groups.send'],
    groupDriver: false,
    fields: new Set(['approvals.mode']),
  }
  const topics = guide('群聊', info).topics
  const state = (name) => topics.find((t) => t.title === name).state
  assert.equal(state('新建群聊'), 'unavailable')
  assert.equal(state('群聊发送'), 'conditional')
  assert.equal(state('群聊成员管理'), 'unavailable')
  assert.equal(guide('安全审批', info).topics[0].state, 'conditional')
  assert.equal(guide('安全审批', { ...info, fields: new Set() }).topics[0].state, 'unavailable')
  const unavailable = guide('agent.reasoning_effort', info).topics[0]
  assert.equal(unavailable.state, 'unavailable')
  assert.equal(unavailable.setting, undefined)
  assert.ok(!JSON.stringify(topics).includes('approvals.mode'))
})
test('tray commands are reversible and a question or panel request never changes a preference', () => {
  for (const name of ['最小化到托盘', '最小化到系统托盘', '最小化至系统托盘']) {
    assert.deepEqual(localSetting('开启' + name).change, { key: 'minimizeToTray', value: 'on' })
    assert.deepEqual(localSetting('关闭' + name).change, { key: 'minimizeToTray', value: 'off' })
    assert.equal(localSetting('怎么开启' + name + '？').change, undefined)
  }
  assert.equal(localSetting('打开托盘设置').panel, 'layout')
  assert.equal(localSetting('现在有没有最小化到系统托盘的功能'), undefined)
  assert.deepEqual(localSetting('开启关闭时保留在托盘').change, { key: 'closeToTray', value: 'on' })
})
const card = '<h-card type="bar" title="样例">甲|3;乙|5</h-card>'
const table = '| 姓名 | 数量 |\n|---|---:|\n| 甲 | 3 |\n| 乙 | 5 |'
const sample = (text, visual) => ({
  sid: 's',
  lines: [
    { side: 'user', id: 'u', text: '查询数据' },
    { side: 'bot', id: 'b', text, visual },
  ],
})
const storage = new Map()
test.beforeEach(() => {
  storage.clear()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, v),
    },
  })
})
test('a streamed submission keeps the format selected at send time through completion', () => {
  for (const mode of [true, false]) {
    let chat = { sid: 's', lines: [{ side: 'user', id: 'u', visual: mode, text: '查询数据' }] }
    const frame = (type, payload) =>
      (chat = eventChat(chat, { type, payload: { turn_id: 't', ...payload } }, !mode))
    frame('message.start', { user_text: '查询数据', user_submission_id: 'u' })
    assert.equal(chat.visualTurn, mode)
    frame('message.delta', { text: card.slice(0, 12) })
    assert.equal(chat.lines.at(-1).visual, mode)
    frame('message.complete', { text: card })
    const line = chat.lines.at(-1)
    assert.equal(line.visual, mode)
    assert.equal(!!replyPieces(line, true, line.visual)[0].card, mode)
    displayHistory('account', 'bot', chat, !mode, 0, false)
    assert.equal(displayHistory('account', 'bot', sample(card), !mode).lines[1].visual, mode)
  }
  assert.ok(wantsVisual('用可视化消息展示数量', false))
  assert.ok(!wantsVisual('可视化消息有什么功能', false))
  for (const q of ['关闭可视化消息', '只要纯文本', '不用图表', '/help']) assert.ok(!wantsVisual(q, true))
})
test('queued messages keep their own preference even if an old gateway omits submission IDs', () => {
  const chat = {
    sid: 's',
    activeInput: 'old',
    lines: [
      { id: 'old', side: 'user', text: '旧问题', visual: false },
      { id: 'new', side: 'user', text: '下一问', visual: true, delivery: 'queued' },
    ],
  }
  const next = eventChat(chat, { type: 'message.start', payload: { user_text: '下一问' } }, false)
  assert.equal(next.visualTurn, true)
  assert.equal(next.lines.length, 2)
})
test('historical HTML, Markdown and repeated rows retain independent display decisions after reload', () => {
  const view = (chat, enabled, account = 'account', bot = 'bot') =>
    displayHistory(account, bot, chat, enabled).lines[1].visual
  assert.equal(view(sample(card), false), true)
  assert.equal(view(sample(table), true), true)
  assert.equal(view(sample(table), false), true)
  assert.equal(view(sample(table), false, 'other'), false)
  assert.equal(view(sample(table), false, 'account', 'other-bot'), false)
  assert.equal(view(sample(card), false, 'account', 'room:r'), true)
  const double = { sid: 'two', lines: [...sample(card, true).lines, ...sample(card, false).lines] }
  displayHistory('account', 'bot', double, false)
  const copy = { sid: 'two', lines: double.lines.map((l, i) => ({ ...l, visual: undefined, row: i })) }
  displayHistory('account', 'bot', copy, true)
  assert.deepEqual([copy.lines[1].visual, copy.lines[3].visual], [true, false])
  assert.doesNotMatch(JSON.stringify([...storage]), /查询数据|样例|姓名|h-card|other-bot/)
})
