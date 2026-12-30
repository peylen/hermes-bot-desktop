import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { zipSync, unzipSync } from 'fflate'
import { inspect } from './privacy.mjs'
const dir = 'plugins/hermes-bot-settings/'
const entries = {}
for (const file of ['plugin.yaml', '__init__.py', 'README.md', 'LICENSE']) {
  const bytes = readFileSync(dir + file)
  inspect(dir + file, bytes)
  entries['hermes-bot-settings/' + file] = bytes
}
const zip = zipSync(entries, { level: 9 })
const check = unzipSync(zip)
for (const [path, b] of Object.entries(entries)) if (!b.equals(check[path])) throw Error(path)
mkdirSync('output/plugins', { recursive: true })
writeFileSync('output/plugins/hermes-bot-settings.zip', zip)
console.log('output/plugins/hermes-bot-settings.zip')
