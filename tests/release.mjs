// Verify the actual installer, using a streaming fixture in place of a public release.
import assert from 'node:assert/strict'
import { createReadStream, existsSync, readFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { Updates } from '../electron/updates.ts'
import { authenticate, digest } from '../electron/releases.ts'

const cfg = JSON.parse(readFileSync('build/update.json', 'utf8'))
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const channel = 'stable'
const json = readFileSync('output/updates/' + channel + '.json', 'utf8')
const release = authenticate(json, cfg.publicKey)
const exe = join('release', release.file)
assert.deepEqual(
  readdirSync('release').filter((file) => file.endsWith('.exe')),
  [release.file],
)
assert.equal(release.version, version)
assert.equal(await digest(exe), release.sha256)
const dir = mkdtempSync(join(tmpdir(), 'hermes-verify-'))
let done = false
try {
  const updates = new Updates({
    dir,
    current: '0.16.0',
    feed: cfg,
    installed: true,
    emit: () => {},
    fetcher: async (url) => {
      const res = new Response(url.endsWith('.json') ? json : Readable.toWeb(createReadStream(exe)))
      return res
    },
    apply: async (file) => {
      assert.equal(await digest(file), release.sha256)
      done = true
    },
  })
  await updates.check(true)
  assert.equal(updates.state.phase, 'ready')
  assert.equal(done, false)
  await updates.act('install')
  assert.equal(done, true)
  assert.equal(existsSync(join(dir, 'download.bin.part')), false)
  console.log('Installer, signature, full stream and verified handoff OK', version, channel, release.size)
} finally {
  rmSync(dir, { recursive: true, force: true })
}
