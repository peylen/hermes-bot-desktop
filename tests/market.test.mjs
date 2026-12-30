import test from 'node:test'
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { market } from '../electron/market.ts'
import { agentRequest, agentResponse } from '../electron/agentApi.ts'
import { inventory } from '../src/gateway/directory.ts'

const source = await build({
  entryPoints: ['src/directoryActions.ts'],
  bundle: true,
  format: 'esm',
  write: false,
})
const { directoryActions } = await import(
  'data:text/javascript;base64,' + Buffer.from(source.outputFiles[0].contents).toString('base64')
)

test('公共目录只访问固定地址，去除安装状态，复用请求并限制体积', async (t) => {
  const seen = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    seen.push({ url, init })
    if (url.endsWith('skills.json'))
      return new Response('[]', { headers: { 'Content-Length': String(80 * 1024 * 1024) } })
    return Response.json([
      { name: 'local', installed: true, provider: { actions: ['install'] }, title: '标题' },
    ])
  })
  await assert.rejects(market('bad', true))
  const [one, two] = await Promise.all([market('plugins', true), market('plugins', true)])
  assert.equal(one, two)
  assert.deepEqual(one.rows, [{ name: 'local', title: '标题' }])
  assert.equal(seen.length, 1)
  assert.equal(seen[0].url, 'https://nousresearch.github.io/hermes-agent/docs/api/plugins.json')
  assert.equal(seen[0].init.credentials, 'omit')
  await assert.rejects(market('skills', true))
})

test('插件只在确认后按检查过的版本和权限安装，版本变化要求重新检查', async () => {
  const calls = []
  let dialog
  const sha = '1'.repeat(40)
  const controls = {
    inspect: (fn) => {
      dialog = fn()
    },
  }
  const w = {
    rpc: async (method, p) => {
      calls.push({ method, p })
      if (p.action === 'inspect')
        return {
          ok: true,
          agent: true,
          sha,
          capabilities: { hash: 'current', declared: ['network'], descriptions: { network: '访问网络' } },
        }
      return { ok: true }
    },
  }
  const actions = directoryActions(w, 'work', controls)
  const [plugin] = inventory('plugins', {}, [{ name: 'calendar', sha }], [], {}, [])
  actions.primary(plugin)
  const d = await dialog
  assert.match(d.info, /访问网络/)
  assert.equal(calls.length, 1)
  await d.submit({})
  assert.deepEqual(calls[1], {
    method: 'plugins.manage',
    p: {
      profile: 'work',
      action: 'install',
      catalog_name: 'calendar',
      ref: sha,
      inspected_sha: sha,
      enable: false,
      capability_consent: { sha, hash: 'current' },
    },
  })
  plugin.raw.sha = '2'.repeat(40)
  actions.primary(plugin)
  await assert.rejects(dialog, /版本不同/)
  assert.equal(calls.length, 3)
})

test('第三方技能安装必须通过网关审核、明确确认权限并携带原始审核凭据', async () => {
  const calls = []
  const identifier = 'test/calendar'
  const [item] = inventory('skills', {}, [], [], {}, [
    { name: 'calendar', identifier, source: 'test', provider: { id: 'test', actions: ['install'] } },
  ])
  let dialog
  globalThis.window = {
    hermes: {
      agentAction: async (profile, action, payload) => {
        calls.push({ profile, action, payload })
        return action === 'skillReview'
          ? {
              action: 'install',
              identifier,
              confirmable: true,
              review_token: 'review',
              acknowledgements_required: ['network'],
              scan: { policy: 'acknowledge' },
            }
          : { state: 'completed' }
      },
    },
  }
  try {
    const actions = directoryActions({}, 'bot', {
      inspect: (fn) => {
        dialog = fn()
      },
    })
    actions.primary(item)
    const d = await dialog
    await assert.rejects(d.submit({}), /确认所有风险/)
    assert.equal(calls.length, 1)
    await d.submit({ accept0: true })
    assert.equal(calls[1].profile, 'bot')
    assert.equal(calls[1].action, 'skillConfirm')
    assert.deepEqual(calls[1].payload.body, {
      identifier,
      action: 'install',
      review_token: 'review',
      acknowledgements: ['network'],
    })
  } finally {
    delete globalThis.window
  }
})

test('技能任务查询限定类型，日志不会传回界面', () => {
  assert.throws(() => agentRequest('work', 'skillProgress', { id: 'gateway-restart' }))
  const r = agentRequest('work', 'skillProgress', { id: 'skills-install-calendar-7fa70000' })
  assert.equal(r.url, '/api/actions/skills-install-calendar-7fa70000/status?profile=work&lines=1')
  assert.deepEqual(
    agentResponse('skillProgress', { pid: 7, running: false, exit_code: 0, lines: ['internal'] }),
    { pid: 7, running: false, exit_code: 0 },
  )
})
