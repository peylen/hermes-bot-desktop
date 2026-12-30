import { createHash, verify } from 'node:crypto'
import { projectUrl } from '../src/project.ts'
import { createReadStream } from 'node:fs'
import { open, rm, rename } from 'node:fs/promises'

export type Channel = 'stable'
export type Release = {
  channel: Channel
  version: string
  notes: string
  size: number
  sha256: string
  file: 'Hermes-Bot-Setup.exe'
}
export type Feed = { publicKey: string }
export const maxInstaller = 512 * 1024 * 1024
export function parseVersion(s: string) {
  const m =
    typeof s === 'string' &&
    /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})(?:-beta\.(0|[1-9]\d{0,6}))?$/.exec(s)
  if (!m) throw Error('version')
  return [Number(m[1]), Number(m[2]), Number(m[3]), m[4] ? Number(m[4]) : Infinity]
}
export function newer(a: string, b: string) {
  const av = parseVersion(a),
    bv = parseVersion(b)
  for (let i = 0; i < 4; i++) if (av[i] !== bv[i]) return av[i] > bv[i]
  return false
}
const releaseBase = projectUrl + '/releases/latest/download/'
export function authenticate(raw: string, key: string): Release {
  const { payload, signature } = JSON.parse(raw)
  if (
    typeof payload !== 'string' ||
    typeof signature !== 'string' ||
    !verify(null, Buffer.from(payload), key, Buffer.from(signature, 'base64'))
  )
    throw Error('signature')
  const item = JSON.parse(payload)
  const beta = parseVersion(item.version)[3] !== Infinity
  if (
    item.channel !== 'stable' ||
    beta ||
    item.file !== 'Hermes-Bot-Setup.exe' ||
    !Number.isSafeInteger(item.size) ||
    item.size < 1 ||
    item.size > maxInstaller ||
    typeof item.sha256 !== 'string' ||
    !/^[a-f0-9]{64}$/.test(item.sha256) ||
    typeof item.notes !== 'string' ||
    item.notes.length > 12000
  )
    throw Error('manifest')
  return {
    channel: 'stable',
    version: item.version,
    notes: item.notes,
    size: item.size,
    sha256: item.sha256,
    file: item.file,
  }
}
export async function digest(file: string) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(file)) hash.update(chunk)
  return hash.digest('hex')
}
export type Fetcher = (url: string, init: RequestInit) => Promise<Response>
async function request(url: string, timeout: number, fetcher: Fetcher, signal: AbortSignal) {
  const target = new URL(url)
  if (target.protocol !== 'https:' || target.username || target.password) throw Error('source')
  const combined = AbortSignal.any([signal, AbortSignal.timeout(timeout)])
  const r = await fetcher(url, {
    signal: combined,
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'follow',
    referrerPolicy: 'no-referrer',
  })
  if (!r.ok || !r.body || (r.url !== '' && !r.url.startsWith('https://'))) {
    await r.body?.cancel()
    throw Error(r.status === 404 ? 'unpublished' : 'network')
  }
  return r.body
}
export async function getRelease(feed: Feed, fetcher: Fetcher, signal: AbortSignal) {
  const stream = await request(releaseBase + 'stable.json', 10000, fetcher, signal).catch((e) => {
    throw Error(e.message === 'unpublished' ? 'unpublished' : 'network')
  })
  const parts: Buffer[] = []
  let size = 0
  for await (const part of stream) {
    if ((size += part.byteLength) > 65536) throw Error('signature')
    parts.push(Buffer.from(part))
  }
  try {
    return authenticate(Buffer.concat(parts).toString('utf8'), feed.publicKey)
  } catch {
    throw Error('signature')
  }
}
export async function download(
  release: Release,
  file: string,
  fetcher: Fetcher,
  signal: AbortSignal,
  onProgress: (n: number) => void,
) {
  const staging = file + '.part'
  signal.throwIfAborted()
  await rm(staging, { force: true })
  try {
    const handle = await open(staging, 'wx')
    try {
      const body = await request(releaseBase + release.file, 15 * 60_000, fetcher, signal)
      let received = 0,
        shown = -1
      for await (const chunk of body) {
        signal.throwIfAborted()
        received += chunk.byteLength
        if (received > release.size) throw Error('integrity')
        await handle.writeFile(chunk)
        const pct = Math.min(99, Math.floor((received * 100) / release.size))
        if (pct !== shown) {
          shown = pct
          onProgress(pct)
        }
      }
      if (received !== release.size) throw Error('integrity')
      await handle.sync()
    } finally {
      await handle.close()
    }
    if ((await digest(staging)) !== release.sha256) throw Error('integrity')
    signal.throwIfAborted()
    await rename(staging, file)
    onProgress(100)
  } catch (e) {
    await rm(staging, { force: true })
    if ((e as NodeJS.ErrnoException).code === 'ENOSPC') throw Error('disk')
    throw Error((e as Error).message === 'integrity' ? 'integrity' : 'network')
  }
}
