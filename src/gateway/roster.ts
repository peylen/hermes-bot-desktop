import { ui } from '../i18n/index.ts'
import type { Bot, Dict, Line } from '../types'
import type { Workspace } from './model'
import { clean } from './protocol'
import { readFolders } from './localState'
export class Roster {
  private key = ''
  state = readFolders()
  constructor(private w: Workspace) {}
  bind(installation: string) {
    const key = 'hermesbot.roster.v2.' + JSON.stringify([this.w.url, this.w.username, installation])
    if (this.key !== key) {
      this.key = key
      this.restore()
    }
  }
  restore = () => {
    if (!this.key || this.w.demo) return
    this.state = readFolders(this.key)
  }
  changed = (e: StorageEvent) => {
    if (e.key === this.key || e.key === null) {
      this.restore()
      this.apply()
      for (const [id, c] of Object.entries(this.w.chats)) c.unread = this.state.unread.includes(id)
      if (this.state.hidden.includes(this.w.selected)) this.next()
      this.w.emit()
    }
  }
  save() {
    if (!this.w.demo && this.key) {
      try {
        localStorage.setItem(this.key, JSON.stringify(this.state))
      } catch {
        this.w.notify(ui('侧栏更改只在当前窗口生效，本机存储不可用'))
      }
    }
    this.w.emit()
  }
  apply() {
    for (const b of this.w.bots)
      if (b.members && !this.w.demo) {
        const saved = this.state.rooms[b.id]
        b.section = saved?.section ?? ''
        b.pinned = saved?.pinned ?? false
      }
    const names = this.w.bots.map((b) => b.section).filter(Boolean)
    this.state.names = Array.from(new Set([...this.state.names, ...names]))
  }
  get visible() {
    return this.w.bots.filter((b) => !this.state.hidden.includes(b.id))
  }
  flag(kind: 'unread' | 'hidden' | 'folded', id: string, on: boolean) {
    const set = new Set(this.state[kind])
    if (on) set.add(id)
    else set.delete(id)
    this.state[kind] = [...set]
    if (kind === 'unread' && this.w.chats[id]) this.w.chats[id].unread = on
    if (kind === 'hidden' && on && this.w.selected === id) this.next()
    this.save()
  }
  next() {
    const first = this.visible.find((b) => b.pinned) ?? this.visible[0]
    if (first) this.w.select(first)
    else this.w.selected = ''
  }
  isUnread(b: Bot) {
    return this.state.unread.includes(b.id) || !!this.w.chats[b.id]?.unread
  }
  createName() {
    let name = ui('新建分组'),
      i = 2
    while (this.state.names.includes(name)) name = ui('新建分组 ') + i++
    this.state.names.unshift(name)
    this.save()
    return name
  }
  shift(name: string, by: number) {
    const names = this.state.names,
      i = names.indexOf(name)
    if (i < 0 || i + by < 0 || i + by >= names.length) return
    names.splice(i, 1)
    names.splice(i + by, 0, name)
    this.save()
  }
  async place(b: Bot, section: string, pinned = false, batch = false) {
    if (b.members) {
      this.state.rooms[b.id] = { section, pinned }
      this.w.bots = this.w.bots.map((bot) => (bot.id === b.id ? { ...bot, section, pinned } : bot))
    } else await this.w.edit({ ...b, section, pinned }, batch)
    if (!batch) {
      this.state.folded = this.state.folded.filter((n) => n !== section)
      this.apply()
      this.save()
    }
  }
  async changeGroup(name: string, dest: string) {
    const names = this.state.names
    if (name === dest) return
    if (!name || dest === '未分组' || names.includes(dest)) throw Error(ui('分组名称已被使用'))
    const affected = this.w.bots.filter((b) => b.section === name)
    const failed: string[] = []
    for (const bot of affected) {
      try {
        await this.place(bot, dest, bot.pinned, true)
      } catch (e) {
        failed.push(bot.name + ' · ' + clean(e))
      }
    }
    this.state.names = names.flatMap((n) =>
      n === name ? (failed.length ? [name] : dest ? [dest] : []) : [n],
    )
    this.state.folded = this.state.folded.filter((n) => n !== name)
    this.apply()
    this.save()
    if (!this.w.demo) await this.w.refresh()
    if (failed.length) throw Error(ui('部分成员未移动，请重试。') + failed.join('、'))
  }
  async copyId(b: Bot) {
    let id = b.members ? b.id.replace(/^room:/, '') : b.conversationId
    if (!id && !this.w.demo) {
      const r = await this.w.rpc('session.list', {
        profile: b.id,
        title: 'Bot Chat',
        include_hidden: true,
        limit: 100,
      })
      const match = r.sessions?.find((s: Dict) => s.title === 'Bot Chat' || s.root_title === 'Bot Chat')
      id = match?.id || match?.session_id
    }
    if (this.w.demo) id = 'preview-' + b.id
    if (!id) throw Error(ui('此 Bot 还没有持久会话，请先发送一条消息。'))
    await window.hermes.copyText(id)
    this.w.notify(ui('已复制对话 ID'))
  }
  async remove(b: Bot) {
    if (
      b.id === 'default' ||
      b.defaultProfile ||
      b.members ||
      this.w.chats[b.id]?.busy ||
      this.w.isSending(b.id)
    )
      throw Error(ui('当前 Bot 不能删除'))
    if (!this.w.demo) await window.hermes.deleteBot(b.id)
    this.w.bots = this.w.bots.filter((x) => x.id !== b.id)
    this.w.forgetBot(b.id)
    if (this.w.selected === b.id) this.next()
    this.save()
  }
  open(b: Bot) {
    const w = this.w
    return window.hermes.openWindow(
      b.id,
      w.demo
        ? {
            bots: w.bots,
            chats: JSON.parse(JSON.stringify(w.chats, (key, value) => (key === 'local' ? undefined : value))),
            state: this.state,
          }
        : undefined,
    )
  }
  async react(b: Bot, line: Line, emoji: string) {
    if (b.members) return
    const c = this.w.chats[b.id]
    if (!c) return
    const value = line.reactions?.some((r) => r.author === 'user' && r.emoji === emoji) ? '' : emoji
    let reactions: Dict[],
      row = line.row
    if (this.w.demo) reactions = value ? [{ author: 'user', emoji: value }] : []
    else {
      const last = c.lines.findLast((l) => l.side === line.side)
      if (line.row == null && last?.id !== line.id) throw Error(ui('该条消息还没有可用的远程标识'))
      const result = await this.w.rpc('message.react', {
        profile: b.id,
        session_id: c.sid,
        emoji: value || null,
        author: 'user',
        ...(line.row != null
          ? { row_id: line.row }
          : { newest_role: line.side === 'user' ? 'user' : 'assistant' }),
      })
      reactions = result.reactions
      row = result.row_id ?? row
    }
    const chat = this.w.chats[b.id]
    if (chat && chat.sid === c.sid) {
      chat.lines = chat.lines.map((x) => (x.id === line.id ? { ...x, row, reactions } : x))
      this.w.emit()
    }
  }
}
