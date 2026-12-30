import { ui } from '../src/i18n/index.ts'
import type { Dict } from '../src/types'

type Owner = {
  profile: string
  epoch?: string
  aliases: Set<string>
  sequence?: number
  pending: number
  attached: boolean
}

// One WebSocket can carry several profiles, including identical session IDs.
// Bind using the attachment that produced the snapshot, never the focused tab.
export class SessionRoutes {
  private sessions = new Map<string, Map<string, Owner>>()
  private owner(sid: string, profile: string) {
    let owners = this.sessions.get(sid)
    if (!owners) this.sessions.set(sid, (owners = new Map()))
    let entry = owners.get(profile)
    if (!entry)
      owners.set(profile, (entry = { profile, aliases: new Set([profile]), pending: 0, attached: false }))
    return entry
  }
  begin(sid: string, profile: string) {
    const entry = this.owner(sid, profile)
    entry.pending++
    return () => {
      entry.pending--
      if (!entry.attached && !entry.pending) this.sessions.get(sid)?.delete(profile)
    }
  }
  attach(data: Dict, profile: string) {
    if (!data.session_id) throw Error(ui('网关没有返回会话标识'))
    const entry = this.owner(data.session_id, profile)
    entry.attached = true
    for (const alias of [data.info?.profile_name, data.info?.profile_id]) {
      if (typeof alias === 'string' && alias) entry.aliases.add(alias)
    }
    if (entry.epoch !== data.replay_epoch) entry.sequence = undefined
    entry.epoch = data.replay_epoch
    if (typeof data.last_sequence === 'number')
      entry.sequence = Math.max(entry.sequence ?? -1, data.last_sequence)
    if (Array.isArray(data.prompts)) {
      data.prompts = data.prompts
        .filter(
          (p: Dict) =>
            p?.prompt_id &&
            (p.execution_generation == null ||
              data.execution_generation == null ||
              p.execution_generation === data.execution_generation),
        )
        .map((p: Dict) => ({
          ...p,
          execution_generation: p.execution_generation ?? data.execution_generation,
        }))
    }
  }
  resolve(event: Dict): Dict | undefined {
    const sid = event.session_id
    if (!sid) return event
    const entries = [...(this.sessions.get(sid)?.values() ?? [])]
    if (!entries.length) return event.profile ? event : undefined
    const epoch = event.replay_epoch ?? event.payload?.replay_epoch
    let candidates = entries
    if (event.profile) candidates = candidates.filter((e) => e.aliases.has(event.profile))
    if (epoch) {
      const matched = candidates.filter((e) => e.epoch === epoch)
      candidates = matched.length ? matched : candidates.filter((e) => !e.epoch)
    }
    if (candidates.length !== 1) return
    const owner = candidates[0]
    const generation = event.execution_generation ?? event.payload?.execution_generation
    if (
      generation != null &&
      (!Number.isSafeInteger(generation) ||
        generation < 0 ||
        (event.payload?.execution_generation != null && generation !== event.payload.execution_generation))
    )
      return
    if (epoch && typeof event.seq === 'number') {
      if (owner.epoch === epoch && event.seq <= (owner.sequence ?? -1)) return
      owner.epoch = epoch
      owner.sequence = event.seq
    }
    const payload = { ...event.payload }
    if (generation != null && ['approval.request', 'clarify.request'].includes(event.type))
      payload.execution_generation = generation
    return { ...event, profile: owner.profile, execution_generation: generation, payload }
  }
}
