import test from 'node:test'
import assert from 'node:assert/strict'
import { connections, inventory, isConnected, isEnabled } from '../src/gateway/directory.ts'
import { agentRequest } from '../electron/agentApi.ts'

test('配对和停用的 MCP 可以管理，不计入已连接数量', () => {
  const apps = connections(
    {
      apps: [{ slug: 'mail', name: '邮箱' }],
      accounts: [
        { connector: 'mail', active: true },
        { connector: 'mail', active: false },
      ],
      servers: [{ name: 'workspace', enabled: false }],
      channels: { platforms: [{ id: 'telegram', name: 'Telegram', enabled: true }] },
      pairing: { pending: [{ request_id: 'x', platform: 'telegram', user_id: '321' }] },
    },
    {},
  )
  assert.equal(apps.filter(isConnected).length, 2)
  assert.equal(apps.filter((x) => x.managed).length, 4)
  assert.equal(apps[0].accounts.length, 2)
  assert.ok(apps.every((x) => !['plugin', 'skill'].includes(x.kind)))
})

test('同名技能按来源和网关安装标识区分，内置技能没有虚构的安装路径', () => {
  const local = [{ name: 'clock', source: 'built-in', identifier: 'tools/clock' }]
  const remote = [
    { name: 'clock', source: 'clawhub', identifier: 'clock' },
    { name: 'clock', identifier: 'custom/clock', source: 'custom' },
  ]
  const live = {
    installed: [{ name: 'clock', provenance: 'hub', enabled: true }],
    sources: { installed: { 'clawhub/clock': { name: 'clock' } } },
  }
  const list = inventory('skills', {}, local, remote, live, [])
  assert.equal(list.length, 3)
  assert.equal(list.filter((x) => x.managed).length, 1)
  assert.equal(list.find((x) => x.managed).target, 'clawhub/clock')
  assert.equal(list[0].target, undefined)
  assert.equal(list[0].status, '内置')
  assert.ok(list.every((x) => x.kind === 'skill'))
})

test('插件撤回名单、版本更新和旧网关只读状态相互独立', () => {
  const meta = { removed: [{ name: 'retired', repo: 'https://example.com/retired' }] }
  const remote = [{ name: 'retired' }, { name: 'alias', repo: meta.removed[0].repo }, { name: 'pinned' }]
  const live = {
    installed: [
      { name: 'local-fork', catalog_name: 'pinned', status: 'active', update_available: true },
      { name: 'legacy', legacy: true, global: true },
    ],
  }
  const list = inventory('plugins', meta, [], remote, live, [])
  assert.equal(list.length, 2)
  assert.equal(list[0].status, '可更新')
  assert.equal(isEnabled(list[0].installed), true)
  assert.equal(list[1].managed, false)
  assert.equal(list[1].status, '只读')
})

test('扫码、共享账号解绑均绑定到所选智能体', () => {
  const r = agentRequest('work', 'telegramApply', {
    id: 'pair-id',
    body: { profile: 'other', allowed_user_ids: ['1'] },
  })
  assert.equal(r.url, '/api/messaging/telegram/onboarding/pair-id/apply?profile=work')
  assert.equal(JSON.parse(r.init.body).profile, 'work')
  assert.throws(() => agentRequest('work', 'relayRemove', { id: 'slack', session: '../test' }))
})
