import test from 'node:test'
import assert from 'node:assert/strict'
import { mergeReceipts } from '../src/gateway/routines.ts'
import { build } from 'esbuild'
// Bundle the actual microphone captions and lease code without starting Electron.
const bundle = await build({
  stdin: {
    contents: "export * from './electron/live.ts';export * from './src/captions.ts'",
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  platform: 'node',
  format: 'esm',
})
const { LiveHost, Captions, lastUtterance } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
)
test('临时字幕不归档，打断只保留已经播出的文字，迟到的用户语音按发言时间排序', () => {
  const log = new Captions(Date.now())
  log.hearing('暂时识别')
  assert.equal(log.view(true).length, 1)
  assert.equal(log.view().length, 0)
  log.add({ speaker: 'assistant', item: 'a', text: '第一句。', startMs: 2500, endMs: 3100 })
  log.add({ speaker: 'assistant', item: 'a', text: '被打断。', startMs: 3110, endMs: 4200 })
  log.add({ speaker: 'user', item: 'q', text: '查日程', startMs: 300, endMs: 1800 })
  log.cut('a', '第一句。')
  assert.deepEqual(log.view(true), [
    { side: 'user', ms: 300, text: '查日程' },
    { side: 'bot', ms: 2500, text: '第一句。' },
  ])
})
test('交接只取对应的用户话语，跳过其他轮次与助手发言', () => {
  const context = [
    { speaker: 'user', text: '帮我', utterance: 1 },
    { speaker: 'assistant', text: '在听' },
    { speaker: 'user', text: '查一下', utterance: 1 },
    { speaker: 'user', text: '明天', utterance: 2 },
  ]
  assert.equal(lastUtterance(context, 1), '帮我查一下')
  assert.equal(lastUtterance(context, 3), '')
  assert.equal(lastUtterance(context), '明天')
  assert.equal(lastUtterance([{ speaker: 'assistant', text: 'hello' }]), '')
})
test('通话时长在同一会话同步后仍按消息定位，不混入其他会话', () => {
  const lines = [
    { id: 'a', side: 'note', text: '提示' },
    { id: 'b', text: '你好', side: 'user', time: 1300 },
  ]
  const old = { sid: 's', lines, calls: [{ id: 'voice', at: 27000, after: 2, anchor: 'b', duration: '00:27' }] }
  assert.deepEqual(mergeReceipts({ sid: 's', lines: [] }, old).calls, [{ ...old.calls[0], after: 0 }])
  assert.equal(mergeReceipts({ sid: 's', lines: lines.slice(1) }, old).calls[0].after, 1)
  assert.equal(mergeReceipts({ sid: 't', lines: [] }, old).calls, undefined)
})
test('挂断发生在 GPT 会话签发前，迟到的会话只向原网关释放一次', async () => {
  const host = new LiveHost(),
    released = []
  let resolve
  const login = {
    request: async (path, init) => {
      if (path.includes('/session?')) return new Promise((r) => (resolve = r))
      released.push([path, JSON.parse(init.body)])
      return Response.json({ ok: true })
    },
  }
  const task = host.handle(login, 4, 'session', 'original', 'call', { engine: 'gpt-live', sdp: 'sdp' })
  await host.close(4)
  resolve(Response.json({ ok: true, release_id: '123' }))
  await assert.rejects(task, /通话已结束/)
  await host.close(4)
  assert.deepEqual(released, [
    ['/api/audio/voice-live/release?profile=original', { engine: 'gpt-live', release_id: '123' }],
  ])
})
test('只允许已授权的通话窗口连接对应的实时服务，结束后撤销权限', async () => {
  const host = new LiveHost()
  const url = 'wss://api.x.ai/v1/realtime?model=fixture'
  const login = { request: async () => Response.json({ ok: true, url }) }
  assert.ok(!host.socket(11, url))
  await host.handle(login, 11, 'session', 'book', 'call', { engine: 'grok-live' })
  assert.ok(host.socket(11, url))
  assert.ok(!host.socket(12, url))
  assert.ok(!host.socket(11, 'wss://api.x.ai/v1/chat'))
  assert.ok(!host.socket(11, 'wss://api.x.ai.example.com/v1/realtime'))
  await host.close(11)
  assert.ok(!host.socket(11, url))
  await assert.rejects(
    host.handle(
      { request: async () => Response.json({ ok: true, url: 'wss://example.org' }) },
      12,
      'session',
      'book',
      'call2',
      { engine: 'grok-live' },
    ),
    /不支持/,
  )
})
