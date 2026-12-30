import { ui } from '../src/i18n/index.ts'
import type { Dict } from '../src/types'

// Keep the renderer on a closed set of scoped operations. It never supplies a URL or a profile in a payload.
const routes = {
  analytics: ['GET', 'analytics/usage'],
  systemStats: ['GET', 'system/stats'],
  statusInfo: ['GET', 'status'],
  configIssues: ['GET', 'config/issues'],
  sessions: ['GET', 'sessions'],
  archiveSession: ['PATCH', 'sessions/:id'],
  env: ['GET', 'env'],
  keySet: ['PUT', 'env'],
  keyDelete: ['DELETE', 'env'],
  endpoints: ['GET', 'providers/custom-endpoints'],
  endpointSave: ['POST', 'providers/custom-endpoints'],
  endpointTest: ['POST', 'providers/custom-endpoints/validate'],
  endpointDelete: ['DELETE', 'providers/custom-endpoints/:id'],
  endpointActivate: ['POST', 'providers/custom-endpoints/:id/activate'],
  accounts: ['GET', 'providers/oauth'],
  signIn: ['POST', 'providers/oauth/:id/start'],
  authStatus: ['GET', 'providers/oauth/:id/poll/:session'],
  authCode: ['POST', 'providers/oauth/:id/submit'],
  authCancel: ['DELETE', 'providers/oauth/sessions/:id'],
  signOut: ['DELETE', 'providers/oauth/:id'],
  relay: ['GET', 'messaging/relay'],
  relayLink: ['POST', 'messaging/relay/:id/link'],
  relayState: ['GET', 'messaging/relay/link/:id'],
  relayRemove: ['DELETE', 'messaging/relay/:id/accounts/:session'],
  telegramStart: ['POST', 'messaging/telegram/onboarding/start'],
  telegramStatus: ['GET', 'messaging/telegram/onboarding/:id'],
  telegramApply: ['POST', 'messaging/telegram/onboarding/:id/apply'],
  telegramCancel: ['DELETE', 'messaging/telegram/onboarding/:id'],
  channels: ['GET', 'messaging/platforms'],
  channelSave: ['PUT', 'messaging/platforms/:id'],
  channelTest: ['POST', 'messaging/platforms/:id/test'],
  channelInstall: ['POST', 'messaging/catalog/:id/install'],
  pairing: ['GET', 'pairing'],
  approve: ['POST', 'pairing/approve'],
  revoke: ['POST', 'pairing/revoke'],
  moa: ['GET', 'model/moa'],
  moaSave: ['PUT', 'model/moa'],
  toolConfig: ['GET', 'tools/toolsets/:id/config'],
  toolProvider: ['PUT', 'tools/toolsets/:id/provider'],
  toolModels: ['GET', 'tools/toolsets/:id/models'],
  toolModel: ['PUT', 'tools/toolsets/:id/model'],
  auxiliary: ['GET', 'model/auxiliary'],
  assign: ['POST', 'model/set'],
  skills: ['GET', 'skills/hub/search'],
  skillScan: ['GET', 'skills/hub/scan'],
  skillProgress: ['GET', 'actions/:id/status'],
  skillInstall: ['POST', 'skills/hub/install'],
  skillRemove: ['POST', 'skills/hub/uninstall'],
  skillContent: ['GET', 'skills/content'],
  skillCreate: ['POST', 'skills'],
  skillSave: ['PUT', 'skills/content'],
  skillLock: ['PUT', 'skills/lock'],
  tools: ['GET', 'tools/toolsets'],
  mcpToggle: ['PUT', 'mcp/servers/:id/enabled'],
  installedSkills: ['GET', 'skills'],
  skillToggle: ['PUT', 'skills/toggle'],
  skillSources: ['GET', 'skills/hub/sources'],
  skillUpdates: ['GET', 'skills/hub/updates'],
  skillUpdate: ['POST', 'skills/hub/update'],
  officialSkills: ['GET', 'skills/hub/official'],
  skillReview: ['POST', 'skills/hub/review'],
  skillConfirm: ['POST', 'skills/hub/confirm'],
  skillPreview: ['GET', 'skills/hub/preview'],
  mcpTools: ['PUT', 'mcp/servers/:id/tools'],
} as const
export type AgentOperation = keyof typeof routes
function segment(s: string) {
  if (typeof s !== 'string' || !s || s === '.' || s === '..' || /[\/\\?#%\x00-\x1f]/.test(s))
    throw Error(ui('无效的设置项'))
  return encodeURIComponent(s)
}
export function agentRequest(profile: string, action: AgentOperation, input: Dict = {}) {
  if (
    typeof profile !== 'string' ||
    !/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(profile) ||
    !Object.hasOwn(routes, action)
  )
    throw Error(ui('不支持的智能体设置'))
  const [method, template] = routes[action]
  const path = '/api/' + template.replace(/:(id|session)/g, (_, key) => segment(input[key]))
  const query = new URLSearchParams({ profile })
  if (action === 'analytics') query.set('days', [7, 30, 90].includes(input.days) ? String(input.days) : '30')
  if (action === 'sessions') {
    query.set('archived', input.archived ? 'only' : 'exclude')
    query.set('limit', '40')
    if (Number.isSafeInteger(input.offset) && input.offset > 0) query.set('offset', String(input.offset))
  }
  if (action === 'skills') {
    query.set('q', input.q)
    query.set('source', input.source || 'all')
    if (input.cursor) query.set('cursor', input.cursor)
    query.set('limit', '30')
  }
  if (action === 'skillScan' || action === 'skillPreview') query.set('identifier', input.identifier)
  if (action === 'skillContent') {
    query.set('name', input.name)
    if (input.path) query.set('path', input.path)
  }
  if (action === 'skillProgress') {
    if (!/^skills-(?:update|(?:install|uninstall)-[a-z0-9-]+)$/.test(input.id))
      throw Error(ui('无效的技能任务'))
    query.set('lines', '1')
  }
  const body: Dict = action === 'archiveSession' ? { profile, archived: input.archived } : { ...input.body }
  if (action === 'archiveSession' && typeof input.archived !== 'boolean') throw Error(ui('无效的归档状态'))
  if (action !== 'archiveSession') delete body.profile
  if (action === 'assign') body.scope = 'auxiliary'
  if (
    ['approve', 'revoke', 'keySet', 'keyDelete', 'channelSave', 'channelInstall', 'telegramApply'].includes(
      action,
    )
  )
    body.profile = profile
  const json =
    method !== 'GET' && (Object.keys(body).length || method !== 'DELETE') ? JSON.stringify(body) : undefined
  if (json && Buffer.byteLength(json) > 1024 * 1024) throw Error(ui('设置内容过长'))
  return {
    url: path + '?' + query,
    init: {
      method,
      body: json,
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(action === 'channelInstall' ? 300000 : 60000),
    },
  }
}
export function agentResponse(action: AgentOperation, value: Dict) {
  if (action === 'skillProgress')
    return { running: value.running, pid: value.pid, exit_code: value.exit_code }
  if (['skillInstall', 'skillRemove', 'skillUpdate'].includes(action))
    return { ok: value.ok, pid: value.pid, name: value.name }
  if (action === 'statusInfo' || action === 'systemStats') {
    const fields =
      action === 'statusInfo'
        ? [
            'version',
            'release_date',
            'gateway_running',
            'gateway_state',
            'gateway_busy',
            'active_agents',
            'active_sessions',
            'gateway_shared_with',
            'config_version',
            'latest_config_version',
          ]
        : [
            'hermes_version',
            'system',
            'platform',
            'arch',
            'python_version',
            'cpu_count',
            'cpu_percent',
            'memory',
            'disk',
            'uptime_seconds',
          ]
    return Object.fromEntries(fields.filter((k) => Object.hasOwn(value, k)).map((k) => [k, value[k]]))
  }
  if (action === 'sessions')
    return {
      total: value.total,
      sessions: (value.sessions || []).map((s: Dict) => ({
        id: s.id || s.session_id,
        title: s.title,
        source: s.source,
        started_at: s.started_at,
        message_count: s.message_count,
        archived: s.archived,
      })),
    }
  if (['analytics', 'configIssues'].includes(action)) return value
  if (action === 'env')
    return Object.fromEntries(
      Object.entries(value)
        .filter(
          ([k, x]) =>
            /^[A-Z_][A-Z0-9_]*$/.test(k) &&
            x &&
            !x.channel_managed &&
            (x.provider || x.tools?.length || ['provider', 'tool', 'tools'].includes(x.category)),
        )
        .map(([key, x]) => [
          key,
          {
            provider: x.provider,
            provider_label: x.provider_label,
            category: x.category,
            description: x.description,
            is_set: !!x.is_set,
            is_password: !!x.is_password,
            tools: x.tools,
          },
        ]),
    )
  if (action === 'channels')
    for (const channel of value.platforms || [])
      for (const v of channel.env_vars || []) {
        if (!v.is_list || v.is_password) delete v.value
        delete v.redacted_value
      }
  if (action === 'endpoints')
    for (const x of value.endpoints || []) {
      delete x.api_key
      delete x.api_key_preview
    }
  if (
    [
      'env',
      'channels',
      'channelTest',
      'relay',
      'relayLink',
      'relayState',
      'relayRemove',
      'telegramStart',
      'telegramStatus',
      'telegramApply',
      'endpoints',
      'accounts',
      'pairing',
      'auxiliary',
      'skills',
      'skillScan',
      'skillSources',
      'skillUpdates',
      'officialSkills',
      'skillReview',
      'skillConfirm',
      'skillPreview',
      'installedSkills',
      'skillContent',
      'tools',
      'toolConfig',
      'toolModels',
      'moa',
      'signIn',
      'authStatus',
      'authCode',
      'endpointTest',
    ].includes(action)
  )
    return value
  return {
    ok: value.ok,
    live: value.live,
    hot_served: value.hot_served,
    confirm_required: value.confirm_required,
    confirm_message: value.confirm_message,
    restart_required: value.restart_required,
    needs_nous_auth: value.needs_nous_auth,
  }
}
