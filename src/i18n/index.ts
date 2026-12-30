import messages from './messages.json' with { type: 'json' }

export type Locale = 'zh-CN' | 'zh-TW' | 'en'
export type Language = 'system' | Locale
export const isLocale = (value: unknown): value is Locale =>
  value === 'zh-CN' || value === 'zh-TW' || value === 'en'

// Prefer Windows display languages over the regional date/number format.
// An explicit script is more specific than the region, e.g. zh-Hans-HK.
export function resolveLocale(preference: unknown, languages: readonly string[]): Locale {
  if (isLocale(preference)) return preference
  for (const raw of languages) {
    const tag = raw
      .toLowerCase()
      .replaceAll('_', '-')
      .split(/-u-|-x-/)[0]
    if (/^en(?:-|$)/.test(tag)) return 'en'
    if (!/^(?:zh|yue|cmn)(?:-|$)/.test(tag)) continue
    if (/(?:^|-)(?:hans|chs)(?:-|$)/.test(tag)) return 'zh-CN'
    return /^(?:yue)(?:-|$)|-(?:hant|cht|tw|mo|hk)(?:-|$)/.test(tag) ? 'zh-TW' : 'zh-CN'
  }
  return 'en'
}

export let locale: Locale = 'zh-CN'
export let collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
export let compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
export function activateLocale(value: Locale) {
  if (typeof document !== 'undefined') document.documentElement.lang = value
  if (locale === value) return
  locale = value
  collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' })
  compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
}

// Source strings stay stable for settings, RPC values and filter IDs.
// Only translate UI-owned strings. Interpolate names, file paths and numbers last.
const catalog: Readonly<Record<string, readonly string[]>> = messages
export function variants(source: string): readonly string[] {
  return Object.hasOwn(catalog, source) ? catalog[source] : []
}
export function ui(source: string, ...values: (string | number)[]): string {
  const result =
    locale === 'zh-CN' || !Object.hasOwn(catalog, source) ? source : catalog[source][locale === 'en' ? 0 : 1]
  return values.length ? result.replace(/\{(\d+)\}/g, (key, index) => String(values[+index] ?? key)) : result
}
export function fieldLabel(label: string) {
  const i = label.indexOf(' · ')
  return i < 0 ? ui(label) : label.slice(0, i + 3) + ui(label.slice(i + 3))
}
export function weekday(day: number) {
  return new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(
    Date.UTC(2023, 0, 1 + day),
  )
}
