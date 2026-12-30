import { ui, locale } from '../i18n/index.ts'
import type { Dict, Step } from '../types'

type Safe = (value: unknown, limit?: number) => string
type Facts = Pick<Step, 'operation' | 'command' | 'path'> & { action?: string }

// Retain only the recognized verb/subcommand. Never persist the shell line or
// interpolate arbitrary arguments into a "safe" command preview.
const commands: [RegExp, string][] = [
  [/^(?:node|python|git|docker|npm|pnpm|pip|cargo|go)\s+--version\b/i, '查看程序版本'],
  [/^(?:npm|yarn|pnpm|bun)\s+(?:run\s+)?(?:check|lint|typecheck)\b/i, '检查代码'],
  [
    /^(?:(?:npm|yarn|pnpm|bun)\s+(?:run\s+)?test|pytest|node --test|python -m pytest|cargo test|go test)\b/i,
    '运行测试',
  ],
  [/^(?:npm|yarn|pnpm|bun)\s+(?:run\s+)?(?:dist|package|build)\b/i, '构建项目'],
  [/^(?:(?:npm|yarn|pnpm|bun|pip3?)\s+(?:install|add)|npm ci)\b/i, '安装依赖'],
  [/^(?:npx\s+)?tsc\b/i, '运行 TypeScript 编译器'],
  [/^git\s+status\b/i, '查看仓库状态'],
  [/^git\s+diff\b/i, '对比代码变更'],
  [/^git\s+log\b/i, '查看提交记录'],
  [/^(?:pwd|Get-Location)\b/i, '查看当前工作目录'],
  [/^(?:ls|dir|Get-ChildItem|tree)\b/i, '查看目录内容'],
  [/^(?:rg|grep|Select-String|git grep)\b/i, '搜索文件内容'],
  [/^(?:cat|Get-Content|head|tail|sed)\b/i, '查看文件内容'],
  [/^(?:find|fd|where|which|Get-Command)\b/i, '查找文件或程序'],
  [/^(?:ps|Get-Process|tasklist)\b/i, '查看运行中的进程'],
  [/^(?:curl|wget|Invoke-WebRequest|Invoke-RestMethod)\b/i, '请求网络资源'],
  [/^(?:python3?|py|node|ruby|bash|sh|pwsh|powershell)\b/i, '运行脚本'],
]
function commandInfo(raw: unknown): Facts {
  if (typeof raw !== 'string') return {}
  const text = raw.trimStart().slice(0, 256)
  for (const [pattern, action] of commands) {
    const match = pattern.exec(text)
    if (!match || !/^(?:\s|$)/.test(text.slice(match[0].length))) continue
    const command = match[0].replace(/\s+/g, ' ')
    return { command, action, operation: ui(action) + ' · ' + command }
  }
  return {}
}

