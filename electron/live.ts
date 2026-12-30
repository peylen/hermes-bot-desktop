import { ui } from '../src/i18n/index.ts'
import type { LoginSession } from './session'
import type { Dict } from '../src/types'
const endpoints: Record<string, string> = {
  'grok-live': 'wss://api.x.ai/v1/realtime',
  'elevenlabs-live': 'wss://api.elevenlabs.io/v1/convai/realtime',
  'gemini-live':
    'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContentConstrained',
}
type Lease = {
  id: string
  profile: string
  engine: string
  login: LoginSession
  release?: string
  endpoint?: string
}
const path = (profile: string, route: string) =>
  '/api/audio/voice-live/' + route + '?' + new URLSearchParams({ profile })
const post = (body: Dict, timeout: number) => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(timeout),
})
// A grant belongs to the issuing login and window, including when a late answer arrives after hangup.
export class LiveHost {
  private calls = new Map<number, Lease>()
  socket(sender: number | undefined, url: string) {
    const target = sender && this.calls.get(sender)?.endpoint
    return !!target && url.split('?')[0] === target
  }
  private async release(lease: Lease) {
    const release_id = lease.release
    if (!release_id) return
    lease.release = undefined
    try {
      await lease.login.request(
        path(lease.profile, 'release'),
        post({ engine: lease.engine, release_id }, 25000),
      )
    } catch {}
  }
  close(sender: number) {
    const lease = this.calls.get(sender)
    this.calls.delete(sender)
    if (lease) return this.release(lease)
  }
  reset() {
    for (const sender of this.calls.keys()) void this.close(sender)
  }
  async handle(
    login: LoginSession | undefined,
    sender: number,
    route: string,
    profile: string,
    id: string,
    body: Dict,
  ) {
    const prev = this.calls.get(sender)
    if (route === 'close' || route === 'release') {
      if (
        prev &&
        prev.id === id &&
        prev.profile === profile &&
        (route === 'close' || prev.release === body.release_id)
      )
        await this.close(sender)
      return { ok: true }
    }
    if (!login || typeof profile !== 'string' || !profile || profile.length > 256)
      throw Error(ui('请重新连接网关'))
    if (route === 'status') {
      const res = await login.request(path(profile, 'status'), { signal: AbortSignal.timeout(7000) })
      if (res.status === 404 || res.status === 405) return { ok: false, legacy: true }
      if (!res.ok) throw Error(ui('无法读取语音服务状态'))
      return (await res.json()) as Dict
    }
    const engine = body?.engine
    if (
      route !== 'session' ||
      !id ||
      typeof id !== 'string' ||
      id.length > 100 ||
      !(engine === 'gpt-live' || Object.hasOwn(endpoints, engine)) ||
      JSON.stringify(body).length > 500000
    )
      throw Error(ui('无效的通话请求'))
    if (prev && (prev.id !== id || prev.profile !== profile || prev.engine !== engine))
      throw Error(ui('已有通话正在进行'))
    const lease: Lease = prev ?? { id, profile, engine, login }
    this.calls.set(sender, lease)
    const res = await login.request(path(profile, 'session'), post(body, 45000))
    if (!res.ok)
      throw Error(
        res.status === 503
          ? ui('当前语音引擎未授权')
          : res.status === 502
            ? ui('语音服务拒绝连接，请核对权限及额度')
            : ui('无法建立实时语音会话'),
      )
    const result = (await res.json()) as Dict
    if (typeof result.release_id === 'string') lease.release = result.release_id
    if (this.calls.get(sender) !== lease) {
      await this.release(lease)
      throw Error(ui('通话已结束'))
    }
    if (engine !== 'gpt-live') {
      const dest = engine === 'gemini-live' ? result.ws_url : result.url
      if (typeof dest !== 'string' || dest.split('?')[0] !== endpoints[engine] || dest.includes('#'))
        throw Error(ui('不支持的实时语音服务地址'))
      lease.endpoint = endpoints[engine]
    }
    return result
  }
}
