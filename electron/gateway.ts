import { ui } from '../src/i18n/index.ts'
import { clientGuidance, guide, type RuntimeInfo } from '../src/gateway/capabilities'
import { parseSetting } from '../src/gateway/settingActions'
import { VaultRequests } from './vaultRequests'
import type { VaultAnswer } from '../src/types'
import { createSessionMutationClient } from '../../hermes-agent-main/apps/shared/src/session-http-mutations'
import { switchParams } from '../src/gateway/picker'
import { agentRequest, agentResponse, type AgentOperation } from './agentApi'
import { desktopFields, settingsPatch, type SettingField } from '../src/gateway/settings'
import { LiveHost } from './live'
import { LoginError, LoginSession, expired, type SavedLogin } from './session'
import { SessionRoutes } from './routes'
import WebSocket from 'ws'
import { JsonRpcRequestChannel, type ServerRequest } from '@hermes/shared/json-rpc-channel'
import { CanonicalDesktopProtocol } from '../../hermes-agent-main/apps/desktop/src/api/canonical-protocol'
import { methods, type Connection, type Dict, type Method, type Push } from '../src/types'

export function endpoint(input: string) {
  let u: URL
  try {
    u = new URL(input.trim())
  } catch {
    throw Error(ui('请填写完整的网关地址'))
  }
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    !['https:', 'http:', 'wss:', 'ws:'].includes(u.protocol)
  )
    throw Error(ui('请填写不含账号、密码和查询参数的网关地址'))
  const secure = ['https:', 'wss:'].includes(u.protocol)
  if (!secure && !['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname))
    throw Error(ui('远程连接请使用 HTTPS 或 WSS'))
  return (secure ? 'https://' : 'http://') + u.host + u.pathname.replace(/\/+$/, '').replace(/\/api\/ws$/, '')
}

export class Gateway {
  state: Connection = { status: 'offline', url: '' }
  private ws?: WebSocket
  private channel?: JsonRpcRequestChannel
  private protocol?: CanonicalDesktopProtocol
  private groups?: string[]
  private groupDriver?: boolean
  private availableFields = new Map<string, Set<string>>()
  private info(profile: string) {
    return {
      ...this.runtime(),
      fields: this.availableFields.get(profile),
      groups: this.groups,
      groupDriver: this.groupDriver,
    }
  }
  private routes = new SessionRoutes()
  private prompts = new Map<string, { request: ServerRequest; profile: string }>()
  private timer?: ReturnType<typeof setTimeout>
  private attempts = 0
  private login?: LoginSession
  private mutateSession = createSessionMutationClient()
  constructor(
    private push: (msg: Push) => void,
    private persist: (saved?: SavedLogin) => void,
    private runtime: () => RuntimeInfo,
      private checkUpdates?: () => Promise<Dict>,
  ) {}
  private update(status: Connection['status'], error?: string) {
    this.state = { ...this.state, status, error }
    this.push({ kind: 'connection', data: this.state })
  }
  live = new LiveHost()
  voiceRequest(sender: number, route: string, profile: string, id: string, body: Dict) {
    return this.live.handle(
      this.state.status === 'online' ? this.login : undefined,
      sender,
      route,
      profile,
      id,
      body,
    )
  }
  private vault = new VaultRequests((data) => this.push({ kind: 'vault', data }))
  answerVault(token: string, profile: string, sid: string, answer: VaultAnswer) {
    if (this.state.status !== 'online' || this.ws?.readyState !== WebSocket.OPEN) return false
    const route = this.routes.resolve({ session_id: sid, profile })
    return !!route && route.profile === profile && this.vault.answer(token, profile, sid, answer)
  }
  private pendingSettings = new Map<
    string,
    { request: ServerRequest; review: boolean; timer: ReturnType<typeof setTimeout> }
  >()
  settingsShown(token: string) {
    const item = this.pendingSettings.get(token)
    if (!item) return
    clearTimeout(item.timer)
    this.pendingSettings.delete(token)
    item.request.respond({ ok: true, value: { status: item.review ? 'review_required' : 'opened' } })
  }
  private clear() {
    for (const item of this.pendingSettings.values()) clearTimeout(item.timer)
    this.pendingSettings.clear()
    this.vault.clear()
    this.live.reset()
    clearTimeout(this.timer)
    const socket = this.ws
    this.ws = undefined
    this.channel?.detach(Error(ui('网关连接已中断')))
    this.channel = undefined
    this.protocol = undefined
    this.groups = undefined
    this.groupDriver = undefined
    this.availableFields.clear()
    this.prompts.clear()
    this.routes = new SessionRoutes()
    socket?.terminate()
  }
  private forget() {
    this.persist()
    this.state.saved = false
  }
  disconnect() {
    const current = this.login
    this.login = undefined
    this.clear()
    this.attempts = 0
    this.state = { url: '', status: 'offline' }
    this.update('offline')
    if (current) void current.logout()
    this.forget()
  }
  private expire() {
    this.login?.cancel()
    this.login = undefined
    this.clear()
    this.update('failed', expired)
    this.forget()
  }
  connect(input: string, account: string, password: string, remember: boolean) {
    const username = account.trim(),
      url = endpoint(input)
    if (!username || !password) throw Error(ui('请输入账号和密码'))
    if (this.state.status === 'online') throw Error(ui('请先退出当前账号'))
    this.forget()
    const login = this.begin(new LoginSession(url, username), remember)
    void login
      .login(password)
      .then(() => this.dial(login))
      .catch((e) => {
        if (this.login !== login) return
        login.cancel()
        this.login = undefined
        this.update(
          'failed',
          e instanceof LoginError ? e.message : ui('无法连接登录服务，请检查网关地址、网络和证书'),
        )
      })
  }
  restore(saved: SavedLogin) {
    if (!saved?.username || !saved.cookies || !saved.url) {
      this.forget()
      return
    }
    const login = this.begin(new LoginSession(endpoint(saved.url), saved.username, saved.cookies), true)
    void this.dial(login)
  }
  private begin(login: LoginSession, remember: boolean) {
    this.login?.cancel()
    this.clear()
    this.login = login
    this.mutateSession = createSessionMutationClient()
    this.attempts = 0
    this.state = { url: login.url, username: login.username, status: 'connecting', saved: remember }
    this.update('connecting')
    return login
  }
  private save(login: LoginSession) {
    if (this.login !== login || !this.state.saved) return
    try {
      this.persist(login.snapshot())
    } catch {
      this.state.saved = false
      this.update('online', ui('未能加密保存登录状态，下次请重新登录'))
    }
  }
  private retry(login: LoginSession, message: string, stop = false) {
    if (this.login !== login) return
    const retry = this.state.status === 'online' || this.attempts > 0
    this.clear()
    if (!retry || stop || this.attempts >= 6) {
      this.update('failed', message)
      return
    }
    this.update('reconnecting', message)
    this.timer = setTimeout(() => void this.dial(login), Math.min(30000, 1000 * 2 ** this.attempts++))
  }
  private async dial(login: LoginSession) {
    if (this.login !== login) return
    try {
      const ticket = await login.ticket()
      if (this.login === login) this.openSocket(login, ticket)
    } catch (e) {
      if (this.login !== login) return
      if (e instanceof LoginError && e.message === expired) {
        this.expire()
        return
      }
      this.retry(
        login,
        e instanceof LoginError ? e.message : ui('无法连接到网关，请检查网络后重试'),
        e instanceof LoginError,
      )
    }
  }
  private openSocket(login: LoginSession, ticket: string) {
    const target = new URL(login.url.replace(/^http/, 'ws') + '/api/ws')
    const ws = (this.ws = new WebSocket(target, ['hermes-gateway-v1', 'hermes-gateway-ticket.' + ticket], {
      handshakeTimeout: 12000,
      maxPayload: 64 * 1024 * 1024,
      perMessageDeflate: false,
    }))
    let reason = ui('网关没有响应，请检查地址和网络')
    const fail = (message: string, stop = false) => {
      if (this.ws !== ws) return
      this.retry(login, message, stop)
    }
    const rpc = (this.channel = new JsonRpcRequestChannel({
      replySurface: 'desktop',
      clientIdentity: () => ({ name: 'Hermes Bot', kind: 'desktop', version: this.runtime().version }),
      requestTimeoutMs: 45000,
      heartbeatLiveness: 'any-inbound',
      onHeartbeatFailure: () => fail(ui('网关心跳超时')),
      onEvent: (event) => {
        if (this.ws !== ws) return
        if (event.type === 'request.cancel') {
          const p = event.payload as Dict
          this.vault.cancel(p?.id, p?.method, event.session_id)
        }
        if (event.type === 'gateway.ready') {
          clearTimeout(this.timer)
          this.protocol =
            (event.payload as Dict)?.session_authority === true ? new CanonicalDesktopProtocol() : undefined
          this.attempts = 0
          this.update('online')
          login.changed = () => this.save(login)
          this.save(login)
        } else if (event.type === 'cron.changed') {
          this.push({ kind: 'event', data: event })
        } else {
          const frame = this.protocol ? this.routes.resolve(event) : event
          if (!frame) {
            if (
              event.session_id &&
              [
                'session.replay_gap',
                'approval.request',
                'clarify.request',
                'message.complete',
                'message.start',
              ].includes(event.type)
            )
              this.push({ kind: 'event', data: { type: 'session.replay_gap', session_id: event.session_id } })
            return
          }
          if (
            this.protocol &&
            frame.session_id &&
            frame.execution_generation != null &&
            frame.execution_generation <
              (this.protocol.executionGeneration(frame.session_id, frame.profile) ?? -1)
          )
            return
          this.vault.event(this.protocol ? frame : (this.routes.resolve(frame) ?? frame))
          this.protocol?.event(frame as any)
          this.push({ kind: 'event', data: frame })
        }
      },
    }))
    rpc.onRequest((r) => {
      if (this.ws !== ws) return false
      if (r.method==='plugin.request'&&r.params.plugin==='hermes-bot-settings'&&r.params.name==='updates.check') {
        const {session_id:sid,payload}=r.params
        if (!this.checkUpdates||r.replayed||!sid||!this.routes.resolve(r.params)?.profile||
          !payload||typeof payload!=='object'||Array.isArray(payload)||Object.keys(payload).length) {
          r.respond({ok:false,error:'Unavailable update request'})
        } else {
          void this.checkUpdates().then(value=>{if(this.ws===ws)r.respond({ok:true,value})})
            .catch(()=>{if(this.ws===ws)r.respond({ok:false,error:'Check unavailable'})})
        }
        return true
      }
      if (
        r.method === 'plugin.request' &&
        r.params.plugin === 'hermes-bot-settings' &&
        r.params.name === 'help.lookup'
      ) {
        const payload = r.params.payload as Dict | undefined
        const profile = this.routes.resolve(r.params)?.profile
        const query = payload?.query
        const page = payload?.page ?? 0
        if (
          r.replayed ||
          !r.params.session_id ||
          !profile ||
          typeof query !== 'string' ||
          query.length > 240 ||
          !Number.isInteger(page) ||
          page < 0 ||
          page > 100 ||
          !payload ||
          Array.isArray(payload) ||
          Object.keys(payload).some((k) => k !== 'query' && k !== 'page')
        ) {
          r.respond({ ok: false, error: 'Unavailable desktop help request' })
        } else {
          r.respond({ ok: true, value: guide(query, this.info(profile), page) })
        }
        return true
      }
      if (
        r.method === 'plugin.request' &&
        r.params.plugin === 'hermes-bot-settings' &&
        r.params.name === 'settings.open'
      ) {
        const profile = this.routes.resolve(r.params)?.profile
        const sid = r.params.session_id
        const payload = r.params.payload
        const intent = parseSetting(payload)
        if (!profile || !sid || !intent || r.replayed) {
          r.respond({ ok: false, error: 'Unavailable settings request' })
          return true
        }
        const token = crypto.randomUUID()
        const timer = setTimeout(() => {
          this.pendingSettings.delete(token)
          r.respond({ ok: false, error: 'Open this conversation in Hermes Bot and try again.' })
        }, 4000)
        this.pendingSettings.set(token, { request: r, review: !!intent.change, timer })
        this.push({ kind: 'settings', data: { profile, sid, token, intent } })
        return true
      }
      if (['vault.save_login', 'vault.code', 'vault.unlock_prompt'].includes(r.method)) {
        const profile = this.routes.resolve(r.params)?.profile
        this.vault.offer(
          r,
          profile,
          r.replayed ? undefined : this.protocol?.executionGeneration(r.params.session_id, profile),
        )
        return true
      }
      if (!['approval', 'clarify', 'approval.request', 'clarify.request'].includes(r.method)) return false
      const id = String(r.params.request_id || r.id)
      const route = this.routes.resolve(r.params)
      if (!route?.profile) return false
      for (const [key, old] of this.prompts) {
        if (
          old.profile === route.profile &&
          old.request.id === r.id &&
          old.request.params.session_id === r.params.session_id
        )
          this.prompts.delete(key)
      }
      const token = crypto.randomUUID()
      this.prompts.set(token, { request: r, profile: route.profile })
      this.push({
        kind: 'event',
        data: {
          type: r.method.split('.')[0] + '.request',
          session_id: r.params.session_id,
          profile: route.profile,
          payload: { ...r.params, request_id: id, serverRequest: token },
        },
      })
      return true
    })
    this.timer = setTimeout(() => fail(ui('未收到 Hermes 握手，请确认网关地址')), 16000)
    ws.on('open', () => {
      if (this.ws === ws) {
        rpc.attach({ send: (text) => ws.send(text) })
        rpc.startHeartbeat()
      }
    })
    ws.on('message', (raw) => {
      if (this.ws === ws) rpc.handleFrame(raw.toString())
    })
    ws.on('error', (e) => {
      reason = /401|403/.test(e.message)
        ? ui('网关拒绝连接，请重新登录')
        : /certificate/i.test(e.message)
          ? ui('证书验证失败')
          : ui('无法连接网关，请检查地址和网络')
    })
    ws.on('close', (code) => {
      if (this.ws !== ws) return
      if (code === 4401) {
        this.expire()
        return
      }
      const denied = [1008, 4001, 4403].includes(code) || reason.includes('拒绝')
      fail(denied ? ui('网关拒绝连接，请重新登录') : reason, denied)
    })
  }
  private async authorized(path: string, init: RequestInit) {
    const login = this.login
    if (!login || this.state.status !== 'online') throw Error(ui('请重新登录'))
    const response = await login.request(path, init)
    if (login !== this.login) throw Error(ui('登录会话已更换'))
    if (response.status === 401) {
      this.expire()
      throw Error(expired)
    }
    return response
  }
  async agentAction(profile: string, action: AgentOperation, input: Dict) {
    const socket = this.ws
    const { url, init } = agentRequest(profile, action, input)
    if (action === 'archiveSession') {
      // A historical session may never have been attached to this socket.
      // Use the same snapshot and retained request identity as Hermes Desktop.
      const key = JSON.stringify([profile, input.id, input.archived])
      try {
        return await this.mutateSession(
          key,
          async () => {
            const response = await this.authorized(url.replace('?', '/mutation-snapshot?'), {
              method: 'GET',
              signal: AbortSignal.timeout(15000),
            })
            if (!response.ok) throw Error('snapshot_unavailable')
            const snapshot = await response.json()
            if (snapshot?.session_id !== input.id) throw Error('snapshot_unavailable')
            return snapshot
          },
          async (identity) => {
            if (this.ws !== socket) throw Error('profile_mismatch')
            const response = await this.authorized(url, {
              ...init,
              body: JSON.stringify({ ...JSON.parse(init.body!), ...identity }),
            })
            const result = await response.json().catch(() => null)
            if (this.ws !== socket) throw Error('profile_mismatch')
            if (!response.ok || result?.ok !== true)
              throw Error(typeof result?.detail === 'string' ? result.detail : 'unconfirmed')
            return { ok: true }
          },
        )
      } catch (e) {
        if (/revision_conflict|stale_generation/.test(String(e))) throw Error(ui('会话已变化，请刷新后重试'))
        if (/snapshot|not_found/.test(String(e)))
          throw Error(ui('无法读取会话版本，请刷新列表或检查网关支持'))
        if (/session_busy/.test(String(e))) throw Error(ui('会话正在运行，请稍后重试'))
        throw Error(ui('未能确认归档状态，请检查权限并刷新列表'))
      }
    }
    const response = await this.authorized(url, init)
    const data = (await response.json().catch(() => null)) as Dict | null
    if (this.ws !== socket) throw Error(ui('会话已切换'))
    if (!response.ok || !data || typeof data !== 'object')
      throw Error(
        response.status === 404
          ? ui('此网关未提供该功能')
          : response.status === 403
            ? ui('当前账号没有操作权限')
            : ui('网关未完成操作，请核对配置（') + response.status + '）',
      )
    if (!data.confirm_required && (data.ok === false || data.success === false))
      throw Error(ui('Hermes 未确认操作，请检查输入、权限或网关状态'))
    return agentResponse(action, data)
  }
  async agentFields(profile: string, changes?: SettingField[]) {
    if (!/^[a-z0-9][a-z0-9_-]{0,63}$/i.test(profile)) throw Error(ui('无效的智能体'))
    const socket = this.ws,
      query = '?' + new URLSearchParams({ profile })
    const [config, schema] = await Promise.all([
      this.profileRequest('/api/config' + query, 'GET'),
      this.profileRequest('/api/config/schema' + query, 'GET'),
    ])
    const describe = (data: Dict) => {
      const rows = desktopFields(data, schema)
      if (this.ws === socket) this.availableFields.set(profile, new Set(rows.map((f) => f.key)))
      return rows
    }
    const rows = describe(config)
    if (!changes) return rows
    const patch = settingsPatch(rows, changes)
    if (this.ws !== socket) throw Error(ui('会话已切换'))
    const res = await this.authorized('/api/config' + query, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ profile, config: patch }),
      signal: AbortSignal.timeout(30000),
    })
    if (!res.ok || !((await res.json()) as Dict)?.ok || socket !== this.ws)
      throw Error(ui('网关未确认保存，请核对设置和权限'))
    return describe(await this.profileRequest('/api/config' + query, 'GET'))
  }
  private async profileRequest(path: string, method: 'GET' | 'DELETE') {
    const socket = this.ws
    if (!socket || this.state.status !== 'online') throw Error(ui('请重新连接网关'))
    const response = await this.authorized(path, {
      method,
      signal: AbortSignal.timeout(method === 'GET' ? 9000 : 45000),
    })
    if (!response.ok || this.ws !== socket) throw Error(ui('网关未完成请求（') + response.status + '）')
    return (await response.json()) as Dict
  }
  async attachment(profile: string, session_id: string, path: string) {
    const socket = this.ws
    if (!socket || this.state.status !== 'online') throw Error(ui('请重新连接网关'))
    if (
      !profile ||
      !session_id ||
      typeof path !== 'string' ||
      !path ||
      path.length > 4096 ||
      /[\x00-\x1f]|^[a-z][a-z+.-]+:|^[/\\]{2}/i.test(path)
    )
      throw Error(ui('附件路径无效'))
    const query = new URLSearchParams({ profile, session_id, path })
    const response = await this.authorized('/api/fs/download?' + query, {
      signal: AbortSignal.timeout(60000),
    })
    const max = 64 * 1024 * 1024
    if (!response.ok || !response.body) throw Error(ui('网关无法读取该附件（') + response.status + '）')
    if (Number(response.headers.get('content-length')) > max) {
      await response.body.cancel()
      throw Error(ui('文件超过 64 MiB，请在网关工作区查看'))
    }
    const reader = response.body.getReader()
    const parts: Uint8Array[] = []
    let total = 0
    for (;;) {
      const { value, done } = await reader.read()
      if (socket !== this.ws) {
        await reader.cancel()
        throw Error(ui('连接已更换'))
      }
      if (done) break
      total += value.byteLength
      if (total > max) {
        await reader.cancel()
        throw Error(ui('文件超过 64 MiB，请在网关工作区查看'))
      }
      parts.push(value)
    }
    return new Uint8Array(Buffer.concat(parts, total))
  }
  async search(profile: string, q: string) {
    if (!profile || !q.trim()) return []
    const page = await this.profileRequest(
      '/api/sessions/search?' + new URLSearchParams({ profile, q, limit: '12' }),
      'GET',
    )
    return page.results ?? []
  }
  async routine(profile: string, id: string, updates?: Dict) {
    if (!profile || !/^[a-z0-9_-]{1,160}$/i.test(id)) throw Error(ui('任务标识无效'))
    const path = '/api/cron/jobs/' + encodeURIComponent(id) + '?' + new URLSearchParams({ profile })
    if (
      updates &&
      (!Object.keys(updates).length ||
        Object.keys(updates).some(
          (k) =>
            !['name', 'schedule', 'prompt', 'continuity'].includes(k) ||
            (k === 'continuity' ? typeof updates[k] !== 'boolean' : typeof updates[k] !== 'string'),
        ))
    )
      throw Error(ui('无效的任务变更'))
    const socket = this.ws
    const response = await this.authorized(
      path,
      updates
        ? {
            method: 'PUT',
            body: JSON.stringify({ updates }),
            headers: { 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(30000),
          }
        : { signal: AbortSignal.timeout(8500) },
    )
    if (!response.ok || socket !== this.ws)
      throw Error(
        response.status === 404
          ? ui('网关未提供任务详情或任务已删除')
          : ui('请求失败，请核对任务权限和时间格式'),
      )
    const row = (await response.json()) as Dict
    if ((row.id ?? row.job_id) !== id || (row.profile && row.profile !== profile))
      throw Error(ui('未能确认任务所属的智能体'))
    return row
  }
  async deleteBot(profile: string) {
    if (!/^[a-zA-Z0-9_-][\w-]*$/.test(profile) || profile.toLowerCase() === 'default')
      throw Error(ui('此 Bot 无法删除'))
    const result = await this.profileRequest('/api/profiles/' + encodeURIComponent(profile), 'DELETE')
    if (!result.ok) throw Error(ui('删除未确认，请先刷新列表'))
  }
  async audio(action: string, profile: string, body: Dict) {
    if (!['transcribe', 'speak'].includes(action) || this.state.status !== 'online')
      throw Error(ui('无法连接语音服务'))
    const path = '/api/audio/' + action + '?' + new URLSearchParams({ profile })
    const request = JSON.stringify(body)
    if (Buffer.byteLength(request) > 30 * 1024 * 1024) throw Error(ui('语音请求太大，请缩短录音'))
    const old = this.ws
    const response = await this.authorized(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: request,
      signal: AbortSignal.timeout(120000),
    })
    if (!response.ok || old !== this.ws) throw Error(ui('语音服务暂不可用，请检查远程语音配置'))
    return response.json()
  }
  async call(method: Method, params: Dict): Promise<Dict> {
    const rpc = this.channel,
      protocol = this.protocol
    if (!rpc || this.state.status !== 'online') throw Error(ui('尚未连接到网关'))
    if (!methods.includes(method)) throw Error(ui('不支持的操作'))
    if (method === 'config.set') {
      const parts = String(params.value).split(' ')
      if (
        params.key === 'model' &&
        parts.length === 4 &&
        parts[1] === '--provider' &&
        parts[3] === '--session'
      ) {
        params = switchParams(
          params.profile,
          params.session_id,
          { key: 'model', model: parts[0], provider: parts[2] },
          params.confirm_expensive_model === true,
        )
      } else if (params.key === 'reasoning')
        params = switchParams(params.profile, params.session_id, { key: 'reasoning', value: params.value })
      else throw Error(ui('仅允许修改当前会话的模型和推理强度'))
    }
    if (method.endsWith('.respond') && params.serverRequest) {
      const entry = this.prompts.get(params.serverRequest)
      const r = entry?.request
      if (
        !r ||
        entry?.profile !== params.profile ||
        r.params.session_id !== params.session_id ||
        String(r.params.request_id || r.id) !== params.request_id ||
        r.method.split('.')[0] !== method.split('.')[0]
      )
        throw Error(ui('确认请求已失效'))
      if (
        r.respond(
          method === 'approval.respond'
            ? { choice: params.choice }
            : { answers: params.answers, outcome: 'submitted' },
        ) === false
      )
        throw Error(ui('回复未送达'))
      this.prompts.delete(params.serverRequest)
      this.push({
        kind: 'event',
        data: {
          type: method.split('.')[0] + '.settled',
          session_id: params.session_id,
          profile: params.profile,
          payload: { request_id: params.request_id },
        },
      })
      return { resolved: 1 }
    }
    // Keep the actual question intact. Only supported, ordinary desktop turns
    // receive the relevant client facts, even without a gateway plugin.
    if (protocol && method === 'prompt.submit' && typeof params.text === 'string' && !params.surface) {
      const help = clientGuidance(params.text, this.info(params.profile))
      const source = params.api_text || params.text
      if (help && source.length + help.length <= 1_000_000) params = { ...params, api_text: source + help }
    }
    const local = protocol?.localAnswer(method, params)
    if (local) return local
    const routes = this.routes
    const finish = method === 'session.resume' ? routes.begin(params.session_id, params.profile) : undefined
    let prepared: Dict = params
    try {
      if (
        protocol &&
        (method === 'session.interrupt' || method === 'session.steer' || method.endsWith('.respond')) &&
        params.execution_generation != null &&
        params.execution_generation !== protocol.executionGeneration(params.session_id, params.profile)
      ) {
        if (method === 'session.steer' && !params.voice_aside) return { status: 'rejected', delivered: false }
        throw Error(ui('任务已变更'))
      }
      prepared = protocol?.prepare(method, params) ?? { ...params }
      if (!protocol && method === 'session.resume') delete prepared.omit_messages
      if (!protocol && method === 'session.steer') delete prepared.execution_generation
      if (!protocol && method === 'prompt.submit') {
        delete prepared.submission_id
        delete prepared.api_text
      }
      const wire = protocol?.wire(method, prepared) ?? method
      const longTask =
        method === 'plugins.manage' &&
        ['inspect', 'install', 'update', 'update_all', 'check'].includes(params.action)
      const result = await rpc.request<Dict>(wire, prepared, longTask ? 300000 : undefined).catch((error) => {
        // Older Hermes explicitly rejects the extra field before admission. Never retry a lost receipt.
        if (
          rpc !== this.channel ||
          method !== 'prompt.submit' ||
          !prepared.api_text ||
          error?.code !== 4000 ||
          !String(error.message).startsWith('invalid params for prompt.submit: api_text:')
        )
          throw error
        delete prepared.api_text
        return rpc.request<Dict>(wire, prepared)
      })
      if (rpc !== this.channel) throw Error(ui('连接已更换'))
      if (method === 'session.resume' || method === 'session.create') {
        routes.attach(result, params.profile)
        this.vault.attach(params.profile, result)
        prepared = { ...prepared, profile: params.profile }
      }
      const value = protocol ? protocol.result(method, prepared, result) : result
      if (method === 'groups.capabilities') {
        this.groups = Array.isArray(value?.methods) ? value.methods : []
        this.groupDriver = !!value?.driver
      }
      if (method === 'session.interrupt' && value.interrupted !== false)
        this.vault.finish(params.profile, params.session_id)
      if (!protocol && method === 'session.steer' && !params.voice_aside && value.status === 'rejected')
        return { ...value, delivered: false }
      if (
        protocol &&
        method === 'prompt.submit' &&
        value.status === 'started' &&
        Number.isSafeInteger(value.execution_generation)
      ) {
        protocol.event({
          type: 'session.info',
          profile: params.profile,
          session_id: params.session_id,
          execution_generation: value.execution_generation,
          payload: {},
        })
      }
      // Other open chat windows share this socket. Older gateways may not broadcast changes.
      if (method === 'cron.manage' && params.action !== 'list' && !value.error && value.success !== false)
        this.push({ kind: 'event', data: { type: 'cron.changed', profile: params.profile } })
      return value
    } catch (err) {
      protocol?.failure(prepared, err)
      // Only pre-dispatch failures can safely fall back to the owner's FIFO.
      if (
        method === 'session.steer' &&
        !params.voice_aside &&
        rpc === this.channel &&
        ([-32601, 4010].includes((err as any)?.code) ||
          ['unsupported_control', 'execution_not_ready', 'stale_generation'].includes(
            (err as any)?.data?.reason,
          ))
      )
        return { status: 'rejected', delivered: false }
      if (method === 'groups.send' && (err as any)?.data?.admitted === false)
        throw Error(ui('群聊未接收消息，草稿已保留'))
      const msg = err instanceof Error ? err.message : ui('请求失败')
      if (
        /stale_generation|Prompt is stale|Session execution identity unavailable|already_resolved|no longer pending/i.test(
          String((err as any)?.data?.reason) + ' ' + msg,
        )
      )
        throw Error(ui('任务已变更'))
      throw Error(msg)
    } finally {
      finish?.()
    }
  }
}
