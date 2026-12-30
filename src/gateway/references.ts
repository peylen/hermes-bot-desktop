// Mirrors Mentions.reference(). Keep the wire text intact for retries and history.
const reference =
  /@「(技能|插件|群组|例行任务)\s*·\s*([^」\r\n]{1,4096})」|(?<![\w@./-])@skill:([a-zA-Z0-9_][\w./-]{0,254})/gu
export function splitReferences(text: string) {
  const parts: { text: string; kind?: string }[] = []
  let cursor = 0
  for (const match of text.matchAll(reference)) {
    const [raw, kind, content, skill] = match
    const label = skill || content.replace(/\s+\([^()\r\n]+\)$/u, '').trim()
    if (!label) continue
    if (match.index > cursor) parts.push({ text: text.slice(cursor, match.index) })
    parts.push({ kind: kind || '技能', text: label })
    cursor = match.index + raw.length
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) })
  return parts
}
export function referencePreview(text: string) {
  return text.includes('@')
    ? splitReferences(text)
        .map((p) => (p.kind ? '@' + p.text : p.text))
        .join('')
    : text
}
