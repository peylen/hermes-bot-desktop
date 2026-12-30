import { ui, fieldLabel } from '../i18n/index.ts'
// Hermes Desktop app/agent-settings/settings-routes.ts and agent-page-route.ts.
export const sections = {
  overview: '智能体概览',
  general: '通用与身份',
  instructions: '角色指令',
  model: '模型',
  chat: '聊天',
  memory: '记忆与上下文',
  voice: '语音',
  tools: '工具集',
  'tools-advanced': '高级工具',
  skills: '技能',
  plugins: '插件',
  connections: '连接应用',
  messaging: '消息渠道',
  schedules: '例行任务',
  safety: '安全与审批',
  browser: '浏览器与保险库',
  providers: '模型供应商',
  workspace: '工作区',
  limits: '运行限制',
}
export type AgentSection = keyof typeof sections
export const quickFields: Partial<Record<AgentSection, Record<string, string>>> = {
  model: {
    'agent.reasoning_effort': '推理强度',
    'agent.service_tier': '服务等级',
    fallback_providers: '备用模型顺序',
    'delegation.provider': '委派供应商',
    'delegation.model': '委派模型',
    'delegation.reasoning_effort': '委派推理强度',
    'delegation.max_iterations': '子任务最大轮数',
    'delegation.max_concurrent_children': '并行子任务上限',
    'delegation.child_timeout_seconds': '子任务超时秒数',
    'delegation.max_spawn_depth': '委派层数上限',
    'delegation.max_summary_chars': '子任务摘要字符上限',
    'delegation.inherit_mcp_toolsets': '子任务继承 MCP 工具集',
    'delegation.independent_completions': '独立返回子任务结果',
    model_context_length: '上下文长度',
  },
  chat: {
    'display.personality': '回复风格',
    'display.show_reasoning': '显示推理过程',
    timezone: '时区',
    'agent.audio_input_mode': '音频输入方式',
    'agent.video_input_mode': '视频输入方式',
    'agent.image_input_mode': '图片输入方式',
  },
  memory: {
    'memory.memory_enabled': '启用长期记忆',
    'memory.user_profile_enabled': '记住用户偏好',
    'memory.write_approval': '写入记忆前确认',
    'memory.prefetch_spill_enabled': '预取溢出的记忆',
    'memory.nudge_interval': '记忆整理间隔',
    'compression.checkpoint_required': '压缩前要求检查点',
    'compression.target_ratio': '压缩目标比例',
    'compression.protect_last_n': '保留最近消息数',
    'compression.min_tail_user_messages': '最少保留用户消息数',
    'compression.codex_gpt55_autoraise': '自动调整 Codex 压缩阈值',
    'auxiliary.compression.timeout': '压缩模型超时秒数',
    'compression.max_attempts': '压缩尝试次数',
    'memory.provider': '记忆服务',
    'memory.memory_char_limit': '记忆字符上限',
    'memory.user_char_limit': '用户资料字符上限',
    'context.engine': '上下文引擎',
    'compression.enabled': '自动压缩长对话',
    'compression.threshold': '压缩阈值',
  },
  voice: {
    'voice.voice_chat_mode': '通话引擎',
    'voice.greeting': '接通时问候',
    'voice.instructions': '语音指令',
    'voice.concise_responses': '简短回复',
    'voice.barge_in': '允许说话打断朗读',
    'voice.streaming_stt': '流式转写',
    'voice.max_recording_seconds': '最长录音秒数',
    'voice.auto_tts': '自动朗读',
    'stt.echo_transcripts': '在消息渠道回显转写',
    'stt.language': '语音识别语言',
    'stt.local.language': '本地识别语言',
    'stt.elevenlabs.language_code': 'ElevenLabs 识别语言',
    'stt.elevenlabs.tag_audio_events': '标记非语音事件',
    'stt.elevenlabs.diarize': '区分说话人',
    'tts.xai.language': 'xAI 朗读语言',
    'tts.xai.auto_speech_tags': '自动语音标签',
    'tts.xai.optimize_streaming_latency': '语音延迟优化',
    'tts.xai.sample_rate': '音频采样率',
    'tts.xai.bit_rate': '音频比特率',
    'tts.neutts.device': 'NeuTTS 设备',
    'voice.client_direct': '语音客户端直连',
    'stt.enabled': '启用转写',
    'stt.provider': '转写服务',
    'tts.provider': '朗读服务',
    'voice.endpoint_ms': '断句等待毫秒数',
    'voice.endpoint_max_ms': '最长断句等待毫秒数',
    'voice.gemini_live.turn_detection': 'Gemini 断句灵敏度',
    'voice.gemini_live.google_search': 'Gemini 使用 Google 搜索',
    'stt.streaming': '听写时流式转写',
    'stt.gemini.mode': 'Gemini 转写模式',
    ...Object.fromEntries(
      ['gpt', 'grok', 'gemini', 'elevenlabs'].flatMap((engine) =>
        ['model', 'voice', 'instructions', 'auth'].map((field, i) => [
          'voice.' + engine + '_live.' + field,
          engine.toUpperCase() + ' · ' + ['实时模型', '声音', '语音指令', '认证方式'][i],
        ]),
      ),
    ),
    ...Object.fromEntries(
      ['local', 'openai', 'groq', 'mistral', 'xai', 'elevenlabs', 'gemini', 'deepinfra'].flatMap((provider) =>
        ['model', 'model_id', 'streaming_model'].map((field, i) => [
          'stt.' + provider + '.' + field,
          provider + ' · ' + (i === 2 ? '流式转写模型' : '转写模型'),
        ]),
      ),
    ),
    ...Object.fromEntries(
      [
        'edge',
        'openai',
        'xai',
        'elevenlabs',
        'gemini',
        'minimax',
        'mistral',
        'neutts',
        'kittentts',
        'piper',
        'deepinfra',
      ].flatMap((provider) =>
        ['voice', 'voice_id', 'model', 'model_id', 'speed', 'instructions'].map((field, i) => [
          'tts.' + provider + '.' + field,
          provider + ' · ' + ['声音', '音色 ID', '朗读模型', '模型 ID', '语速', '朗读指令'][i],
        ]),
      ),
    ),
  },
  'tools-advanced': {
    'agent.tool_use_enforcement': '工具调用约束',
    'agent.intent_ack_continuation': '答应执行后自动继续',
    'tool_output.max_bytes': '工具输出字节上限',
    'tool_output.max_lines': '工具输出行数上限',
    'tool_output.max_line_length': '每行字符上限',
  },
  safety: {
    'approvals.mcp_reload_confirm': '重新加载 MCP 前确认',
    'security.allow_private_urls': '允许工具访问内网地址',
    command_allowlist: '免审批命令列表',
    'approvals.timeout': '审批等待秒数',
    'approvals.smart_policy': '智能审批规则',
    'approvals.cron_mode': '例行任务审批',
    'approvals.unattended_mode': '无人值守审批',
    'approvals.denial_breaker_threshold': '连续拒绝上限',
    'security.redact_phone_numbers': '隐藏电话号码',
    'security.protected_instruction_files': '保护指令文件',
    'security.require_https_downloads': '下载时要求 HTTPS',
    'security.website_blocklist.enabled': '启用网站黑名单',
    'security.website_blocklist.domains': '禁止访问的域名',
    'checkpoints.max_snapshots': '检查点数量上限',
    'checkpoints.max_total_size_mb': '检查点总容量上限（MB）',
    'checkpoints.max_file_size_mb': '单文件上限（MB）',
    'checkpoints.auto_prune': '自动清理检查点',
    'checkpoints.retention_days': '检查点保留天数',
    'approvals.mode': '命令审批模式',
    'checkpoints.enabled': '自动检查点',
    'security.redact_secrets': '隐藏敏感信息',
  },
  workspace: {
    'terminal.temp_dir': '临时目录',
    'terminal.env_passthrough': '传入终端的环境变量名',
    'terminal.process_wait_auto_notify': '后台进程结束时通知',
    'terminal.cwd': '工作目录',
    'terminal.persistent_shell': '保持终端会话',
    'code_execution.mode': '代码执行方式',
    file_read_max_chars: '读取文件字符上限',
  },
  browser: {
    'browser.use_real_profile': '使用真实浏览器配置',
    'browser.allow_private_urls': '允许访问内网地址',
    'browser.auto_local_for_private_urls': '内网地址自动使用本地浏览器',
  },
  limits: {
    'agent.max_turns': '最大执行轮数',
    'agent.api_max_retries': '接口重试次数',
    'agent.gateway_timeout': '网关空闲超时秒数',
    'terminal.docker_image': 'Docker 镜像',
    'terminal.singularity_image': 'Singularity 镜像',
    'terminal.modal_image': 'Modal 镜像',
    'terminal.daytona_image': 'Daytona 镜像',
    'updates.non_interactive_local_changes': '非交互更新时处理本地改动',
    'terminal.backend': '终端环境',
    'terminal.timeout': '命令超时秒数',
    'terminal.oneshot_completion_wait_seconds': '单次任务等待上限（秒）',
    'terminal.sync_back_max_bytes': '同步文件字节上限',
    'terminal.lifetime_seconds': '终端存活秒数',
    'runtime.nofile_soft_limit': '打开文件数软限制',
  },
}
export type SettingField = {
  key: string
  label: string
  type: string
  value: string | number | boolean
  options?: Array<string | number>
}
const allowed = Object.assign({}, ...Object.values(quickFields)) as Record<string, string>
function read(config: any, key: string) {
  return key.split('.').reduce((o, k) => o?.[k], config)
}
export function desktopFields(config: any, schema: any): SettingField[] {
  const rows: SettingField[] = []
  for (const [key, label] of Object.entries(allowed)) {
    const meta = schema?.fields?.[key]
    let value = read(config, key)
    // Hermes uses both null and zero for an unlimited turn budget.
    if (key === 'agent.max_turns' && value === null) value = 0
    if (meta && Array.isArray(value)) {
      if (key === 'fallback_providers') {
        if (
          value.every(
            (x) =>
              x &&
              typeof x.provider === 'string' &&
              typeof x.model === 'string' &&
              Object.keys(x).every((k) => k === 'provider' || k === 'model'),
          )
        )
          rows.push({
            key,
            label,
            type: 'models',
            value: JSON.stringify(value.map((x) => ({ provider: x.provider, model: x.model }))),
          })
      } else if (
        ['terminal.env_passthrough', 'security.website_blocklist.domains', 'command_allowlist'].includes(
          key,
        ) &&
        value.every((x) => typeof x === 'string')
      )
        rows.push({ key, label, type: 'lines', value: value.join('\n') })
      continue
    }
    if (!meta || !['string', 'number', 'boolean'].includes(typeof value)) continue
    const options: SettingField['options'] =
      Array.isArray(meta.options) && meta.options.length
        ? meta.options.filter((v: unknown) => typeof v === 'string' || typeof v === 'number')
        : ['agent.image_input_mode', 'agent.audio_input_mode', 'agent.video_input_mode'].includes(key)
          ? ['auto', 'native', 'text']
          : key === 'voice.streaming_stt'
            ? ['auto', 'on', 'off']
            : undefined
    if (meta.clearable && options && !options.includes('')) options.unshift('')
    if (['agent.tool_use_enforcement', 'agent.intent_ack_continuation'].includes(key)) {
      if (value === 'auto' || typeof value === 'boolean')
        rows.push({ key, label, type: 'policy', value: String(value), options: ['auto', 'true', 'false'] })
      continue
    }
    rows.push({
      key,
      label,
      type:
        typeof value === 'string' &&
        (meta.type === 'text' || key.endsWith('.instructions') || key === 'approvals.smart_policy')
          ? 'text'
          : typeof value,
      value,
      options,
    })
  }
  return rows
}
export function settingsPatch(fields: SettingField[], changes: SettingField[]) {
  if (!Array.isArray(changes) || !changes.length) throw Error(ui('没有可保存的设置'))
  const patch: Record<string, any> = {}
  for (const entry of changes) {
    const field = fields.find((f) => f.key === entry.key)
    if (!field || !Object.hasOwn(allowed, entry.key) || field.value !== entry.value)
      throw Error(ui('设置已经变更，请重新加载后再修改'))
    const value = (entry as SettingField & { next: unknown }).next
    if (
      typeof value !== typeof field.value ||
      (typeof value === 'number' &&
        (!Number.isFinite(value) ||
          value < 0 ||
          (['compression.threshold', 'compression.target_ratio'].includes(field.key)
            ? value <= 0 || value > 1
            : !field.key.endsWith('.speed') && !Number.isSafeInteger(value)))) ||
      (typeof value === 'string' && value.length > 40000) ||
      (field.options?.length && !field.options.some((o) => o === value))
    )
      throw Error(ui('请检查「') + fieldLabel(field.label) + ui('」的值'))
    const path = field.key.split('.')
    const last = path.pop()!
    let o = patch
    for (const p of path) o = o[p] ??= {}
    if (field.type === 'models') {
      const models = JSON.parse(String(value))
      if (
        !Array.isArray(models) ||
        !models.every(
          (m) =>
            m &&
            typeof m.provider === 'string' &&
            m.provider.trim() &&
            typeof m.model === 'string' &&
            m.model.trim() &&
            Object.keys(m).every((k) => k === 'provider' || k === 'model'),
        )
      )
        throw Error(ui('请补全备用模型和供应商'))
      o[last] = models
    } else if (field.type === 'lines')
      o[last] = String(value)
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean)
    else if (field.type === 'policy') o[last] = value === 'auto' ? 'auto' : value === 'true'
    else o[last] = value
  }
  return patch
}
