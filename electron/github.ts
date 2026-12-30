import { ui } from '../src/i18n/index.ts'
import { repoKey, webUrl } from '../src/links'
import type { Dict } from '../src/types'
const cards = new Map<string, { until: number; task: Promise<Dict> }>()
async function resource(url: string, image = false) {
  const response = await fetch(url, {
    redirect: 'error',
    credentials: 'omit',
    signal: AbortSignal.timeout(5200),
    headers: {
      'User-Agent': 'Hermes-Bot-Desktop',
      Accept: image ? 'image/png,image/jpeg' : 'application/vnd.github+json',
    },
  })
  const type = response.headers.get('content-type')?.split(';')[0]
  if (
    !response.ok ||
    !response.body ||
    (image ? !['image/png', 'image/jpeg'].includes(type || '') : type !== 'application/json')
  )
    throw Error(ui('GitHub 预览暂不可用'))
  const parts: Uint8Array[] = []
  let size = 0
  for await (const part of response.body as any) {
    size += part.length
    if (size > (image ? 2 * 1024 * 1024 : 256 * 1024)) throw Error(ui('预览过大'))
    parts.push(part)
  }
  const bytes = Buffer.concat(parts)
  return image ? 'data:' + type + ';base64,' + bytes.toString('base64') : JSON.parse(bytes.toString('utf8'))
}
export function githubCard(input: unknown) {
  const url = webUrl(input),
    key = url && repoKey(url)
  if (!key) throw Error(ui('无效的仓库链接'))
  const cached = cards.get(key)
  if (cached && cached.until > Date.now()) return cached.task
  // Public GitHub resources only. No gateway cookies, query strings or private tokens.
  const task = Promise.all([
    resource('https://api.github.com/repos/' + key).catch(() => null),
    resource('https://opengraph.githubassets.com/1/' + key, true).catch(() => null),
  ]).then(([meta, image]) => {
    if (!image && !meta) cards.delete(key)
    return {
      image,
      fullName: meta?.full_name || key,
      description: meta?.description,
      stars: meta?.stargazers_count,
      forks: meta?.forks_count,
    }
  })
  if (cards.size >= 40) cards.delete(cards.keys().next().value!)
  cards.set(key, { until: Date.now() + 600000, task })
  return task
}
