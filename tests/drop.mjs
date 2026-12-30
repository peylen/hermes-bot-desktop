import { start, choose } from './helpers.mjs'
import assert from 'node:assert/strict'
import { writeFileSync, copyFileSync, mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
const { app, page: p, shot, home, errors } = await start()
p.setDefaultTimeout(16000)
const cdp = await p.context().newCDPSession(p)
const overlay = p.locator('.fileDrop')
const drafts = p.locator('.draftFile')
const tray = p.locator('.attached')
const editor = p.locator('.ProseMirror')
const drag = (type, files, x = 535, y = 305) =>
  cdp.send('Input.dispatchDragEvent', { type, x, y, data: { items: [], files, dragOperationsMask: 1 } })
const hover = async (files) => {
  await drag('dragEnter', files)
  await drag('dragOver', files)
  await overlay.waitFor()
}
const finish = async (files) => {
  await drag('drop', files)
  await overlay.waitFor({ state: 'detached' })
}
const files = ['样片.webm', '图标.png', '项目源文件.zip', '项目说明.txt', '设计稿.docx', '演示文稿.pptx'].map(
  (n) => join(home, n),
)
try {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1350, 788))
  await p.getByText('离线预览', { exact: true }).click()
  await p.locator('.nameplate').click()
  await p.locator('.detail').waitFor()
  execFileSync(
    'ffmpeg',
    [
      '-v',
      'error',
      '-f',
      'lavfi',
      '-i',
      'color=c=teal:s=640x360:d=3',
      '-c:v',
      'libvpx',
      '-threads',
      '2',
      files[0],
    ],
    { windowsHide: true },
  )
  copyFileSync('build/icon.png', files[1])
  for (const path of files.slice(2)) writeFileSync(path, '项目说明文本')
  await hover(files)
  await drag('dragCancel', files)
  // CDP cancels without dispatching a DOM dragleave or dragend.
  await p.mouse.move(490, 330)
  await overlay.waitFor({ state: 'hidden' })
  await hover(files)
  await p.keyboard.press('Escape')
  await overlay.waitFor({ state: 'hidden' })
  await drag('dragCancel', files)
  await hover(files)
  await drag('dragOver', files, 500, 123)
  await overlay.waitFor()
  const rect = await p.locator('main').boundingBox()
  assert.deepEqual(await overlay.boundingBox(), rect)
  await drag('dragOver', files, 85, 310)
  await overlay.waitFor({ state: 'hidden' })
  await drag('dragCancel', files)
  assert.equal(await drafts.count(), 0)
  await hover(files)
  await overlay.evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)))
  await shot('drop-hover')
  await finish(files)
  await drafts.nth(5).waitFor()
  assert.equal(await drafts.count(), 6)
  assert.equal(await editor.textContent(), '')
  assert.equal(await p.locator('.fileCard').count(), 0)
  await tray.evaluate((el) =>
    Promise.all(
      el
        .getAnimations({ subtree: true })
        .filter((a) => a.effect.getTiming().iterations === 1)
        .map((a) => a.finished),
    ),
  )
  await shot('drop-files')
  const dimensions = await tray.evaluate((el) => [
    el.clientHeight,
    el.scrollHeight,
    el.scrollWidth,
    el.clientWidth,
  ])
  assert.ok(dimensions[0] === dimensions[1] && dimensions[2] > dimensions[3], dimensions)
  await tray.hover()
  await p.mouse.wheel(0, 470)
  await p.waitForFunction(() => document.querySelector('.attached').scrollLeft > 100)
  await shot('drop-scroll')
  await drafts.nth(1).hover()
  await p.waitForFunction(() => getComputedStyle(document.querySelectorAll('.draftRemove')[1]).opacity === '1')
  await shot('drop-thumbnail')
  await p.getByLabel('预览附件 图标.png', { exact: true }).click()
  await p.locator('.photo img').waitFor()
  assert.equal(await p.locator('[data-tip="固定到当前聊天"]').count(), 0)
  assert.equal(await p.locator('.quote').count(), 0)
  await shot('drop-photo')
  await p.keyboard.press('Escape')
  await p.locator('.viewer').waitFor({ state: 'hidden' })
  await p.getByLabel('预览附件 样片.webm', { exact: true }).click()
  await p.locator('.moviePlayer video').waitFor()
  await shot('drop-video')
  await drafts.first().hover()
  await drafts.first().locator('[data-tip="移除附件"]').click()
  await p.locator('.viewer').waitFor({ state: 'hidden' })
  assert.equal(await drafts.count(), 5)
  await editor.fill('保留草稿')
  const extra = join(home, '另一份.txt')
  writeFileSync(extra, '附加')
  const box = await editor.boundingBox()
  await hover([extra])
  await drag('dragOver', [extra], box.x + 5, box.y + 6)
  await drag('drop', [extra], box.x + 5, box.y + 6)
  await drafts.nth(5).waitFor()
  assert.equal(await drafts.count(), 6)
  assert.equal(await editor.textContent(), '保留草稿')
  const dir = join(home, 'folder')
  mkdirSync(dir)
  await hover([dir])
  await finish([dir])
  await p.getByText(/暂不支持直接添加文件夹/).waitFor()
  assert.equal(await drafts.count(), 6)
  await p.keyboard.press('Control+,')
  await choose(p, '主题', '浅色')
  await p.keyboard.press('Escape')
  await p.locator('[role=dialog]').waitFor({ state: 'hidden' })
  await hover(files.slice(2))
  await shot('drop-hover-light')
  await finish(files.slice(2))
  await p.getByText(/最多 8 个附件/).waitFor()
  assert.equal(await drafts.count(), 6)
  await p.getByRole('button', { name: '发送', exact: true }).click()
  await tray.waitFor({ state: 'detached' })
  assert.equal(await p.locator('.fileCard').count(), 6)
  assert.deepEqual(errors, [])
  console.log('Native files, drop target, cancel, tray, previews, folder, limits and send passed')
} catch (e) {
  console.error(e)
  await shot('drop-failure')
  throw e
} finally {
  await app.close()
}
