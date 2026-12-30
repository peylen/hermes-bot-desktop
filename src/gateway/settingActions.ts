import { ui, locale } from '../i18n/index.ts'
import { sections, type AgentSection } from './settings.ts'

export const appSections = {
  notifications: '通知设置',
  general: '本机偏好',
  appearance: '外观设置',
  input: '输入设置',
  chat: '聊天设置',
  layout: '启动与布局',
}
type AppPanel = keyof typeof appSections
export type Target = AppPanel | 'agent'
type Rule = {
  panel: Target
  title: string
  initial: string
  values?: Record<string, string>
  section?: AgentSection
}
const numeric = (values: number[]) => Object.fromEntries(values.map((x) => [String(x), String(x)]))
export const rules: Record<string, Rule> = {
  notifications: { panel: 'notifications', title: '桌面通知', initial: 'off' },
  'alert.sound': { panel: 'notifications', title: '通知声音', initial: 'on' },
  'alert.reply': { panel: 'notifications', title: '回复完成通知', initial: 'on' },
  'alert.approval': { panel: 'notifications', title: '审批通知', initial: 'on' },
  avatars: { panel: 'chat', title: '头像动效', initial: 'on' },
  previews: { panel: 'chat', title: '消息摘要', initial: 'on' },
  visual: { panel: 'chat', title: '可视化消息模式', initial: 'off' },
  natural: { panel: 'chat', title: '自然分段回复', initial: 'on' },
  github: { panel: 'chat', title: 'GitHub 链接预览', initial: 'on' },
  spell: { panel: 'input', title: '拼写检查', initial: 'on' },
  ctrl: { panel: 'input', title: 'Ctrl+Enter 发送', initial: 'off' },
  holdToTalk: { panel: 'input', title: '快捷键听写', initial: 'on' },
  minimizeToTray: { panel: 'layout', title: '最小化到系统托盘', initial: 'off' },
  closeToTray: { panel: 'layout', title: '关闭时保留在托盘', initial: 'off' },
  openDetails: { panel: 'layout', title: '启动时展开详情', initial: 'off' },
  theme: {
    panel: 'appearance',
    title: '主题',
    initial: 'dark',
    values: { dark: '深色', light: '浅色', system: '跟随系统' },
  },
  zoom: {
    panel: 'appearance',
    title: '窗口缩放',
    initial: '100',
    values: numeric([80, 90, 100, 110, 120, 130, 140]),
  },
  font: { panel: 'chat', title: '消息字号', initial: '15', values: numeric([13, 14, 15, 16, 17, 18]) },
  spacing: {
    panel: 'chat',
    title: '消息间距',
    initial: 'normal',
    values: { tight: '紧凑', normal: '标准', wide: '宽松' },
  },
  motion: {
    panel: 'chat',
    title: '界面动效',
    initial: 'system',
    values: { system: '跟随系统', reduce: '减少动态效果' },
  },
  activityMode: {
    panel: 'chat',
    title: '工作状态',
    initial: 'detailed',
    values: { detailed: '精细', smart: '智能' },
  },
  'display.show_reasoning': { panel: 'agent', section: 'chat', title: '显示推理过程', initial: '' },
  'voice.concise_responses': { panel: 'agent', section: 'voice', title: '简短回复', initial: '' },
  'voice.barge_in': { panel: 'agent', section: 'voice', title: '允许说话打断朗读', initial: '' },
  'agent.reasoning_effort': {
    panel: 'agent',
    section: 'model',
    title: '推理强度',
    initial: '',
    values: { low: '低', medium: '中', high: '高', xhigh: '极高' },
  },
}
export type Change = { key: string; value: string }
export type SettingIntent = { panel: Target; section?: AgentSection; change?: Change }
export type SettingCard = SettingIntent & {
  id: string
  sid: string
  after: number
  question?: string
  pending?: boolean
  message?: string
  error?: string
  undo?: Change
}
export function parseSetting(input: unknown): SettingIntent | undefined {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return
  const { panel, section, key, value } = input as Record<string, unknown>
  if (Object.keys(input).some((k) => !['panel', 'section', 'key', 'value'].includes(k))) return
  if (typeof panel !== 'string' || (panel !== 'agent' && !Object.hasOwn(appSections, panel))) return
  if (
    section != null &&
    (panel !== 'agent' || typeof section !== 'string' || !Object.hasOwn(sections, section))
  )
    return
  const intent: SettingIntent = { panel: panel as Target, section: section as AgentSection | undefined }
  if (key == null && value == null) return intent
  if (typeof key !== 'string' || !Object.hasOwn(rules, key) || typeof value !== 'string') return
  const rule = rules[key]
  if (rule.panel !== panel || (section && section !== rule.section)) return
  if (rule.values ? !Object.hasOwn(rule.values, value) : !['on', 'off'].includes(value)) return
  return { ...intent, section: rule.section, change: { key, value } }
}

