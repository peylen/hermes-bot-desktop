import {
  siMicrosoftoutlook,
  siMicrosoftword,
  siMicrosoftexcel,
  siMicrosoftpowerpoint,
  siMicrosoftteams,
} from 'legacy-icons'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { build } from 'esbuild'
import { load, JSON_SCHEMA } from 'js-yaml'
import * as icons from 'simple-icons'
import { Resvg } from '@resvg/resvg-js'
import logos from '@iconify-json/logos/icons.json' with { type: 'json' }

const root = '../hermes-agent-main'
const read = (p) => readFileSync(join(root, p), 'utf8')
const taxonomy = await build({
  entryPoints: [join(root, 'apps/desktop/src/app/capabilities/connectors/redesign/taxonomy.ts')],
  bundle: true,
  write: false,
  format: 'esm',
})
const { CONNECTION_TAXONOMY_APPS: apps } = await import(
  'data:text/javascript;base64,' + Buffer.from(taxonomy.outputFiles[0].contents).toString('base64')
)
const { featured } = JSON.parse(read('apps/shared/src/catalog-curation.json'))
const brands = {}
const wanted = new Set(
  [
    ...apps.flatMap((a) => [a.name, a.slug, ...a.aliases]),
    ...'github gitlab blender langchain discord whatsapp telegram signal wechat line matrix zulip slack teams x jira google gmail youtube mastodon bluesky obsidian python docker notion npm spotify reddit openai anthropic claude googlegemini figma huggingface ollama perplexity slack stripe dropbox patreon whatsapp twitch feishu tiktok'.split(
      ' ',
    ),
  ].map((k) => k.toLowerCase().replace(/[^a-z0-9]/g, '')),
)
for (const i of Object.values(icons)) {
  if (!i?.slug || !i.path) continue
  const k = i.slug.replace(/[^a-z0-9]/g, '')
  if (wanted.has(k)) brands[k] = [i.hex, i.path]
}
for (const i of [
  siMicrosoftoutlook,
  siMicrosoftword,
  siMicrosoftexcel,
  siMicrosoftpowerpoint,
  siMicrosoftteams,
]) {
  if (!i) continue
  brands[i.slug] = brands[i.slug.replace('microsoft', '')] = [i.hex, i.path]
}
const aliases = {
  gmail: 'google-gmail-2020',
  googledrive: 'google-drive-2020',
  googlecalendar: 'google-calendar-2020',
  chatgpt: 'openai-icon',
  teams: 'microsoft-teams',
  onedrive: 'microsoft-onedrive',
}
for (const k of wanted) {
  const id = aliases[k] || [k + '-icon', k].find((id) => logos.icons[id])
  const row = logos.icons[id]
  if (!row) continue
  const width = row.width || logos.width || 16,
    height = row.height || logos.height || 16
  if (width / height > 1.65) continue
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    '" height="' +
    height +
    '" viewBox="0 0 ' +
    width +
    ' ' +
    height +
    '">' +
    row.body +
    '</svg>'
  const image = new Resvg(svg, { fitTo: { mode: 'width', value: 88 } }).render().asPng()
  brands[k] = ['png', 'data:image/png;base64,' + image.toString('base64')]
}
const plugins = [],
  skills = []
const removed = load(read('plugin-catalog/removed.yaml'), { schema: JSON_SCHEMA }).removed
function parse(path, source) {
  const row = load(source, { schema: JSON_SCHEMA })
  if (!row?.name) throw Error('Invalid catalog row ' + path)
  return row
}
for (const file of readdirSync(join(root, 'plugin-catalog')).filter(
  (f) => f.endsWith('.yaml') && f !== 'removed.yaml',
)) {
  const x = parse(file, read(join('plugin-catalog', file)))
  if (removed.some((r) => r.name === x.name || (r.repo && r.repo === x.repo))) continue
  plugins.push({
    name: x.name,
    title: x.title,
    identifier: x.name,
    description: x.description,
    tier: x.tier,
    repo: x.repo,
    sha: x.sha,
    category: x.category,
    subdir: x.subdir,
    version: x.version,
    maintainer: x.maintainer,
    docsUrl: x.docs_url,
    requiresHermes: x.requires_hermes,
    platforms: x.platforms,
    tools: x.capabilities?.provides_tools,
    requirements: x.capabilities?.requires_env,
  })
}
for (const dir of ['skills', 'optional-skills']) {
  for (const file of readdirSync(join(root, dir), { recursive: true }).filter((f) =>
    /(^|[\\/])SKILL\.md$/.test(f),
  )) {
    const raw = read(join(dir, file)),
      front = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/)
    if (!front) continue
    const path = dirname(file).replaceAll('\\', '/'),
      category = path.split('/')[0]
    let x
    try {
      x = parse(file, front[1])
    } catch {
      x = { name: path.split('/').pop(), description: front[1].match(/^description:\s*(.+)$/m)?.[1] }
    }
    skills.push({
      name: x.name,
      category,
      source: dir === 'skills' ? 'built-in' : 'optional',
      description: String(x.description || ''),
      identifier: dir === 'skills' ? path : 'official/' + path,
    })
  }
}
for (const [name, data] of Object.entries({
  plugins,
  skills,
  directory: { apps, brands, featured, removed },
})) {
  writeFileSync('build/' + name + '.json', JSON.stringify(data), 'utf8')
}
console.log(
  'Hermes catalog',
  plugins.length,
  'plugins',
  skills.length,
  'skills',
  apps.length,
  'apps',
  Object.keys(brands).length,
  'marks',
)
