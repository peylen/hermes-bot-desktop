import { ui } from '../src/i18n/index.ts'
import { CookieJar } from 'tough-cookie'

export type SavedLogin = { url: string; username: string; cookies: string }
export class LoginError extends Error {}
export const expired = '登录已过期，请重新输入账号和密码'
const unavailable = '此网关未开放账号密码登录，请在服务端配置 Hermes Webapp 的密码登录'

/** One private, memory-only cookie jar per login. Only the main process touches it. */
export class LoginSession {
  private jar: CookieJar
  private abort = new AbortController()
  constructor(
    readonly url: string,
    readonly username: string,
    cookies?: string,
  ) {
    this.jar = cookies ? CookieJar.deserializeSync(cookies) : new CookieJar()
  }
  snapshot(): SavedLogin {
    return { url: this.url, username: this.username, cookies: JSON.stringify(this.jar.serializeSync()) }
  }
  changed?: () => void
  cancel() {
    this.abort.abort()
  }
  async request(path: string, init: RequestInit = {}) {
    if (!path.startsWith('/')) throw Error(ui('请求路径无效'))
    const target = this.url + path
    const headers = new Headers(init.headers)
    const cookie = this.jar.getCookieStringSync(target)
    if (cookie) headers.set('Cookie', cookie)
    const res = await fetch(target, {
      ...init,
      headers,
      redirect: 'manual',
      signal: AbortSignal.any([this.abort.signal, init.signal || AbortSignal.timeout(15000)]),
    })
    const updates = res.headers.getSetCookie()
    for (const line of updates) this.jar.setCookieSync(line, target, { ignoreError: true })
    if (updates.length) this.changed?.()
    return res
  }
  private async json(path: string, init: RequestInit = {}) {
    const response = await this.request(path, init)
    const status = response.status
    if (status === 401)
      throw new LoginError(path === '/auth/password-login' ? ui('账号或密码不正确') : expired)
    if (status === 429) throw new LoginError(ui('登录尝试过于频繁，请稍后再试'))
    if (status === 403) throw new LoginError(ui('网关拒绝登录，请检查访问权限和网关地址'))
    if (status === 404 || status === 405) throw new LoginError(unavailable)
    if (status === 503) throw new LoginError(ui('登录服务暂不可用，请检查服务端的密码登录配置'))
    if (!response.ok) throw new LoginError(ui('网关登录失败（') + status + ui('），请检查网关地址'))
    return response.json().catch(() => {
      throw new LoginError(ui('网关没有返回登录数据，请检查地址和反向代理路径'))
    })
  }
  async login(password: string) {
    const { providers } = await this.json('/api/auth/providers')
    const options = Array.isArray(providers)
      ? providers.filter((p) => p?.supports_password === true && typeof p.name === 'string')
      : []
    const provider = options.find((p) => p.name === 'basic') ?? options[0]
    if (!provider) throw new LoginError(unavailable)
    const result = await this.json('/auth/password-login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ provider: provider.name, username: this.username, password }),
    })
    if (result.ok !== true || !this.jar.getCookieStringSync(this.url + '/api/auth/ws-ticket'))
      throw new LoginError(ui('未收到登录会话，请检查网关设置'))
  }
  async ticket() {
    const { ticket } = await this.json('/api/auth/ws-ticket', { method: 'POST' })
    if (typeof ticket !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(ticket))
      throw new LoginError(ui('网关没有返回有效的连接许可'))
    return ticket
  }
  async logout() {
    this.changed = undefined
    try {
      await this.request('/auth/logout', { method: 'POST', signal: AbortSignal.timeout(5000) })
    } catch {
    } finally {
      this.cancel()
    }
  }
}
