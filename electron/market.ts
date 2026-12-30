import { ui } from '../src/i18n/index.ts'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Dict } from '../src/types'

const cache = new Map<string, { expires: number; task: Promise<Dict> }>()
// Only the two public snapshots used by Hermes Desktop. No login, profile or search term leaves the app.
async function snapshot(kind: 'skills' | 'plugins') {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 65000)
  try {
    const response = await fetch('https://nousresearch.github.io/hermes-agent/docs/api/' + kind + '.json', {
      credentials: 'omit',
      redirect: 'error',
      signal: controller.signal,
    })
    const max = 78 * 1024 * 1024
    if (!response.ok || !response.body || Number(response.headers.get('content-length')) > max)
      throw Error(ui('无法更新公共目录'))
    timer.refresh()
    const reader = response.body.getReader(),
      decoder = new TextDecoder()
    let size = 0,
      text = ''
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      if (value.length) timer.refresh()
      size += value.length
      if (size > max) {
        await reader.cancel()
        throw Error(ui('公共目录超出大小限制'))
      }
      text += decoder.decode(value, { stream: true })
    }
    const rows = JSON.parse(text + decoder.decode())
    if (!Array.isArray(rows) || !rows.length) throw Error(ui('无效的公共目录'))
    // A public snapshot describes an entry. Installation state and provider actions belong to the gateway.
    const entries = rows.filter((row) => row && typeof row.name === 'string' && row.name.trim())
    for (const row of entries) {
      for (const key of ['provider', 'installed', 'managed_state', 'legacy', 'global', 'enabled', 'revoked'])
        delete row[key]
      for (const key of [
        'identifier',
        'installIdentifier',
        'source',
        'category',
        'title',
        'description',
        'overview',
        'version',
        'sha',
        'tier',
      ])
        if (typeof row[key] !== 'string') delete row[key]
    }
    return { rows: entries }
  } finally {
    clearTimeout(timer)
  }
}
export async function market(kind: string, online = false, refresh = false) {
  if (kind !== 'directory' && kind !== 'skills' && kind !== 'plugins') throw Error(ui('不支持的目录'))
  if (!online || kind === 'directory') {
    const value = JSON.parse(await readFile(join(__dirname, kind + '.json'), 'utf8'))
    return kind === 'directory' ? value : { rows: value }
  }
  const item = cache.get(kind)
  if (item && item.expires > Date.now() && (!refresh || item.expires === Infinity)) return item.task
  const entry = { expires: Infinity, task: snapshot(kind) }
  cache.set(kind, entry)
  try {
    const data = await entry.task
    entry.expires = Date.now() + 30 * 60 * 1000
    return data
  } catch {
    cache.delete(kind)
    throw Error(ui('公共目录暂时无法更新，已保留随应用提供的目录'))
  }
}
