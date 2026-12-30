import assert from 'node:assert/strict'
import { start } from './helpers.mjs'

const { app, page, errors } = await start()
const message = '四月工作记录 📋\n第二行保留原文。'
try {
  // Keep normal test runs off the user's clipboard. In native mode restore
  // the previous clipboard inside the same main-process callback.
  await app.evaluate(({ clipboard }, native) => {
    const write = clipboard.writeText.bind(clipboard)
    globalThis.copies = []
    clipboard.writeText = (text) => {
      if (!native) {
        globalThis.copies.push(text)
        return
      }
      const formats = clipboard.availableFormats()
      if (formats.some((f) => !['text/plain', 'text/html', 'text/rtf', 'image/png'].includes(f))) {
        throw Error('剪贴板含有不支持恢复的格式，未执行写入')
      }
      const saved = {}
      if (formats.includes('text/plain')) saved.text = clipboard.readText()
      if (formats.includes('text/html')) saved.html = clipboard.readHTML()
      if (formats.includes('text/rtf')) saved.rtf = clipboard.readRTF()
      if (formats.includes('image/png')) saved.image = clipboard.readImage()
      write(text)
      if (clipboard.readText().replace(/\r\n/g, '\n') !== text) throw Error('系统剪贴板内容与预期不同')
      globalThis.copies.push(text)
      if (formats.length) clipboard.write(saved)
      else clipboard.clear()
    }
  }, process.argv.includes('--system'))

  const ready = app.waitForEvent('window')
  await page.evaluate(
    (text) =>
      window.hermes.openWindow('copy-test', {
        bots: [{ id: 'copy-test', name: '复制验收', role: 2, color: '#ffa413', section: '', pinned: false }],
        chats: {
          'copy-test': {
            sid: 'fixture',
            lines: [
              { id: 'first', row: 1701, text, side: 'bot' },
              { id: 'second', requestId: 'request-07', text: '另一条消息', side: 'user' },
            ],
          },
        },
      }),
    message,
  )
  const p = await ready
  p.setDefaultTimeout(8000)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach((w) => w.showInactive()))
  // The regression should pass even with navigator.clipboard unavailable.
  await p.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined }))
  async function copy(side, label) {
    await p.locator('.line.' + side + ' .bubble').click({ button: 'right' })
    await p.locator('.messageMenu').getByRole('button', { name: label, exact: true }).click()
    await p.locator('.messageMenu').waitFor({ state: 'hidden' })
    await p.getByText('已复制', { exact: true }).waitFor()
  }
  await copy('bot', '复制')
  await copy('bot', '复制消息 ID')
  await copy('user', '复制请求 ID')
  assert.deepEqual(await app.evaluate(() => globalThis.copies), [message, '1701', 'request-07'])
  assert.equal(
    await p.evaluate(() =>
      window.hermes.copyText(42).then(
        () => false,
        () => true,
      ),
    ),
    true,
  )
  // Verify conversion and IPC up to the native write without replacing system clipboard contents.
  await app.evaluate(({ clipboard }) => {
    globalThis.imageCopies = []
    clipboard.writeImage = (image) => {
      const { width, height } = image.getSize()
      const pixels = image.toBitmap()
      const at = (Math.floor(height / 2) * width + Math.floor(width / 2)) * 4
      globalThis.imageCopies.push({ width, height, center: Array.from(pixels.subarray(at, at + 4)) })
    }
  })
  const copied = () => app.evaluate(() => globalThis.imageCopies)
  const copyImage = async (target, label = '复制图片') => {
    const before = (await copied()).length
    await target.click({ button: 'right' })
    const action = p.locator('.floatBox').getByRole('button', { name: label, exact: true })
    await action.click()
    await p.getByText('图片已复制', { exact: true }).waitFor()
    for (let i = 0; i < 50 && (await copied()).length === before; i++) await p.waitForTimeout(40)
    const all = await copied()
    assert.equal(all.length, before + 1)
    return all.at(-1)
  }
  await p.locator('.ProseMirror').evaluate((el) => {
    const data = new DataTransfer()
    const canvas = document.createElement('canvas')
    for (const [width, mime] of [[622, 'image/png'], [807, 'image/jpeg']]) {
      canvas.width = width
      canvas.height = 383
      const ctx = canvas.getContext('2d')
      ctx.fillStyle = width === 622 ? '#22aa44' : '#1757c5'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      const bytes = Uint8Array.from(atob(canvas.toDataURL(mime).split(',')[1]), (c) => c.charCodeAt(0))
      data.items.add(new File([bytes], width === 622 ? 'green.png' : 'blue.jpg', { type: mime }))
    }
    el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
  })
  const draft = await copyImage(p.locator('.draftMedia img').first())
  assert.equal(draft.width, 622)
  await p.locator('.composer .send').click()
  const small = p.locator('.thread .visual img')
  await small.nth(1).waitFor()
  assert.deepEqual(await copyImage(small.first()), draft)
  await small.nth(1).click({ button: 'right' })
  const imagePopup = p.locator('.messageMenu')
  await imagePopup.getByText('复制文件名', { exact: true }).waitFor()
  await p.waitForTimeout(220)
  await imagePopup.screenshot({ path: 'output/playwright/chat-image-menu.png' })
  await p.keyboard.press('Escape')
  await imagePopup.waitFor({ state: 'hidden' })
  const jpeg = await copyImage(small.nth(1))
  assert.equal(jpeg.width, 807)
  assert.equal(jpeg.height, 383)
  await small.nth(1).click()
  await p.locator('.viewBar [aria-label="放大"]').click()
  const photo = p.locator('.photo img')
  await photo.click({ button: 'right' })
  await p.locator('.copyOptions').waitFor()
  await p.keyboard.press('Escape')
  await p.locator('.copyOptions').waitFor({ state: 'hidden' })
  assert.deepEqual(await copyImage(photo), jpeg)
  await p.locator('.viewBar [aria-label="标注图片"]').click()
  const layer = p.locator('.photo svg')
  const rect = await layer.boundingBox()
  await p.mouse.move(rect.x + rect.width * 0.4, rect.y + rect.height / 2)
  await p.mouse.down()
  await p.mouse.move(rect.x + rect.width * 0.6, rect.y + rect.height / 2, { steps: 6 })
  await p.mouse.up()
  await layer.click({ button: 'right' })
  await p.locator('.imageCommands').waitFor()
  await p.waitForTimeout(220)
  await p.locator('.imageCommands').screenshot({ path: 'output/playwright/preview-image-menu.png' })
  await p.keyboard.press('Escape')
  await p.locator('.imageCommands').waitFor({ state: 'hidden' })
  const annotated = await copyImage(layer, '复制带标注的图片')
  assert.equal(annotated.width, jpeg.width)
  assert.notDeepEqual(annotated.center, jpeg.center)
  assert.equal(await layer.locator('polyline').count(), 1)
  assert.deepEqual(await copyImage(layer), jpeg)
  assert.equal(await p.evaluate(() => window.hermes.copyImage(new Uint8Array(40)).then(() => false, () => true)), true)
  console.log('Draft, multi-image chat, zoom, escape, optional annotations, invalid input and source dimensions passed')
  assert.deepEqual(errors, [])
  console.log(
    'Message text, message ID, request ID and invalid input passed',
    process.argv.includes('--system') ? '(native)' : '(stub)',
  )
} finally {
  await app.close()
}
