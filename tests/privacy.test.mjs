import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { inspect, publicFiles } from '../scripts/privacy.mjs'

const policy = readFileSync(new URL('../.gitignore', import.meta.url), 'utf8')
const publicNames = [
  '.gitignore',
  'README.md',
  'package.json',
  'package-lock.json',
  'LICENSE',
  'LICENSE-Hermes.txt',
  'LICENSE-Inter.txt',
  'src/main.tsx',
  'src/chat.tsx',
  'src/gateway/visualHistory.ts',
  'src/i18n/messages.json',
  'electron/main.ts',
  'electron/session.ts',
  'tests/chat-window.mjs',
  'tests/test_settings_plugin.py',
  'plugins/hermes-bot-settings/LICENSE',
  'plugins/hermes-bot-settings/plugin.yaml',
  'plugins/hermes-bot-settings/__init__.py',
  'assets/app.svg',
  'assets/app.ico',
  'scripts/build.mjs',
  'CHANGELOG.md',
]
const privateNames = [
  'AGENTS.md',
  'CLAUDE.md',
  '.codex/AGENTS.md',
  '.cursor/rules/work.mdc',
  'src/.claude/private.ts',
  'CHAT-CHECKS.md',
  'QA-REPORT.md',
  'docs/plan.md',
  '计划草稿.md',
  'plans/task.md',
  'ai-chat.json',
  'chat-history.jsonl',
  'src/transcripts/run.ts',
  'tests/聊天记录.txt',
  'scripts/personal.prompt.mjs',
  '.env',
  '.env.production',
  'src/.env.local.ts',
  'src/api-config.ts',
  'gateway.bin',
  'api-keys.json',
  'src/credentials.ts',
  'auth.json',
  'secrets/private.pem',
  '.npmrc',
  'logs/build.log',
  'test.log.1',
  'node_modules/electron-winstaller/vendor/Squirrel-Releasify.log',
  'output/locale/dist.log',
  'output/icon-check/Electron-notification-test.lnk.bak',
  'output/ref/frame.jpg',
  'test.png',
  'tests/screenshots/example.png',
  'tests/baseline.webp',
  'docs/public/not-reviewed.png',
  'output/playwright/capture.mp4',
  'dist/index.html',
  'release/Hermes Bot.exe',
  'backup.zip',
]
function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'hermes-privacy-test-'))
  t.after(() => {
    if (dirname(cwd) === resolve(tmpdir())) rmSync(cwd, { recursive: true, force: true, maxRetries: 3 })
  })
  const put = (name, content = 'test') => {
    const file = join(cwd, name)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content)
  }
  for (const name of [...publicNames, ...privateNames]) put(name, name === '.gitignore' ? policy : 'test')
  const git = (...args) =>
    execFileSync('git', args, { cwd, windowsHide: true, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  return { cwd, put, git }
}

test('only approved sources and individually reviewed media enter the public tree', (t) => {
  const { cwd, put, git } = fixture(t)
  assert.deepEqual(Object.keys(publicFiles(cwd)).sort(), [...publicNames].sort())
  git('init', '-q')
  put('.gitignore', policy + '\n!/docs/public/reviewed.png\n')
  put('docs/public/reviewed.png')
  git('-c', 'core.autocrlf=false', 'add', '--all')
  const actual = git('ls-files', '-z').split('\0').filter(Boolean).sort()
  assert.deepEqual(actual, [...publicNames, 'docs/public/reviewed.png'].sort())
})
test('preflight rejects forced ignored files and scans the index independently of the working tree', (t) => {
  const { cwd, put, git } = fixture(t)
  git('init', '-q')
  const fake = ['sk', 'A'.repeat(25)].join('-')
  put('src/main.tsx', fake)
  git('add', 'src/main.tsx')
  put('src/main.tsx', 'clean')
  assert.throws(
    () => publicFiles(cwd),
    (e) => e.message.includes('访问密钥') && !e.message.includes(fake),
  )
  git('add', 'src/main.tsx')
  assert.ok(publicFiles(cwd)['src/main.tsx'])
  git('add', '--force', 'QA-REPORT.md')
  assert.throws(() => publicFiles(cwd), /QA-REPORT\.md/)
})
test('sensitive values in an otherwise public file are rejected without echoing them', () => {
  const secret = 'Q'.repeat(28)
  const chat = JSON.stringify([{ role: 'assistant', content: secret }])
  for (const text of [
    chat,
    'api_key = ' + secret,
    'Bearer ' + secret,
    'https://name:' + secret + '@example.invalid',
  ]) {
    assert.throws(
      () => inspect('README.md', Buffer.from(text)),
      (e) => e.message.includes('README.md') && !e.message.includes(secret),
    )
  }
})
