import { ui } from './i18n/index.ts'
import { useEffect, useState } from 'react'
import type { Workspace } from './gateway/model'
import type { Bot, Dict, Line } from './types'
import { kind } from './gateway/content'

export function previewOrigin(source?: Element | null) {
  const box = source?.closest('.shell')?.querySelector('main')?.getBoundingClientRect()
  if (!box || !box.width || !box.height || !source) return '50% 55%'
  const rect = source.getBoundingClientRect()
  const pct = (n: number) => Math.min(100, Math.max(0, n * 100)) + '%'
  return (
    pct((rect.left + rect.width / 2 - box.left) / box.width) +
    ' ' +
    pct((rect.top + rect.height / 2 - box.top) / box.height)
  )
}
export type OpenFile = { line: Line; file: Dict; autoplay?: boolean; origin?: string }
export type PreviewFile =
  OpenFile | { line?: never; file: Dict & { local: File }; autoplay?: boolean; origin?: string }
const mime: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  wav: 'audio/wav',
  pdf: 'application/pdf',
}
const cache = new WeakMap<Dict, Promise<Blob>>()
export function canRead(w: Workspace, b: Bot, f: Dict) {
  return (
    f.local instanceof Blob ||
    (!w.demo && (b.members ? f.attachment_id && f.event_id && w.can('groups.attachment.download') : !!f.path))
  )
}
async function fetchFile(w: Workspace, b: Bot, f: Dict) {
  if (f.local instanceof Blob) return f.local
  if (!canRead(w, b, f)) throw Error(ui('此附件没有可用的下载地址'))
  const ext = String(f.name).toLowerCase().split('.').pop()!
  const type =
    mime[ext] || (/^(?:video|audio|image)\/[\w.+-]+$/.test(f.mime) ? f.mime : 'application/octet-stream')
  if (b.members) {
    const data = await w.rpc('groups.attachment.download', {
      room_id: b.id.slice(5),
      event_id: f.event_id,
      attachment_id: f.attachment_id,
    })
    const binary = atob(data.data_base64)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
    return new Blob([bytes], { type })
  }
  const bytes = await window.hermes.attachment(b.id, w.chats[b.id].sid, f.path)
  return new Blob([new Uint8Array(bytes)], { type })
}
// Keep a slot for foreground previews while the library prepares its three posters.
let readers = 0
const waiting: Array<() => void> = []
async function limitedRead(w: Workspace, b: Bot, f: Dict, background: boolean) {
  if (f.local instanceof Blob) return f.local
  const sid = w.chats[b.id]?.sid
  if (readers >= 4)
    await new Promise<void>((resolve) => {
      if (background) waiting.push(resolve)
      else waiting.unshift(resolve)
    })
  else readers++
  try {
    if (!w.active || !sid || sid !== w.chats[b.id]?.sid) throw Error(ui('会话已切换'))
    return await fetchFile(w, b, f)
  } finally {
    const next = waiting.shift()
    if (next) next()
    else readers--
  }
}
export function readFile(w: Workspace, b: Bot, f: Dict, transient = false) {
  let task = cache.get(f)
  if (!task) {
    task = limitedRead(w, b, f, transient)
    cache.set(f, task)
    task.then(
      (blob) => {
        if (transient || blob.size > 4 * 1024 * 1024) cache.delete(f)
      },
      () => cache.delete(f),
    )
  }
  return task
}
export function bytesLabel(n?: number) {
  if (n == null || !Number.isFinite(n)) return ''
  if (n < 1024) return n + ' B'
  return (
    Number((n / (n < 1048576 ? 1024 : 1048576)).toFixed(n < 10240 || n >= 1048576 ? 1 : 0)) +
    (n < 1048576 ? ' kB' : ' MB')
  )
}
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    link = document.createElement('a')
  link.href = url
  link.download = name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export async function downloadFile(w: Workspace, b: Bot, file: Dict) {
  saveBlob(await readFile(w, b, file), file.name)
}
export function useAttachment(w: Workspace, b: Bot, file: Dict, load = true) {
  const [data, set] = useState<{ file: Dict; url?: string; blob?: Blob; error?: string }>()
  const [attempt, reload] = useState(0)
  useEffect(() => {
    if (!load) {
      set(undefined)
      return
    }
    let active = true,
      url = ''
    set(undefined)
    readFile(w, b, file)
      .then((blob) => {
        if (active) {
          url = URL.createObjectURL(blob)
          set({ file, url, blob })
        }
      })
      .catch((e) => {
        if (active) set({ file, error: e.message })
      })
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [w, b.id, file, load, attempt])
  return { ...(load && data?.file === file ? data : {}), retry: () => reload(attempt + 1) }
}
export function playable(file: Dict) {
  return ['image', 'audio', 'video'].includes(kind(file))
}
