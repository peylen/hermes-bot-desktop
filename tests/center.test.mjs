import { readUsage } from '../src/gateway/usage.ts'
import { desktopFields } from '../src/gateway/settings.ts'
import { readFile } from 'node:fs/promises'
import { quickFields } from '../src/gateway/settings.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { commonFields, commonModels, planChanges, readProfiles } from '../src/gateway/bulk.ts'
import { agentRequest, agentResponse } from '../electron/agentApi.ts'

const field = (key, value, options) => ({ key, label: key, value, type: typeof value, options })
const bots = [
  { id: 'a', fields: [field('mode', 'manual', ['manual', 'auto', 'smart']), field('timezone', 'UTC')] },
  {
    id: 'b',
    fields: [field('mode', 'auto', ['manual', 'auto']), field('timezone', 'Asia/Tokyo'), field('extra', 4)],
  },
]

test('不同智能体只能合并共同的字段、类型和选项', () => {
  const rows = commonFields(bots)
  assert.deepEqual(
    rows.map((x) => x.key),
    ['mode', 'timezone'],
  )
  assert.deepEqual(rows[0].options, ['manual', 'auto'])
  assert.ok(rows.every((x) => x.mixed))
  assert.throws(() => planChanges(bots, { mode: 'smart' }))
  assert.throws(() => planChanges(bots, { extra: 5 }))
  assert.throws(() => planChanges(bots, { mode: 12 }))
  assert.deepEqual(commonFields([...bots, { id: 'c', fields: [field('mode', true)] }]), [])
})

test('批量配置使用各自的旧值，只保存有变化的项，重试跳过已成功的智能体', () => {
  const records = planChanges(bots, { timezone: 'Asia/Shanghai' })
  assert.deepEqual(
    records.map((r) => r.changes.map((f) => f.value)),
    [['UTC'], ['Asia/Tokyo']],
  )
  assert.deepEqual(
    planChanges(bots, { mode: 'manual' }).map((r) => r.id),
    ['b'],
  )
  assert.deepEqual(planChanges(bots, {}), [])
})

test('模型目录按供应商和模型取交集，跳过无授权和不可用模型', () => {
  const provider = { slug: 'p', models: ['x', 'y', 'z'] }
  const catalogs = [
    [provider],
    [
      { ...provider, models: ['x', 'y'], unavailable_models: ['x'] },
      { slug: 'b', models: ['z'] },
    ],
  ]
  assert.deepEqual(commonModels(catalogs), [{ slug: 'p', models: ['y'] }])
  assert.deepEqual(commonModels([...catalogs, [{ ...provider, authenticated: false }]]), [])
  assert.deepEqual(commonModels([]), [])
})

test('多智能体读取限制并发，隔离失败并在退出时停止调度', async () => {
  let running = 0,
    peak = 0
  const result = await readProfiles(
    ['a', 'b', 'c', 'd', 'e'],
    async (id) => {
      peak = Math.max(peak, ++running)
      await new Promise((done) => setTimeout(done, 5))
      running--
      if (id === 'b') throw Error()
      return id
    },
    () => true,
  )
  assert.equal(peak, 3)
  assert.equal(result.size, 4)
  assert.ok(!result.has('b'))
  let called = false
  await readProfiles(
    ['a'],
    async () => {
      called = true
    },
    () => false,
  )
  assert.equal(called, false)
})

test('个人中心限定用量周期、会话分页与返回字段', () => {
  assert.equal(
    agentRequest('a', 'analytics', { days: 365, profile: 'b' }).url,
    '/api/analytics/usage?profile=a&days=30',
  )
  assert.equal(
    agentRequest('b', 'sessions', { offset: 40, archived: true }).url,
    '/api/sessions?profile=b&archived=only&limit=40&offset=40',
  )
  assert.deepEqual(agentResponse('statusInfo', { version: '1', detail: 'private' }), { version: '1' })
  const [row] = agentResponse('sessions', { sessions: [{ session_id: 'a', messages: ['private'] }] }).sessions
  assert.equal(row.id, 'a')
  assert.equal('messages' in row, false)
})

test('逐项对照上游桌面设置，工具集另走权限接口，排除上游本机仓库扫描', async () => {
  const source = await readFile('../hermes-agent-main/apps/desktop/src/app/settings/constants.ts', 'utf8')
  const sections = source.split('export const SECTIONS:')[1].split('export interface ModeOption')[0]
  const fields = Array.from(sections.matchAll(/keys:\s*\[([^\]]*)\]/g), (m) =>
    Array.from(m[1].matchAll(/'([^']+)'/g), (x) => x[1]),
  ).flat()
  const remote = fields.filter((k) => k !== 'toolsets' && !k.startsWith('desktop.repo_scan_'))
  const supported = new Set(Object.values(quickFields).flatMap((group) => Object.keys(group)))
  assert.ok(remote.length >= 100)
  assert.deepEqual(
    remote.filter((k) => !supported.has(k)),
    [],
  )
})

test('归档操作固定智能体和会话，禁止通过请求夹带标题、隐藏标记或版本号', () => {
  const request = agentRequest('a', 'archiveSession', {
    id: 'history',
    archived: true,
    body: { profile: 'b', title: 'wrong', hidden: true, expected_revision: 99 },
  })
  assert.equal(request.url, '/api/sessions/history?profile=a')
  assert.equal(request.init.method, 'PATCH')
  assert.deepEqual(JSON.parse(request.init.body), { profile: 'a', archived: true })
  assert.throws(() => agentRequest('a', 'archiveSession', { id: '../config', archived: false }))
  assert.throws(() => agentRequest('a', 'archiveSession', { id: 'history', archived: 'false' }))
})

test('当前用量优先使用原有接口，在只提供 session.stats 的网关仍然显示正确的统计', async () => {
  const calls = []
  const result = await readUsage(
    async (method, params) => {
      assert.deepEqual(params, { profile: 'a', session_id: 'one' })
      calls.push(method)
      if (method === 'session.usage') throw Error('unsupported')
      return {
        input_tokens: 125,
        output_tokens: 30,
        context_tokens: 400,
        context_length: 1000,
        cache_read_tokens: 15,
        api_calls: 3,
      }
    },
    'a',
    'one',
  )
  assert.deepEqual(calls, ['session.usage', 'session.stats'])
  assert.equal(result.context_percent, 40)
  assert.equal(result.input, 125)
  assert.equal(result.output, 30)
  assert.equal(result.calls, 3)
  assert.equal(result.cache_read, 15)
  assert.deepEqual(
    await readUsage(
      async (method) => {
        assert.equal(method, 'session.usage')
        return { calls: 0 }
      },
      'a',
      'two',
    ),
    { calls: 0 },
  )
  assert.deepEqual(await readUsage(async () => ({}), 'a', 'two'), {})
})
test('媒体输入选项使用 Hermes 已有模式，并尊重服务器给出的限制', () => {
  const rows = desktopFields(
    { agent: { audio_input_mode: 'auto', video_input_mode: 'text', image_input_mode: 'native' } },
    {
      fields: {
        'agent.audio_input_mode': {},
        'agent.video_input_mode': { options: ['text', 'auto'] },
        'agent.image_input_mode': { options: [] },
      },
    },
  )
  assert.equal(rows.length, 3)
  for (const row of rows)
    assert.deepEqual(row.options, row.key.includes('video') ? ['text', 'auto'] : ['auto', 'native', 'text'])
})
