export type Dict = Record<string, any>
export type Status = 'offline' | 'connecting' | 'online' | 'reconnecting' | 'failed'
export type Connection = { username?: string; url: string; status: Status; error?: string; saved?: boolean }
export type VaultRequest = {
  token: string
  profile: string
  sid: string
  deadline: number
  method: 'vault.save_login' | 'vault.unlock_prompt' | 'vault.code'
  target: string
  hint?: string
}
export type VaultAnswer = { identifier?: string; value: string } | null
export type ChatRef = { profile: string; sid: string }
export type Push =
  | { kind: 'show-chat'; data: ChatRef }
  | { kind: 'connection'; data: Connection }
  | { kind: 'event'; data: Dict }
  | { kind: 'vault'; data: VaultRequest[] }
  | {
      kind: 'settings'
      data: {
        profile: string
        sid: string
        token: string
        intent: import('./gateway/settingActions').SettingIntent
      }
    }
export const methods = [
  'complete.path',
  'plugins.list',
  'plugins.manage',
  'connectors.tools',
  'connectors.policy.get',
  'connectors.policy.set',
  'connectors.operation.status',
  'connectors.operation.wake',
  'connectors.accounts',
  'connectors.accounts.remove',
  'connectors.accounts.rename',
  'vault.add',
  'vault.update',
  'vault.remove',
  'vault.sources',
  'vault.source.set',
  'vault.lock',
  'vault.unlock',
  'mcp.servers.oauth.start',
  'mcp.servers.oauth.poll',
  'mcp.servers.oauth.callback',
  'mcp.servers.oauth.cancel',
  'mcp.servers.add',
  'mcp.servers.list',
  'mcp.servers.status',
  'mcp.servers.test',
  'mcp.servers.remove',
  'mcp.servers.set_api_key',
  'profiles.describe',
  'model.options',
  'config.set',
  'session.usage',
  'session.stats',
  'vault.list',
  'message.react',
  'profiles.list',
  'profiles.create',
  'profiles.configure',
  'session.list',
  'session.create',
  'session.resume',
  'session.title',
  'session.history',
  'session.transcript',
  'session.interrupt',
  'session.steer',
  'prompt.submit',
  'file.attach',
  'groups.capabilities',
  'groups.list',
  'groups.members.update',
  'groups.log',
  'groups.create',
  'groups.send',
  'groups.stop',
  'groups.state',
  'groups.approve',
  'groups.attachment.upload',
  'groups.attachment.download',
  'approval.respond',
  'clarify.respond',
  'cron.manage',
  'display.status',
  'display.observe',
  'display.thumbnail',
  'display.lease.acquire',
  'display.lease.release',
  'display.start',
  'connectors.connect',
  'connectors.catalog',
  'connectors.list',
] as const
export type Method = (typeof methods)[number]
export interface Bridge {
  canPreview:()=>Promise<boolean>
  uiReady:()=>void
  updates:(action:import('./updates').UpdateAction,patch?:import('./updates').UpdatePreferences)=>Promise<import('./updates').UpdateState>
  onUpdates:(f:(s:import('./updates').UpdateState)=>void)=>()=>void
  systemLanguages: () => Promise<string[]>
  setLanguage: (language:import('./i18n/index').Locale) => void
  trayPreferences: (minimize: boolean, close: boolean) => Promise<void>
  trayUnread: (count: number) => void
  onApprovalMode: (
    fn: (profile: string, mode?: import('./gateway/settings').SettingField) => void,
  ) => () => void
  settingsShown: (token: string) => void
  answerVault: (token: string, profile: string, sid: string, answer: VaultAnswer) => Promise<boolean>
  mcpListen: () => Promise<{ id: string; redirectUri: string }>
  mcpWait: (id: string) => Promise<Dict>
  mcpCancel: (id: string) => Promise<boolean>
  market: (kind: 'directory' | 'plugins' | 'skills', online?: boolean, refresh?: boolean) => Promise<Dict>
  agentAction: (
    profile: string,
    action: import('../electron/agentApi').AgentOperation,
    input?: Dict,
  ) => Promise<Dict>
  agentFields: (
    profile: string,
    changes?: Array<import('./gateway/settings').SettingField & { next: unknown }>,
  ) => Promise<import('./gateway/settings').SettingField[]>
  onDesktopPaste: (cb: (text: string | null, shift: boolean) => void) => () => void
  copyText: (text: string) => Promise<void>
  copyImage: (png: Uint8Array) => Promise<void>
  openWeb: (url: string) => Promise<void>
  routine: (profile: string, id: string, updates?: Dict) => Promise<Dict>
  githubCard: (url: string) => Promise<Dict>
  attachment: (profile: string, session: string, path: string) => Promise<Uint8Array>
  openWindow: (id: string, preview?: Dict) => Promise<void>
  initial: () => Promise<{ id: string; preview?: Dict } | null>
  search: (profile: string, q: string) => Promise<Dict[]>
  historyCache: (op: 'read' | 'write' | 'clear' | 'limit' | 'status' | 'forget', data?: Dict) => Promise<Dict>
  deleteBot: (profile: string) => Promise<void>
  version: () => Promise<string>
  setTheme: (dark: boolean) => void
  readonly nativeWindowControls: boolean
  live: (route: string, profile: string, call: string, body: Dict) => Promise<Dict>
  audio: (action: 'speak' | 'transcribe', profile: string, body: Dict) => Promise<Dict>
  viewing: (chat: ChatRef | null) => void
  notify: (kind: 'approval' | 'reply', silent: boolean, chat: ChatRef, event: string) => void
  zoom: (value: number) => void
  fullscreen: () => void
  state: () => Promise<Connection>
  connect: (url: string, username: string, password: string, remember: boolean) => Promise<void>
  disconnect: () => Promise<void>
  call: (method: Method, params: Dict) => Promise<Dict>
  listen: (cb: (event: Push) => void) => () => void
  window: (cmd: 'minimize' | 'maximize' | 'close') => void
}
declare global {
  interface Window {
    hermes: Bridge
  }
}
export type Bot = {
  id: string
  name: string
  role: number
  color: string
  section: string
  pinned: boolean
  about: string
  preview: string
  members?: string[]
  seats?: Dict[]
  roomRevision?: number
  latestSeq?: number
  handles?: Record<string, string>
  web?: Dict
  webRevision?: number
  meta?: Dict
  revision?: number
  updated?: number
  conversationId?: string
  resolvedId?: string
  defaultProfile?: boolean
}
export type Step = {
  operation?: string
  path?: string
  command?: string
  outcome?: string
  failure?: string
  diff?: string[]
  specific?: string
  brief?: string
  purpose?: string
  id: string
  title: string
  detail?: string
  duration?: number
  done?: boolean
  failed?: boolean
  percent?: number
}
export type AgentMail = {
  kind: 'sent' | 'received' | 'request' | 'reply'
  peer: string
  label?: string
  deliveryId?: string
  processId?: string
}
export type Line = {
  visual?: boolean
  mail?: AgentMail
  // Locally posted messages keep their React key when the owner assigns a different id.
  submissionId?: string
  submissionIds?: string[]
  echoed?: boolean
  delivery?: 'sending' | 'steered' | 'queued' | 'uncertain' | 'failed'

  steps?: Step[]
  choices?: { question: string; answer: string; index: number }[]
  id: string
  side: 'user' | 'bot' | 'note'
  text: string
  name?: string
  live?: boolean
  // The gateway offset counts UTF-16 units, including hidden attachment directives.
  wireText?: string
  streamPaused?: boolean
  // A null delta closes the visible block without advancing Hermes' segment offset.
  streamBoundary?: boolean
  streamBase?: number
  arrivedAt?: number
  segment?: number
  streamTurn?: string
  actor?: string
  requestId?: string
  thread?: string
  reply?: ReplyTarget
  row?: number
  reactions?: Dict[]
  files?: Dict[]
  time?: number
}
export type ReplyTarget = {
  author: 'user' | 'assistant'
  excerpt: string
  message_id: string
  row_id?: number
  thread?: string
  actor?: string
  name?: string
}
export type Prompt = { kind: 'approval' | 'clarify' | 'group'; body: Dict }
export type RoutineReceipt = { id: string; name: string; schedule: string; after: number; anchor?: string }
export type Caption = { side: 'user' | 'bot'; text: string; ms: number }
export type CallNotice = {
  id: string
  at: number
  after: number
  anchor?: string
  duration: string
}
export type Chat = {
  visualTurn?: boolean
  vaultUnavailable?: boolean
  model?: string
  provider?: string
  effort?: string
  pendingPick?: import('./gateway/picker').Pick
  calls?: CallNotice[]
  routines?: RoutineReceipt[]
  sid: string
  lines: Line[]
  busy?: boolean
  steps?: Step[]
  tool?: string
  pendingPurpose?: string
  // Wire cursor for an unshown pre-tool action. Never written to the message cache.
  progressDraft?: Line
  reportSteps?: boolean
  prompt?: Prompt
  error?: string
  cursor?: number
  older?: string | number
  historyId?: string
  paged?: boolean
  previewOnly?: boolean
  cold?: boolean
  turnId?: string
  interimId?: string
  activeInput?: string
  checkMail?: boolean
  generation?: number
  replayEpoch?: string
  sequence?: number
  stopped?: boolean
  prompts?: Prompt[]
  room?: Dict
  unread?: boolean
  loading?: boolean
}
