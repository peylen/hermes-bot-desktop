import { ui } from './i18n/index.ts'
import type { Dict } from './types'
// Minimal host API for Hermes' upstream live transports. One owner per call, never ambient.
export type OwnerScope = { profile: string; call: string }
export type ProfileScope = OwnerScope
export type ResolvedOwner = OwnerScope
export const ownerScoped = (owner?: OwnerScope) => owner ?? { profile: '', call: '' }
export const resolveOwnerNow = ownerScoped,
  profileScoped = ownerScoped,
  capabilityScoped = ownerScoped
type Request = { path: string; body?: Dict; method?: string; timeoutMs?: number }
export function hermesApiAs<T>(owner: OwnerScope, req: Request): Promise<T> {
  const route = req.path.replace('/api/audio/voice-live/', '')
  if (!owner.profile || !['status', 'session', 'release'].includes(route)) throw Error(ui('语音请求无效'))
  return window.hermes.live(route, owner.profile, owner.call, req.body || {}) as Promise<T>
}
export function hermesApi<T>(req: OwnerScope & Request) {
  return hermesApiAs<T>(req, req)
}
export const hermesApiFresh = hermesApi
export type VoiceStopPhraseConfig = { mode: 'disabled' | 'default' } | { mode: 'custom'; phrases: string[] }
export const $voiceStopPhraseConfig = {
  get: (): VoiceStopPhraseConfig => {
    const mode = localStorage.getItem('hermesbot.stopMode')
    const phrases = (localStorage.getItem('hermesbot.stopWords') || '')
      .split(/[,，\n]/)
      .map((x) => x.trim())
      .filter(Boolean)
    return mode === 'custom' && phrases.length
      ? { mode, phrases }
      : { mode: mode === 'disabled' ? 'disabled' : 'default' }
  },
}
