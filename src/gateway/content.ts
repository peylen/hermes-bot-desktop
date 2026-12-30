import type { Dict, Line, Step } from '../types'

export function kind(file: Dict) {
  const ext = String(file.name || '')
    .toLowerCase()
    .split('.')
    .pop()!
  const mime = String(file.mime || file.mime_type || '')
    .toLowerCase()
    .split(';')[0]
  if (/^(png|jpe?g|webp|gif|bmp|avif)$/.test(ext) || /^image\/(png|jpeg|webp|gif|avif|bmp)$/.test(mime))
    return 'image'
  if (/^(mp3|m4a|ogg|flac|wav|aac|opus)$/.test(ext) || mime.startsWith('audio/')) return 'audio'
  if (/^(mp4|mov|webm|m4v|mkv|ogv)$/.test(ext) || mime.startsWith('video/')) return 'video'
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf'
  if (/^(csv|tsv|xlsx)$/.test(ext)) return 'sheet'
  if (/^(zip|tar|xz|gz|bz2|7z|rar)$/.test(ext)) return 'archive'
  if (
    /^(md|markdown|txt|json|jsonl|xml|html?|css|js|mjs|py|sh|tsx?|jsx|sql|log|ya?ml|ini|toml|rs|c|cpp|java|go|svg)$/.test(
      ext,
    ) ||
    mime.startsWith('text/')
  )
    return 'text'
  return 'file'
}
export function nameOf(path: string) {
  return path.split(/[\\/]/).pop() || '附件'
}
function reference(raw: string) {
  let ref = raw.trim().replace(/^["'\x60]|["'\x60]$/g, '')
  if (/^(?:#media:|sandbox:|file:)/i.test(ref)) {
    try {
      ref = decodeURIComponent(ref.replace(/^(?:#media:|sandbox:|file:\/\/)/i, ''))
    } catch {
      return
    }
  }
  if (!ref || ref.length > 4096 || /[\x00-\x1f]|^[a-z][a-z+.-]+:|^[/\\]{2}/i.test(ref)) return
  return ref
}
// Only explicit Hermes delivery markers become downloads. Do not interpret examples in fenced code.
const markers = ['media:', '@file:', '@image:', '::preview{']
export function pendingMarker(row: string) {
  const start = row.trimStart().toLowerCase()
  if (!start) return false
  return markers.some((prefix) => prefix.startsWith(start) || start.startsWith(prefix))
}
export function delivered(text: string, entries?: unknown, refs?: unknown, streaming = false) {
  const files: Dict[] = []
  function add(entry: Dict | string, markerRow?: number) {
    const obj = typeof entry === 'string' ? { path: entry } : entry
    if (!obj) return false
    const raw = obj.path || obj.ref_path || obj.file_path
    const path = typeof raw === 'string' ? reference(raw.replace(/^@(?:image|file):/i, '')) : undefined
    if (!path && !obj.name) return false
    const name = String(obj.name || nameOf(path!))
    let file = files.find((x) => (path ? x.path === path : !x.path && x.name === name))
    if (!file) {
      file = {
        name,
        path,
        size: obj.size ?? obj.size_bytes,
        mime: obj.mime || obj.mime_type,
        thumb: obj.thumbnail_data_url ?? obj.thumb,
        ...(obj.created_at ? { created_at: obj.created_at } : {}),
      }
      files.push(file)
    }
    if (markerRow != null) file.markerRow ??= markerRow
    return true
  }
  for (const list of [entries, refs]) if (Array.isArray(list)) list.forEach((entry) => add(entry))
  const tail = streaming ? text.slice(text.lastIndexOf('\n') + 1) : ''
  if (!/(::preview|MEDIA:|@file:|@image:|]\()/i.test(text) && !pendingMarker(tail))
    return { text, files: files.length ? files : undefined }
  let fence = '',
    inCard = false
  const rows = text.split(/\r?\n/).map((row, index, all) => {
    // A data cell must never be interpreted as a request to download a file.
    if (!fence && (inCard || (!row.includes('\x60') && /<h-card\b/i.test(row)))) {
      inCard = row.toLowerCase().lastIndexOf('<h-card') >= row.toLowerCase().lastIndexOf('</h-card>')
      return row
    }
    const mark = row.match(/^ {0,3}(\x60{3,}|~{3,})/)?.[1]
    if (mark) {
      if (!fence) fence = mark
      else if (mark.startsWith(fence) && row.trim() === mark) fence = ''
      return row
    }
    if (fence || /^(?: {4}|\t)/.test(row)) return row
    if (streaming && index === all.length - 1) {
      if (pendingMarker(row) && !/^::preview\{.*\}\s*$/i.test(row.trim())) return ''
      row = row.replace(
        /!?\[[^\]\n]*\]\((?:sandbox:\/|#media:|file:\/\/|\/workspace\/|\/mnt\/data\/|\/tmp\/|attachments\/|\.\/)[^)\n]*$/i,
        '',
      )
    }
    const hit = row.trim().match(/^(?:MEDIA:|@(?:file|image):)\s*(.+)$/i)
    if (hit && add(hit[1], index)) return ''
    const page = row.trim().match(/^::preview\{\s*file="([^"\n]+\.html?)"\s*\}$/i)
    if (page && add(page[1], index)) return ''
    if (row.includes('\x60')) return row
    return row.replace(
      /!?\[([^\]\n]*)\]\(((?:sandbox:\/|#media:|file:\/\/|\/workspace\/|\/mnt\/data\/|\/tmp\/|attachments\/|\.\/)[^)\n]+)\)/gi,
      (token, label, path) => {
        const ref = reference(path)
        if (!ref || !add(ref, row.trim() === token ? index : undefined)) return token
        if (label && kind({ name: ref }) === 'image') files.find((f) => f.path === ref)!.title = label
        return ''
      },
    )
  })
  const body = rows.join('\n')
  const clean = body.trim()
  if (files.length) {
    const leading = body.length - body.trimStart().length
    let offset = 0
    const positions = rows.map((row) => {
      const start = offset
      offset += row.length + 1
      return start
    })
    for (const file of files)
      if (file.markerRow != null) {
        file.afterText = Math.min(clean.length, Math.max(0, positions[file.markerRow] - leading))
        delete file.markerRow
      }
    files.sort((a, b) => (a.afterText ?? clean.length) - (b.afterText ?? clean.length))
  }
  return { text: clean, files: files.length ? files : undefined }
}
export function finished(steps?: Step[]) {
  return steps?.length ? steps.map((s) => ({ ...s, done: true })) : undefined
}
export function questions(a: Dict): Dict[] {
  return a.questions?.length
    ? a.questions
    : [
        {
          qid: a.prompt_id || a.request_id || 'question',
          question: a.question || a.text,
          choices: a.choices,
          multi_select: a.multi_select,
        },
      ]
}
function bare(value: string) {
  return value.replace(/\s*\(Recommended\)$/, '').trim()
}
export function clarifyAnswers(qs: Dict[], values: Dict, extra: Dict) {
  return Object.fromEntries(
    qs.map((q) => {
      const raw = values[q.qid]
      if (q.multi_select && q.choices?.length) {
        const picks = (Array.isArray(raw) ? raw : []).map(bare)
        const typed = extra[q.qid]?.trim()
        if (typed) picks.push(typed)
        return [q.qid, picks.length ? JSON.stringify(picks) : '']
      }
      return [q.qid, bare(raw || '')]
    }),
  )
}
export function answered(a: Dict, answers: Dict): Line['choices'] {
  return questions(a).map((q) => {
    const value = String(answers[q.qid] ?? '')
    let answer = value
    if (q.multi_select)
      try {
        const items = JSON.parse(value)
        if (Array.isArray(items)) answer = items.join('、')
      } catch {}
    return {
      question: q.question,
      answer,
      index: q.choices?.findIndex((choice: string) => bare(choice) === value) ?? -1,
    }
  })
}
