import { app, BrowserWindow, ipcMain, session } from 'electron'
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { copyFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { Updates } from './updates'
import { digest, type Release, type Feed } from './releases'

export function startUpdates(url: string, testing: boolean) {
  const dir = join(app.getPath('userData'), 'updates'),
    tx = join(dir, 'transaction')
  const old = join(process.resourcesPath, 'recovery.bin')
  const seal = join(process.resourcesPath, 'installed.sha256')
  const feedFile = join(__dirname, 'update.json')
  const installed = app.isPackaged && process.platform === 'win32' && existsSync(old) && existsSync(seal)
  let feed: Feed | undefined
  if (app.isPackaged && existsSync(feedFile)) {
    try {
      feed = JSON.parse(readFileSync(feedFile, 'utf8'))
    } catch {}
  }
  const challenge = process.env.HERMES_BOOT_CHALLENGE
  delete process.env.HERMES_BOOT_CHALLENGE
  const notify = (channel: string, data: unknown) => {
    for (const w of BrowserWindow.getAllWindows())
      if (!w.isDestroyed() && w.webContents.getURL() === url) w.webContents.send(channel, data)
  }
  const privateFrame = (e: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent) =>
    e.senderFrame === e.sender.mainFrame && e.senderFrame?.url === url
  async function apply(path: string, release: Release) {
    if (!installed || !feed || existsSync(tx)) throw Error('backup')
    const token = randomUUID()
    mkdirSync(tx)
    let launched = false
    try {
      const previous = readFileSync(seal, 'utf8').trim().toLowerCase()
      if (!/^[a-f0-9]{64}$/.test(previous) || (await digest(old)) !== previous) throw Error('backup')
      const guard = join(tx, 'guard.exe')
      const backup = join(tx, 'restore.exe')
      await copyFile(old, backup)
      await copyFile(path, join(tx, 'next.exe'))
      if ((await digest(backup)) !== previous || (await digest(join(tx, 'next.exe'))) !== release.sha256)
        throw Error('integrity')
      writeFileSync(guard, readFileSync(join(__dirname, 'UpdateGuard.bin')), { flag: 'wx' })
      writeFileSync(
        join(tx, 'target.json'),
        JSON.stringify({ channel: release.channel, version: release.version }),
      )
      const child = spawn(
        guard,
        [String(process.pid), process.execPath, release.sha256, previous, token, release.version],
        {
          windowsHide: true,
          detached: true,
          stdio: 'ignore',
          cwd: tx,
        },
      )
      let failed = false
      child.once('error', () => {
        failed = true
      })
      for (let i = 0; i < 100 && !failed && child.exitCode === null; i++) {
        await wait(100)
        if (existsSync(join(tx, 'armed')) && readFileSync(join(tx, 'armed'), 'utf8') === token) {
          launched = true
          child.unref()
          app.quit()
          return
        }
      }
      if (!failed && child.exitCode === null) child.kill()
      throw Error('backup')
    } finally {
      if (!launched) await rm(tx, { recursive: true, force: true, maxRetries: 4 })
    }
  }
  // Electron may omit Response.url. Enforce HTTPS before each request and
  // redirect in a dedicated session that never shares gateway cookies.
  const transport = session.fromPartition('hermes-updates', { cache: false })
  transport.webRequest.onBeforeRequest((details, respond) => {
    try {
      const target = new URL(details.url)
      respond({ cancel: target.protocol !== 'https:' || !!target.username || !!target.password })
    } catch {
      respond({ cancel: true })
    }
  })
  const updater = new Updates({
    dir,
    installed,
    feed,
    current: app.getVersion(),
    apply,
    fetcher: (address, init) => transport.fetch(address, { ...init, bypassCustomProtocolHandlers: true }),
    emit: (data) => notify('update-state', data),
  })
  const result = join(tx, 'result')
  function finish() {
    if (!existsSync(result)) return
    const state = readFileSync(result, 'utf8')
    if (state === 'rollback' || state === 'recovery-failed') {
      const { version, channel } = JSON.parse(readFileSync(join(tx, 'target.json'), 'utf8'))
      updater.recovered(version, state === 'recovery-failed', channel)
    }
    if (state === 'success' || state === 'rollback') {
      try {
        rmSync(join(dir, 'download.bin'), { force: true })
      } catch {}
      void rm(tx, { recursive: true, force: true, maxRetries: 8, retryDelay: 350 }).catch(() => {})
    }
  }
  if (!challenge) {
    try {
      finish()
    } catch {}
  }
  ipcMain.on('ui-ready', (e) => {
    if (!privateFrame(e) || !installed || !challenge || !/^[a-f0-9-]{36}$/.test(challenge)) return
    try {
      if (readFileSync(join(tx, 'armed'), 'utf8') !== challenge) return
      writeFileSync(join(tx, 'boot.ok'), challenge + ':' + app.getVersion())
      const timer = setInterval(() => {
        if (existsSync(result)) {
          clearInterval(timer)
          try {
            finish()
          } catch {}
        }
      }, 1000)
      timer.unref()
      setTimeout(() => clearInterval(timer), 120000).unref()
    } catch {}
  })
  ipcMain.handle('can-preview', (e) => privateFrame(e) && testing)
  ipcMain.handle('update-control', (e, action, patch) => {
    if (!privateFrame(e)) throw Error('Invalid updater caller')
    return updater.act(action, patch)
  })
  if (installed) {
    const poll = () => {
      void updater.check(true).catch(() => {})
    }
    setTimeout(poll, 45000).unref()
    setInterval(poll, 6 * 3600_000).unref()
  }
  return updater
}
