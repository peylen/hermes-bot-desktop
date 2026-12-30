export function pref(key: string, fallback = '') {
  return localStorage.getItem('hermesbot.' + key) ?? fallback
}
export function savePref(key: string, value: string) {
  localStorage.setItem('hermesbot.' + key, value)
  window.dispatchEvent(new Event('desktop-prefs'))
}
export const enabled = (key: string, defaultOn = true) => pref(key, defaultOn ? 'on' : 'off') === 'on'
export function updateAppearance() {
  const root = document.documentElement
  const size = Number(pref('font', '15'))
  root.style.setProperty('--chat-font', ([13, 14, 15, 16, 17, 18].includes(size) ? size : 15) + 'px')
  root.dataset.spacing = pref('spacing', 'normal')
  root.dataset.motion = pref('motion', 'system')
  root.dataset.avatars = pref('avatars', 'on')
  root.dataset.previews = pref('previews', 'on')
  const factor = Number(pref('zoom', '100'))
  window.hermes.zoom(Number.isFinite(factor) ? Math.min(140, Math.max(80, factor)) / 100 : 1)
}
export function microphone(constraints: MediaStreamConstraints) {
  const audio = constraints.audio
  const device = pref('microphone')
  if (!device || !audio) return navigator.mediaDevices.getUserMedia(constraints)
  return navigator.mediaDevices.getUserMedia({
    ...constraints,
    audio: { ...(typeof audio === 'object' ? audio : {}), deviceId: { ideal: device } },
  })
}
export const commands = {
  search: ['搜索', 'Ctrl+K'],
  create: ['新建 Bot', 'Ctrl+N'],
  group: ['创建群聊', 'Ctrl+Shift+N'],
  settings: ['设置', 'Ctrl+,'],
  help: ['键盘快捷键', 'Ctrl+/'],
  read: ['标为未读或已读', 'Ctrl+Shift+U'],
  focus: ['聚焦输入框', 'Ctrl+L'],
  sidebar: ['紧凑侧边栏', 'Ctrl+B'],
  details: ['详情', 'Ctrl+Alt+B'],
  apps: ['连接应用', 'Ctrl+Shift+M'],
  skills: ['技能', 'Ctrl+Shift+W'],
  previous: ['上一个 Bot', 'Alt+ArrowUp'],
  next: ['下一个 Bot', 'Alt+ArrowDown'],
  fullscreen: ['全屏', 'F11'],
} as const
export type Command = keyof typeof commands
export const shortcut = (id: Command) => pref('shortcut.' + id, commands[id][1])
export function chord(e: KeyboardEvent) {
  const key = e.key.length === 1 ? e.key.toUpperCase() : e.key
  return [e.ctrlKey ? 'Ctrl' : '', e.altKey ? 'Alt' : '', e.shiftKey ? 'Shift' : '', key]
    .filter(Boolean)
    .join('+')
}
export function matchKey(e: KeyboardEvent) {
  const keys = chord(e)
  return (Object.keys(commands) as Command[]).find((id) => shortcut(id) === keys)
}
