import test from 'node:test'
import assert from 'node:assert/strict'
import { cardParts, parseCard, visualText, cardGuide, requestsCard } from '../src/gateway/visual.ts'
import { replyPieces } from '../src/gateway/replies.ts'
import { promptExtras } from '../src/gateway/mentions.ts'
import { localSetting } from '../src/gateway/settingActions.ts'
import { eventChat, transcript } from '../src/gateway/protocol.ts'

const data = '<h-card type="bar" title="候补人数" unit="人">周四|32;周五|56;周六|125;周日|68</h-card>'
const bot = { id: 'work' }
const line = { id: 'one', side: 'bot', row: 62, text: '周六最多。\n' + data + '\n下一条。' }

test('visual prompt stays optional, compact and separate from visible text', () => {
  assert.equal(localSetting('开启可视化消息模式').change.value, 'on')
  assert.equal(localSetting('关闭可视化消息').change.value, 'off')
  assert.equal(localSetting('用可视化消息展示收支'), undefined)
  const prompt = (query, v = false) => promptExtras(bot, [bot], query, false, false, v).api_text
  assert.equal(prompt('周报'), undefined)
  assert.equal(prompt('/help', true), undefined)
  assert.equal(prompt('只用纯文本', true), undefined)
  assert.equal(prompt('周报', true), '周报' + cardGuide)
  assert.equal(prompt('用可视化消息展示周报'), '用可视化消息展示周报' + cardGuide)
  assert.ok(cardGuide.length < 170)
  assert.equal(requestsCard('不要用可视化消息'), false)
  const all = promptExtras(bot, [bot, { id: 'helper' }], '@helper 今天的天气', true, true, true)
  for (const tag of ['h-card', '单聊表达偏好', '单聊工作状态', '@helper = agent'])
    assert.ok(all.api_text.includes(tag))
  assert.equal(
    promptExtras({ ...bot, members: ['helper'] }, [], '天气', false, false, true).api_text,
    undefined,
  )
})

test('charts preserve values, negative signs and units while rejecting bad scales', () => {
  assert.equal(parseCard(data).rows[2][1], '125')
  assert.equal(parseCard('<h-card type=line>甲|-3%;乙|0%</h-card>').unit, '%')
  for (const val of ['NaN', 'Infinity', '0x34', '4元', '1e250', '3%'])
    assert.equal(parseCard('<h-card type="line">甲|1;乙|' + val + '</h-card>'), undefined)
  assert.deepEqual(
    parseCard('<h-card type="weather" title="宁波">\n今天|晴|28℃|18℃\n明天|小雨|14|23\n</h-card>').rows[0],
    ['今天', '晴', '18', '28'],
  )
  assert.equal(parseCard('<h-card type="table">名称|数量;甲|1;乙|2</h-card>').rows.length, 3)
  assert.equal(parseCard('<h-card type="list">九点|出发|走东门</h-card>').rows[0][2], '走东门')
})

test('only assistant data can render outside Markdown code, independent of natural splitting', () => {
  for (const natural of [true, false]) {
    assert.deepEqual(
      replyPieces(line, natural, true).map((p) => p.card?.kind || p.text),
      ['周六最多。', 'bar', '下一条。'],
    )
    const off = replyPieces(line, natural, false)
    assert.equal(
      off.some((p) => p.card),
      false,
    )
    assert.equal(
      off.some((p) => p.text.includes('h-card')),
      false,
    )
    assert.equal(replyPieces({ ...line, side: 'user' }, natural, true)[0].text, line.text)
    assert.ok(replyPieces({ ...line, name: '小明', actor: 'a' }, natural, true)[1].card)
  }
  assert.equal(cardParts('\x60\x60\x60html\n' + data + '\n\x60\x60\x60', false, true), undefined)
  assert.equal(cardParts('\x60' + data + '\x60', false, true), undefined)
  assert.equal(cardParts(data + data, false, true).length, 2)
  assert.ok(!visualText(data).includes('<'))
})

