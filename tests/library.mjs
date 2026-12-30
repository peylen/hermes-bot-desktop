import { start, choose } from './helpers.mjs'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
const { app, page: p, home, shot, errors } = await start()
p.setDefaultTimeout(16000)
const button = (name) => p.getByRole('button', { name, exact: true })
const row = (name) => p.locator('.libraryOpen').filter({ hasText: name })
const rows = p.locator('.libraryRow')
const send = async (files) => {
  await p.locator('.activity.running').waitFor({ state: 'hidden' })
  await p.locator('input[type=file]').setInputFiles(files)
  await button('发送').click()
  await p.locator('.attached').waitFor({ state: 'hidden' })
  await p.locator('.activity.running').waitFor({ state: 'hidden' })
}
const pick = async (label, name) => {
  await button('筛选文件').click()
  await p.getByRole('menuitem', { name: label }).hover()
  const option = p.getByRole('menuitemradio', { name, exact: true })
  await option.waitFor()
  if (label === '排序方式') await shot('library-sort')
  await option.click()
}
const close = async () => {
  await p.locator('[data-tip="关闭预览"]').click()
  await p.locator('.viewer').waitFor({ state: 'detached' })
}
try {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1150, 844))
  await p.emulateMedia({ reducedMotion: 'no-preference' })
  await button('离线预览').click()
  await p.locator('.nameplate').waitFor()
  const names = [
    '00-需求说明.txt',
    '项目规划.docx',
    '季度目标.pptx',
    '测试数据.csv',
    'Client.tsx',
    '封面设计.psd',
    '笔记.md',
    '财务报表.xlsx',
    '产品资料.zip',
    '配置.json',
    '项目预算.pdf',
    '音频说明.mp3',
  ]
  const docs = names.map((name) => ({
    name,
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('内部预览文件'),
  }))
  const video = join(home, '演示.webm')
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=640x360:d=3',
      '-c:v',
      'libvpx',
      '-threads',
      '2',
      '-deadline',
      'realtime',
      video,
    ],
    { windowsHide: true },
  )
  await p.locator('.nameplate').click()
  await button('资料库').click()
  await p.locator('.libraryPane').waitFor()
  assert.equal(await p.locator('.libraryTab').count(), 0)
  await send(docs.slice(0, 8))
  await rows.first().waitFor()
  assert.deepEqual(await p.locator('.libraryTab').allTextContents(), ['全部', '文件'])
  await send([
    { name: '设计预览.png', mimeType: 'image/png', buffer: readFileSync('build/icon.png') },
    { name: '演示.webm', mimeType: 'video/webm', buffer: readFileSync(video) },
    ...docs.slice(8, -1),
    {
      name: '预览.html',
      mimeType: 'text/html',
      buffer: Buffer.from('<h1>静态页面示例</h1><script>document.body.textContent="不应执行"</script>'),
    },
  ])
  await row('预览.html').waitFor({ state: 'attached' })
  assert.equal(await rows.count(), 14)
  assert.deepEqual(await p.locator('.libraryTab').allTextContents(), ['全部', '媒体', '文件', '网页'])
  await p.waitForFunction(() => document.querySelectorAll('.libraryRow .libraryPicture img').length === 2)
  assert.equal(await p.locator('.libraryRow video').count(), 0)
  await shot('library-main')
  await button('网页').click()
  await row('预览.html').click()
  await p.frameLocator('.webPage iframe').getByText('静态页面示例').waitFor()
  await close()
  await button('媒体').click()
  assert.equal(await rows.count(), 2)
  await p.evaluate(() => {
    window.observed = []
    document.addEventListener('animationstart', (e) => {
      if (e.animationName === 'previewFocus') window.observed.push('enter')
    })
    new MutationObserver((records) => {
      for (const r of records) if (r.target.matches('.mediaPreview[inert]')) window.observed.push('exit')
    }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['inert'] })
  })
  await row('设计预览').hover()
  await p.locator('.filePeek').waitFor()
  await shot('library-peek')
  await row('设计预览').click()
  await p.locator('.photo img').waitFor()
  await p.waitForFunction(() => window.observed.includes('enter'))
  await shot('library-photo')
  await close()
  await p.waitForFunction(() => window.observed.includes('exit'))
  await row('演示.webm').click()
  await p.locator('.moviePlayer video[data-ready]').waitFor()
  await p.waitForFunction(() => window.observed.filter((v) => v === 'enter').length >= 2)
  await p.keyboard.press('Escape')
  await p.locator('.viewer').waitFor({ state: 'detached' })
  assert.equal(await p.locator('.libraryPane').count(), 1)
  assert.ok(await p.evaluate(() => window.observed.filter((v) => v === 'exit').length >= 2))
  await row('设计预览').hover()
  await button('在本机收藏 设计预览.png').click()
  await button('动态').click()
  await button('资料库').click()
  await button('取消收藏 设计预览.png').waitFor({ state: 'attached' })
  await button('文件').click()
  assert.equal(await p.locator('.libraryPicture').count(), 0)
  await pick('排序方式', '名称')
  await pick('顺序', '升序')
  assert.equal(await rows.first().locator('.fileName').textContent(), names[0])
  await pick('筛选条件', '更早')
  await p.getByText('没有匹配的文件').waitFor()
  await p.locator('.libraryClear').click()
  await button('全部').click()
  await p.locator('.fileSearch input').fill('设计预览')
  assert.equal(await rows.count(), 1)
  await rows.first().hover()
  await button('更多操作 设计预览.png').click()
  await p.getByRole('menuitem', { name: '定位到消息' }).click()
  await p.locator('.thread .found').waitFor()
  await p.keyboard.press('Control+,')
  await choose(p, '主题', '浅色')
  await p.keyboard.press('Escape')
  await button('清空搜索').click()
  await shot('library-light')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await button('媒体').click()
  await row('设计预览').click()
  await p.locator('.photo img').waitFor()
  assert.equal(await p.locator('.photo>div').evaluate((el) => el.getAnimations().length), 0)
  await close()
  assert.deepEqual(errors, [])
  console.log(
    'Library dynamic filters, eager posters, web preview, card hover, favorites, navigation and media transitions passed',
  )
} catch (e) {
  console.error(e)
  await shot('library-failure')
  throw e
} finally {
  await app.close()
}