function pathHint(raw: unknown, safe: Safe) {
  if (
    typeof raw !== 'string' ||
    raw.length > 1024 ||
    /[?#\n\r]|:\/\/|(?:^|[\\/])\.(?:env|ssh|aws|gnupg)/i.test(raw)
  )
    return
  const path = raw.replaceAll('\\', '/').replace(/^(?:[a-z]:)?\/(?:users|home)\/[^/]+\/?/i, '~/')
  const parts = path.split('/').filter(Boolean)
  if (!parts.length) return
  const clean = parts.slice(-3).map((s) => safe(s, 80))
  if (clean.some((s) => !s)) return safe(parts.at(-1), 80) || undefined
  return (parts.length > 3 || path.startsWith('/') ? '…/' : '') + clean.join('/')
}

const processActions = new Map(
  Object.entries({
    list: '列出后台进程',
    poll: '检查后台进程状态',
    log: '读取后台进程日志',
    wait: '等待后台进程结束',
    kill: '终止后台进程',
    write: '写入进程输入',
    submit: '提交进程输入',
    close: '关闭进程输入',
    handoff: '移交后台进程',
  }),
)
export function describeStep(name: unknown, args: Dict, safe: Safe): Facts {
  if (typeof name !== 'string') return {}
  if (name === 'terminal') {
    const cmd = commandInfo(args.command)
    const path = pathHint(args.workdir, safe)
    if (!cmd.operation && path) cmd.operation = ui('在「') + path.split('/').at(-1) + ui('」执行命令')
    if (args.background === true) cmd.operation = ui('后台') + (cmd.operation || ui('执行命令'))
    return { ...cmd, path }
  }
  if (name === 'execute_code') {
    const lines =
      typeof args.code === 'string' && args.code.length <= 100000 ? args.code.trim().split(/\r?\n/).length : 0
    return {
      operation:
        (args.reset ? ui('重置环境并') : '') +
        ui('运行 Python 代码') +
        (lines ? ' · ' + lines + ui(' 行') : ''),
    }
  }
  if (name === 'process_manage') return { operation: processActions.get(args.action) }
  if (
    [
      'read_file',
      'write_file',
      'patch',
      'edit_file',
      'list_files',
      'list_directory',
      'search_files',
    ].includes(name)
  ) {
    const path = pathHint(args.path ?? args.file_path, safe)
    const file = path?.split('/').at(-1)
    if (name === 'read_file' && file && Number.isSafeInteger(args.offset) && args.offset !== 0) {
      const range =
        args.offset < 0 ? ui('末尾 ') + -args.offset + ui(' 行') : ui('从第 ') + args.offset + ui(' 行起')
      return { path, operation: ui('读取「') + file + ui('」') + ' · ' + range }
    }
    if (name === 'search_files') {
      const needle = safe(args.pattern)
      if (needle)
        return {
          path,
          operation:
            (args.target === 'files' ? ui('查找文件') : ui('搜索内容')) + ui('「') + needle + ui('」'),
        }
    }
    if ((name === 'list_files' || name === 'list_directory') && file)
      return { path, operation: ui('查看目录「') + file + ui('」') }
    return { path }
  }
  if (name === 'delegate_task') {
    const count = Array.isArray(args.tasks) ? args.tasks.length : 0
    if (count) return { operation: ui('分配 ') + count + ui(' 个子任务') }
  }
  if (name === 'todo' || name === 'todo_list') {
    if (Array.isArray(args.todos)) return { operation: ui('更新 ') + args.todos.length + ui(' 项待办') }
  }
  if (name === 'skills_list' && safe(args.category))
    return { operation: ui('查看「') + safe(args.category) + ui('」分类技能') }
  if (name === 'memory') {
    const operation = new Map([
      ['add', ui('添加记忆')],
      ['replace', ui('更新记忆')],
      ['remove', ui('删除记忆')],
    ]).get(args.action)
    return { operation }
  }
  return {}
}

function resultObject(raw: unknown): Dict {
  if (typeof raw === 'string' && raw.length < 65536 && raw.trimStart().startsWith('{')) {
    try {
      raw = JSON.parse(raw)
    } catch {
      return {}
    }
  }
  return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
}
function errorHint(raw: unknown) {
  const message =
    typeof raw === 'string' ? raw : typeof (raw as Dict)?.message === 'string' ? (raw as Dict).message : ''
  // Known reasons only. Error strings can contain commands, private paths and payloads.
  if (/permission denied|access denied|eacces|forbidden|无权限|拒绝访问|权限不足/i.test(message))
    return ui('没有访问权限')
  if (/not found|enoent|no such file|不存在|未找到/i.test(message)) return ui('未找到目标')
  if (/timed? ?out|超时/i.test(message)) return ui('操作超时')
  if (/unauthorized|未授权|认证失败/i.test(message)) return ui('身份验证失败')
  if (/rate limit|too many requests|限流/i.test(message)) return ui('请求过于频繁')
  if (/connection refused|econnreset|连接失败|网络错误/i.test(message)) return ui('连接失败')
  if (/invalid (?:arguments?|parameters?)|参数错误/i.test(message)) return ui('参数无效')
  if (/cancelled|canceled|已取消/i.test(message)) return ui('操作已取消')
}
function diffPreview(raw: unknown, privateText: RegExp) {
  if (typeof raw !== 'string' || !raw || /BEGIN .*PRIVATE KEY/i.test(raw)) return
  const lines = raw
    .slice(0, 16384)
    .replace(/\x1b\[[0-9;]*m/g, '')
    .split(/\r?\n/)
    .filter((line) => /^[+-]/.test(line) && !/^(\+\+\+|---)\s/.test(line))
  if (!lines.length) return
  const view = lines.slice(0, 24).map((line) => {
    if (
      privateText.test(line) ||
      /https?:|(?:pwd|auth|key|pass|session|access|private)\b|(?:^|[\\/])\.env|[\w+/=]{32,}/i.test(line)
    )
      return line[0] + ui(' [已隐藏]')
    return line.length > 160 ? line.slice(0, 159) + '…' : line
  })
  if (lines.length > 24 || raw.length > 16384) view.push('…')
  return view
}
export function resultFacts(p: Dict, path: string | undefined, privateText: RegExp) {
  const raw = p.result ?? p.content ?? p.result_text
  const data = resultObject(raw)
  const code = Number.isSafeInteger(data.exit_code) ? data.exit_code : undefined
  const error =
    p.error || data.error || (typeof raw === 'string' && /^(?:error:|错误[：:])/i.test(raw) ? raw : undefined)
  const failed =
    !!error ||
    !!p.is_error ||
    data.success === false ||
    data.is_error === true ||
    (code != null && code !== 0)
  const failure = failed
    ? errorHint(error) || (code != null && code !== 0 ? ui('进程异常退出') : ui('工具报告失败'))
    : undefined
  let outcome = code != null ? ui('退出码 ') + code : undefined
  const name = p.name === 'tool_call' ? (p.labels?.[0]?.name ?? p.args?.name) : (p.name ?? p.tool_name)
  if (!failed) {
    if (name === 'web_search' && Array.isArray(data.data?.web))
      outcome = ui('找到 ') + data.data.web.length + ui(' 条搜索结果')
    if (name === 'web_extract' && Array.isArray(data.results ?? data.data?.results))
      outcome = ui('返回 ') + (data.results ?? data.data.results).length + ui(' 个页面')
    if (Number.isSafeInteger(data.bytes_written)) outcome = ui('写入 ') + data.bytes_written + ui(' 字节')
    if (Number.isSafeInteger(data.total_lines)) outcome = ui('文件共 ') + data.total_lines + ui(' 行')
    if (Number.isSafeInteger(data.match_count)) outcome = ui('匹配 ') + data.match_count + ui(' 处')
    if (['write_file', 'patch', 'edit_file'].includes(name) && data.verified === true)
      outcome = (outcome ? outcome + ' · ' : '') + ui('写入已校验')
  }
  const diff =
    !failed && path && ['write_file', 'patch', 'edit_file'].includes(name)
      ? diffPreview(
          p.inline_diff ??
            p.display_metadata?.tool_result_metadata?.inline_diff ??
            data.inline_diff ??
            data.diff,
          privateText,
        )
      : undefined
  return { failed, failure, outcome, diff }
}

function compact(text: string, limit: number) {
  const letters = Array.from(text)
  if (letters.length <= limit) return text
  const tail = Math.min(9, Math.floor(limit / 3))
  return letters.slice(0, limit - tail - 1).join('') + '…' + letters.slice(-tail).join('')
}
export function stepCaption(step: Step, smart: boolean) {
  const action = ui(step.operation || step.specific || step.title)
  const purpose =
    locale === 'zh-CN' && smart && step.purpose && !action.includes(step.purpose) ? step.purpose : ''
  const prefix = purpose ? compact(purpose, 15) + ' · ' : ''
  const suffix =
    step.failed && !action.endsWith(ui('失败')) ? (locale === 'en' ? ui(' · 失败') : ui('失败')) : ''
  return prefix + compact(action, (locale === 'en' ? 48 : 30) - Array.from(prefix + suffix).length) + suffix
}
