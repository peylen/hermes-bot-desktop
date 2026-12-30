import { ui, locale } from '../i18n/index.ts'
import { responseIndex } from './followups.ts'
import type { Chat, Dict, Step } from '../types'
import { describeStep, resultFacts } from './stepDetails.ts'

// Use the existing public pre-tool acknowledgement. Never inspect reasoning or ask
// the model to add non-schema arguments to actual tools.
export const activityGuidance =
  '\n\n[单聊工作状态] 以下仅约束进度短句，不限制已核实成果的正文。需要调用工具时，在同次调用前的简短说明里用“我来＋动作和对象。”概括当前目的。动作和对象共 2 至 6 个汉字，越短越好，例如“我来查上海天气。”“我来核对账单。”可接在自然回复末尾。连续同一操作不重复说明。进度短句只描述即将执行的事情，不含隐私、推理、命令或完成声明。无需工具时忽略此偏好。不要输出标签，不改变工具参数，不额外调用工具或专门发送消息。'

const actions = new Map(
  Object.entries({
    web_search: '搜索网页',
    web_extract: '读取网页',
    browser_navigate: '打开网页',
    browser_click: '点击页面元素',
    browser_type: '填写网页',
    browser_snapshot: '查看网页',
    browser_scroll: '浏览页面',
    read_file: '读取文件',
    write_file: '写入文件',
    edit_file: '编辑文件',
    patch: '修改文件',
    search_files: '查找文件',
    terminal: '执行命令',
    execute_code: '运行代码',
    image_generate: '生成图片',
    video_generate: '生成视频',
    text_to_speech: '合成语音',
    vision_analyze: '分析图片',
    todo: '更新计划',
    todo_list: '更新计划',
    delegate_task: '分配子任务',
    clarify: '等待选择',
    skill_view: '查看技能',
    skills_list: '查找技能',
    skill_manage: '管理技能',
    session_search: '搜索会话',
    message_agent: '联系智能体',
    send_message: '发送消息',
    memory: '管理记忆',
    cronjob_manage: '管理例行任务',
    cronjob: '管理例行任务',
    tool_call: '调用工具',
    tool_search: '查找工具',
    tool_describe: '查看工具',
    process_manage: '管理后台进程',
    read_terminal: '查看终端输出',
    close_terminal: '关闭终端',
    browser_back: '返回上一页',
    browser_press: '模拟按键',
    browser_console: '查看浏览器日志',
    browser_vision: '识别页面内容',
    browser_get_images: '获取网页图片',
    browser_get_links: '获取网页链接',
    browser_exec: '操作浏览器',
    browser_dialog: '处理网页对话框',
    browser_cdp: '调试网页',
    browser_vault: '访问浏览器凭据',
    hermes_bot_check_update: '检查软件更新',
    hermes_bot_help: '检查客户端功能',
    hermes_bot_settings: '打开设置',
    list_directory: '查看目录',
    list_files: '列出文件',
    manage_connections: '管理应用连接',
  }),
)
const jobs = new Map(
  Object.entries({
    create: '创建',
    add: '创建',
    list: '查看',
    edit: '修改',
    update: '修改',
    pause: '暂停',
    resume: '恢复',
    remove: '删除',
    delete: '删除',
    run: '运行',
  }),
)
const privateText =
  /(?:password|passwd|secret|token|credential|bearer|cookie|authorization|api[-_ ]?key|sk-|密码|口令|令牌|密钥|验证码|身份证|手机号|银行卡|私钥|助记词|@|[\d -]{8,}|[a-z\d_-]{24,}|[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069])/i
