import { locale } from '../i18n/index.ts'
import { cardHint, wantsVisual } from './visual.ts'
import { activityGuidance } from './activity.ts'
import type { Bot } from '../types'
import { conversationalText } from './replies.ts'
export function handle(b: Bot, bot: Bot, bots: Bot[]) {
  if (b.members) return b.handles?.[bot.id] || bot.id
  return bot.id === 'default' && !bots.some((x) => x.id.toLowerCase() === 'hermes') ? 'hermes' : bot.id
}
export function promptExtras(
  b: Bot,
  bots: Bot[],
  text: string,
  natural: boolean,
  smart = false,
  visual = false,
) {
  const normal = natural ? conversationalText(text) : {}
  const withStatus =
    (normal.api_text || text) +
    (locale === 'en'
      ? '\n\n[Activity] Run tools silently. Only share meaningful results, material changes or requests for user input. Never expose private data or reasoning.'
      : locale === 'zh-TW'
        ? '\n\n[工作狀態] 直接使用工具，省略操作預告和重試過程。僅在取得階段成果、出現重大變化或需要使用者決定時簡短告知。勿顯示隱私或內部推理。'
        : activityGuidance)
  let base =
    smart && !b.members && text.trim() && !/^\s*\//.test(text) && withStatus.length <= 1_000_000
      ? { api_text: withStatus }
      : normal
  if (!b.members && text.trim() && wantsVisual(text, visual)) {
    const api_text = (base.api_text || text) + cardHint(text)
    if (api_text.length <= 1_000_000) base = { api_text }
  }
  if (!text.includes('@') || /^\s*\//.test(text)) return base
  const words = new Set(Array.from(text.matchAll(/(?:^|[^\w@./])@([\w-]+)(?![\w:-])/g), (m) => m[1]))
  const refs = bots
    .filter(
      (x) =>
        !x.members && x.id !== b.id && words.has(handle(b, x, bots)) && !['diff', 'staged'].includes(x.id),
    )
    .map((x) => '@' + handle(b, x, bots) + ' = agent profile ' + JSON.stringify(x.id))
  if (!refs.length) return base
  const api_text =
    (base.api_text || text) +
    '\n\n[提及的智能体] ' +
    refs.join('，') +
    '。仅在用户要求联系时，用 message_agent 概括并发送必要信息。工具不可用时请说明，勿声称已发送。'
  return api_text.length <= 1000000 ? { api_text } : base
}
