import type RFB from '@novnc/novnc'
import { ui } from './i18n/index.ts'

// Hermes limits a complete ClientCutText payload to 256 KiB. Account for
// CRLF expansion, the UTF-8 terminator, extension headers and zlib overhead.
const maxBytes = 255 * 1024
type Screen = Pick<
  RFB,
  | 'viewOnly'
  | 'focus'
  | 'sendKey'
  | 'clipboardPasteFrom'
  | '_clipboardServerCapabilitiesActions'
  | '_clipboardServerCapabilitiesFormats'
  | '_sock'
>

export function pasteDesktopText(screen: Screen, value: string | null, shift: boolean) {
  if (screen.viewOnly) return ''
  if (value == null) return ui('无法读取剪贴板或文本过长')
  if (!value || value.includes('\0')) return ui('请先在本机复制纯文本')
  const text = value.replace(/\r\n?/g, '\n')
  if (new TextEncoder().encode(text.replace(/\n/g, '\r\n')).length > maxBytes)
    return ui('文本过长，请分段粘贴')
  // noVNC replaces non-Latin-1 characters with '?' in classic RFB.
  // Never send corrupted text, or synthesize Return on a remote terminal.
  const extended =
    screen._clipboardServerCapabilitiesFormats?.[1] && screen._clipboardServerCapabilitiesActions?.[1 << 27]
  if (!extended && /[^\x00-\xff]/.test(text)) return ui('远程桌面未启用 Unicode 剪贴板，未发送文本')
  try {
    screen.focus()
    // The gateway filters ClientCutText (including noVNC's initial Caps)
    // while we are a spectator. Re-advertise only after acquiring control
    // so TigerVNC can request this UTF-8 payload when the application pastes.
    if (extended) {
      const client = screen.constructor as typeof RFB
      client.messages.extendedClipboardCaps(screen._sock, [1 << 24, 1 << 25, 1 << 26, 1 << 27, 1 << 28], {
        // This helper takes the format bit *index*. UTF-8 text is bit zero.
        0: 0,
      })
    }
    screen.clipboardPasteFrom(text)
    // RFB is ordered: notify the server of the clipboard owner before the
    // shortcut requests the text. Extended clipboard data is supplied on demand.
    screen.sendKey(0xffe3, 'ControlLeft', true)
    try {
      if (shift) screen.sendKey(0xffe1, 'ShiftLeft', true)
      screen.sendKey(shift ? 0x56 : 0x76, 'KeyV')
    } finally {
      if (shift) screen.sendKey(0xffe1, 'ShiftLeft', false)
      screen.sendKey(0xffe3, 'ControlLeft', false)
    }
    return ui('已发送粘贴请求')
  } catch {
    return ui('粘贴失败，请重新连接远程桌面')
  }
}
