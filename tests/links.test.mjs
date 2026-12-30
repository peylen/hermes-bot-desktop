import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bareAddress, repoKey, webUrl } from '../src/links.ts'
import { handle, promptExtras } from '../src/gateway/mentions.ts'
test('网页跳转只接受合法的 HTTP 和 HTTPS 地址', () => {
  for (const value of [
    'file:///C:/data',
    'javascript:alert(1)',
    'https://a:b@github.com/x/y',
    'data:text/plain,123',
    'https://foo.com/\n',
    'https://a\\@b',
    undefined,
  ])
    assert.equal(webUrl(value), undefined)
  assert.equal(webUrl('www.example.org').href, 'https://www.example.org/')
  assert.equal(webUrl('https://example.org/中文').href, encodeURI('https://example.org/中文'))
})
test('GitHub 提取仓库标识，不带入查询串、中文指令或子路径', () => {
  assert.equal(
    bareAddress('https://github.com/nousresearch/hermes-agent把项目发我'),
    'https://github.com/nousresearch/hermes-agent',
  )
  assert.equal(
    bareAddress('https://github.com/o/r/blob/main/说明.md'),
    'https://github.com/o/r/blob/main/说明.md',
  )
  assert.equal(bareAddress('https://example.com/资料。请查看'), 'https://example.com/资料')
  assert.equal(repoKey(webUrl('https://github.com/o/r.git?ref=abc')), 'o/r')
  assert.equal(repoKey(webUrl('https://github.com/o/r/pull/2#c')), 'o/r')
  for (const url of [
    'https://github.com.evil.org/x/y',
    'https://github.com/x/%2fy',
    'https://github.com:8001/team/app',
    'https://github.com/orgs/name',
  ])
    assert.equal(repoKey(webUrl(url)), undefined)
})
test('提及标识按群成员和默认 Bot 别名解析，关闭自然分段后仍保留真实提及', () => {
  const main = { id: 'default' },
    other = { id: 'books' },
    bots = [main, other]
  assert.equal(handle(other, main, bots), 'hermes')
  assert.equal(handle(other, main, [...bots, { id: 'hermes' }]), 'default')
  assert.equal(handle({ members: ['books'], handles: { books: 'books2' } }, other, bots), 'books2')
  assert.deepEqual(promptExtras(main, bots, 'xx@books 或 @books:demo', false), {})
  assert.match(promptExtras(main, bots, '@books 请问一下', false).api_text, /agent profile "books"/)
})