const panels: Record<string, AppPanel> = {
  通知: 'notifications',
  通知方式: 'notifications',
  通知内容: 'notifications',
  消息通知: 'notifications',
  桌面通知: 'notifications',
  推送通知: 'notifications',
  本机: 'general',
  通用: 'general',
  本机偏好: 'general',
  偏好: 'general',
  应用: 'general',
  软件: 'general',
  客户端: 'general',
  外观: 'appearance',
  主题: 'appearance',
  输入: 'input',
  聊天: 'chat',
  语言: 'appearance',
  界面语言: 'appearance',
  显示语言: 'appearance',
  托盘: 'layout',
  系统托盘: 'layout',
  布局: 'layout',
  启动与布局: 'layout',
}
const aliases: Record<string, string> = {
  通知: 'notifications',
  消息通知: 'notifications',
  通知权限: 'notifications',
  消息提醒: 'notifications',
  推送通知: 'notifications',
  系统通知: 'notifications',
  通知音: 'alert.sound',
  提示音: 'alert.sound',
  通知提示音: 'alert.sound',
  消息提示音: 'alert.sound',
  回复通知: 'alert.reply',
  回复提醒: 'alert.reply',
  审批提醒: 'alert.approval',
  头像动画: 'avatars',
  侧边栏消息摘要: 'previews',
  最小化到托盘: 'minimizeToTray',
  最小化至托盘: 'minimizeToTray',
  最小化至系统托盘: 'minimizeToTray',
  关闭到托盘: 'closeToTray',
  关闭到系统托盘: 'closeToTray',
  关闭时最小化到托盘: 'closeToTray',
  关闭时最小化到系统托盘: 'closeToTray',
  关闭时保留在系统托盘: 'closeToTray',
  可视化消息: 'visual',
  分段回复: 'natural',
  输入时检查拼写: 'spell',
  推理过程: 'display.show_reasoning',
  思考过程: 'display.show_reasoning',
  头像动效: 'avatars',
  语音打断: 'voice.barge_in',
  字号: 'font',
  字体大小: 'font',
  聊天字号: 'font',
  聊天字体大小: 'font',
  消息字体大小: 'font',
  缩放: 'zoom',
  思考层级: 'activityMode',
  工作状态层级: 'activityMode',
}
for (const [key, rule] of Object.entries(rules)) aliases[rule.title.toLowerCase().replaceAll(' ', '')] = key
const agentPages: Record<string, AgentSection> = {
  记忆: 'memory',
  上下文: 'memory',
  长期记忆: 'memory',
  审批: 'safety',
  安全: 'safety',
  指令: 'instructions',
  工具: 'tools',
  身份: 'general',
  推理: 'model',
  推理强度: 'model',
  语音聊天: 'voice',
  智能体: 'overview',
  高级: 'overview',
}
for (const [key, title] of Object.entries(sections)) agentPages[title] = key as AgentSection

