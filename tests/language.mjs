import assert from 'node:assert/strict'
import { start } from './helpers.mjs'
export async function checkLanguage(p, shot, app) {
  p.setDefaultTimeout(10000)
  const setLang = async (name, lang) => {
    await p.locator('.loginLanguage,.settingLanguage').click()
    await p.getByRole('option', { name, exact: true }).click()
    await p.locator('html[lang="' + lang + '"]').waitFor()
    await p.locator('.dropPopup').waitFor({ state: 'hidden' })
  }
  const button = (name) => p.getByRole('button', { name, exact: true })
  const checkEnglish = async (selector) => {
    const leaked = await p
      .locator(selector)
      .first()
      .evaluate((root) => {
        const words = [
          root.innerText,
          ...[...root.querySelectorAll('[placeholder],[data-tip],[aria-label]')].flatMap((n) =>
            ['aria-label', 'placeholder', 'data-tip'].map((k) => n.getAttribute(k)),
          ),
        ]
        return [
          ...new Set(
            words
              .join('\n')
              .split('\n')
              .filter((v) => /\p{Script=Han}/u.test(v)),
          ),
        ]
      })
    assert.deepEqual(leaked, [], selector + ' leaked ' + leaked.join(' / '))
  }
  if (app) {
    await p.locator('html[lang="zh-TW"]').waitFor()
    await p.getByPlaceholder('輸入帳號').fill('测试名字')
    await button('登入').waitFor()
    await shot('lang-login-tw')
  }
  await setLang('English', 'en')
  if (app) assert.equal(await p.getByPlaceholder('Enter username').inputValue(), '测试名字')
  await checkEnglish('.login')
  await p.reload()
  await p.locator('html[lang=en]').waitFor()
  await button('Offline preview').click()
  await p.locator('.nameplate').waitFor()
  await p.locator('.ProseMirror').fill('草稿 / Draft')
  await p.locator('.nameplate').click()
  await p.locator('.right').waitFor()
  await button('Library').click()
  await p.locator('.right').getByText('No files in this chat', { exact: true }).waitFor()
  await button('Activity').click()
  await p.waitForTimeout(400)
  await shot('lang-chat-en')
  await checkEnglish('.right')
  await p.locator('.detailTools button').last().click()
  await p.locator('.right').waitFor({ state: 'detached' })
  await p.keyboard.press('Control+,')
  await p.locator('.settingLanguage').waitFor()
  const settings = p.locator('.centerModal')
  const nav = (name) => settings.locator('nav').getByText(name, { exact: true }).click()
  await shot('lang-prefs-en')
  await checkEnglish('.centerModal')
  if (app) {
    await app.evaluate(({ Tray }) => {
      const save = Tray.prototype.setContextMenu
      Tray.prototype.setContextMenu = function (m) {
        globalThis.labels = m.items.map((i) => i.label)
        return save.call(this, m)
      }
    })
    await settings.getByText('Minimize to system tray', { exact: true }).click()
    await p.waitForTimeout(150)
    assert.ok((await app.evaluate(() => globalThis.labels)).includes('Quit Hermes Bot'))
  }
  await setLang('繁體中文', 'zh-TW')
  await settings.getByText('最小化至系統匣', { exact: true }).waitFor()
  if (app) assert.ok((await app.evaluate(() => globalThis.labels)).includes('結束 Hermes Bot'))
  await shot('lang-prefs-tw')
  if (app) await settings.getByText('最小化至系統匣', { exact: true }).click()
  await setLang('简体中文', 'zh-CN')
  await settings.getByText('启动与布局', { exact: true }).waitFor()
  if (app) {
    await setLang('跟随系统语言', 'zh-TW')
    await app.evaluate(() => {
      process.env.BOT_TEST_LANGUAGES = 'en-US,zh-TW'
    })
    await p.evaluate(() => window.dispatchEvent(new Event('languagechange')))
    await p.locator('html[lang=en]').waitFor()
    await settings.locator('.settingLanguage').getByText('System default').waitFor()
    const next = app.waitForEvent('window')
    await p.evaluate(() =>
      window.hermes.openWindow('0', {
        bots: [{ id: '0', name: '设置', role: 0, color: '#ffa413', section: '' }],
        chats: { 0: { sid: '0', lines: [{ id: 'message', side: 'bot', text: '关闭' }] } },
      }),
    )
    const other = await next
    try {
      await other.locator('.nameplate').getByText('设置', { exact: true }).waitFor()
      await other.locator('.thread').getByText('关闭', { exact: true }).waitFor()
      await setLang('繁體中文', 'zh-TW')
      await other.locator('html[lang="zh-TW"]').waitFor()
      await other.locator('.thread').getByText('关闭', { exact: true }).waitFor()
      await setLang('English', 'en')
      await other.locator('html[lang=en]').waitFor()
      await other.locator('.nameplate').getByText('设置', { exact: true }).waitFor()
      await other.locator('.thread').getByText('关闭', { exact: true }).waitFor()
      await app.evaluate(() => {
        process.env.BOT_TEST_LANGUAGES = 'zh-CN'
      })
      await p.evaluate(() => window.dispatchEvent(new Event('languagechange')))
      assert.equal(await p.locator('html').getAttribute('lang'), 'en')
    } finally {
      await other.close()
    }
  } else await setLang('English', 'en')
  await nav('Notifications')
  await checkEnglish('.centerModal')
  if (app)
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setContentSize(760, 580))
  for (const title of [
    'Usage',
    'Permissions',
    'Vault',
    'Model',
    'Voice',
    'Sessions',
    'Gateway & system',
    'Advanced',
    'About',
    'General',
  ]) {
    await nav(title)
    await p.waitForTimeout(120)
    await checkEnglish('.centerModal')
    assert.ok(await settings.locator('article').evaluate((el) => el.scrollWidth <= el.clientWidth + 2), title)
  }
  await p.evaluate(() => {
    localStorage.setItem('hermesbot.theme', 'light')
    window.dispatchEvent(new Event('bot-theme'))
  })
  await shot('lang-compact-en')
  await p.keyboard.press('Escape')
  await settings.waitFor({ state: 'hidden' })
  assert.equal(await p.locator('.ProseMirror').innerText(), '草稿 / Draft')
  await p.keyboard.press('Control+n')
  await p.locator('.shapes').waitFor()
  await checkEnglish('.create')
  await p.keyboard.press('Escape')
  await p.locator('.create').waitFor({ state: 'hidden' })
  await p.keyboard.press('Control+/')
  await p.locator('.keyGrid').waitFor()
  await checkEnglish('.keyGrid')
  await shot('lang-keys-en')
  console.log(
    'System language, overrides, persistence, draft, tray, settings, library and keyboard shortcuts OK',
  )
}
if (import.meta.main) {
  process.env.BOT_TEST_LANGUAGES = 'zh-Hant-HK,en-GB'
  const { app, page, shot, errors } = await start()
  try {
    await checkLanguage(page, shot, app)
    assert.deepEqual(errors, [])
  } catch (e) {
    await shot('lang-failed')
    throw e
  } finally {
    await app.close()
  }
}
