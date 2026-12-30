import { ui } from '../i18n/index.ts'
import type { SettingField } from './settings'
export type Snapshot = { id: string; name: string; fields: SettingField[] }
export type Changes = Record<string, SettingField['value']>
export type Common = SettingField & { mixed: boolean }
// Only edit the intersection. Every write must use that profile's own original values.
export function commonFields(records: Snapshot[]): Common[] {
  const maps = records.map((r) => new Map(r.fields.map((f) => [f.key, f])))
  const result: Common[] = []
  for (const field of records[0]?.fields || []) {
    const rows = maps.map((m) => m.get(field.key))
    if (rows.some((r) => !r || r.type !== field.type)) continue
    const sets = rows
      .map((r) => r?.options)
      .filter((x): x is NonNullable<SettingField['options']> => !!x?.length)
    const options = sets[0]?.filter((v) => sets.every((s) => s.includes(v)))
    if (options && !options.length) continue
    result.push({ ...field, options, mixed: rows.some((r) => r?.value !== field.value) })
  }
  return result
}
export function planChanges(records: Snapshot[], draft: Changes) {
  const keys = Object.keys(draft)
  const fields = commonFields(records)
  for (const key of keys) {
    const f = fields.find((x) => x.key === key)
    if (
      !f ||
      typeof draft[key] !== typeof f.value ||
      (f.options?.length && !f.options.includes(draft[key] as string | number))
    )
      throw Error(ui('请核对各智能体支持的设置与选项'))
  }
  return records
    .map((row) => ({
      ...row,
      changes: row.fields
        .filter((f) => Object.hasOwn(draft, f.key) && draft[f.key] !== f.value)
        .map((f) => ({ ...f, next: draft[f.key] })),
    }))
    .filter((r) => r.changes.length)
}
export async function readProfiles<T>(
  ids: string[],
  fetch: (id: string) => Promise<T>,
  alive: () => boolean,
) {
  const out = new Map<string, T>()
  let index = 0
  async function read() {
    while (alive() && index < ids.length) {
      const id = ids[index++]
      try {
        out.set(id, await fetch(id))
      } catch {}
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, ids.length) }, read))
  return out
}
type Provider = {
  slug: string
  name?: string
  authenticated?: boolean
  models: string[]
  unavailable_models?: string[]
}
export function commonModels(catalogs: Provider[][]) {
  const allowed = catalogs.map(
    (providers) =>
      new Map(
        providers
          .filter((p) => p?.slug && p.authenticated !== false && Array.isArray(p.models))
          .map((p) => [
            p.slug,
            new Set(p.models.filter((m) => typeof m === 'string' && !p.unavailable_models?.includes(m))),
          ]),
      ),
  )
  return (catalogs[0] || []).flatMap((p) => {
    if (!p?.slug || !Array.isArray(p.models)) return []
    const models = p.models.filter((m) => allowed.every((catalog) => catalog.get(p.slug)?.has(m)))
    return models.length ? [{ ...p, models }] : []
  })
}
