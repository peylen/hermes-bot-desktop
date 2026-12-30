import type { ServerRequest } from '@hermes/shared/json-rpc-channel'
import type { Dict, VaultAnswer, VaultRequest } from '../src/types'

type Entry = {
  card: VaultRequest
  request: ServerRequest
  generation?: number
  timer: ReturnType<typeof setTimeout>
}

function originOf(value: unknown) {
  if (typeof value !== 'string' || value.length > 512) return
  try {
    const u = new URL(value)
    if (u.username || u.password || u.search || u.hash || u.pathname !== '/') return
    if (
      u.protocol !== 'https:' &&
      !(u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname))
    )
      return
    return u.origin
  } catch {
    return
  }
}

function fields(request: ServerRequest): Pick<VaultRequest, 'method' | 'target' | 'hint'> | undefined {
  const { method, params: p } = request
  if (method === 'vault.save_login') {
    // Only display the origin used for binding, not a site label supplied by a model.
    const target = originOf(p.origin)
    if (target) return { method, target }
  }
  if (method === 'vault.unlock_prompt') {
    const target = p.backend === 'onepassword' ? '1Password' : p.backend === 'bitwarden' ? 'Bitwarden' : ''
    if (target) return { method, target }
  }
  if (method === 'vault.code') {
    const site = typeof p.site === 'string' ? p.site.trim() : ''
    const target = site ? originOf(site.includes('://') ? site : 'https://' + site) : ''
    if (site && !target) return
    const hint =
      typeof p.hint === 'string'
        ? p.hint.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, 100)
        : ''
    return { method, target: target?.replace(/^https:\/\//, '') || '', hint }
  }
}

// Only the main process holds the original response capability. Renderers
// receive display metadata, never another viewer's submitted credentials.
export class VaultRequests {
  private entries = new Map<string, Entry>()
  private publish: (cards: VaultRequest[]) => void
  constructor(publish: (cards: VaultRequest[]) => void) {
    this.publish = publish
  }
  sync() {
    this.publish(Array.from(this.entries.values(), (e) => e.card))
  }
  private remove(where: (e: Entry) => boolean) {
    let changed = false
    for (const [token, e] of this.entries)
      if (where(e)) {
        clearTimeout(e.timer)
        this.entries.delete(token)
        changed = true
      }
    if (changed) this.sync()
  }
  clear() {
    this.remove(() => true)
  }
  cancel(id: unknown, method: unknown, sid: unknown) {
    this.remove(
      (e) => e.request.id === id && (!method || e.request.method === method) && (!sid || e.card.sid === sid),
    )
  }
  attach(profile: string, snapshot: Dict) {
    const sid = snapshot.session_id
    const ids = Array.isArray(snapshot.open_requests)
      ? new Set(snapshot.open_requests.map((r: Dict) => r?.id))
      : undefined
    const gen = snapshot.execution_generation ?? snapshot.info?.execution_generation
    this.remove((e) => {
      if (e.card.profile !== profile || e.card.sid !== sid) return false
      if (ids && !ids.has(e.request.id)) return true
      if (gen != null && e.generation != null && gen > e.generation && !ids) return true
      if (gen != null) e.generation = gen
      return false
    })
    if (this.entries.size) this.sync()
  }
  finish(profile: string, sid: string) {
    this.remove((e) => e.card.sid === sid && e.card.profile === profile)
  }
  event(frame: Dict) {
    const { profile, session_id: sid, type, execution_generation: gen } = frame
    if (!profile || !sid) return
    if (
      ['message.complete', 'session.closed', 'session.error', 'error', 'session.interrupted'].includes(
        type,
      ) ||
      (type === 'session.info' && frame.payload?.running === false)
    )
      this.finish(profile, sid)
    else if (gen != null)
      this.remove(
        (e) => e.card.sid === sid && e.card.profile === profile && e.generation != null && gen > e.generation,
      )
  }
  offer(request: ServerRequest, profile: string | undefined, generation?: number) {
    const sid = request.params.session_id
    const info = fields(request)
    if (!info || !profile || !sid || typeof sid !== 'string') {
      request.fail(-32602, 'Vault request unavailable')
      return
    }
    const old = Array.from(this.entries.values()).find((e) => e.request.id === request.id)
    if (old) {
      if (
        old.card.sid === sid &&
        old.card.profile === profile &&
        old.card.method === info.method &&
        old.card.target === info.target
      ) {
        old.request = request
        this.sync()
      } else {
        this.remove((e) => e === old)
        request.fail(-32602, 'Vault request changed')
      }
      return
    }
    const token = crypto.randomUUID()
    const ttl = info.method === 'vault.unlock_prompt' ? 120000 : 180000
    const card = { ...info, profile, sid, token, deadline: Date.now() + ttl }
    const timer = setTimeout(() => this.remove((e) => e.card.token === token), ttl)
    this.entries.set(token, { card, request, generation, timer })
    this.sync()
  }
  answer(token: string, profile: string, sid: string, answer: VaultAnswer) {
    const entry = this.entries.get(token)
    if (
      !entry ||
      entry.card.profile !== profile ||
      entry.card.sid !== sid ||
      Date.now() >= entry.card.deadline
    )
      return false
    let value = ''
    if (answer !== null) {
      if (!answer || typeof answer.value !== 'string' || !answer.value || answer.value.length > 8192)
        return false
      value = answer.value
      if (entry.card.method === 'vault.save_login') {
        const identifier = typeof answer.identifier === 'string' ? answer.identifier.trim() : ''
        if (!identifier || identifier.length > 512) return false
        value = JSON.stringify({ identifier, password: value })
      } else if (entry.card.method === 'vault.code') {
        value = value.trim()
        if (!value.replace(/[\s-]/g, '') || value.length > 128) return false
      }
    }
    try {
      if (entry.request.respond({ value }) === false) return false
    } catch {
      return false
    }
    this.remove((e) => e === entry)
    return true
  }
}
