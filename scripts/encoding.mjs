import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
const decoder = new TextDecoder('utf-8', { fatal: true })
for (const folder of ['src', 'electron', 'scripts', 'tests']) {
  for (const name of readdirSync(folder, { recursive: true }).filter((n) => /\.(?:tsx?|css|mjs|json)$/.test(n))) {
    const path = join(folder, name)
    if (decoder.decode(readFileSync(path)).includes('\uFFFD')) throw Error(path)
  }
}
console.log('UTF-8 OK')
