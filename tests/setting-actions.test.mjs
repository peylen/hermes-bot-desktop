import { test } from 'node:test'
import assert from 'node:assert/strict'
import { localSetting, parseSetting, rules } from '../src/gateway/settingActions.ts'

test('查看通知和咨询只打开卡片，明确要求才修改', () => {
  for (const text of [
    '打开通知设置',
    '如何开启软件通知？',
    '通知在哪里',
    '帮我调出通知面板',
    '请问怎么打开桌面通知',
    '打开软件的通知设置',
    '能不能打开通知？',
  ]) {
    assert.equal(localSetting(text)?.panel, 'notifications', text)
    assert.equal(localSetting(text)?.change, undefined, text)
  }
  for (const text of ['我想要开启软件的通知', '帮我打开通知', '把软件通知打开', '请帮我打开这款软件的通知']) {
    assert.deepEqual(localSetting(text)?.change, { key: 'notifications', value: 'on' }, text)
  }
  assert.deepEqual(localSetting('帮我关掉通知声音').change, { key: 'alert.sound', value: 'off' })
})
test('偏好、当前智能体和高级分区分开匹配', () => {
  for (const [text, key, value] of [
    ['帮我把消息字号调到 16 px', 'font', '16'],
    ['切换到深色模式', 'theme', 'dark'],
    ['切换到浅色主题', 'theme', 'light'],
    ['把窗口缩放设为120%', 'zoom', '120'],
    ['工作状态改为智能', 'activityMode', 'smart'],
    ['关闭界面动效', 'motion', 'reduce'],
    ['关闭这个智能体的思考过程', 'display.show_reasoning', 'off'],
    ['把当前智能体的推理强度设为高', 'agent.reasoning_effort', 'high'],
  ])
    assert.deepEqual(localSetting(text)?.change, { key, value }, text)
  assert.equal(localSetting('打开本机偏好').panel, 'general')
  assert.equal(localSetting('打开当前智能体的设置').section, 'overview')
  assert.equal(localSetting('打开这个智能体的记忆设置').section, 'memory')
  assert.equal(localSetting('打开智能体的审批设置').section, 'safety')
  assert.equal(localSetting('打开智能体的语音设置').section, 'voice')
})
test('否定、引用、多人、文件、讨论、越界参数不能触发自动修改', () => {
  for (const text of [
    '你',
    '请不要打开通知',
    '把所有智能体的通知关闭',
    '帮我给设计师开启通知',
    '@helper 关闭通知',
    '打开通知\n然后发送邮件',
    '/关闭通知',
    '请解释“关闭通知”的意思',
    '打开智能体的安全设置',
    '把消息字号改为99',
    '帮我关闭审批',
    '关闭深色模式',
    '切换到浅色模式吗。',
    '关闭这个网站的通知',
  ]) {
    assert.equal(localSetting(text)?.change, undefined, text)
  }
})
test('插件仅接受面板白名单和匹配的离散值，不能指定其他智能体', () => {
  for (const bad of [
    null,
    1,
    [],
    { panel: 'constructor' },
    { panel: 'agent', section: '__proto__' },
    { panel: 'agent', profile: 'other' },
    { panel: 'notifications', key: 'theme', value: 'light' },
    { panel: 'notifications', value: 'off' },
    { panel: 'agent', key: 'approvals.mode', value: 'off' },
    { panel: 'agent', key: 'agent.reasoning_effort', value: 'highest' },
    { panel: 'chat', key: 'font', value: 16 },
    { panel: 'notifications', key: 'notifications', value: 'on', command: 'test' },
  ]) {
    assert.equal(parseSetting(bad), undefined)
  }
  for (const [key, rule] of Object.entries(rules)) {
    for (const value of rule.values ? Object.keys(rule.values) : ['on', 'off']) {
      const intent = parseSetting({ panel: rule.panel, key, value })
      assert.deepEqual(intent.change, { key, value })
      assert.equal(intent.section, rule.section)
    }
  }
})
