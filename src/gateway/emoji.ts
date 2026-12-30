// Some model/tool strings mix real emoji with JSON escape sequences.
// Decode only emoji code points, never arbitrary text, paths or control characters.
const escaped = /\\{1,2}u(?:\{([0-9a-f]{1,6})\}|(d[89ab][0-9a-f]{2})\\{1,2}u(d[c-f][0-9a-f]{2})|([0-9a-f]{4}))/gi
export function emojiText(text: string) {
  if (!text?.includes('\\u')) return text
  return text.replace(escaped, (raw, braced, high, low, bmp) => {
    const value = high
      ? 0x10000 + ((parseInt(high, 16) - 0xd800) << 10) + parseInt(low, 16) - 0xdc00
      : parseInt(braced ?? bmp, 16)
    if (value > 0x10ffff) return raw
    const symbol = String.fromCodePoint(value)
    return /[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\uFE0E\uFE0F\u200D\u20E3]/u.test(
      symbol,
    )
      ? symbol
      : raw
  })
}
