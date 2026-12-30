import { start, choose } from './helpers.mjs'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { zipSync, strToU8 } from 'fflate'
import assert from 'node:assert/strict'
const { app, page: p, shot, errors, home } = await start()
p.setDefaultTimeout(15000)
const file = (name, mimeType, data) => ({ name, mimeType, buffer: Buffer.from(data) })
const send = async (text, files = []) => {
  await p.locator('.activity.running').waitFor({ state: 'hidden' })
  if (files.length) await p.locator('input[type=file]').setInputFiles(files)
  await p.locator('.ProseMirror').fill(text)
  await p.keyboard.press('Enter')
  await p
    .locator('.ProseMirror')
    .filter({ hasText: text.slice(0, 4) })
    .waitFor({ state: 'hidden' })
}
const close = () => p.locator('[data-tip="关闭预览"]').click()
const clickFile = (name) => p.locator('.fileMain').filter({ hasText: name }).click()
try {
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(1230, 810))
  await p.getByText('离线预览', { exact: true }).click()
  await p.locator('.nameplate').waitFor()
  await p
    .locator('.rosterRow')
    .filter({ has: p.getByText('程序开发', { exact: true }) })
    .click()
  await p.locator('.nameplate').getByText('程序开发').waitFor()
  await send('测试'.repeat(1450))
  await p.locator('.expandText').waitFor()
  await shot('folded')
  await p.locator('.expandText').click()
  await p.locator('.expandText[aria-expanded=true]').waitFor()
  await p.locator('.expandText').click()
  assert.equal(await p.locator('.richBody.folded').textContent(), '测试'.repeat(1450))
  const pdf = makePdf()
  const book = zipSync({
    'xl/workbook.xml': strToU8(
      '<workbook xmlns:r="urn:test"><sheets><sheet name="项目" r:id="id1"/></sheets></workbook>',
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      '<Relationships><Relationship Id="id1" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    'xl/worksheets/sheet1.xml': strToU8(
      '<worksheet><sheetData><row><c r="A1" t="inlineStr"><is><t>项目</t></is></c><c r="B1" t="inlineStr"><is><t>工时</t></is></c></row><row><c r="A2" t="inlineStr"><is><t>插画</t></is></c><c r="B2"><v>16</v></c></row></sheetData></worksheet>',
    ),
  })
  const output = join(home, 'test.webm')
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
      output,
    ],
    { windowsHide: true },
  )
  const audio = execFileSync(
    'ffmpeg',
    ['-v', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=8000:cl=mono', '-t', '4', '-f', 'mp3', 'pipe:1'],
    { windowsHide: true },
  )
  await send('查看本周交付的文件', [
    file('排期.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', book),
    file('提案.pdf', 'application/pdf', pdf),
    file('旁白.mp3', 'audio/mpeg', audio),
    file('费用.csv', 'text/csv', '名称,金额\n印刷,240\n装订,80'),
    file('配置.json', 'application/json', '{"标题":"提案","版本":2}'),
    file('资料.zip', 'application/zip', book),
  ])
  await p.locator('.fileCard').last().waitFor()
  await shot('file-cards')
  const archive = join(home, 'archive.zip')
  await app.evaluate(
    ({ session }, path) =>
      session.defaultSession.once('will-download', (_, item) => item.setSavePath(path)) && true,
    archive,
  )
  await clickFile('资料.zip')
  await p.waitForTimeout(800)
  assert.deepEqual(readFileSync(archive), Buffer.from(book))
  await clickFile('排期.xlsx')
  await p.locator('.gridScroll td').first().click()
  await p.keyboard.press('Shift+ArrowRight')
  assert.equal(await p.locator('.range').count(), 2)
  await shot('sheet')
  await close()
  await clickFile('费用.csv')
  await p.getByText('印刷', { exact: true }).waitFor()
  await close()
  await clickFile('配置.json')
  await p.locator('.textFile').getByText(/提案/).first().waitFor()
  await p.locator('[data-tip="固定到当前聊天"]').click()
  await p.locator('[data-tip="展开聊天"]').click()
  await shot('file-reply')
  await close()
  await p.locator('.pinnedDoc [data-tip=取消固定]').click()
  await clickFile('提案.pdf')
  await p.locator('.pdfPages').waitFor()
  await p.locator('[data-tip="放大"]').click()
  await p.waitForFunction(
    () => {
      const c = document.querySelector('.pdfPaper canvas')
      if (!c || c.width <= 300) return false
      const ctx = c.getContext('2d')
      const data = ctx.getImageData(0, 0, c.width, Math.floor(c.height / 2)).data
      return data.some((v, i) => i % 4 === 0 && v === 51 && data[i + 2] === 153)
    },
    {},
    { timeout: 12000 },
  )
  await shot('pdf')
  await close()
  await p.locator('.compactPlayer [aria-label=播放]').click()
  await choose(p, '播放速度', '1.25×')
  await clickFile('旁白.mp3')
  await p.locator('.viewer .transport').waitFor()
  await shot('audio-player')
  await close()
  await send('检查图片和视频', [
    file('标志.png', 'image/png', readFileSync('build/icon.png')),
    file('示例.webm', 'video/webm', readFileSync(output)),
  ])
  await p.locator('.visual img').click()
  await p.locator('[data-tip="标注图片"]').click()
  await p.locator('.photo svg').click()
  await shot('annotation')
  await p.locator('[data-tip="撤销标注"]').click()
  await close()
  await p.locator('.visual video').click()
  const player = p.locator('.moviePlayer')
  const time = player.locator('.movieTime')
  const volume = player.locator('.movieVolume')
  await p.waitForFunction(() => Number.isFinite(document.querySelector('.moviePlayer video')?.duration))
  await player.locator('video').evaluate((el) => {
    el.pause()
    el.currentTime = el.duration
  })
  await time.filter({ hasText: '0:00' }).waitFor()
  await p.mouse.move(250, 135)
  await shot('video')
  const bar = await player.locator('.transport').boundingBox()
  const picture = await player.locator('video').boundingBox()
  assert.ok(Math.abs(bar.width - picture.width) < 2)
  assert.equal(await volume.isVisible(), false)
  await time.click()
  await volume.waitFor()
  await volume.locator('[data-tip="静音"]').click()
  assert.ok(await player.locator('video').evaluate((el) => el.muted))
  await volume.locator('[data-tip="取消静音"]').click()
  await volume.getByRole('slider').press('Home')
  await volume.getByRole('slider').press('ArrowRight')
  assert.equal(await player.locator('video').evaluate((el) => el.volume), 0.01)
  await shot('video-volume')
  await p.keyboard.press('Escape')
  await volume.waitFor({ state: 'hidden' })
  await player.getByLabel('播放进度').press('Home')
  await p.waitForFunction(() => document.querySelector('.moviePlayer video')?.currentTime === 0)
  await choose(p, '播放速度', '1.5×', p.locator('.viewer'))
  await p.locator('[data-tip="全屏"]').click()
  await p.waitForFunction(() => !!document.fullscreenElement)
  await time.click()
  await volume.waitFor()
  await time.click()
  await volume.waitFor({ state: 'hidden' })
  await choose(p, '播放速度', '2×', p.locator('.viewer'))
  assert.equal(await p.locator('.moviePlayer video').evaluate((el) => el.playbackRate), 2)
  await p.evaluate(() => document.exitFullscreen())
  await close()
  await send(
    [
      '| 格式 | 适用场景 |',
      '| --- | --- |',
      '| 代码 | 一键复制 |',
      '| 公式 | $E=mc^2$ |',
      '',
      '~~~python',
      'def greet(name):',
      '    return name',
      '~~~',
      '',
      '$$',
      'x^2 + y^2 = 1',
      '$$',
      '',
      '~~~mermaid',
      'flowchart LR',
      ' A[消息] --> B{类型}',
      ' B --> C[媒体播放]',
      ' B --> D[表格预览]',
      '~~~',
    ].join('\n'),
  )
  await p.locator('.katex-display').waitFor()
  await p.locator('.diagram').waitFor()
  await p.locator('.diagram').evaluate((img) => img.decode())
  await p.locator('.richTable').evaluate((el) => el.scrollIntoView({ block: 'start' }))
  await shot('rich')
  await p.locator('.richTable').hover()
  await p.locator('[data-tip="复制格式"]').click()
  await shot('formatting')
  assert.deepEqual(errors, [])
  console.log('Attachment, document, long message, media and rich text checks passed')
} catch (e) {
  console.error(e)
  await shot('file-failure')
  throw e
} finally {
  await app.close()
}

function makePdf() {
  const commands =
    '0.2 0.4 0.6 rg 48 694 514 70 re f\n1 1 1 rg BT /F1 26 Tf 65 722 Td (Hermes Bot | PDF Preview) Tj ET\n0.2 0.2 0.2 rg BT /F1 15 Tf 48 640 Td (File attachments   /   Preview and discuss) Tj ET\n'
  const entries = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 610 810] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    '<< /Length ' + commands.length + ' >>\nstream\n' + commands + 'endstream',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  let data = '%PDF-1.4\n',
    xref = 'xref\n0 6\n0000000000 65535 f \n'
  entries.forEach((s, i) => {
    xref += String(data.length).padStart(10, '0') + ' 00000 n \n'
    data += i + 1 + ' 0 obj\n' + s + '\nendobj\n'
  })
  return data + xref + 'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n' + data.length + '\n%%EOF\n'
}