function safe(value: unknown, limit = 36) {
  if (typeof value !== 'string' || value.length > 300 || privateText.test(value)) return ''
  const text = value.trim().replace(/\s+/g, ' ')
  if (!text || /[\\/:=?#<>]|^\.(?:env|ssh|npmrc|netrc)|\.(?:pem|key|pfx)$/i.test(text)) return ''
  const chars = Array.from(text)
  return chars.length <= limit ? text : chars.slice(0, limit - 1).join('') + '…'
}
function shortAction(value: unknown, forList = false) {
  if (typeof value !== 'string') return
  const words = value.trim().replace(/^正在/, '')
  if (
    !/^\p{Script=Han}{2,15}$/u.test(words) ||
    (!forList && Array.from(words).length > 6) ||
    privateText.test(words) ||
    /^(?:已|将|正在|即将|成功|完成|失败|请|需要|等待用户)|(?:已完成|成功了|失败了)$/.test(words)
  )
    return
  return words
}
export function interimPurpose(value: string, forList = false) {
  // Only public, sealed interim prose can provide intent for the next invocation.
  const match =
    /(?:^|[，,。！!、\n])\s*我(?:来帮你|帮你|先来|来|先)(\p{Script=Han}{2,15})[。！!…]?\s*$/u.exec(value)
  return shortAction(match?.[1], forList)
}

function host(url: unknown) {
  if (typeof url !== 'string' || url.length > 4096) return ''
  try {
    const u = new URL(url)
    return /^https?:$/.test(u.protocol) && !privateText.test(u.hostname)
      ? u.hostname.replace(/^www\./, '').slice(0, 48)
      : ''
  } catch {
    return ''
  }
}
export function toolStatus(p: Dict) {
  const label = p.labels?.[0]
  const key = p.name || p.tool_name || p.tool
  const bridge =
    key === 'tool_call' && !p.args?.calls && (label?.kind === 'tool' || typeof p.args?.name === 'string')
  const args = bridge ? (p.args?.arguments ?? {}) : (p.args ?? {})
  const name = bridge ? label?.name || p.args?.name : key
  const preview = label?.preview || p.context
  const facts = describeStep(name, args, safe)
  const named =
    typeof name === 'string' && /^[a-z][a-z0-9_]{1,60}$/i.test(name) && name.includes('_')
      ? safe(name, 32)
      : ''
  const fallback = safe(label?.text, 32) || (named ? ui('调用 ') + named : '处理任务')
  let title = (key === 'tool_call' && !bridge && label?.text ? fallback : actions.get(name)) || fallback
  let specific = '',
    brief = ''
  switch (name) {
    case 'web_search': {
      const q = safe(args.query ?? preview)
      if (q) {
        const weather =
          /^([\p{Script=Han}]{2,4}?)(?:市)?(?:今天|今日|明天|明日|未来一周)?(?:的)?(?:天气|气温|降雨)/u.exec(
            q,
          )
        specific = ui('查询') + q
        if (weather) brief = shortAction('查' + weather[1] + '天气') || '查询天气'
        else brief = shortAction('查' + q) || ''
      }
      break
    }
    case 'browser_navigate':
    case 'web_extract': {
      const domain = host(args.url ?? (Array.isArray(args.urls) ? args.urls[0] : args.urls) ?? preview)
      if (domain) specific = ui(name === 'web_extract' ? '读取' : '打开') + ' ' + domain
      break
    }
    case 'read_file':
    case 'write_file':
    case 'edit_file':
    case 'patch': {
      const path = args.path ?? args.file_path ?? preview
      if (typeof path === 'string' && !/[?#\n\r]/.test(path)) {
        const file = safe(path.split(/[\\/]/).at(-1))
        const verb = title.slice(0, 2)
        if (file) {
          specific = ui('{0}「{1}」', ui(verb), file)
          brief = shortAction(verb + file.replace(/\.[a-z0-9]+$/i, '')) || ''
        }
      }
      break
    }
    case 'search_files': {
      const pattern = safe(args.pattern)
      if (pattern) specific = ui('查找「{0}」', pattern)
      break
    }
    case 'skill_view': {
      const skill = safe(args.name)
      if (skill) specific = ui('查看技能「{0}」', skill)
      break
    }
    case 'terminal':
      title = facts.action || title
      break
    case 'cronjob':
    case 'cronjob_manage': {
      const verb = jobs.get(args.action)
      if (verb) title = verb + '例行任务'
      const job = safe(args.name)
      if (verb && job) specific = ui('{0}「{1}」', ui(verb), job)
      break
    }
  }
  return { title, facts, specific: specific || undefined, brief: brief || shortAction(title) || '处理任务' }
}
export function statusName(p: Dict) {
  return toolStatus(p).title
}

// A sealed interim reply remains the last line while the agent waits for its next action.
export function isWriting(chat: Chat) {
  const last = chat.lines[responseIndex(chat.lines)]
  return last?.side === 'bot' && !!last.live && !last.streamPaused
}

export function workingText(chat: Chat, smart: boolean) {
  if (chat.prompt) return ui('等待你的确认')
  const tool = chat.steps?.findLast((step) => !step.done && step.id !== 'thinking')
  const action = tool?.title || chat.tool
  if (!action) {
    if (isWriting(chat)) return ui('正在输入…')
    return chat.steps?.some((step) => step.id === 'thinking' && !step.done) ? ui('分析任务') : ui('正在思考')
  }
  if (locale !== 'zh-CN') {
    const status = smart ? action : tool?.specific || action
    return ui('正在{0}', ui(status).replace(/^正在/, ''))
  }
  if (smart)
    return (
      '正在' + (shortAction(tool?.purpose) || shortAction(tool?.brief) || shortAction(action) || '处理任务')
    )
  return '正在' + (tool?.specific || action).replace(/^正在/, '')
}

export function progress(prev: Step[] = [], type: string, p: Dict, purpose?: string): Step[] {
  const reasoning = type.startsWith('reasoning.') || type === 'thinking.delta'
  const done = type === 'tool.complete' || type === 'tool.end'
  const id = reasoning ? 'thinking' : String(p.tool_id || p.name || p.tool_name || 'task')
  const prior = prev.find((x) => x.id === id)
  const previous = prior?.done && type === 'tool.start' && p.tool_id == null ? undefined : prior
  if (reasoning) {
    if (previous)
      return previous.done ? prev.map((step) => (step === previous ? { ...step, done: false } : step)) : prev
    return [...prev, { id, title: '分析任务', done: false }]
  }
  if (previous?.done) return prev
  const status = toolStatus(p)
  const facts = status.facts
  const result = done ? resultFacts(p, facts.path ?? previous?.path, privateText) : undefined
  const detail =
    type === 'tool.progress' && typeof p.message === 'string' && !privateText.test(p.message)
      ? p.message.trim().slice(0, 120)
      : undefined
  const item: Step = {
    id,
    title:
      previous?.title === '处理任务' || type === 'tool.start'
        ? status.title
        : previous?.title || status.title,
    specific: previous?.specific ?? status.specific,
    brief: previous?.brief ?? status.brief,
    purpose: previous?.purpose ?? shortAction(purpose, true),
    done,
    operation: previous?.operation || facts.operation,
    path: facts.path ?? previous?.path,
    command: facts.command ?? previous?.command,
    outcome: result?.outcome,
    failure: result?.failure,
    diff: result?.diff,
    failed: result?.failed ?? false,
    detail: detail || previous?.detail,
    percent: Number.isFinite(p.percent)
      ? Math.max(0, Math.min(100, Math.round(p.percent)))
      : previous?.percent,
    duration: Number.isFinite(p.duration_s) && p.duration_s >= 0 ? p.duration_s : undefined,
  }
  const next = prev.map((x) => (x.id === id ? item : x.id === 'thinking' ? { ...x, done: true } : x))
  return prior ? next : [...next.slice(-79), item]
}
