import { createContext } from 'react'

export const LightTheme = createContext(false)
export const lightColors = [
  '#000000',
  '#a06b39',
  '#fb2b3e',
  '#fd690f',
  '#f59312',
  '#14c16f',
  '#13b7a2',
  '#1e86fc',
  '#8f59f9',
  '#f93498',
  '#959595',
]

// The palette is stored in its original form in Hermes. Theme changes never write to profiles.
export const colors = [
  '#fafafa',
  '#a5744b',
  '#ff314c',
  '#ff6900',
  '#ffa413',
  '#0bc572',
  '#08bca7',
  '#2588ff',
  '#9866ff',
  '#f52894',
  '#888888',
]
export function paint(color: string) {
  const key = color.toLowerCase()
  const index = colors.indexOf(key)
  if (index !== -1) return 'light-dark(' + lightColors[index] + ', ' + key + ')'
  if (key === '#ffffff' || key === '#000000') return 'light-dark(#000,#fafafa)'
  return color
}
