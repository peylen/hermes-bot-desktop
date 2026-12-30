import type { ChatRef } from '../src/types'

// No message text or credentials are needed to route a request to its window.
export class WindowChats {
  private active = new Map<number, ChatRef>()
  private seen = new Set<string>()

  select(id: number, chat: ChatRef | null) {
    if (chat && typeof chat.profile === 'string' && chat.profile && typeof chat.sid === 'string' && chat.sid)
      this.active.set(id, { profile: chat.profile, sid: chat.sid })
    else this.active.delete(id)
  }

  find(chat: ChatRef, preferred?: number) {
    const match = (route?: ChatRef) => route?.profile === chat.profile && route?.sid === chat.sid
    if (preferred != null && match(this.active.get(preferred))) return preferred
    for (const [id, route] of this.active) if (match(route)) return id
  }

  first(kind: string, chat: ChatRef, event: string) {
    const key = JSON.stringify([chat.profile, chat.sid, kind, event])
    if (this.seen.has(key)) return false
    this.seen.add(key)
    if (this.seen.size > 512) this.seen.delete(this.seen.values().next().value!)
    return true
  }

  reset() {
    this.active.clear()
    this.seen.clear()
  }
}
