import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appearance, configChanges, profileId, needsTitle } from '../src/gateway/profile.ts'
import { decodeBot, META } from '../src/gateway/protocol.ts'
import { jobIdentity, scopedJobs } from '../src/gateway/routines.ts'
test('中文名称生成兼容 Hermes 的稳定标识，并避免重名覆盖', () => {
  const expected = 'u5c0f-u7ea2-u4e66-u8fd0-u8425'
  assert.equal(profileId('小红书运营', []), expected)
  assert.equal(profileId('小红书运营', [expected]), expected + '-2')
  assert.equal(profileId('Résumé 2026', []), 'resume-2026')
  assert.equal(profileId('default', []), 'default-2')
  const safe = profileId('资产管理'.repeat(16), [])
  assert.ok(safe.length <= 64)
  assert.ok(safe.split('-').every((x) => x.length === 5))
})
test('恢复旧版 Bot 的网页标题时保留网页设置，两个命名空间各自校验版本', () => {
  const b = decodeBot({
    name: 'bot-ab12345c-8',
    ui_meta: { [META]: { name: '财务助手' }, 'hermes-bots': { shape: 'leaf', pinned: true } },
    ui_meta_revisions: { [META]: 7, 'hermes-bots': 9 },
  })
  assert.ok(needsTitle(b))
  const patch = appearance(b, META, true)
  assert.deepEqual(patch.ui_meta['hermes-bots'], { shape: 'leaf', pinned: true, title: '财务助手' })
  assert.deepEqual(patch.ui_meta_expected_revisions, { [META]: 7, 'hermes-bots': 9 })
  assert.ok(!appearance(b, META, false).ui_meta['hermes-bots'])
  patch.ui_meta['hermes-bots'].title = '网页端改名'
  assert.equal(decodeBot({ name: b.id, ui_meta: patch.ui_meta }).name, '网页端改名')
})
test('只提交智能体配置真正发生变化的部分', () => {
  const a = {
    soul: '原指令',
    model: { provider: 'a', default: 'model-a' },
    toolsets: [
      { name: 'file', enabled: true },
      { name: 'web', enabled: false },
    ],
    skills: [{ name: 'notes', enabled: true }],
    mcp_servers: [{ name: 'mcp', enabled: true }],
  }
  assert.deepEqual(configChanges(a, structuredClone(a)), {})
  const b = structuredClone(a)
  b.soul = '新指令'
  b.toolsets[1].enabled = true
  b.skills[0].enabled = false
  b.mcp_servers[0].enabled = false
  assert.deepEqual(configChanges(a, b), {
    soul: '新指令',
    enabled_toolsets: [],
    disabled_skills: ['notes'],
    enabled_mcp_servers: [],
  })
})
test('无作用域的老网关用原生任务标签隔离，不混入别的 Bot 的计划', () => {
  const data = {
    jobs: [
      { id: '1', name: '默认任务' },
      { job_id: '2', name: '[bot:books] 阅读日报' },
      { job_id: '3', name: '[bot:work] 会议' },
    ],
  }
  assert.deepEqual(scopedJobs(data, 'default'), [data.jobs[0]])
  assert.deepEqual(scopedJobs(data, 'books'), [data.jobs[1]])
  assert.equal(jobIdentity(data.jobs[1]).name, '阅读日报')
  assert.deepEqual(scopedJobs({ ...data, scoped: 'work' }, 'books'), [])
  assert.equal(scopedJobs({ ...data, scoped: 'books' }, 'books').length, 3)
})
