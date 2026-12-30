import { build } from 'esbuild'
import { Resvg } from '@resvg/resvg-js'
import { readFileSync, writeFileSync } from 'node:fs'
import pngToIco from 'png-to-ico'
await build({
  entryPoints: ['electron/main.ts', 'electron/preload.ts'],
  bundle: true,
  platform: 'node',
  external: ['electron'],
  outdir: 'build',
  outExtension: { '.js': '.cjs' },
  target: 'node22',
})
const svg = readFileSync('assets/app.svg')
const sizes = [16, 32, 48, 64, 128, 256].map((value) =>
  new Resvg(svg, { fitTo: { mode: 'width', value } }).render().asPng(),
)
writeFileSync('assets/app.ico', await pngToIco(sizes))
writeFileSync('build/icon.png', sizes.at(-1))
await import('./notices.mjs')

await import('./market.mjs')
