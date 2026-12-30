import { createContext, useContext } from 'react'
import { Globe2 } from 'lucide-react'
import { Dropdown } from './Dropdown'
import { pref, savePref } from './desktopPrefs'
import { activateLocale, isLocale, locale, resolveLocale, ui } from './i18n/index'

export const LanguageContext = createContext(locale)
export const useLanguage = () => useContext(LanguageContext)
let languages: string[] = []
export function syncLanguage(next?: string[]) {
  const initial = languages.length === 0
  if (next) languages = next
  const resolved = resolveLocale(pref('language'), languages)
  const changed = resolved !== locale
  activateLocale(resolved)
  if (changed || initial) window.hermes.setLanguage(resolved)
}

export function LanguagePicker({ login = false }: { login?: boolean }) {
  const choice = pref('language')
  return (
    <Dropdown
      className={login ? 'loginLanguage' : 'settingLanguage'}
      label={ui('界面语言')}
      side={login ? 'top' : 'bottom'}
      value={isLocale(choice) ? choice : 'system'}
      items={[
        { value: 'system', label: ui('跟随系统语言') },
        { value: 'zh-CN', label: '简体中文' },
        { value: 'zh-TW', label: '繁體中文' },
        { value: 'en', label: 'English' },
      ].map((item) => (login ? { ...item, icon: <Globe2 size={15} strokeWidth={1.7} /> } : item))}
      onChange={(value) => savePref('language', value)}
    />
  )
}
