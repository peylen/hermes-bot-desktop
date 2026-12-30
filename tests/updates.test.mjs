import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { Updates } from '../electron/updates.ts'
import { authenticate, newer } from '../electron/releases.ts'
import { isCheckCommand } from '../src/updates.ts'
import { guide } from '../src/gateway/capabilities.ts'
const keys = generateKeyPairSync('ed25519')
const feed = {
  publicKey: keys.publicKey.export({ type: 'spki', format: 'pem' }),
  stable: 'https://updates.example/s/',
  beta: 'https://updates.example/b/',
  mirror: 'https://cdn.example/',
}
const body = Buffer.from('fixture installer bytes')
function manifest(v = '1.2.0', opts = {}) {
  const payload = JSON.stringify({
    version: v,
    channel: v.includes('-') ? 'beta' : 'stable',
    file: 'Hermes-Bot-Setup.exe',
    notes: '更新说明',
    size: body.length,
    sha256: createHash('sha256').update(body).digest('hex'),
    ...opts,
  })
  return JSON.stringify({
    payload,
    signature: sign(null, Buffer.from(payload), keys.privateKey).toString('base64'),
  })
}
function setup(t, read) {
  const dir = mkdtempSync(join(tmpdir(), 'hermes-update-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const events = [],
    urls = [],
    installed = []
  const opts = {
    dir,
    current: '1.1.2',
    installed: true,
    feed,
    emit: (s) => events.push(s),
    fetcher: async (url, o) => {
      urls.push(url)
      assert.equal(o.credentials, 'omit')
      return new Response(await read(url, o))
    },
    apply: async (path, version) => {
      assert.deepEqual(readFileSync(path), body)
      installed.push(version.version)
    },
  }
  return { dir, u: new Updates(opts), opts, events, urls, installed }
}
test('signed manifests are scoped, bound to fixed filenames and sizes, and ordered without downgrades', () => {
  assert.equal(authenticate(manifest(), feed.publicKey).version, '1.2.0')
  assert.throws(() => authenticate(manifest().replace('更新说明', '改写说明'), feed.publicKey))
  for (const fields of [
    { file: '../../other.exe' },
    { size: 1024 ** 3 },
    { sha256: '0' },
    { channel: 'beta' },
    { version: '1.0.2-beta.1' },
  ])
    assert.throws(() => authenticate(manifest(undefined, fields), feed.publicKey))
  assert.equal(newer('1.10.0', '1.9.9'), true)
  assert.equal(newer('1.10.0-beta.4', '1.10.0'), false)
  assert.equal(newer('1.10.0', '1.10.0-beta.4'), true)
  assert.equal(newer('1.0.0', '1.0.0'), false)
  assert.throws(() => authenticate(manifest('1.3.0-beta.1'), feed.publicKey))
})
test('only GitHub stable can be used, including after migration from a custom beta feed', async (t) => {
  const f = setup(t, () => manifest())
  writeFileSync(
    join(f.dir, 'settings.json'),
    JSON.stringify({
      source: 'mirror',
      mirror: 'https://old.example/',
      channel: 'beta',
      auto: false,
      skipped: { stable: '1.2.0', beta: '1.3.0-beta.1' },
    }),
  )
  const u = new Updates(f.opts)
  assert.equal(u.state.auto, false)
  assert.equal(u.state.channel, 'stable')
  assert.deepEqual(u.state.skipped, { stable: '1.2.0' })
  assert.equal('mirror' in u.state, false)
  for (const patch of [
    { source: 'mirror' },
    { auto: true, channel: 'beta' },
    { auto: true, mirror: 'https://old.example/' },
  ])
    await assert.rejects(u.act('preferences', patch))
  await u.check()
  assert.equal(u.state.phase, 'skipped')
  assert.deepEqual(f.urls, ['https://github.com/peylen/hermes-bot-desktop/releases/latest/download/stable.json'])
})
test('auto-download verifies before and after cache reuse, never auto-installs', async (t) => {
  const f = setup(t, (url) => (url.endsWith('.json') ? manifest() : body))
  await f.u.check(true)
  assert.equal(f.u.state.phase, 'ready')
  assert.equal(f.u.state.progress, 100)
  assert.deepEqual(f.installed, [])
  assert.deepEqual(f.urls, [
    'https://github.com/peylen/hermes-bot-desktop/releases/latest/download/stable.json',
    'https://github.com/peylen/hermes-bot-desktop/releases/latest/download/Hermes-Bot-Setup.exe',
  ])
  writeFileSync(join(f.dir, 'download.bin'), 'bad')
  await f.u.act('install')
  assert.deepEqual(f.installed, ['1.2.0'])
  assert.equal(f.urls.length, 3)
})
test('manual, AI and automatic checks respect preferences and per-version skips', async (t) => {
  let v = '1.2.0'
  const f = setup(t, () => manifest(v))
  await f.u.act('preferences', { auto: false })
  await f.u.check(true)
  assert.equal(f.urls.length, 0)
  assert.deepEqual(await f.u.forAgent(), {
    status: 'available',
    current: '1.1.2',
    latest: '1.2.0',
    channel: 'stable',
  })
  await f.u.forAgent()
  assert.equal(f.urls.length, 1)
  await f.u.act('skip')
  const u = new Updates(f.opts)
  assert.equal(u.state.auto, false)
  await u.act('check')
  assert.equal(u.state.phase, 'skipped')
  await u.act('reset')
  assert.equal(u.state.phase, 'available')
  await u.act('skip')
  v = '1.2.1'
  await u.act('check')
  assert.equal(u.state.phase, 'available')
  assert.deepEqual(f.installed, [])
  assert.ok(f.urls.every((u) => u.endsWith('.json')))
})
test('invalid signature, tampering and short downloads never reach installer', async (t) => {
  for (const input of [Buffer.from('short'), Buffer.alloc(body.length), Buffer.alloc(999)]) {
    const f = setup(t, (url) => (url.endsWith('.json') ? manifest() : input))
    await f.u.check(true)
    assert.equal(f.u.state.issue, 'integrity')
    assert.equal(existsSync(join(f.dir, 'download.bin.part')), false)
    assert.equal(existsSync(join(f.dir, 'download.bin')), false)
    assert.deepEqual(f.installed, [])
  }
  const f = setup(t, () => manifest().replace('1.2.0', '4.0.0'))
  await f.u.check(true)
  assert.equal(f.u.state.issue, 'signature')
  assert.equal(f.u.state.release, undefined)
})
test('concurrent checks share work and interrupted downloads are cleaned', async (t) => {
  let started
  const signal = new Promise((r) => {
    started = r
  })
  const f = setup(t, (url, { signal }) =>
    url.endsWith('.json')
      ? manifest()
      : new Promise((_, fail) => {
          signal.addEventListener('abort', () => fail(Error('cancelled')))
          started()
        }),
  )
  const task = f.u.check(true)
  await signal
  await f.u.check(true)
  await f.u.act('skip')
  await task
  assert.equal(f.u.state.phase, 'skipped')
  assert.equal(f.urls.length, 2)
  assert.equal(existsSync(join(f.dir, 'download.bin.part')), false)
})
test('rollback disables repeat automatic installs for the affected version', async (t) => {
  const f = setup(t, () => manifest())
  f.u.recovered('1.2.0', false, 'stable')
  await f.u.check(true)
  assert.equal(f.u.state.phase, 'rollback')
  const r = new Updates(f.opts)
  await r.check(true)
  assert.equal(r.state.phase, 'skipped')
})
test('local check phrases do not consume unrelated messages, catalog mirrors actual installation', () => {
  for (const s of ['检查更新', '幫我檢查更新', '帮我检查一下软件更新', 'check for updates'])
    assert.ok(isCheckCommand(s), s)
  for (const s of ['不要检查更新', '检查更新后的文档', '更新软件', '更新插件', '/check for updates'])
    assert.ok(!isCheckCommand(s), s)
  const r = { version: '0.17.0', minimize: false, close: false, updates: true }
  assert.equal(guide('自动升级', r).topics[0].state, 'supported')
  assert.equal(guide('离线预览', r).topics[0].state, 'unavailable')
})

test('Electron responses with no URL work, explicit insecure responses fail closed', async (t) => {
  const f = setup(t, (url) => (url.endsWith('.json') ? manifest() : body))
  await f.u.check(true)
  assert.equal(f.u.state.phase, 'ready')
  const u = new Updates({
    ...f.opts,
    fetcher: async () => {
      const response = new Response(manifest())
      Object.defineProperty(response, 'url', {
        value: 'http://invalid.example/redirect',
      })
      return response
    },
  })
  await u.check()
  assert.equal(u.state.phase, 'failed')
  assert.equal(u.state.issue, 'network')
})
