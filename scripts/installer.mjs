import { spawnSync } from 'node:child_process'
import {
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  existsSync,
  writeFileSync,
  readdirSync,
  statSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { signingKey, configure, manifest } from './release.mjs'

const release = resolve('release')
const metadata = resolve('output/updates')
mkdirSync(metadata, { recursive: true })
mkdirSync('output', { recursive: true })
mkdirSync(release, { recursive: true })
const file = 'Hermes-Bot-Setup.exe'
const extra = readdirSync(release).filter((f) => /\.exe$/i.test(f) && f !== file && f !== 'Hermes Bot.exe')
if (extra.length) throw Error('发布目录含其他程序，请先移出，避免覆盖。')
const key = signingKey(),
  config = configure(key)
const stage = mkdtempSync(resolve('output', 'installer-'))
function run(script, ...args) {
  const task = spawnSync(process.execPath, [script, ...args], { windowsHide: true, stdio: 'inherit' })
  if (task.error) throw task.error
  if (task.status !== 0) throw Error('构建或验证失败，原发布文件保留。')
}
let done = false
try {
  run(
    'node_modules/electron-builder/out/cli/cli.js',
    '--win',
    'nsis',
    '--x64',
    '--publish',
    'never',
    '--config.directories.output=' + stage,
  )
  const setup = join(stage, file)
  if (!statSync(setup).isFile()) throw Error('找不到安装包')
  run('tests/packaged.mjs', join(stage, 'win-unpacked', 'Hermes Bot.exe'))
  const { channel, data } = await manifest(key, config, setup)
  const json = channel + '.json'
  writeFileSync(join(stage, json), data)
  // Only replace known outputs. Restore both installer and metadata on failure.
  const restore = [],
    placed = []
  try {
    // The public download directory contains just the setup EXE. The companion
    // channel manifest is for the release host, never a second installer.
    for (const [folder, name] of [
      [release, file],
      [release, 'Hermes Bot.exe'],
      [release, 'stable.json'],
      [release, 'beta.json'],
      [metadata, json],
    ]) {
      const path = join(folder, name)
      if (existsSync(path)) {
        const backup = join(stage, 'old-' + restore.length + '-' + name)
        renameSync(path, backup)
        restore.push([backup, path])
      }
    }
    for (const name of [file, json]) {
      const target = join(name === file ? release : metadata, name)
      renameSync(join(stage, name), target)
      placed.push(target)
    }
  } catch (error) {
    for (const path of placed) rmSync(path, { force: true })
    for (const [backup, path] of restore) renameSync(backup, path)
    throw error
  }
  done = true
  console.log('release/' + file + ' · output/updates/' + json)
} finally {
  if (done || !readdirSync(stage).some((n) => n.startsWith('old-')))
    rmSync(stage, { recursive: true, force: true, maxRetries: 8, retryDelay: 300 })
}
