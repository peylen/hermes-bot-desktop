import test from 'node:test'
import assert from 'node:assert/strict'
import { Companion, pluginSource, pluginName } from '../src/gateway/companion.ts'

const sha = 'a'.repeat(40),
  hash = 'b'.repeat(64)
const inspect = { ok: true, agent: true, agent_name: pluginName, insecure: false, sha }
const row = { name: pluginName, key: pluginName, version: '1.3.0', status: 'enabled' }
let storage
test.beforeEach(() => {
  storage = new Map()
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => storage.get(key),
      setItem: (k, v) => storage.set(k, v),
      removeItem: (key) => storage.delete(key),
    },
  })
})
function setup(responses = {}, profile = 'work', scope = ['gateway', 'account', 'instance']) {
  const calls = []
  const host = {
    profile,
    scope,
    current: () => true,
    emit: () => {},
    request: async (q) => {
      calls.push(q)
      const res = responses[q.action]
      return typeof res === 'function' ? res(q) : res
    },
  }
  return { p: new Companion(host), host, calls, responses }
}

test('missing plugin prompts without writing; dismissal is scoped and manual installation still works', async () => {
  const list = { plugins: [] }
  const { p, calls } = setup({
    list,
    inspect: {
      ...inspect,
      capabilities: { declared: ['notify'], hash, descriptions: { notify: 'notify user' } },
    },
    install() {
      list.plugins.push(row)
      return { ok: true, activation: { deferred: { tools: ['hermes_bot_help'] } } }
    },
  })
  await p.detect()
  assert.ok(p.prompt)
  assert.deepEqual(calls, [{ profile: 'work', action: 'list' }])
  p.dismiss()
  for (const [profile, scope, prompt] of [
    ['work', undefined, false],
    ['other', undefined, true],
    ['work', ['gateway', 'other', 'instance'], true],
    ['work', ['gateway', 'account', 'new'], true],
    ['work', ['other', 'account', 'instance'], true],
  ]) {
    const copy = setup({ list }, profile, scope).p
    await copy.detect()
    assert.equal(copy.prompt, prompt)
  }
  assert.doesNotMatch([...storage.keys()].join(''), /work|account|gateway/)
  await p.apply()
  assert.equal(calls.length, 1)
  await p.inspect()
  assert.deepEqual(p.review.details, ['notify · notify user'])
  const stale = p.review
  p.cancelReview()
  await p.apply(stale)
  assert.equal(calls.length, 2)
  await p.inspect()
  await Promise.all([p.apply(p.review), p.apply(p.review)])
  assert.equal(p.state, 'enabled')
  assert.match(p.note, /新建会话/)
  assert.deepEqual(
    calls.filter((q) => q.action === 'install'),
    [
      {
        action: 'install',
        profile: 'work',
        enable: true,
        identifier: pluginSource,
        inspected_sha: sha,
        capability_consent: { sha, hash },
      },
    ],
  )
  assert.equal(calls.at(-1).action, 'list')
})

test('legacy, inaccessible, conflicting or malformed plugin lists do not offer installation', async () => {
  for (const list of [
    {},
    { ok: false, plugins: [] },
    { plugins: [null] },
    { plugins: [row, row] },
    { plugins: [{ ...row, status: 'unknown' }] },
    { plugins: [{ ...row, installed_source: 'https://other.example/' }] },
    () => {
      throw Error('sensitive')
    },
  ]) {
    const { p, calls } = setup({ list })
    await p.detect()
    await p.inspect()
    await p.apply()
    assert.equal(p.prompt, false)
    assert.equal(calls.length, 1)
    assert.doesNotMatch(p.note, /sensitive/)
  }
})

test('rejects untrusted or incomplete inspections and ignores replies after switching profiles', async () => {
  for (const patch of [
    { ok: false, error: 'private' },
    { agent_name: 'other' },
    { sha: 'short' },
    { insecure: true },
    { capabilities: { declared: ['a'] } },
  ]) {
    const { p, calls } = setup({ list: { plugins: [] }, inspect: { ...inspect, ...patch } })
    await p.detect()
    await p.inspect()
    await p.apply(p.review)
    assert.equal(p.review, undefined)
    assert.equal(calls.length, 2)
    assert.doesNotMatch(p.note, /private/)
  }
  const { p, host, calls } = setup({ list: { plugins: [] }, inspect })
  await p.detect()
  const pending = p.inspect()
  host.current = () => false
  await pending
  assert.equal(p.review, undefined)
  await p.apply()
  assert.equal(calls.length, 2)
})

test('existing disabled plugin requires explicit enable; changed state prevents overwrites', async () => {
  const list = { plugins: [] }
  const { p, calls } = setup({
    list,
    inspect,
    toggle() {
      list.plugins = [row]
      return { ok: true, restart_required: true }
    },
  })
  await p.detect()
  await p.inspect()
  list.plugins = [{ ...row, status: 'not enabled' }]
  await p.apply(p.review)
  assert.equal(p.state, 'disabled')
  assert.equal(calls.length, 3)
  await p.apply()
  assert.deepEqual(calls[3], { profile: 'work', action: 'list' })
  assert.deepEqual(calls.at(-2), { profile: 'work', action: 'toggle', key: pluginName, enable: true })
  assert.match(p.note, /重启网关/)
})

test('throttles automatic checks; manual checks and capability changes always require explicit actions', async () => {
  const check = { check_results: [{ name: pluginName, update_available: true, latest: '2.0.0' }] }
  const { p, calls, responses } = setup({ list: { plugins: [row] }, check, update: { scan_blocked: true } })
  await p.detect('list')
  assert.equal(calls.length, 1)
  await p.detect()
  await p.detect()
  assert.equal(p.available, true)
  assert.equal(calls.filter((q) => q.action === 'check').length, 1)
  await p.detect('manual')
  await p.apply()
  assert.match(p.note, /安全检查/)
  responses.update = { consent_required: true, delta_lines: ['permission'] }
  await p.apply()
  assert.deepEqual(p.review.details, ['permission'])
  assert.ok(calls.every((q) => !q.force && !q.accept_capabilities))
  responses.update = { ok: true }
  await p.apply(p.review)
  assert.equal(calls.at(-2).accept_capabilities, true)
  assert.equal(p.available, false)
})

test('lost install receipt never retries a write; recheck recovers actual state', async () => {
  const list = { plugins: [] }
  const { p, calls } = setup({
    list,
    inspect,
    install() {
      list.plugins = [row]
      throw Error('sensitive')
    },
  })
  await p.detect()
  await p.inspect()
  await p.apply(p.review)
  assert.equal(p.state, 'unknown')
  assert.doesNotMatch(p.note, /sensitive/)
  await p.apply()
  await p.detect('list')
  assert.equal(p.state, 'enabled')
  assert.equal(calls.filter((q) => q.action === 'install').length, 1)
})
