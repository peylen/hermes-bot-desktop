import { ui } from '../i18n/index.ts'
import type { Workspace } from './model'
import type { Bot } from '../types'
import { pref, savePref } from '../desktopPrefs'
import {
  type SettingCard,
  type SettingIntent,
  localSetting,
  rules,
  changeText,
  parseSetting,
} from './settingActions'
import type { AgentSection } from './settings'

export class SettingsController {
  private cards = new Map<string, SettingCard>()
  constructor(private w: Workspace) {}
  section?: { bot: string; tab: AgentSection }
  card(id: string) {
    const item = this.cards.get(id)
    if (item && item.sid === this.w.chats[id]?.sid) return item
  }
  private open(bot: Bot, request: SettingIntent, question?: string) {
    const chat = this.w.chats[bot.id]
    if (bot.members || !chat?.sid || chat.loading || this.w.vaultFor(bot.id)) return
    if (this.card(bot.id)?.pending) return
    const card: SettingCard = {
      ...request,
      id: crypto.randomUUID(),
      sid: chat.sid,
      after: chat.lines.length,
      question,
    }
    this.cards.set(bot.id, card)
    this.w.emit()
    return card
  }
  forget(id: string) {
    this.cards.delete(id)
    if (this.section?.bot === id) this.section = undefined
  }
  close(id: string) {
    if (!this.card(id)?.pending) this.cards.delete(id)
    this.w.emit()
  }
  // Only the local composer can execute a direct change. A model tool may
  // present a proposed change for review, never execute arbitrary preferences.
  command(bot: Bot, text: string) {
    const prior = this.card(bot.id)
    if (
      prior &&
      /^(关闭|收起|退出)(?:这个|当前|通知|本机|智能体)?(?:设置|设置面板|面板)[。！!]?$/.test(text)
    ) {
      if (prior.pending) throw Error(ui('设置正在保存，请稍后再试'))
      this.close(bot.id)
      return true
    }
    const request = localSetting(text)
    if (!request) return false
    const card = this.open(bot, request, text)
    if (!card) throw Error(ui('设置正在保存，请稍后再试'))
    if (card.change) void this.apply(bot, card)
    return true
  }
  offer(profile: string, sid: string, request: unknown) {
    const card = request as SettingIntent
    const intent = card && parseSetting({ panel: card.panel, section: card.section, ...card.change })
    const bot = this.w.bot
    if (
      !intent ||
      !bot ||
      this.w.demo ||
      bot.id !== profile ||
      this.w.chat.sid !== sid ||
      this.w.chat.stopped ||
      this.w.chat.prompt
    )
      return false
    return !!this.open(bot, intent)
  }
  async apply(bot: Bot, card: SettingCard, undo = false) {
    const change = undo ? card.undo : card.change
    if (!change || this.card(bot.id) !== card || card.pending || this.w.vaultFor(bot.id)) return
    const { key, value } = change
    const rule = rules[key]
    const expected = undo ? card.change?.value : undefined
    card.pending = true
    card.error = undefined
    card.message = undefined
    this.w.emit()
    try {
      let before: string
      const stale = () => {
        throw Error('设置已在别处更改，请核对后再操作。')
      }
      if (rule.panel === 'agent') {
        if (this.w.demo) throw Error('登录 Hermes 后才能修改智能体设置。')
        const fields = await window.hermes.agentFields(bot.id)
        const field = fields.find((x) => x.key === key)
        if (!field || (rule.values ? !field.options?.includes(value) : field.type !== 'boolean'))
          throw Error('当前网关不支持这项修改。')
        if (this.card(bot.id) !== card || !this.w.active) return
        before = field.value === true ? 'on' : field.value === false ? 'off' : String(field.value)
        if (expected !== undefined && before !== expected) stale()
        if (before !== value) {
          const next = rule.values ? value : value === 'on'
          const saved = await window.hermes.agentFields(bot.id, [{ ...field, next }])
          if (!saved.some((x) => x.key === key && x.value === next))
            throw Error('网关尚未确认修改，请重新查看。')
        }
      } else {
        before = pref(key, rule.initial)
        if (expected !== undefined && before !== expected) stale()
        if (before !== value) {
          savePref(key, value)
          if (key === 'theme') window.dispatchEvent(new Event('bot-theme'))
          if (pref(key) !== value) throw Error('本机未能保存设置。')
        }
      }
      card.undo = undo || before === value ? undefined : { key, value: before }
      card.message = undo
        ? '已撤销修改'
        : before === value
          ? '当前已是该设置'
          : ui('已') + changeText(key, value)
    } catch (e) {
      card.error = e instanceof Error ? e.message : '未能保存设置，请检查连接和权限。'
      if (undo) card.undo = undefined
    } finally {
      card.pending = false
      this.w.emit()
    }
  }
}
