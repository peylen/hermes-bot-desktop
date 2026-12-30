import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import ts from 'typescript'
import { resolveLocale, activateLocale, ui, fieldLabel } from '../src/i18n/index.ts'
import messages from '../src/i18n/messages.json' with { type: 'json' }
import { guide, clientGuidance } from '../src/gateway/capabilities.ts'
import { localSetting } from '../src/gateway/settingActions.ts'
import { workingText, progress } from '../src/gateway/activity.ts'
import { wantsVisual, cardParts } from '../src/gateway/visual.ts'

test('Windows preferred language order, scripts, region and explicit preference', () => {
  for (const [tags, expected] of [
    [['zh'], 'zh-CN'],
    [['zh_CN'], 'zh-CN'],
    [['zh-SG'], 'zh-CN'],
    [['zh-MY'], 'zh-CN'],
    [['zh-Hans-HK'], 'zh-CN'],
    [['zh-Hant-CN'], 'zh-TW'],
    [['zh-HK'], 'zh-TW'],
    [['zh-TW'], 'zh-TW'],
    [['zh-MO'], 'zh-TW'],
    [['yue-HK'], 'zh-TW'],
    [['zh-CHT'], 'zh-TW'],
    [['en-US', 'zh-TW'], 'en'],
    [['fr', 'zh-Hant', 'en'], 'zh-TW'],
    [['en_GB'], 'en'],
    [['fr-FR'], 'en'],
    [[], 'en'],
  ]) {
    assert.equal(resolveLocale('system', tags), expected)
    assert.equal(resolveLocale('unknown', tags), expected)
    assert.equal(resolveLocale('en', tags), 'en')
    assert.equal(resolveLocale('zh-CN', tags), 'zh-CN')
    assert.equal(resolveLocale('zh-TW', tags), 'zh-TW')
  }
})
test('all literal UI lookups have translations and placeholder parity', () => {
  const placeholders = (s) => s.match(/\{\d+\}/g)?.sort() ?? []
  for (const [source, pair] of Object.entries(messages)) {
    assert.equal(pair.length, 2)
    assert.doesNotMatch(pair[0], /\p{Script=Han}/u, source)
    for (const v of pair) assert.deepEqual(placeholders(v), placeholders(source), source)
  }
  for (const dir of ['src', 'electron']) {
    for (const filename of readdirSync(dir, { recursive: true }).filter((f) => /\.tsx?$/.test(f))) {
      const name = dir + '/' + filename
      const ast = ts.createSourceFile(name, readFileSync(name, 'utf8'), ts.ScriptTarget.Latest)
      function check(n) {
        if (
          ts.isCallExpression(n) &&
          ts.isIdentifier(n.expression) &&
          n.expression.text === 'ui' &&
          ts.isStringLiteral(n.arguments[0])
        ) {
          assert.ok(Object.hasOwn(messages, n.arguments[0].text), name + ' ' + n.arguments[0].text)
        }
        ts.forEachChild(n, check)
      }
      check(ast)
    }
  }
})
test('language changes only UI strings and preserves names and protocol values', () => {
  const info = { version: '0.16.0', minimize: true, close: false }
  activateLocale('en')
  try {
    assert.equal(ui('给 {0} 发消息', '设置'), 'Message 设置')
    assert.equal(ui('给 {0} 发消息', '$1'), 'Message $1')
    assert.equal(fieldLabel('openai · 语速'), 'openai · Speech rate')
    assert.equal(workingText({ lines: [] }, true), 'Thinking')
    assert.equal(
      workingText(
        {
          lines: [],
          steps: progress([], 'tool.start', { name: 'web_search', args: { query: 'North Sea' } }),
        },
        false,
      ),
      'Searching for North Sea',
    )
    assert.match(clientGuidance('How do I change the interface language?', info), /Settings → General/)
    assert.equal(guide('system tray', info).topics[0].setting.key, 'minimizeToTray')
    assert.equal(localSetting('open language settings').panel, 'appearance')
    assert.equal(localSetting('打开语言设置').panel, 'appearance')
    assert.ok(wantsVisual('Show a bar chart of sales', false))
    const weather = cardParts('|Day|Weather|Low|High|\n|---|---|---|---|\n|Tue|Cloudy|6|9|', false, true)
    assert.equal(weather[0].card.title, 'Forecast')
    activateLocale('zh-TW')
    assert.equal(ui('给 {0} 发消息', '设置'), '給 设置 發訊息')
    assert.equal(ui('最小化到系统托盘'), '最小化至系統匣')
    assert.equal(guide('系統匣', info).topics[0].setting.key, 'minimizeToTray')
    assert.equal(localSetting('開啟語言設定').panel, 'appearance')
    assert.ok(wantsVisual('用視覺化訊息顯示資料', false))
  } finally {
    activateLocale('zh-CN')
  }
})
