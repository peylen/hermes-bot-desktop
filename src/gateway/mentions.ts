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
      ? '\n\n[Activity] If giving a tool progress update, keep it brief, in the user’s language. Never expose private data or reasoning.'
      : locale === 'zh-TW'
        ? '\n\n[工作狀態] 僅限進度短句，已確認的成果可先回覆。工具執行前可用使用者的語言簡短說明正在做什麼，不顯示隱私、內部推理或未完成的結果。'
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
