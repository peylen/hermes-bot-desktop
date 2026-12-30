import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
const project = JSON.parse(readFileSync('package.json', 'utf8'))
const output = [
  [project.build.productName, project.build.copyright, project.license, 'See GPL-3.0.txt for the license and warranty disclaimer.'].join('\n'),
  'Hermes Bot · Third-party software\n',
  'Hermes Agent — https://github.com/NousResearch/hermes-agent\n' + readFileSync('LICENSE-Hermes.txt', 'utf8'),
]
const included = new Set()
function include(path) {
  if (included.has(path) || !existsSync(join(path, 'package.json'))) return
  included.add(path)
  const meta = JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'))
  const lic = readdirSync(path).find((file) => /^licen[cs]e(\.(md|txt))?$/i.test(file))
  if (lic) output.push(meta.name + ' ' + meta.version + '\n' + readFileSync(join(path, lic), 'utf8'))
  for (const dep of Object.keys(meta.dependencies || {})) {
    const nested = join(path, 'node_modules', dep)
    include(existsSync(nested) ? nested : join('node_modules', dep))
  }
}
for (const name of Object.keys(project.devDependencies)) {
  if (
    !/^(electron|typescript|vite|esbuild|@vitejs|@types|@resvg|png-to-ico|prettier|playwright|@stylexjs\/babel-plugin)/.test(
      name,
    )
  )
    include(join('node_modules', name))
}
output.push('noVNC 1.7.0 · https://github.com/novnc/noVNC/tree/v1.7.0')
for (const f of readdirSync('node_modules/@novnc/novnc/docs').filter((f) => f.startsWith('LICENSE')))
  output.push(readFileSync('node_modules/@novnc/novnc/docs/' + f, 'utf8'))
writeFileSync('build/THIRD-PARTY-NOTICES.txt', output.join('\n\n'))
