import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { methods } from '../src/types.ts'
import { desktopFields, settingsPatch, sections } from '../src/gateway/settings.ts'
import { agentRequest, agentResponse } from '../electron/agentApi.ts'

test('客户端设置接口的请求方法、路由和 RPC 名称匹配当前 Hermes 源码', async () => {
  const root = '../hermes-agent-main/'
  const dir = root + 'hermes_cli/web_routers/'
  const routes = new Set()
  for (const file of await readdir(dir)) {
    if (!file.endsWith('.py')) continue
    const source = await readFile(dir + file, 'utf8')
    for (const [, path, method] of source.matchAll(
      /add_api_route\(['"](\/api\/[^'"]+)['"].*?methods=\[['"](POST|GET|PUT|DELETE)['"]/g,
    ))
      routes.add(method + ' ' + path)
    for (const [, method, path] of source.matchAll(/@\w+\.(get|put|post|delete|patch)\(['"](\/api\/[^'"]+)/g))
      routes.add(method.toUpperCase() + ' ' + path.replace(/\{[^}]+\}/g, ':id'))
  }
  const api = await readFile('electron/agentApi.ts', 'utf8')
  const bindings = [...api.matchAll(/\['(GET|POST|PUT|DELETE|PATCH)', '([^']+)'\]/g)]
  assert.ok(bindings.length >= 39)
  for (const [, method, path] of bindings)
    assert.ok(routes.has(method + ' /api/' + path.replace(':session', ':id')), path)
  const rpc = await readFile(root + 'apps/shared/src/gateway-contract.generated.ts', 'utf8')
  for (const name of methods) assert.ok(rpc.includes("'" + name + "'"), name)
})

test('列表、工具调用策略和实时语音字段能按原类型往返', () => {
  const config = {
    agent: { tool_use_enforcement: 'auto' },
    terminal: { env_passthrough: ['LANG'] },
    voice: { grok_live: { instructions: '请说中文', api_key: 'private' } },
  }
  const fields = Object.fromEntries(
    [
      'agent.tool_use_enforcement',
      'terminal.env_passthrough',
      'voice.grok_live.instructions',
      'voice.grok_live.api_key',
    ].map((k) => [k, {}]),
  )
  const original = desktopFields(config, { fields })
  assert.equal(original.length, 3)
  const values = {
    'agent.tool_use_enforcement': 'false',
    'terminal.env_passthrough': 'LANG\nTZ',
    'voice.grok_live.instructions': '短句回复',
  }
  const patch = settingsPatch(
    original,
    original.map((f) => ({ ...f, next: values[f.key] })),
  )
  assert.deepEqual(patch, {
    agent: { tool_use_enforcement: false },
    terminal: { env_passthrough: ['LANG', 'TZ'] },
    voice: { grok_live: { instructions: '短句回复' } },
  })
  assert.deepEqual(Object.fromEntries(desktopFields(patch, { fields }).map((f) => [f.key, f.value])), values)
})

test('高级设置覆盖 Hermes 智能体分区，不依赖远程页面', async () => {
  const upstream = await readFile(
    '../hermes-agent-main/apps/desktop/src/app/agent-settings/settings-routes.ts',
    'utf8',
  )
  for (const [, name] of upstream.matchAll(/^  '?([a-z-]+)'?: \{/gm))
    assert.ok(Object.hasOwn(sections, name), name)
  for (const file of ['src/BotSettings.tsx', 'src/AgentSections.tsx', 'electron/main.ts'])
    assert.doesNotMatch(await readFile(file, 'utf8'), /nativeSettings|agent-settings'|WebContentsView/)
})
test('设置操作限定目标和配置范围，不返回已有密钥', () => {
  const r = agentRequest('bot-1', 'channelSave', { id: 'telegram', body: { profile: 'other', enabled: true } })
  assert.equal(r.url, '/api/messaging/platforms/telegram?profile=bot-1')
  assert.deepEqual(JSON.parse(r.init.body), { enabled: true, profile: 'bot-1' })
  assert.throws(() => agentRequest('bot-1', 'channelSave', { id: '..' }))
  assert.throws(() => agentRequest('bot-1', 'constructor'))
  assert.throws(() => agentRequest('a?profile=b', 'keys'))
  const rows = agentResponse('env', {
    KEY: { provider: 'a', value: 'sensitive', redacted_value: 'masked' },
    OTHER: { channel_managed: true, provider: 'b' },
  })
  assert.equal(rows.OTHER, undefined)
  assert.doesNotMatch(JSON.stringify(rows), /sensitive|masked/)
})
test('备用模型不覆盖带凭据的配置，禁止注入其他字段', () => {
  const schema = { fields: { fallback_providers: {} } }
  assert.deepEqual(
    desktopFields({ fallback_providers: [{ provider: 'a', model: 'b', api_key: 'private' }] }, schema),
    [],
  )
  const rows = desktopFields({ fallback_providers: [] }, schema)
  const patch = (v) => settingsPatch(rows, [{ ...rows[0], next: JSON.stringify(v) }])
  assert.deepEqual(patch([{ provider: 'a', model: 'b' }]), {
    fallback_providers: [{ provider: 'a', model: 'b' }],
  })
  assert.throws(() => patch([{ provider: 'a', model: 'b', api_key: 'x' }]))
})
test('按配置结构过滤敏感字段，拒绝过时、越界或未授权的更改', () => {
  const config = {
    agent: { max_turns: null },
    timezone: 'Asia/Shanghai',
    approvals: { mode: 'manual' },
    token: 'private',
    memory: { memory_enabled: true },
    compression: { threshold: 0.5 },
  }
  const schema = {
    fields: {
      'agent.max_turns': {},
      timezone: { clearable: true, options: ['Asia/Shanghai'] },
      'approvals.mode': { options: ['manual', 'smart'] },
      token: {},
      'memory.memory_enabled': {},
      'compression.threshold': {},
    },
  }
  const fields = desktopFields(config, schema)
  assert.equal(JSON.stringify(fields).includes('private'), false)
  const change = (key, next) => ({ ...fields.find((f) => f.key === key), key, next })
  assert.deepEqual(
    settingsPatch(fields, [
      change('timezone', ''),
      change('agent.max_turns', 25),
      change('memory.memory_enabled', false),
    ]),
    { timezone: '', agent: { max_turns: 25 }, memory: { memory_enabled: false } },
  )
  for (const bad of [
    change('token', ''),
    change('approvals.mode', 'off'),
    change('agent.max_turns', 2.1),
    change('compression.threshold', 3),
    change('memory.memory_enabled', 1),
    { ...change('memory.memory_enabled', true), value: false },
  ])
    assert.throws(() => settingsPatch(fields, [bad]))
})
