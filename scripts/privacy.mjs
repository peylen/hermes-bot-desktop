import { execFileSync, spawnSync } from 'node:child_process'
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve, relative, isAbsolute, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const project = fileURLToPath(new URL('../', import.meta.url))
const checks = [
  ['私钥', /-----BEGIN (?:OPENSSH |RSA |EC |DSA |ENCRYPTED )?PRIVATE KEY-----/],
  [
    '访问密钥',
    /\b(?:sk-[A-Za-z0-9_-]{18,}|gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[\w]{30,}|glpat-[\w-]{16,}|AKIA[A-Z0-9]{16}|AIza[\w-]{35}|hf_[\w]{25,}|xox[baprs]-[\w-]{18,})/,
  ],
  [
    '固定凭据',
    /(?:\b(?:api[_-]?key|client[_-]?secret|auth[_-]?token|access[_-]?token|refresh[_-]?token|password|passwd|hermes_session_[ar]t)["']?\s*[:=]\s*["']?|bearer\s+)[\w.+/=-]{16,}/i,
  ],
  ['带凭据的地址', /\b(?:https?|socks5):\/\/[^:/\s]+:[^@\s/]{5,}@/i],
  ['聊天导出', /"(?:role|author)"\s*:\s*"(?:assistant|user)"\s*,\s*"(?:content|parts)"\s*:/],
]

// Inspect values locally. Never copy a matching line or credential to a build log.
export function inspect(name, bytes) {
  if (name === 'assets/app.ico' || /^docs\/public\/[^/]+\.(?:png|jpe?g|webp)$/i.test(name)) return
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  if (text.includes('\0')) throw Error(name + ' 包含未审核的二进制内容')
  for (const [reason, pattern] of checks) {
    const hit = pattern.exec(text)
    if (hit) throw Error(name + ' 第 ' + text.slice(0, hit.index).split('\n').length + ' 行疑似包含' + reason)
  }
}

const splitPaths = (bytes) => bytes.toString('utf8').split('\0').filter(Boolean)
export function publicFiles(folder = project) {
  const cwd = realpathSync(folder)
  const opts = { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 }
  const existing = spawnSync('git', ['rev-parse', '--is-inside-work-tree'], opts)
  if (existing.error) throw existing.error
  const inRepo = existing.stdout.toString().trim() === 'true'
  // Before git init, use an isolated empty index. Never stage files in the user's repo.
  const sandbox = inRepo ? null : mkdtempSync(join(tmpdir(), 'hermes-public-'))
  try {
    if (sandbox) execFileSync('git', ['init', '--quiet', sandbox], opts)
    const options = sandbox ? ['--git-dir=' + join(sandbox, '.git'), '--work-tree=' + cwd] : []
    const git = (...args) => execFileSync('git', [...options, ...args], opts)
    const ignoredTracked = splitPaths(
      git('ls-files', '--cached', '--ignored', '--exclude-standard', '-z', '--', '.'),
    )
    if (ignoredTracked.length) throw Error('已跟踪的文件命中隐私排除规则，首个文件为 ' + ignoredTracked[0])
    // A staged version may contain data that was removed from the working copy.
    if (inRepo) {
      const staged = splitPaths(
        git('diff', '--cached', '--name-only', '--relative', '--diff-filter=ACMRT', '-z', '--', '.'),
      )
      const prefix = git('rev-parse', '--show-prefix').toString('utf8').trimEnd()
      for (const name of staged) inspect(name, git('cat-file', 'blob', ':' + prefix + name))
    }
    const paths = splitPaths(git('ls-files', '--cached', '--others', '--exclude-standard', '-z', '--', '.'))
    const result = Object.create(null)
    for (const name of paths) {
      const path = join(cwd, name)
      const rel = relative(cwd, realpathSync(path))
      if (isAbsolute(rel) || rel.startsWith('..') || !lstatSync(path).isFile())
        throw Error('源文件不在项目内或不是普通文件 ' + name)
      const bytes = readFileSync(path)
      inspect(name, bytes)
      result[name] = bytes
    }
    for (const essential of [
      '.gitignore',
      'package.json',
      'package-lock.json',
      'src/main.tsx',
      'electron/main.ts',
      'README.md',
      'LICENSE',
      'LICENSE-Hermes.txt',
      'LICENSE-Inter.txt',
      'plugins/hermes-bot-settings/LICENSE',
    ]) {
      if (!Object.hasOwn(result, essential)) throw Error('缺少必要文件 ' + essential)
    }
    return result
  } finally {
    if (sandbox && dirname(sandbox) === resolve(tmpdir())) rmSync(sandbox, { recursive: true, force: true })
  }
}

async function run() {
  const files = publicFiles()
  console.log('客户端隐私检查通过，共 ' + Object.keys(files).length + ' 个候选文件。')
  if (!process.argv.includes('--zip')) return
  const { zipSync, unzipSync } = await import('fflate')
  const entries = Object.fromEntries(
    Object.entries(files).map(([name, bytes]) => ['hermes-bot/' + name, bytes]),
  )
  const zip = zipSync(entries)
  const unpacked = unzipSync(zip)
  if (
    Object.keys(unpacked).length !== Object.keys(entries).length ||
    Object.entries(entries).some(([k, b]) => !b.equals(unpacked[k]))
  )
    throw Error('源码压缩包校验失败')
  const output = join(project, 'output')
  mkdirSync(output, { recursive: true })
  const path = join(output, 'hermes-bot-source.zip')
  const pending = path + '.' + process.pid + '.tmp'
  writeFileSync(pending, zip, { flag: 'wx' })
  renameSync(pending, path)
  console.log('已核对归档内容，生成 output/hermes-bot-source.zip。')
}
if (import.meta.main)
  run().catch((error) => {
    console.error('隐私检查未通过。' + error.message)
    process.exitCode = 1
  })
