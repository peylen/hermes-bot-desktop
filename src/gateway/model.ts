import { ui } from '../i18n/index.ts'
import { asksAboutClient } from './capabilities'
import { displayHistory } from './visualHistory'
import {isCheckCommand} from '../updates'
import { requestsCard, wantsVisual } from './visual'
import { readOrder } from './localState'
import { Companion } from './companion'
import { SettingsController } from './settingsController'
import type { VaultRequest } from '../types'
import { hydrateMail } from './agentMail'
import { switchParams, type Pick as ChatPick } from './picker'
import { scopedJobs } from './routines'
import { appearance, profileId, needsTitle } from './profile'
import { approvedNames, createdJob, jobIdentity, mergeReceipts, receipt, withReceipt } from './routines'
import { deliverFollowUp, restorePending } from './followups'
import { promptExtras } from './mentions'
import { answered } from './content'
import { Roster } from './roster'
import { QueryClient } from '@tanstack/react-query'
import type { Bot, Chat, Dict, Line, Method, ReplyTarget } from '../types'
import {
  endTurn,
  chatFromSnapshot,
  promptId,
  settle,
  clean,
  decodeBot,
  eventChat,
  META,
  openSession,
  resumeSession,
  historyPage,
  transcript,
  roomLog,
  uid,
  upload,
} from './protocol'
import { preview } from './preview'
export type RosterDrop = { section: string; pinned: boolean; row?: string; after?: boolean }

// The preview and the saved order must agree even when moving down the list.
function insertBot(bots: Bot[], id: string, dest: RosterDrop) {
  const from = bots.findIndex((b) => b.id === id)
  if (from < 0) return
  const bot = { ...bots[from], section: dest.section, pinned: dest.pinned }
  bots.splice(from, 1)
  const at = bots.findIndex((b) => b.id === dest.row)
  bots.splice(at < 0 ? from : at + Number(!!dest.after), 0, bot)
}