test('every partial HTML prefix stays off screen until the close tag, and raw offsets stay intact', () => {
  let chat = { sid: 's', lines: [] }
  const text = '结论。\n' + data
  for (let offset = 0; offset < text.length; offset++) {
    chat = eventChat(chat, { type: 'message.delta', payload: { text: text[offset], offset } })
    // A possible plan heading stays buffered until the punctuation disambiguates it.
    if (offset < '结论'.length) {
      assert.equal(chat.lines.length, 0)
      assert.equal(chat.progressDraft.text, text.slice(0, offset + 1))
      continue
    }
    assert.equal(chat.lines[0].text, text.slice(0, offset + 1))
    const shown = replyPieces(chat.lines[0], true, true)
    assert.ok(!shown.some((p) => p.text.includes('<')), String(offset))
    if (offset < text.length - 1)
      assert.equal(
        shown.some((p) => p.card),
        false,
      )
  }
  assert.equal(replyPieces(chat.lines[0], true, true).at(-1).card.kind, 'bar')
  const done = eventChat(chat, { type: 'message.complete', payload: { text } })
  const old = transcript([{ role: 'assistant', row_id: 62, text }])[0]
  assert.deepEqual(replyPieces(done.lines[0], true, true)[1].card, replyPieces(old, true, true)[1].card)
  assert.equal(replyPieces(old, true, true)[1].row, 62)
})

test('safe fallback for incomplete, hostile and oversized cards', () => {
  for (const html of [
    '<h-card type="list" onclick="bad()">a|b</h-card>',
    '<h-card type="list">a|<img src=x></h-card>',
    '<h-card type="list">a|b',
    '<h-card type="unknown">a|b</h-card>',
    '<h-card type="table">a|b;1|2|3</h-card>',
    '<h-card type="list">a|' + 'b'.repeat(50000) + '</h-card>',
  ]) {
    assert.equal(parseCard(html), undefined)
    assert.equal(cardParts(html, false, true)[0].literal, true)
  }
  assert.equal(cardParts(data.repeat(40), false, true).filter((p) => p.card).length, 8)
})

test('plain Markdown tables remain usable on old gateways and embedded links stay Markdown', () => {
  const text = '| 负责人 | 数量 |\n|---|---:|\n| 财务 | 100 |\n| 办公 | 25 |'
  assert.equal(cardParts(text, false, true)[0].card.kind, 'table')
  assert.equal(cardParts(text, false, false), undefined)
  assert.equal(cardParts(text.replace('财务', '[财务](https://example.org)'), false, true), undefined)
  const weather = '|日期|天气|低温|高温|\n|---|---|---|---|\n|明天|小雨|13|19|'
  assert.equal(cardParts(weather, false, true)[0].card.kind, 'weather')
})

test('cards keep attachment order, quotes and the reaction target', () => {
  const pieces = replyPieces(
    {
      ...line,
      files: [{ afterText: 5, name: 'a.pdf' }],
      reactions: [{ emoji: '👍' }],
      reply: { excerpt: '详情' },
    },
    true,
    true,
  )
  assert.deepEqual(
    pieces.map((p) => p.card?.kind || p.files?.[0].name || p.text),
    ['周六最多。', 'a.pdf', 'bar', '下一条。'],
  )
  assert.equal(pieces.filter((p) => p.reactions).length, 1)
  assert.equal(pieces.filter((p) => p.reply).length, 1)
  assert.ok(pieces.every((p) => p.id === line.id && p.row === 62))
})

test('nested delivery markers are inert, actual attachments still work', () => {
  const text =
    '<h-card type="list" title="清单">\nMEDIA:/path/to/ignored|example\n</h-card>\nMEDIA:/workspace/report.pdf'
  const message = transcript([{ role: 'assistant', text }])[0]
  assert.deepEqual(
    message.files.map((f) => f.name),
    ['report.pdf'],
  )
  assert.equal(replyPieces(message, true, true)[0].card.kind, 'list')
})
test('a group card uses one sender, a table without outer pipes works', () => {
  const group = replyPieces({ ...line, actor: 'a', name: '数据助手' }, false, true)
  assert.equal(group[1].continuation, true)
  assert.equal(group[1].actor, 'a')
  assert.equal(cardParts('类别|数量\n---|---\n周一|8\n周二|3', false, true)[0].card.kind, 'table')
})