// Only a fresh, short, standalone command typed in the composer is eligible.
// Never parse assistant prose, history, quoted content or messages sent by tools.
export function localSetting(raw: string): SettingIntent | undefined {
  if (!raw || raw.length > 96 || /[\r\n@/:"“”「」\x60]/.test(raw)) return
  if (
    /^(?:(?:請|請幫我)?(?:打開|開啟|查看)(?:介面|顯示)?語言設定|(?:please )?(?:open|show) (?:the )?(?:interface |display )?language settings)[.!。！]?$/i.test(
      raw.trim(),
    )
  )
    return { panel: 'appearance' }
  let text = raw.trim().toLowerCase().replace(/\s+/g, '')
  const ask = /[?？]|怎么|怎样|如何|在哪|哪里|能否|是不是|是否|可以吗|能不能|吗[。！!]*$/.test(text)
  const appPrefix = /^(?:(?:这款|这个|当前|本)?(?:软件|应用|客户端|app)|hermesbot|本机)的?(?=.+)/
  text = text
    .replace(/[。！!？?]+$/, '')
    .replace(/^(?:请问|麻烦|请)?(?:帮我|给我|我想要|我想|我要|能不能|如何|怎么|怎样|能否)?(?:帮我|给我)?/, '')
    .replace(/(?:在哪儿|在哪里|在哪|怎么开|怎么设置|怎么打开|如何开启|可以吗|吗|吧|一下)$/, '')
    .replace(/(?:怎样|怎么|如何)(?:打开|开|开启)$/, '设置')
  if (/^(?:关闭|收起|退出).*(?:设置|面板)$/.test(text)) return
  const verb = text.match(
    /^(打开|开启|启用|关闭|关掉|禁用|查看|显示|调出|弹出|进入|设置|切换到|切换成|切换|改成|调整|调成|把|将)/,
  )?.[0]
  if (verb) text = text.slice(verb.length).replace(/^一下/, '')
  const agent = /^(?:(?:这个|该|当前|本|单个|当前的)?(?:智能体|bot|助手|机器人)|你)(?:的)?/.exec(text)
  if (agent) text = text.slice(agent[0].length)
  else text = text.replace(appPrefix, '')
  if (agent && !text && !verb) return
  const suffix = text.match(/(打开|开启|启用|关闭|关掉|禁用)$/)?.[0]
  if (suffix) text = text.slice(0, -suffix.length)
  const action = suffix || verb || ''
  const panelIntent = /(设置|面板|选项|配置)$/.test(text)
  const subject = text.replace(/(?:设置面板|设置选项|面板|设置|配置|选项)$/, '').replace(/的$/, '')
  if (agent && panelIntent && (!subject || subject === '高级')) return { panel: 'agent', section: 'overview' }
  if (!agent && !subject && (panelIntent || verb === '设置')) return { panel: 'general' }
  if (
    !verb &&
    !suffix &&
    !ask &&
    !panelIntent &&
    subject !== '偏好' &&
    !/(改为|改成|设为|设置为|调到|调成)/.test(subject)
  )
    return
  const valued = subject.match(
    /^(.+?)(?:设置为|设置成|改成|改为|设为|设成|调成|调到|切换到|切换成|调整为|调整到|为|到)([^。]+)$/,
  )
  const mode = subject.match(/^(深色|浅色|暗色|亮色|黑暗|跟随系统)(?:模式|主题)?$/)
  const name = mode ? '主题' : Object.hasOwn(aliases, subject) ? subject : (valued?.[1] ?? subject)
  const key = Object.hasOwn(aliases, name) ? aliases[name] : undefined
  if (key) {
    const rule = rules[key]
    if (agent && rule.panel !== 'agent') return
    const show = { panel: rule.panel, section: rule.section }
    if (ask || panelIntent || ['查看', '调出', '弹出', '进入'].includes(action)) return show
    let value: string | undefined
    if (mode && ['关闭', '关掉', '禁用'].includes(action)) return show
    if (key === 'motion' && ['打开', '开启', '启用', '关闭', '关掉', '禁用'].includes(action)) {
      value = ['开启', '启用', '打开'].includes(action) ? 'system' : 'reduce'
    } else if (rule.values) {
      const arg = (mode?.[1] ?? valued?.[2] ?? '')
        .replace(/(%|px|像素|号|模式|主题)$/, '')
        .replace(/^(暗色|黑暗)$/, '深色')
        .replace(/^亮色$/, '浅色')
      value = Object.keys(rule.values).find((k) => k === arg || rule.values?.[k] === arg)
    } else if (['开启', '启用', '打开', '关闭', '关掉', '禁用'].includes(action)) {
      value = ['开启', '启用', '打开'].includes(action) ? 'on' : 'off'
    }
    if (!value) return show
    return parseSetting({ ...show, key, value })
  }
  if (!agent && Object.hasOwn(panels, subject)) return { panel: panels[subject] }
  if (Object.hasOwn(agentPages, subject) && (agent || panelIntent || ask))
    return { panel: 'agent', section: agentPages[subject] }
}

export function changeText(key: string, value: string) {
  const rule = rules[key]
  if (locale !== 'zh-CN') {
    const label = ui(rule.title)
    if (!rule.values) return ui(value === 'on' ? '开启{0}' : '关闭{0}', label)
    return ui(
      '将{0}设为{1}',
      label,
      ui(rule.values[value]) + (key === 'zoom' ? '%' : key === 'font' ? ' px' : ''),
    )
  }
  return rule.values
    ? '将' +
        rule.title +
        '设为' +
        (key === 'font' || key === 'zoom' ? ' ' : '') +
        rule.values[value] +
        (key === 'zoom' ? '%' : key === 'font' ? ' px' : '')
    : (value === 'on' ? '开启' : '关闭') + rule.title
}
