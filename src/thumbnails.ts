import { useEffect, useState } from 'react'
import type { Workspace } from './gateway/model'
import type { Bot, Dict } from './types'
import { canRead, readFile } from './attachments'
import { kind } from './gateway/content'

// Keep only a still image per attachment. The sidebar never mounts a video player per row.
const posters = new WeakMap<Dict, string>()
type Task = { file: Dict; run: () => Promise<string>; listeners: Set<(src: string) => void> }
const tasks = new Map<Dict, Task>()
const queue = new Set<Task>()
let running = 0
function drain() {
  while (running < 3 && queue.size) {
    const task = queue.values().next().value!
    queue.delete(task)
    running++
    task
      .run()
      .catch(() => '')
      .then((src) => {
        if (src) posters.set(task.file, src)
        tasks.delete(task.file)
        running--
        task.listeners.forEach((fn) => fn(src))
        drain()
      })
  }
}
function snapshot(image: CanvasImageSource, width: number, height: number) {
  if (!width || !height) return ''
  const scale = Math.min(1, 320 / width, 240 / height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width * scale))
  canvas.height = Math.max(1, Math.round(height * scale))
  canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/webp', 0.79)
}
async function decode(w: Workspace, b: Bot, file: Dict) {
  const blob = await readFile(w, b, file, true)
  if (kind(file) !== 'video') {
    const img = await createImageBitmap(blob)
    try {
      return snapshot(img, img.width, img.height)
    } finally {
      img.close()
    }
  }
  const video = document.createElement('video')
  video.muted = true
  const src = URL.createObjectURL(blob)
  try {
    return await new Promise<string>((resolve, reject) => {
      const timeout = window.setTimeout(() => resolve(''), 8000)
      video.onerror = () => {
        clearTimeout(timeout)
        resolve('')
      }
      video.onloadedmetadata = () => {
        if (Number.isFinite(video.duration) && video.duration > 0)
          video.currentTime = Math.min(0.25, video.duration / 3)
      }
      const capture = () => {
        if (video.seeking || video.readyState < 2) return
        clearTimeout(timeout)
        try {
          resolve(snapshot(video, video.videoWidth, video.videoHeight))
        } catch (e) {
          reject(e)
        }
      }
      video.onloadeddata = capture
      video.onseeked = capture
      video.src = src
    })
  } finally {
    video.onloadedmetadata = video.onloadeddata = video.onseeked = video.onerror = null
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(src)
  }
}
export function useThumbnail(w: Workspace, b: Bot, file: Dict) {
  const [failed, fail] = useState('')
  const [result, set] = useState<{ file: Dict; src: string }>()
  const provided = /^data:image\/(?:png|webp|jpe?g|gif|avif);base64,/i.test(file.thumb) ? file.thumb : ''
  const cached = posters.get(file)
  const src = provided && provided !== failed ? provided : (cached ?? (result?.file === file ? result.src : ''))
  const readable = !!canRead(w, b, file)
  useEffect(() => {
    if (src || !readable || (!file.local && file.size > 64 * 1024 * 1024)) return
    let task = tasks.get(file)
    if (!task) {
      task = { file, run: () => decode(w, b, file), listeners: new Set() }
      tasks.set(file, task)
      queue.add(task)
    }
    const ready = (url: string) => set({ file, src: url })
    task.listeners.add(ready)
    drain()
    return () => {
      task.listeners.delete(ready)
      if (!task.listeners.size && queue.delete(task)) tasks.delete(file)
    }
  }, [w, b.id, file, src, readable])
  return { src: src === failed ? '' : src, broken: () => fail(src) }
}
