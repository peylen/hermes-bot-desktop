import type { Channel, Release } from '../electron/releases'
export type UpdateSettings = {
  auto: boolean
  channel: Channel
  skipped: Partial<Record<Channel, string>>
}
export type UpdateState = UpdateSettings & {
  current: string
  phase:
    | 'idle'
    | 'checking'
    | 'current'
    | 'available'
    | 'downloading'
    | 'ready'
    | 'installing'
    | 'skipped'
    | 'failed'
    | 'rollback'
  progress: number
  release?: Release
  issue?: string
  last?: number
  installed: boolean
}
export type UpdateAction = 'status' | 'check' | 'install' | 'skip' | 'reset' | 'preferences'
export type UpdatePreferences = Pick<UpdateSettings, 'auto'>
export function isCheckCommand(text: string) {
  return /^(?:(?:请|請)?(?:帮我|幫我|给我|給我)?)?(?:检查|查看|檢查|查一?下|檢查一下|检查一下)(?:一下)?(?:\s*(?:hermes\s*bot|软件|客户端|应用|軟體|客戶端|應用)(?:的)?)?\s*(?:有无|有没有|是否有|有沒有)?(?:新版本|版本更新|更新)[吧吗嗎。!！?？]*$|^(?:please\s+)?check (?:for )?(?:(?:hermes bot|app|client) )?updates?[.!?]?$/i.test(
    text.trim(),
  )
}