type Mode = 'idle' | 'done' | 'error'
export const empty: Chat = { sid: '', lines: [] }
export class Workspace {
  roster = new Roster(this)
  settings = new SettingsController(this)
  beforePrepend?: (id: string) => void
  focusLine?: { bot: string; line?: string; query?: string }
  quotes: Record<string, ReplyTarget | undefined> = {}
  previewAttachment?: (target: import('../attachments').OpenFile) => void
  pinnedFiles: Record<string, { line: string; file: Dict } | undefined> = {}
  inspect?: (bot: Bot, details: boolean) => void
  openUpdates?:()=>void
  showRoutine?: (id: string) => void
  libraryTarget = ''
  routineTarget?: { profile: string; job: string }
  sectionEdit = ''
  appFilter = ''
  appArea: 'apps' | 'plugins' | 'skills' = 'apps'
  get smartActivity() {
    return localStorage.getItem('hermesbot.activityMode') === 'smart'
  }
  get visual() {
    return localStorage.getItem('hermesbot.visual') === 'on'
  }
  get natural() {
    return localStorage.getItem('hermesbot.natural') !== 'off'
  }
  get notifications() {
    return localStorage.getItem('hermesbot.notifications') === 'on'
  }
  bots: Bot[] = []
  chats: Record<string, Chat> = {}
  draftDocs: Record<string, { text: string; doc: import('@tiptap/core').JSONContent }> = {}
  drafts: Record<string, string> = {}
  files: Record<string, File[]> = {}
  moods: Record<string, Mode> = {}
  selected = ''
  error = ''
  pending = true
  toast = ''
  active = true
  capabilities: Dict = { methods: [] }
  order: string[] = []
  private install = ''
  private companions = new Map<string, Companion>()
  get companion() {
    const bot = this.bot
    if (!this.active || this.demo || !bot || bot.members || this.pending) return
    const profile = bot.id
    let entry = this.companions.get(profile)
    if (!entry) {
      entry = new Companion({
        profile,
        scope: [this.url, this.username, this.install],
        current: () => this.active && this.selected === profile && this.companions.get(profile) === entry,
        emit: () => this.emit(),
        request: (params) => this.rpc('plugins.manage', params),
      })
      this.companions.set(profile, entry)
    }
    return entry
  }
  private visits = new Map<string, number>()
  private paging = new Map<string, symbol>()
  private deltaFrame = 0
  private version = 0
  private listeners = new Set<() => void>()
  private queries = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } })
  private job?: number
  private notice?: number
  private epoch = 0
  private roomSending = new Set<string>()
  private uncertain = new Map<string, { text: string; files: File[]; request: Dict }>()
  private roomCreations = new Map<string, string>()
  private syncing = new Map<string, Dict[]>()
  private controls = new Set<string>()
  private taskObservers = new Set<(profile?: string, afterApproval?: boolean) => void>()
  watchTasks(observer: (profile?: string, afterApproval?: boolean) => void) {
    this.taskObservers.add(observer)
    return () => this.taskObservers.delete(observer)
  }
  private tasksChanged(profile?: string, afterApproval = false) {
    this.taskObservers.forEach((fn) => fn(profile, afterApproval))
  }
  private loadingRooms = new Map<string, { again: boolean; done: Promise<void> }>()
  private saving = new Set<string>()
  private orderKey: string
  constructor(
    public url: string,
    public demo: boolean,
    private initial?: { id: string; preview?: Dict } | null,
    public username = '',
  ) {
    this.orderKey = 'hermesbot.order.' + JSON.stringify([url, username])
    if (!demo) this.order = readOrder(this.orderKey)
  }
  private vaultRequests: VaultRequest[] = []
  setVault(cards: VaultRequest[]) {
    if (this.demo || (!cards.length && !this.vaultRequests.length)) return
    const fresh = cards.find(
      (card) =>
        this.chats[card.profile]?.sid === card.sid &&
        !this.vaultRequests.some((prev) => prev.token === card.token),
    )
    this.vaultRequests = cards
    for (const card of cards) {
      const chat = this.chats[card.profile]
      if (chat?.sid === card.sid) {
        const lines = chat.lines.map((l) => (l.live && !l.streamPaused ? { ...l, streamPaused: true } : l))
        this.chats[card.profile] = { ...chat, lines, vaultUnavailable: false }
      }
    }
    if (fresh && this.notifications && localStorage.getItem('hermesbot.alert.approval') !== 'off')
      window.hermes.notify(
        'approval',
        localStorage.getItem('hermesbot.alert.sound') === 'off',
        { profile: fresh.profile, sid: fresh.sid },
        'vault:' + fresh.token,
      )
    this.emit()
  }
  vaultFor(profile: string) {
    return this.vaultRequests.find(
      (card) => card.profile === profile && card.sid === this.chats[profile]?.sid,
    )
  }
  get startupBot() {
    return localStorage.getItem(this.orderKey + '.startup')
  }
  setStartupBot(id: string) {
    if (id) localStorage.setItem(this.orderKey + '.startup', id)
    else localStorage.removeItem(this.orderKey + '.startup')
    this.emit()
  }
  get bot() {
    return this.bots.find((b) => b.id === this.selected)
  }
  get chat() {
    return this.chats[this.selected] ?? empty
  }
  subscribe = (cb: () => void) => {
    this.listeners.add(cb)
    return () => {
      this.listeners.delete(cb)
    }
  }
  snapshot = () => this.version
  emit = () => {
    if (this.active) {
      this.version++
      this.listeners.forEach((f) => f())
    }
  }
  rpc = async (method: Method, params: Dict = {}) => {
    if (this.demo || !this.active) throw Error(ui('没有连接远程网关'))
    return window.hermes.call(method, params)
  }
  can = (method: string) => this.demo || this.capabilities.methods?.includes(method)
  notify = (s: string) => {
    this.toast = s
    clearTimeout(this.notice)
    this.notice = window.setTimeout(() => {
      this.toast = ''
      this.emit()
    }, 4000)
    this.emit()
  }
  handle = (e: unknown) => this.notify(clean(e))
  start() {
    this.active = true
    if (this.demo) {
      const data = this.initial?.preview
      Object.assign(this, data ? { bots: data.bots, chats: data.chats } : preview())
      if (data?.state) this.roster.state = data.state
      this.roster.apply()
      this.pending = false
      this.select(this.bots.find((b) => b.id === this.initial?.id) ?? this.bots[0])
      return
    }
    window.addEventListener('storage', this.roster.changed)
    void this.refresh(true)
    this.job = window.setInterval(() => {
      this.trimIdle()
      if (!document.hidden && this.bot?.members && !this.loadingRooms.has(this.selected))
        void this.loadRoom(this.bot)
    }, 1800)
  }
  close() {
    window.removeEventListener('storage', this.roster.changed)
    this.active = false
    this.companions.clear()
    this.paging.clear()
    this.visits.clear()
    this.epoch++
    cancelAnimationFrame(this.deltaFrame)
    this.deltaFrame = 0
    clearInterval(this.job)
    clearTimeout(this.notice)
    this.syncing.clear()
    this.loadingRooms.clear()
    this.queries.clear()
  }
  async refresh(reopen = false) {
    if (this.demo || !this.active) return
    const epoch = ++this.epoch
    if (reopen) {
      this.paging.clear()
      this.syncing.clear()
      this.loadingRooms.clear()
      this.queries.clear()
    }
    try {
      const [list, caps] = await Promise.all([
        this.rpc('profiles.list', { include_sessions: true }),
        this.rpc('groups.capabilities').catch(() => ({ methods: [] }) as Dict),
      ])
      if (!this.active || epoch !== this.epoch) return
      if (!Array.isArray(list.profiles)) throw Error(ui('网关没有返回 Bot 列表'))
      this.capabilities = caps
      const bots: Bot[] = list.profiles.map(decodeBot)
      let roomsComplete = false
      if (this.can('groups.list')) {
        const profiles = bots.length
        roomsComplete = true
        let offset = 0
        do {
          const page = await this.rpc('groups.list', { offset, limit: 100 }).catch((e) => {
            roomsComplete = false
            this.notify(ui('群聊列表读取失败。') + clean(e))
            return { rooms: [], next_offset: 0 }
          })
          if (!Array.isArray(page.rooms)) {
            roomsComplete = false
            this.notify(ui('网关没有返回群聊列表'))
            break
          }
          for (const room of page.rooms)
            bots.push({
              id: 'room:' + room.room_id,
              name: room.name,
              role: 13,
              color: '#ffa413',
              section: '',
              pinned: false,
              about: '',
              preview: ui('群聊 · ') + room.members.length + ui(' 位成员'),
              seats: room.members,
              roomRevision: room.revision,
              latestSeq: room.latest_seq,
              handles: Object.fromEntries(
                room.members.map((m: Dict) => [
                  m.profile || m.member_id,
                  m.handle || m.profile || m.member_id,
                ]),
              ),
              members: room.members.map((m: Dict) => m.profile || m.member_id),
            })
          if (!page.next_offset) break
          if (!Number.isSafeInteger(page.next_offset) || offset >= page.next_offset) {
            roomsComplete = false
            this.notify(ui('群聊列表分页异常'))
            break
          }
          offset = page.next_offset
        } while (this.active && epoch === this.epoch)
        if (!roomsComplete) {
          bots.splice(profiles)
          bots.push(...this.bots.filter((b) => b.members))
        }
      }
      if (!this.active || epoch !== this.epoch) return
      if (reopen || this.install !== (list.install_id || '')) this.companions.clear()
      this.install = list.install_id || ''
      this.roster.bind(this.install)
      const incoming = new Set(bots.map((b) => b.id))
      let removed = false
      for (const id of new Set([...this.bots.map((b) => b.id), ...Object.keys(this.chats)])) {
        if (!incoming.has(id) && (!id.startsWith('room:') || roomsComplete)) {
          this.forgetBot(id)
          removed = true
        }
      }
      this.bots = bots
      if (removed) this.roster.save()
      this.roster.apply()
      this.sort()
      this.error = ''
      if (reopen) this.tasksChanged()
      if (reopen)
        for (const [id, chat] of Object.entries(this.chats)) {
          if (id !== this.selected && !id.startsWith('room:'))
            this.chats[id] = { ...endTurn(chat), loading: false, sid: '' }
        }
      const visible = this.roster.visible
      const next =
        visible.find((b) => b.id === this.selected) ??
        visible.find((b) => b.id === this.initial?.id) ??
        visible.find((b) => b.id === this.startupBot) ??
        visible.find((b) => b.pinned) ??
        visible[0]
      this.initial = null
      if (!next) this.selected = ''
      else if (reopen || next.id !== this.selected) this.select(next, true)
    } catch (e) {
      if (epoch === this.epoch) this.error = clean(e)
    } finally {
      if (epoch === this.epoch) {
        this.pending = false
        this.emit()
      }
    }
  }
  isSending(id: string) {
    return this.roomSending.has(id) || this.admissions.has(id)
  }
  forgetBot(id: string) {
    // Invalidate in-flight reads before the same profile name can be reused.
    this.syncing.delete(id)
    this.paging.delete(id)
    this.visits.delete(id)
    void this.cache('forget', id)
    this.queries.removeQueries({ queryKey: ['session', id], exact: true })
    this.loadingRooms.delete(id)
    this.memberIntent.delete(id)
    this.moves.delete(id)
    this.uncertain.delete(id)
    this.admissions.delete(id)
    this.stopEpoch.delete(id)
    this.companions.get(id)?.forget()
    this.companions.delete(id)
    this.settings.forget(id)
    this.vaultRequests = this.vaultRequests.filter((card) => card.profile !== id)
    if (this.focusLine?.bot === id) this.focusLine = undefined
    if (this.routineTarget?.profile === id) this.routineTarget = undefined
    for (const table of [
      this.chats,
      this.drafts,
      this.draftDocs,
      this.files,
      this.quotes,
      this.pinnedFiles,
      this.moods,
    ]) {
      delete table[id]
    }
    const state = this.roster.state
    state.hidden = state.hidden.filter((x) => x !== id)
    state.unread = state.unread.filter((x) => x !== id)
    delete state.rooms[id]
    this.order = this.order.filter((x) => x !== id)
    if (!this.demo) {
      try {
        if (this.startupBot === id) localStorage.removeItem(this.orderKey + '.startup')
        localStorage.setItem(this.orderKey, JSON.stringify(this.order))
      } catch {
        this.notify(ui('无法保存本机侧栏顺序'))
      }
    }
  }
  sort() {
    const positions = new Map(this.order.map((id, index) => [id, index]))
    const index = (b: Bot) => positions.get(b.id) ?? this.order.length
    this.bots.sort((a, b) => index(a) - index(b))
  }
  private moves = new Map<string, RosterDrop>()
  movingInto(name: string) {
    for (const dest of this.moves.values()) if (!dest.pinned && dest.section === name) return true
    return false
  }
  get sidebarBots() {
    const list = this.roster.visible
    for (const [id, dest] of this.moves) insertBot(list, id, dest)
    return list
  }
  async move(id: string, target: RosterDrop) {
    if (id === target.row) return
    const pending = this.moves.has(id)
    this.moves.set(id, target)
    this.emit()
    // Dragging back before profiles.configure finishes should use the refreshed revision.
    if (pending) return
    try {
      while (this.moves.has(id)) {
        const dest = this.moves.get(id)!
        const bot = this.bots.find((b) => b.id === id)
        if (!bot) break
        if (bot.section !== dest.section || bot.pinned !== dest.pinned)
          await this.roster.place(bot, dest.section, dest.pinned)
        if (this.moves.get(id) !== dest) continue
        if (dest.row) {
          const list = this.bots.slice()
          insertBot(list, id, dest)
          this.order = list.map((b) => b.id)
          this.sort()
          if (!this.demo) localStorage.setItem(this.orderKey, JSON.stringify(this.order))
        }
        break
      }
    } finally {
      this.moves.delete(id)
      this.emit()
    }
  }
  private async cache(op: 'read' | 'write' | 'forget', profile: string, sid?: string, lines?: Line[]) {
    if (this.demo || !this.active || !this.username || !window.hermes?.historyCache) return
    return window.hermes
      .historyCache(op, { profile, install: this.install, sid, lines })
      .catch(() => undefined)
  }
  private previewHistory(id: string, sid?: string) {
    const snapshot = this.chats[id]
    if (!sid || !snapshot?.loading || snapshot.lines.length) return
    void this.cache('read', id, sid).then((data) => {
      if (!this.active || this.chats[id] !== snapshot || !data?.lines?.length) return
      // A preview is never the basis for a cursor, an RPC, or an unsent message.
      this.chats[id] = { ...snapshot, lines: data.lines, previewOnly: true }
      this.emit()
    })
  }
  private remember(id: string, chat: Chat) {
    if (this.demo || !chat.sid || chat.loading || chat.previewOnly || chat.error) return
    const rows = chat.lines
      .slice(-50)
      .filter(
        (l) => !l.live && !l.delivery && !l.mail && !l.files?.length && !!l.text && l.text.length <= 64000,
      )
      .map(({ id, side, text, time, name, visual }) => ({ id, side, text, time, name, visual }))
    void this.cache('write', id, chat.sid, rows)
  }
  private trimIdle() {
    let kept = 0
    for (const [id, at] of [...this.visits].reverse()) {
      if (id === this.selected) continue
      const c = this.chats[id]
      if (
        !c ||
        c.loading ||
        c.busy ||
        c.prompt ||
        this.vaultFor(id) ||
        this.isSending(id) ||
        this.paging.has(id) ||
        this.loadingRooms.has(id) ||
        this.uncertain.has(id) ||
        this.settings.card(id) ||
        this.switching.has(id) ||
        this.pinnedFiles[id]
      )
        continue
      if (++kept <= 3 && Date.now() - at < 600000) continue
      if (c.lines.some((l) => l.live || l.delivery)) continue
      this.visits.delete(id)
      // Leave a lightweight routing stub so background prompts still reach this window.
      const last = c.lines.at(-1)
      const bot = this.bots.find((b) => b.id === id)
      if (bot && last?.text) bot.preview = last.text.slice(0, 160)
      this.chats[id] = {
        sid: c.sid,
        lines: [],
        generation: c.generation,
        replayEpoch: c.replayEpoch,
        sequence: c.sequence,
        unread: c.unread,
        calls: c.calls,
        cold: true,
      }
    }
  }
  loadingOlder(id: string) {
    return this.paging.has(id)
  }
  async older(id: string, limit = 50) {
    const c = this.chats[id]
    if (this.demo || !this.active || !c?.sid || c.loading || !c.older || this.paging.has(id)) return
    const token = Symbol()
    this.paging.set(id, token)
    this.emit()
    try {
      let head: Chat
      if (typeof c.older === 'number') {
        head = await roomLog(this.rpc, c.sid, undefined, [], this.capabilities.max_log_limit, 0, c.older)
      } else {
        const page = await historyPage(this.rpc, id, c.historyId ?? c.sid, c.older, limit)
        if (page.reset) {
          if (this.paging.get(id) === token && this.chats[id]?.sid === c.sid) {
            this.focusLine = undefined
            if (!this.chats[id].busy) await this.reconcile(id, c)
            else this.notify(ui('历史记录已变更，请稍后重新打开会话'))
          }
          return
        }
        const routines: NonNullable<Chat['routines']> = []
        head = {
          sid: c.sid,
          older: page.older ?? undefined,
          lines: transcript(page.rows, routines),
          routines,
        }
        for (const l of head.lines) if (l.row == null && l.id.startsWith('history-')) l.id = uid()
      }
      const now = this.chats[id]
      if (
        !this.active ||
        this.paging.get(id) !== token ||
        now?.sid !== c.sid ||
        now.older !== c.older ||
        now.loading
      )
        return
      const incoming = new Set(head.lines.map((l) => l.id))
      for (const line of now.lines) incoming.delete(line.id)
      head.lines = head.lines.filter((l) => incoming.delete(l.id))
      displayHistory(this.orderKey, id, head, this.visual)
      const n = head.lines.length
      if (n && !this.focusLine) this.beforePrepend?.(id)
      const shift = <T extends { after: number }>(r: T) => ({ ...r, after: r.after + n })
      const card = this.settings.card(id)
      if (card) card.after += n
      const notes = (now.routines ?? []).map(shift)
      this.chats[id] = {
        ...now,
        older: head.older,
        lines: head.lines.concat(now.lines),
        calls: now.calls?.map(shift),
        routines: [...(head.routines ?? []).filter((r) => !notes.some((old) => old.id === r.id)), ...notes],
      }
    } catch (err) {
      if (this.paging.get(id) === token) {
        if (this.focusLine?.bot === id) this.focusLine = undefined
        this.handle(err)
      }
    } finally {
      if (this.paging.get(id) === token) {
        this.paging.delete(id)
        this.emit()
      }
    }
  }
  select(b: Bot, force = false) {
    const id = b.id,
      prev = this.chats[id]
    if (this.selected && this.selected !== id) {
      this.visits.delete(this.selected)
      this.visits.set(this.selected, Date.now())
      if (this.focusLine?.bot === this.selected) this.focusLine = undefined
    }
    this.selected = id
    this.visits.delete(id)
    if (!this.demo) this.trimIdle()
    if (this.roster.state.unread.includes(id)) this.roster.flag('unread', id, false)
    if (!b.pinned && this.roster.state.folded.includes(b.section))
      this.roster.flag('folded', b.section, false)
    this.emit()
    if (prev) prev.unread = false
    if (this.demo) {
      this.chats[id] ??= { sid: id, lines: [] }
      this.emit()
      return
    }
    if (b.members) {
      void this.loadRoom(b, true)
      return
    }
    if (!force && prev?.loading) return
    if (
      !force &&
      !prev?.cold &&
      this.focusLine?.bot === id &&
      this.focusLine.line &&
      prev?.lines.some((l) => l.id === this.focusLine?.line)
    )
      return
    if (!force && !prev?.cold && (prev?.busy || this.admissions.has(id)) && !prev?.error) {
      this.emit()
      return
    }
    void this.sync(id, () =>
      this.queries.fetchQuery({
        queryKey: ['session', id],
        queryFn: () => openSession(this.rpc, id, !!b.updated),
      }),
    )
  }
  // A snapshot can be overtaken by live events on the same socket. Replay only
  // frames newer than its last_sequence, and ignore superseded fetches.
  private async sync(id: string, read: () => Promise<Chat>) {
    const prev = this.chats[id] ?? empty
    const frames: Dict[] = []
    this.paging.delete(id)
    this.syncing.set(id, frames)
    this.chats[id] = { ...prev, loading: true, error: undefined }
    const bot = this.bots.find((b) => b.id === id)
    this.previewHistory(id, bot?.resolvedId || bot?.conversationId)
    this.emit()
    try {
      let chat = await read()
      if (this.syncing.get(id) !== frames || !this.active) return
      displayHistory(this.orderKey, id, chat, this.visual)
      if (chat.busy && prev.sid === chat.sid && prev.generation === chat.generation)
        chat.visualTurn = prev.visualTurn
      for (const e of frames) if (e.session_id === chat.sid) chat = eventChat(chat, e, this.visual)
      if (frames.length) displayHistory(this.orderKey, id, chat, this.visual)
      this.chats[id] = mergeReceipts(restorePending(chat, this.chats[id] ?? prev), this.chats[id] ?? prev)
      this.remember(id, this.chats[id])
    } catch (e) {
      if (this.syncing.get(id) === frames)
        this.chats[id] = { ...endTurn(prev), loading: false, error: clean(e), sid: '' }
    } finally {
      if (this.syncing.get(id) === frames) this.syncing.delete(id)
      this.emit()
    }
  }
  private async reconcile(id: string, c: Chat) {
    if (!this.active || !c.sid || this.chats[id]?.sid !== c.sid || this.syncing.has(id)) return
    await this.sync(id, async () => {
      const data = await resumeSession(this.rpc, id, c.sid)
      if (data.session_id !== c.sid) throw Error(ui('会话已切换，请重新打开聊天'))
      return chatFromSnapshot(data)
    })
  }
  private async checkMail(id: string, current: Chat) {
    try {
      const data = await resumeSession(this.rpc, id, current.sid)
      if (
        !this.active ||
        data.session_id !== current.sid ||
        !this.sameTurn(id, current) ||
        this.chats[id].lines !== current.lines ||
        this.chats[id].busy
      )
        return
      const lines = hydrateMail(current.lines, chatFromSnapshot(data).lines)
      if (lines !== current.lines) {
        this.chats[id] = { ...this.chats[id], lines }
        this.emit()
      }
    } catch {
      // A later regular history read can still supply the sender.
    }
  }
  private adoptRoom(id: string, room: Dict) {
    if (!Array.isArray(room.members) || !Number.isInteger(room.revision)) return
    this.bots = this.bots.map((b) =>
      b.id !== id || (b.roomRevision ?? -1) >= room.revision
        ? b
        : {
            ...b,
            name: room.name || b.name,
            seats: room.members,
            roomRevision: room.revision,
            members: room.members.map((m: Dict) => m.profile || m.member_id),
            handles: Object.fromEntries(
              room.members.map((m: Dict) => [m.profile || m.member_id, m.handle || m.profile || m.member_id]),
            ),
          },
    )
  }
  private memberIntent = new Map<string, { key: string; id: string }>()
  async changeMember(group: Bot, member: Bot, add: boolean) {
    const room = this.bots.find((b) => b.id === group.id)
    if (!room?.members || !this.can('groups.members.update')) throw Error(ui('网关未开放成员管理'))
    if (room.members.includes(member.id) === add) return
    if (this.chats[group.id]?.busy) throw Error(ui('群聊正在工作，请稍后再试'))
    if (add && room.members.length >= 6) throw Error(ui('一个群聊最多支持 6 个 Bot'))
    if (!add && room.members.length <= 2) throw Error(ui('群聊至少保留两位成员'))
    const current =
      room.seats ?? room.members.map((profile) => ({ member_id: profile, profile, handle: profile }))
    const seats = add
      ? [
          ...current,
          {
            profile: member.id,
            member_id: member.id,
            handle: member.id,
            display_name: member.name,
            target: { kind: 'local', profile: member.id },
          },
        ]
      : current.filter((m) => (m.profile || m.member_id) !== member.id)
    if (this.demo) {
      this.adoptRoom(group.id, { members: seats, revision: (room.roomRevision ?? 0) + 1 })
      this.emit()
      return
    }
    if (!room.seats || !Number.isInteger(room.roomRevision) || group.roomRevision !== room.roomRevision)
      throw Error(ui('成员资料已变动，请刷新后重试'))
    const key = JSON.stringify([room.roomRevision, seats])
    const prior = this.memberIntent.get(room.id)
    const event_id = prior?.key === key ? prior.id : uid()
    this.memberIntent.set(room.id, { key, id: event_id })
    try {
      const result = await this.rpc('groups.members.update', {
        room_id: room.id.slice(5),
        expected_revision: room.roomRevision,
        event_id,
        members: seats,
      })
      if (!result.room?.members || result.room.room_id !== room.id.slice(5)) throw Error(ui('未确认成员变更'))
      this.adoptRoom(room.id, result.room)
      this.memberIntent.delete(room.id)
      this.emit()
    } catch (e) {
      await this.refresh()
      throw e
    }
  }
  async loadRoom(b: Bot, foreground = false) {
    const id = b.id
    if (!this.can('groups.log')) {
      this.chats[id] = { ...empty, error: ui('网关未启用群聊历史') }
      this.emit()
      return
    }
    // User-initiated visits can join a poll already in flight. Polls alone stay silent.
    if (foreground) {
      this.chats[id] = { ...(this.chats[id] ?? empty), loading: true, error: undefined }
      this.previewHistory(id, id.slice(5))
      this.emit()
    }
    const current = this.loadingRooms.get(id)
    if (current) {
      // A send/approval can finish after the server took the poll's snapshot.
      // Coalesce any such requests into one more read from the new cursor.
      current.again = true
      return current.done
    }
    const task = { again: false, done: Promise.resolve() }
    this.loadingRooms.set(id, task)
    const valid = () => this.active && this.loadingRooms.get(id) === task
    const read = async () => {
      try {
        do {
          task.again = false
          try {
            const base = this.chats[id]
            const c = await roomLog(
              this.rpc,
              id.slice(5),
              base?.previewOnly ? undefined : base,
              this.capabilities.methods,
              this.capabilities.max_log_limit,
              b.latestSeq,
            )
            if (!valid()) return
            if (c.room) this.adoptRoom(id, c.room)
            const prior = this.chats[id]?.previewOnly ? undefined : this.chats[id]
            // A concurrent backfill may have prepended rows since this poll started.
            if (prior?.cursor != null && c.older !== prior.older) {
              c.lines = prior.lines.concat(c.lines.slice(base.lines.length))
              c.older = prior.older
            }
            this.chats[id] = displayHistory(
              this.orderKey,
              id,
              c,
              this.visual,
              prior?.lines.length ?? 0,
              !prior?.sid || !!prior.cold,
            )
            if (c.lines !== prior?.lines) this.remember(id, c)
          } catch (e) {
            if (!valid()) return
            this.chats[id] = {
              ...(this.chats[id]?.previewOnly ? empty : (this.chats[id] ?? empty)),
              loading: false,
              error: clean(e),
            }
          }
        } while (task.again && valid())
      } finally {
        if (valid()) {
          this.loadingRooms.delete(id)
          this.emit()
        }
      }
    }
    task.done = read()
    return task.done
  }
  event(e: Dict) {
    // A jobs.json change is a global signal and normally has no session_id.
    if (e.type === 'cron.changed') {
      this.tasksChanged(e.profile || e.payload?.profile)
      return
    }
    if (e.type === 'profiles.changed') {
      void this.refresh()
      return
    }
    if (!e.session_id) return
    if (e.type === 'session.replay_gap') {
      for (const [id, c] of Object.entries(this.chats)) {
        if (!id.startsWith('room:') && c.sid === e.session_id && (!e.profile || id === e.profile))
          void this.reconcile(id, c)
      }
      return
    }
    if (e.profile && this.syncing.has(e.profile)) {
      this.syncing.get(e.profile)!.push(e)
      return
    }
    const entries = Object.entries(this.chats).filter(
      ([id, c]) => c.sid === e.session_id && (!e.profile || e.profile === id),
    )
    if (entries.length !== 1) return
    const [id, c] = entries[0]
    const next = eventChat(c, e, this.visual)
    if (next !== c && (e.type === 'message.complete' || e.type === 'message.interim')) {
      let from = c.lines.length
      while (
        from > 0 &&
        (c.lines[from - 1].live || c.lines[from - 1].delivery || c.lines[from - 1].id === c.interimId)
      )
        from--
      displayHistory(this.orderKey, id, next, this.visual, from, false)
    }
    if (
      e.type === 'message.complete' ||
      (['tool.end', 'tool.complete'].includes(e.type) &&
        /cron|schedule|routine/i.test(e.payload?.name ?? e.payload?.tool_name ?? ''))
    )
      this.tasksChanged(id)
    if (c === next) return
    this.chats[id] = next
    // A late frame can advance the replay cursor without creating a new reply.
    if (next.stopped || (e.type === 'message.complete' && e.payload?.status === 'interrupted')) {
      this.emit()
      return
    }
    // Preserve every protocol event while publishing at most once per animation frame.
    if (e.type === 'message.delta' && !document.hidden) {
      if (!this.deltaFrame)
        this.deltaFrame = requestAnimationFrame(() => {
          this.deltaFrame = 0
          this.emit()
        })
      return
    }
    if (
      this.notifications &&
      !this.demo &&
      (e.type === 'message.complete' || e.type === 'approval.request')
    ) {
      const kind = e.type === 'approval.request' ? 'approval' : 'reply'
      if (localStorage.getItem('hermesbot.alert.' + kind) !== 'off')
        window.hermes.notify(
          kind,
          localStorage.getItem('hermesbot.alert.sound') === 'off',
          { profile: id, sid: c.sid },
          e.desktopNoticeId,
        )
    }
    if (e.type === 'message.complete') {
      this.remember(id, next)
      if (c.checkMail && !next.error && !next.busy && !this.demo && !id.startsWith('room:'))
        void this.checkMail(id, next)
      next.unread = id !== this.selected
      if (next.unread) this.roster.flag('unread', id, true)
      this.moods[id] = next.error ? 'error' : 'done'
      setTimeout(() => {
        this.moods[id] = 'idle'
        this.emit()
      }, 1450)
    }
    this.emit()
  }
  async edit(bot: Bot, batch = false, sync = false) {
    if (this.saving.has(bot.id)) throw Error(ui('正在保存，请稍后再试'))
    this.saving.add(bot.id)
    const prior = this.bots.find((x) => x.id === bot.id)
    const title = sync || !prior || prior.name !== bot.name || needsTitle(bot)
    const change = appearance(bot, META, title)
    const meta = change.ui_meta[META]
    try {
      if (!this.demo) {
        const r = await this.rpc('profiles.configure', {
          name: bot.id,
          ...change,
          ...(prior && prior.about !== bot.about ? { description: bot.about } : {}),
        })
        if (
          !r.applied?.ui_meta ||
          Object.keys(r.applied?.ui_meta_conflicts || {}).length ||
          r.applied?.description === false
        ) {
          await this.refresh()
          throw Error(ui('资料有冲突或未完整保存，已重新读取远程配置'))
        }
      }
      this.bots = this.bots.map((b) =>
        b.id === bot.id ? { ...bot, meta, web: change.ui_meta['hermes-bots'] ?? bot.web } : b,
      )
      this.emit()
      if (!this.demo && !batch) await this.refresh()
    } finally {
      this.saving.delete(bot.id)
    }
  }
  async create(name: string, role: number, color: string, members?: string[], cloneFrom?: string) {
    const idList = this.bots.map((b) => b.id)
    let id = profileId(name, idList)
    const bot: Bot = { id, name, role, color, section: '', pinned: false, about: '', preview: '', members }
    if (members) {
      const groupKey = JSON.stringify([name, members])
      id = bot.id = this.roomCreations.get(groupKey) ?? 'room:' + uid()
      this.roomCreations.set(groupKey, id)
      if (!this.demo) {
        const r = await this.rpc('groups.create', {
          room_id: id.slice(5),
          name,
          members: members.map((profile) => ({
            member_id: profile,
            profile,
            handle: profile,
            display_name: this.bots.find((b) => b.id === profile)?.name,
            target: { kind: 'local', profile },
          })),
        })
        if (!r.room?.room_id) throw Error(ui('群聊创建结果未确认，请刷新'))
        bot.id = 'room:' + r.room.room_id
        this.roomCreations.delete(groupKey)
      }
    } else if (!this.demo) {
      const result = await this.rpc('profiles.create', {
        name: id,
        clone_from: cloneFrom || 'default',
        share_auth: true,
        ...(cloneFrom ? { clone_config: true, clone_channels: false } : {}),
      })
      if (result.ok === false || result.error || (result.name && result.name !== id))
        throw Error(ui('创建结果异常，请刷新智能体列表'))
      try {
        await this.edit(bot, true, true)
      } catch (e) {
        this.notify(ui('Bot 已创建，外观未保存。') + clean(e))
      }
    }
    if (this.demo) this.bots = [...this.bots, bot]
    else await this.refresh()
    this.select(this.bots.find((b) => b.id === bot.id) ?? bot)
  }
  switching = new Set<string>()
  async switchChat(id: string, sid: string, pick: ChatPick, confirm = false) {
    const before = this.chats[id]
    if (
      !this.active ||
      !sid ||
      this.selected !== id ||
      before?.sid !== sid ||
      before.loading ||
      this.switching.has(id) ||
      this.roomSending.has(id)
    )
      throw Error(ui('会话已变更或正在同步，请稍后再试'))
    this.switching.add(id)
    this.emit()
    try {
      const result = await this.rpc('config.set', switchParams(id, sid, pick, confirm))
      const current = this.chats[id]
      if (!this.active || current?.sid !== sid || current.loading)
        throw Error(ui('会话已切换，请重新检查设置'))
      if (result.confirm_required)
        return result.confirm_message || result.warning || ui('此模型可能产生额外费用，请确认切换。')
      if (
        result.error ||
        result.ok === false ||
        result.scope === 'global' ||
        (!result.ok && !result.deferred && result.key !== pick.key)
      )
        throw Error(ui('网关没有确认更改，请重新打开选择器'))
      if (result.deferred || result.status === 'deferred') {
        this.chats[id] = { ...current, pendingPick: pick }
        this.notify(ui('已排队，将在下一轮应用'))
      } else if (pick.key === 'model') {
        this.chats[id] = {
          ...current,
          model: result.model || result.value || pick.model,
          provider: result.provider || pick.provider,
          pendingPick: undefined,
        }
      } else {
        this.chats[id] = {
          ...current,
          effort: result.effort || result.value || pick.value,
          pendingPick: undefined,
        }
      }
      if (result.warning) this.notify(result.warning)
    } finally {
      this.switching.delete(id)
      this.emit()
    }
  }
  // Serialize admissions, not turns. New bubbles appear before the network round trip.
  private admissions = new Map<string, Promise<void>>()
  private stopEpoch = new Map<string, number>()
  private post(id: string, source: Chat, submit: Dict, follow: boolean, plain: boolean) {
    const sid = source.sid
    const key = submit.submission_id
    const previous = this.admissions.get(id)
    const epoch = this.stopEpoch.get(id)
    const valid = () =>
      this.stopEpoch.get(id) === epoch &&
      this.active &&
      this.chats[id]?.sid === sid &&
      !this.chats[id].loading &&
      !this.chats[id].stopped
    const update = (delivery: Line['delivery'], serverId?: string) => {
      const c = this.chats[id]
      if (!this.active || c?.sid !== sid) return
      this.chats[id] = {
        ...c,
        lines: c.lines.map((l) =>
          l.id === key
            ? {
                ...l,
                delivery: l.echoed ? undefined : delivery,
                submissionId: serverId ?? l.submissionId,
                requestId: serverId ?? l.requestId,
              }
            : l,
        ),
      }
      this.emit()
    }
    const run = async () => {
      if (!valid()) {
        update('failed')
        return
      }
      const current = this.chats[id]
      const steer =
        !!plain &&
        !!current.busy &&
        !this.vaultFor(id) &&
        !current.prompt &&
        !current.lines.some((l) => l.delivery === 'queued') &&
        (current.turnId === source.turnId || (source.turnId && current.activeInput === source.turnId))
      const { receipt, steered } = follow
        ? await deliverFollowUp(this.rpc, submit, current.generation, !!steer, valid)
        : { receipt: await this.rpc('prompt.submit', submit), steered: false }
      if (!this.active || this.chats[id]?.sid !== sid) return
      const c = this.chats[id]
      if (receipt.voice_stopped || receipt.status === 'cancelled') {
        if (c.turnId === key) this.chats[id] = endTurn(c)
        update('failed')
        return
      }
      if (steered) {
        if (!['queued', 'redirected'].includes(receipt.status)) throw Error(ui('追加状态未确认'))
        update('steered', receipt.submission_id)
        return
      }
      if (!['started', 'streaming', 'queued', 'terminal', 'steered', 'redirected'].includes(receipt.status))
        throw Error(ui('发送状态未确认'))
      if (receipt.status === 'terminal') {
        await this.reconcile(id, source)
        return
      }
      if (receipt.status === 'queued') {
        update('queued', receipt.submission_id)
        return
      }
      if (
        receipt.status === 'started' &&
        Number.isSafeInteger(receipt.execution_generation) &&
        c.turnId === key &&
        receipt.execution_generation > (c.generation ?? -1)
      ) {
        this.chats[id] = { ...c, generation: receipt.execution_generation }
      }
      update(undefined, receipt.submission_id)
    }
    const operation = (previous ?? Promise.resolve())
      .then(run)
      .catch(async () => {
        if (!this.active || this.chats[id]?.sid !== sid) return
        if (this.chats[id].lines.some((l) => l.id === key && l.echoed)) return
        update('uncertain')
        this.notify(ui('消息送达状态未确认，请核对记录。已避免自动重发。'))
        if (this.chats[id].turnId === key) await this.reconcile(id, source)
      })
      .finally(() => {
        if (this.admissions.get(id) === operation) this.admissions.delete(id)
      })
    this.admissions.set(id, operation)
  }
  async send(
    b: Bot,
    text: string,
    files: File[],
    quote?: ReplyTarget,
    voiceContext?: string,
    continuous = false,
  ) {
    const id = b.id,
      c = this.chats[id]
    if (this.vaultFor(id)) throw Error(ui('请先处理保险库请求'))
    if (this.switching.has(id)) throw Error(ui('正在更新会话模型，请稍后发送'))
    if (!c?.sid || (c.busy && !continuous) || c.loading || this.roomSending.has(id))
      throw Error(ui('当前会话尚未就绪'))
    const sid = c.sid,
      submission = uid()
    const display = text.trim()
    if(continuous&&!b.members&&!files.length&&!quote&&voiceContext===undefined&&!c.prompt&&this.openUpdates&&isCheckCommand(display)){
      this.openUpdates()
      return submission
    }
    const visual = this.visual
    const visualTurn = voiceContext === undefined && wantsVisual(display, visual)
    if (
      continuous &&
      !b.members &&
      !files.length &&
      !quote &&
      voiceContext === undefined &&
      !c.prompt &&
      this.settings.command(b, display)
    )
      return submission
    const handle =
      b.members && quote?.actor && b.members.includes(quote.actor)
        ? b.handles?.[quote.actor] || quote.actor
        : ''
    const message = handle && !display.startsWith('@' + handle + ' ') ? '@' + handle + ' ' + display : display
    const replyTo = quote
      ? {
          author: quote.author,
          excerpt: quote.excerpt,
          message_id: quote.message_id,
          ...(quote.row_id != null ? { row_id: quote.row_id } : {}),
        }
      : undefined
    this.roomSending.add(id)
    try {
      const thumbs =
        b.members && !this.demo
          ? []
          : await Promise.all(
              files.map(async (f) => {
                if (!/^image\/(png|jpeg|webp|gif)$/.test(f.type)) return
                try {
                  const image = await createImageBitmap(f, {
                    resizeWidth: 96,
                    resizeHeight: 96,
                    resizeQuality: 'high',
                  })
                  const canvas = document.createElement('canvas')
                  canvas.width = canvas.height = 96
                  canvas.getContext('2d')?.drawImage(image, 0, 0)
                  image.close()
                  return canvas.toDataURL('image/webp', 0.8)
                } catch {
                  return
                }
              }),
            )
      const local = (refs: Dict[] = [], follow = false) => {
        this.chats[id] = {
          ...this.chats[id],
          ...(!follow
            ? {
                busy: true,
                stopped: false,
                turnId: submission,
                visualTurn,
                activeInput: submission,
                checkMail: false,
                vaultUnavailable: false,
                pendingPurpose: undefined,
                tool: undefined,
                steps: undefined,
                error: undefined,
              }
            : {}),
          lines: [
            ...this.chats[id].lines,
            {
              id: submission,
              arrivedAt: Date.now(),
              visual: visualTurn,
              delivery: follow ? (this.demo ? 'steered' : 'sending') : undefined,
              side: 'user',
              text: display,
              reply: quote,
              requestId: this.demo ? undefined : submission,
              time: Date.now(),
              files: files.map((f, i) => ({
                name: f.name,
                mime: f.type,
                size: f.size,
                thumb: thumbs[i],
                path: refs[i]?.path || refs[i]?.ref_path,
                local: f,
              })),
            },
          ],
        }
        this.emit()
      }
      if (this.demo) {
        local([], !!c.busy)
        if (c.busy) return submission
        const reply =
          ui('这里是离线预览。连接你的 Hermes 网关后，') + b.name + ui(' 就可以接收消息并执行任务。')
        let i = 0
        const timer = setInterval(() => {
          if (!this.active || !this.chats[id]?.busy || this.chats[id]?.turnId !== submission) {
            clearInterval(timer)
            return
          }
          const done = i >= reply.length
          this.event({
            type: done ? 'message.complete' : 'message.delta',
            session_id: id,
            payload: { text: done ? reply : reply[i++] },
          })
          if (done) clearInterval(timer)
        }, 48)
        return
      }
      const saved = this.uncertain.get(id)
      const same =
        saved &&
        saved.text === message &&
        saved.request.payload.thread_id === (quote?.thread || saved.request.event_id) &&
        files.length === saved.files.length &&
        files.every((f, i) => f === saved.files[i])
      const refs: Dict[] = []
      if (!same) for (const file of files) refs.push(await upload(this.rpc, b, sid, file))
      const latest = this.chats[id]
      if (
        !latest ||
        latest.sid !== sid ||
        latest.loading ||
        (!continuous && latest.busy) ||
        (c.busy && latest.stopped)
      )
        throw Error(ui('会话状态已变化，请核对后发送'))
      if (b.members) {
        const payload = {
          text: message,
          thread_id: quote?.thread || submission,
          ...(refs.length ? { attachments: refs } : {}),
        }
        if (!this.can('groups.send')) throw Error(ui('当前网关没有开放群聊发送'))
        const request = same ? saved.request : { room_id: sid, event_id: submission, payload }
        this.uncertain.set(id, { text: message, files, request })
        let result: Dict
        try {
          result = await this.rpc('groups.send', request)
        } catch (e) {
          if (clean(e).includes('未接收') || clean(e) === ui('群聊未接收消息，草稿已保留')) {
            this.uncertain.delete(id)
            throw e
          }
          throw Error(ui('发送状态未确认。请先核对群聊，再原样重试以避免重复。'))
        }
        this.uncertain.delete(id)
        if (result.accepted === false) throw Error(ui('消息未被群聊接收'))
        await this.loadRoom(b)
      } else {
        const content = [message, ...refs.map((f) => f.ref_text || f.ref_path || f.path)]
          .filter(Boolean)
          .join('\n')
        if (refs.some((f) => !(f.ref_text || f.ref_path || f.path))) throw Error(ui('附件上传未确认，请重试'))
        const follow =
          continuous &&
          !latest.stopped &&
          !!(latest.busy || this.admissions.has(id) || latest.lines.some((l) => l.delivery === 'queued'))
        local(refs, follow)
        const submit = {
          profile: id,
          session_id: sid,
          submission_id: submission,
          text: content,
          ...(voiceContext !== undefined
            ? { surface: 'voice-live', voice_context: voiceContext.slice(-12000) }
            : promptExtras(b, this.bots, content, this.natural, this.smartActivity, visual)),
          ...(replyTo ? { reply_to: replyTo } : {}),
        }
        if (continuous) {
          this.post(
            id,
            latest,
            submit,
            follow,
            // Steer has no api_text field. Preserve the requested format via a queued submit.
            !replyTo &&
              !files.length &&
              !/^\s*\//.test(content) &&
              !content.includes('@') &&
              !requestsCard(content) &&
              !asksAboutClient(content),
          )
          return submission
        }
        try {
          const receipt = await this.rpc('prompt.submit', submit)
          const current = this.chats[id]
          if (
            receipt.status === 'started' &&
            Number.isSafeInteger(receipt.execution_generation) &&
            current?.turnId === submission &&
            receipt.execution_generation > (current.generation ?? -1)
          ) {
            this.chats[id] = { ...current, generation: receipt.execution_generation }
          }
          if (receipt.voice_stopped || ['terminal', 'unknown'].includes(receipt.status)) {
            if (receipt.status === 'unknown')
              this.notify(ui('网关尚未确认执行结果，请先核对记录，避免重复提交'))
            await this.reconcile(id, c)
          }
        } catch (e) {
          if (this.chats[id]?.turnId === submission) await this.reconcile(id, c)
          throw Error(ui('发送状态未确认，请核对聊天记录后再试'))
        }
      }
      return submission
    } finally {
      this.roomSending.delete(id)
      this.emit()
    }
  }
  private noteRoutine(profile: string, source: Chat, job: ReturnType<typeof jobIdentity>) {
    const current = this.chats[profile]
    if (!job || !this.active || !source.sid || current?.sid !== source.sid) return
    const marker = receipt(job, source.lines)
    const next = withReceipt(current, { ...marker, after: Math.min(marker.after, current.lines.length) })
    if (next !== current) {
      this.chats[profile] = next
      this.emit()
    }
  }
  async manageRoutine(
    profile: string,
    job: string,
    action: 'pause' | 'resume' | 'remove' | 'edit',
    updates?: Dict,
  ) {
    try {
      const r =
        action === 'edit'
          ? await window.hermes.routine(profile, job, updates)
          : await this.rpc('cron.manage', { profile, name: job, action })
      if (
        r.error ||
        r.success === false ||
        (action !== 'edit' && r.success !== true && !r.job && !r.removed_job)
      )
        throw Error(r.error || ui('未收到任务变更回执，请刷新核对'))
      return r
    } finally {
      this.tasksChanged(profile)
    }
  }
  async createRoutine(profile: string, name: string, schedule: string, prompt: string, fields: Dict = {}) {
    const source = this.chats[profile]
    if (!source?.sid) throw Error(ui('会话尚未就绪'))
    const request = {
      ...fields,
      profile,
      action: 'add',
      name: '[bot:' + profile + '] ' + name,
      schedule,
      prompt,
    }
    const result = await this.rpc('cron.manage', request)
    if (result.error || result.success === false) throw Error(result.error || ui('创建失败'))
    this.tasksChanged(profile)
    const job = createdJob(result, request)
    if (!job) {
      this.notify(ui('网关没有返回创建凭据，请核对例行任务列表'))
      return
    }
    this.noteRoutine(profile, source, job)
  }
  private async routineSnapshot(profile: string) {
    try {
      const r = await this.rpc('cron.manage', { profile, action: 'list', include_disabled: true })
      if (!r.error && r.success !== false && Array.isArray(r.jobs) && (!r.scoped || r.scoped === profile))
        return scopedJobs(r, profile)
          .map(jobIdentity)
          .filter((j) => j != null)
    } catch {
      /* An optional lookup must never interfere with approval. */
    }
  }
  private async verifyRoutine(
    profile: string,
    source: Chat,
    names: string[],
    before: ReturnType<Workspace['routineSnapshot']>,
  ) {
    const old = await before
    if (!old) return
    const ids = new Set(old.map((j) => j.id))
    const wanted = new Set(names)
    for (const delay of [180, 800, 2200]) {
      await new Promise((resolve) => window.setTimeout(resolve, delay))
      const current = this.chats[profile]
      if (
        !this.active ||
        current?.sid !== source.sid ||
        current.generation !== source.generation ||
        current.stopped
      )
        return
      for (const note of current.routines ?? []) if (!ids.has(note.id)) wanted.delete(note.name)
      if (!wanted.size) return
      const jobs = await this.routineSnapshot(profile)
      for (const name of wanted) {
        const matches = jobs?.filter((j) => !ids.has(j.id) && j.name === name)
        if (matches?.length === 1) {
          this.noteRoutine(profile, source, matches[0])
          wanted.delete(name)
        }
      }
      if (!wanted.size) return
    }
  }
  private sameTurn(id: string, c: Chat) {
    const current = this.chats[id]
    return (
      current &&
      current.sid === c.sid &&
      current.generation === c.generation &&
      current.replayEpoch === c.replayEpoch &&
      current.turnId === c.turnId &&
      !current.loading
    )
  }
  private async recover(b: Bot, c: Chat, e: unknown) {
    if (!this.sameTurn(b.id, c) || this.chats[b.id].stopped) return
    if (b.members) await this.loadRoom(b)
    else await this.reconcile(b.id, c)
    const changed = /任务已变更|已失效|已处理/.test(clean(e))
    this.notify(
      changed
        ? ui('原请求已失效或已处理，请核对当前任务')
        : ui('操作结果未确认，请核对当前任务，系统未自动重试'),
    )
  }
  async stop(b: Bot) {
    const id = b.id,
      c = this.chats[id]
    const key = JSON.stringify([id, c?.sid, c?.generation, c?.turnId, 'stop'])
    if (!c?.busy || !c.sid || c.loading || this.controls.has(key)) return
    this.controls.add(key)
    try {
      if (!this.demo) {
        if (b.members) {
          await this.rpc('groups.stop', { room_id: c.sid, cancel_id: uid() })
          await this.loadRoom(b)
          return
        }
        // An outstanding steer may return "not delivered" after a new turn has begun.
        // Fence its fallback and all unsent follow-ups without waiting for the old receipt.
        this.stopEpoch.set(id, (this.stopEpoch.get(id) ?? 0) + 1)
        this.admissions.delete(id)
        const result = await this.rpc('session.interrupt', {
          profile: id,
          session_id: c.sid,
          ...(c.generation != null ? { execution_generation: c.generation } : {}),
        })
        if (
          result.interrupted === false ||
          (result.execution_generation != null && result.execution_generation !== c.generation)
        )
          throw Error(ui('任务已变更'))
      }
      if (this.sameTurn(id, c)) this.chats[id] = { ...endTurn(this.chats[id]), stopped: true }
    } catch (e) {
      await this.recover(b, c, e)
    } finally {
      this.controls.delete(key)
      this.emit()
    }
  }
  private responseKey(id: string) {
    const c = this.chats[id]
    return JSON.stringify([id, c?.sid, c?.generation, c?.prompt?.kind, promptId(c?.prompt)])
  }
  isResponding(id: string) {
    return this.controls.has(this.responseKey(id))
  }
  async respond(b: Bot, choice: string, answers?: Dict, include?: number[]) {
    const id = b.id,
      c = this.chats[id],
      p = c?.prompt
    const key = this.responseKey(id)
    if (!p || !c.sid || c.loading || this.controls.has(key)) return false
    const a = p.body
    const base = {
      session_id: c.sid,
      profile: id,
      request_id: a.request_id || a.prompt_id,
      ...(a.serverRequest ? { serverRequest: a.serverRequest } : {}),
      ...(a.prompt_id
        ? { prompt_id: a.prompt_id, execution_generation: a.execution_generation ?? c.generation }
        : {}),
    }
    if (p.kind === 'group' && !this.can('groups.approve')) throw Error(ui('此网关不支持群聊审批'))
    this.controls.add(key)
    if (p.kind === 'clarify') this.emit()
    try {
      if (p.kind === 'group') {
        const result = await this.rpc('groups.approve', {
          room_id: c.sid,
          request_id: a.request_id,
          member_id: a.member_id,
          task_id: a.task_id,
          execution_generation: a.execution_generation,
          choice,
        })
        if (result.approved === false) throw Error(ui('任务已变更'))
        await this.loadRoom(b)
        return true
      }
      const names = p.kind === 'approval' && choice === 'once' ? approvedNames(a, include) : []
      const before = names.length ? this.routineSnapshot(id) : undefined
      const result =
        p.kind === 'approval'
          ? await this.rpc('approval.respond', { ...base, choice, ...(include ? { include } : {}) })
          : await this.rpc('clarify.respond', { ...base, answer: choice, answers })
      if (
        result.status === 'already_resolved' ||
        result.resolved === 0 ||
        result.resolved === false ||
        (result.prompt_id && result.prompt_id !== promptId(p))
      )
        throw Error(ui('请求已处理'))
      if (p.kind === 'approval' && choice === 'once') {
        this.tasksChanged(id, true)
        if (before) void this.verifyRoutine(id, c, names, before)
      }
      if (!this.sameTurn(id, c) || this.chats[id].stopped) return true
      const chat = this.chats[id]
      if (p.kind === 'clarify') {
        const lines = chat.lines.slice()
        lines.splice(c.lines.length, 0, {
          id: uid(),
          side: 'note',
          text: '',
          choices: answered(a, answers ?? {}),
          time: Date.now(),
        })
        this.chats[id] = { ...chat, lines }
      }
      this.chats[id] = settle(this.chats[id], p.kind, promptId(p))
      return true
    } catch (e) {
      await this.recover(b, c, e)
      return false
    } finally {
      this.controls.delete(key)
      this.emit()
    }
  }
}
