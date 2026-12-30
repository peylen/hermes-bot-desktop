import { ui } from '../i18n/index.ts'
import type { Dict } from '../types'
export const efforts = {
  none: ['关闭', '不使用额外推理'],
  minimal: ['最低', '适合简单指令'],
  low: ['低', '优先响应速度'],
  medium: ['中', '兼顾速度和分析深度'],
  high: ['高', '适合复杂分析与编程'],
  xhigh: ['极高', '适合多步骤任务'],
  max: ['最高', '耗时和用量可能增加'],
  ultra: ['超高', '耗时和用量可能增加'],
  persistent: ['持续推理', '跨步骤保留推理状态'],
}
export type Effort = keyof typeof efforts
export type ModelChoice = { model: string; provider: string; name: string; caps?: Dict }
export type Pick = { key: 'model'; model: string; provider: string } | { key: 'reasoning'; value: Effort }
export function validRoute(id: unknown): id is string {
  return typeof id === 'string' && /^[^\s\u0000-\u001f\-\u2012-\u2015][^\s\u0000-\u001f]{0,511}$/u.test(id)
}
export function modelChoices(catalog: Dict): ModelChoice[] {
  const seen = new Set<string>(),
    rows: ModelChoice[] = []
  for (const p of Array.isArray(catalog?.providers) ? catalog.providers : []) {
    if (!validRoute(p?.slug) || p.authenticated === false || !Array.isArray(p.models)) continue
    const excluded = new Set(Array.isArray(p.unavailable_models) ? p.unavailable_models : [])
    for (const model of p.models) {
      const k = p.slug + '\n' + model
      if (!validRoute(model) || seen.has(k) || excluded.has(model)) continue
      seen.add(k)
      rows.push({
        provider: p.slug,
        name: typeof p.name === 'string' ? p.name : p.slug,
        model,
        caps: p.capabilities?.[model],
      })
    }
  }
  return rows
}
export function levels(caps?: Dict) {
  if (caps?.reasoning === false) return []
  const declared = Array.isArray(caps?.reasoning_efforts) ? caps.reasoning_efforts : []
  return (Object.keys(efforts) as Effort[]).filter((x) => {
    if (x === 'none') return caps?.can_disable_reasoning !== false
    if (x === 'persistent') return !!caps?.persistent_reasoning
    return declared.length ? declared.includes(x) : true
  })
}
// Match Hermes' pickerModelMutation format exactly so the shared adapter can
// route it to session.mutate. A model pick must never persist profile defaults.
export function switchParams(profile: string, sid: string, target: Pick, confirmed = false) {
  if (
    typeof profile !== 'string' ||
    !profile ||
    typeof sid !== 'string' ||
    !sid.trim() ||
    profile.startsWith('room:')
  )
    throw Error(ui('请先打开单独的智能体会话'))
  const base = { profile, session_id: sid, key: target.key }
  if (target.key === 'reasoning' && Object.hasOwn(efforts, target.value))
    return { ...base, value: target.value, scope: 'session' }
  if (target.key === 'model' && validRoute(target.provider) && validRoute(target.model))
    return {
      ...base,
      value: target.model + ' --provider ' + target.provider + ' --session',
      ...(confirmed ? { confirm_expensive_model: true } : {}),
    }
  throw Error(ui('无效的模型或推理强度'))
}
export function sessionInfo(info: Dict = {}) {
  return {
    ...(typeof info.model === 'string' && info.model ? { model: info.model } : {}),
    ...(typeof info.provider === 'string' && info.provider ? { provider: info.provider } : {}),
    ...(typeof info.reasoning_effort === 'string' || info.reasoning_effort_wire
      ? { effort: info.reasoning_effort_wire || info.reasoning_effort || '' }
      : {}),
  }
}
