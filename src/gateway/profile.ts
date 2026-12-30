import type { Bot, Dict } from '../types'
// Follow Hermes Desktop's labels.ts slugifyProfileName. IDs are ASCII; the display title is Unicode.
export function profileId(name: string, ids: string[]) {
  const base =
    name
      .trim()
      .normalize('NFC')
      .replace(/[\p{L}\p{N}]/gu, (ch) => {
        const folded = ch.normalize('NFKD').replace(/\p{M}+/gu, '')
        return /^[a-z0-9]+$/i.test(folded) ? folded : '-u' + ch.codePointAt(0)!.toString(16) + '-'
      })
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^[-_]+|-+$/g, '') || 'bot'
  const cap = (n: number) => {
    const clipped = base.slice(0, n)
    const at = clipped.lastIndexOf('-')
    return base.length > n && base[n] !== '-' && at > 0 ? clipped.slice(0, at) : clipped.replace(/-+$/, '')
  }
  const taken = new Set(['hermes', 'default', 'test', 'tmp', 'root', 'sudo', ...ids.map((id) => id.toLowerCase())])
  let slug = cap(64)
  for (let i = 2; taken.has(slug); i++) {
    const tail = '-' + i
    slug = cap(64 - tail.length) + tail
  }
  return slug
}
export function needsTitle(b: Bot) {
  return !b.members && !!b.meta?.name && !b.web?.title && b.name !== b.id
}
export function appearance(bot: Bot, localKey: string, writeTitle: boolean) {
  const { name, about, color, role, pinned, section } = bot
  const meta = { ...bot.meta, name, about, color, role, pinned, section }
  const ui_meta: Dict = { [localKey]: meta }
  const rev: Dict = { [localKey]: bot.revision ?? 0 }
  if (writeTitle) {
    ui_meta['hermes-bots'] = { ...bot.web, title: name }
    rev['hermes-bots'] = bot.webRevision ?? 0
  }
  return { ui_meta, ...(bot.revision != null ? { ui_meta_expected_revisions: rev } : {}) }
}
export type Section = 'skills' | 'toolsets' | 'mcp_servers'
export function configChanges(initial: Dict, current: Dict) {
  const payload: Dict = {}
  if (current.soul !== initial.soul) payload.soul = current.soul
  if (current.model.default !== initial.model.default || current.model.provider !== initial.model.provider) {
    payload.model = current.model.default.trim()
    payload.provider = current.model.provider.trim()
  }
  for (const key of ['skills', 'toolsets', 'mcp_servers'] as Section[]) {
    const items: Dict[] = current[key] || []
    if (!items.some((x, i) => x.enabled !== initial[key][i].enabled)) continue
    const enabled = items.filter((x) => x.enabled).map((x) => x.name)
    if (key === 'skills') payload.disabled_skills = items.filter((x) => !x.enabled).map((x) => x.name)
    if (key === 'toolsets') payload.enabled_toolsets = enabled.length === items.length ? [] : enabled
    if (key === 'mcp_servers') payload.enabled_mcp_servers = enabled
  }
  return payload
}
