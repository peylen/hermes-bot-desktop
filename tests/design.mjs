import { start, choose } from './helpers.mjs'
import assert from 'node:assert/strict'
const { app, page: p, shot, errors } = await start()
p.setDefaultTimeout(18000)
const drop = (name) => p.getByRole('combobox', { name, exact: true })
const key = (k) => p.keyboard.press(k)
const ready = () =>
  p.waitForFunction(() =>
    [...document.querySelectorAll('.dropPopup')].some(
      (el) => el.clientHeight > 0 && getComputedStyle(el).opacity === '1' && !el.hasAttribute('data-closed'),
    ),
  )
const dismiss = async () => {
  await key('Escape')
  await p.locator('.dropPopup:visible').first().waitFor({ state: 'hidden' })
}
const resize = (width) =>
  app.evaluate(({ BrowserWindow }, w) => BrowserWindow.getAllWindows()[0].setContentSize(w, 922), width)
const long = '品牌视觉系统设计规范与交付清单_终稿_包含全部修订与验收记录.docx'
const files = [
  long,
  '季度复盘.pptx',
  '产品说明.md',
  '统计报表.csv',
  '素材.7z',
  '导入脚本.py',
  '字体.woff2',
  '删除测试.bin',
]
const tray = p.locator('.draftFile')
const noOverflow = async (selector) =>
  assert.ok(
    await p
      .locator(selector)
      .evaluateAll((nodes) => nodes.length > 0 && nodes.every((el) => el.clientWidth + 1 >= el.scrollWidth)),
  )
try {
  await resize(1240)
  await p.getByText('离线预览', { exact: true }).click()
  await p
    .locator('.rosterRow')
    .filter({ has: p.getByText('程序开发', { exact: true }) })
    .click()
  await p.locator('.nameplate').getByText('程序开发').waitFor()
  await key('Control+,')
  await choose(p, '主题', '深色')
  await drop('主题').click()
  await ready()
  await shot('design-dropdown-dark')
  await dismiss()
  await drop('主题').click()
  await ready()
  await key('ArrowUp')
  await p.locator('.dropItem[data-highlighted]').filter({ hasText: '浅色' }).waitFor()
  await key('Enter')
  await p.locator('html[data-theme=light]').waitFor()
  await drop('强调色').click()
  await ready()
  await shot('design-dropdown-light')
  await dismiss()
  await key('Escape')
  await p.locator('.prefsCard').first().waitFor({ state: 'hidden' })
  await p.locator('input[type=file]').setInputFiles(
    files.map((name, i) => ({
      name,
      mimeType: 'application/octet-stream',
      buffer: Buffer.alloc((i + 1) * 14200),
    })),
  )
  await tray.nth(7).waitFor()
  await noOverflow('.draftFile')
  await shot('design-drafts')
  await tray.last().hover()
  await p.locator('[data-tip="移除附件"]').last().click()
  assert.equal(await tray.count(), 7)
  await p.locator('.ProseMirror').fill('本次交付的文件')
  await key('Enter')
  await p.locator('.fileCard').nth(6).waitFor()
  await p.locator('.activity.running').waitFor({ state: 'hidden' })
  await noOverflow('.fileCard')
  assert.equal(await p.locator('.fileCard .fileName').first().textContent(), long)
  assert.equal(await p.locator('.fileCard .fileName bdi:last-child').first().textContent(), '.docx')
  const transparent = async () =>
    assert.ok(
      await p
        .locator('.bubble.withFiles')
        .evaluateAll(
          (els) =>
            els.length > 0 &&
            els.every(
              (el) =>
                getComputedStyle(el).backgroundImage === 'none' &&
                getComputedStyle(el).backgroundColor === 'rgba(0, 0, 0, 0)',
            ),
        ),
    )
  await transparent()
  await shot('design-files-light')
  await p.locator('.nameplate').click()
  await drop('朗读声音').click()
  await ready()
  await shot('design-voice')
  await dismiss()
  await p.getByRole('button', { name: '资料库', exact: true }).click()
  await p.locator('.fileGroup').first().waitFor()
  await noOverflow('.fileGroup>div')
  await shot('design-library')
  await p.getByRole('button', { name: '筛选文件' }).click()
  await p.getByRole('menuitem', { name: '文件类型' }).hover()
  await p.getByRole('menuitemradio', { name: '表格' }).waitFor()
  await shot('design-filter')
  await p.getByRole('menuitemradio', { name: '表格', exact: true }).click()
  assert.equal(await p.locator('.fileGroup>div').count(), 1)
  assert.equal(await p.locator('.fileGroup .fileName').textContent(), '统计报表.csv')
  await p.locator('.libraryClear').click()
  await key('Control+,')
  await choose(p, '主题', '深色')
  await key('Escape')
  await transparent()
  await shot('design-files-dark')
  await p.locator('[data-tip="收起详情"]').click()
  await resize(790)
  await p.getByRole('button', { name: '更多操作', exact: true }).click()
  await p.locator('.context.addmenu').waitFor()
  await shot('design-narrow')
  await key('Escape')
  await p.locator('.context.addmenu').waitFor({ state: 'hidden' })
  await noOverflow('.fileCard')
  assert.equal(await p.locator('select').count(), 0)
  assert.deepEqual(errors, [])
  console.log('File cards, drafts, library, keyboard and dropdown checks passed')
} catch (e) {
  await shot('design-failure')
  throw e
} finally {
  await app.close()
}
