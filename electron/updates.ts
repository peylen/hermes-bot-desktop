import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { digest, download, getRelease, newer } from './releases.ts'
import type { Feed, Fetcher, Release } from './releases.ts'
import type { UpdateSettings, UpdateState, UpdatePreferences, UpdateAction } from '../src/updates.ts'

type Options = {
  dir: string
  current: string
  feed?: Feed
  installed: boolean
  fetcher: Fetcher
  emit: (state: UpdateState) => void
  apply: (path: string, release: Release) => Promise<void>
}
const defaults: UpdateSettings = { auto: true, channel: 'stable', skipped: {} }
function preferences(s: UpdateSettings, patch: UpdatePreferences) {
  if (!patch || typeof patch.auto !== 'boolean' || Object.keys(patch).some((k) => k !== 'auto'))
    throw Error('preferences')
  return { ...s, auto: patch.auto }
}
export class Updates {
  private options: Options
  private settings: UpdateSettings
  private settingsFile: string
  private pending: string
  private controller?: AbortController
  private active?: Promise<void>
  private aiAt = 0
  state: UpdateState
  constructor(opts: Options) {
    this.options = opts
    try {
      mkdirSync(opts.dir, { recursive: true })
    } catch {
      /* A read-only user directory must not prevent login. */
    }
    this.settingsFile = join(opts.dir, 'settings.json')
    this.pending = join(opts.dir, 'download.bin')
    const prefs = structuredClone(defaults)
    try {
      const { auto, skipped } = JSON.parse(readFileSync(this.settingsFile, 'utf8'))
      if (typeof auto === 'boolean') prefs.auto = auto
      if (typeof skipped?.stable === 'string') prefs.skipped.stable = skipped.stable
    } catch {}
    this.settings = prefs
    this.state = {
      ...prefs,
      phase: 'idle',
      current: opts.current,
      installed: opts.installed,
      progress: 0,
    }
    try {
      rmSync(this.pending + '.part', { force: true })
    } catch {}
  }
  private push(s: Partial<UpdateState>) {
    this.state = { ...this.state, ...s }
    this.options.emit(this.state)
  }
  private save(p: UpdateSettings) {
    writeFileSync(this.settingsFile + '.new', JSON.stringify(p))
    renameSync(this.settingsFile + '.new', this.settingsFile)
    this.settings = p
    this.push(p)
  }
  recovered(version: string, failed: boolean, channel: 'stable') {
    if (channel === 'stable') this.save({ ...this.settings, skipped: { stable: version } })
    this.push({ phase: 'rollback', issue: failed ? 'recovery' : 'rollback' })
  }
  private work(task: (signal: AbortSignal) => Promise<void>) {
    const controller = new AbortController()
    this.controller = controller
    const job = Promise.resolve()
      .then(() => task(controller.signal))
      .catch((e) => {
        if (!controller.signal.aborted)
          this.push({
            phase: 'failed',
            issue: [
              'network',
              'unpublished',
              'integrity',
              'signature',
              'disk',
              'backup',
              'unconfigured',
              'not-installed',
            ].includes(e.message)
              ? e.message
              : 'failed',
          })
      })
      .finally(() => {
        if (this.controller === controller) {
          this.active = undefined
          this.controller = undefined
        }
      })
    this.active = job
    return job
  }
  private requireFeed() {
    const { feed, installed } = this.options
    if (!feed) throw Error('unconfigured')
    if (!installed) throw Error('not-installed')
    return feed
  }
  private async acquire(signal: AbortSignal, install: boolean) {
    const release = this.state.release
    if (
      !release ||
      !newer(release.version, this.state.current) ||
      release.channel !== this.settings.channel
    )
      throw Error('version')
    this.requireFeed()
    if (!existsSync(this.pending) || (await digest(this.pending)) !== release.sha256) {
      this.push({ phase: 'downloading', progress: 0, issue: undefined })
      await download(release, this.pending, this.options.fetcher, signal, (progress) =>
        this.push({ progress }),
      )
    }
    signal.throwIfAborted()
    if (!install) {
      this.push({ phase: 'ready', progress: 100 })
      return
    }
    this.push({ phase: 'installing', issue: undefined, progress: 100 })
    await this.options.apply(this.pending, release)
  }
  async check(automatic = false) {
    if (
      automatic &&
      (!this.settings.auto || this.state.phase === 'rollback' || this.state.phase === 'ready')
    )
      return
    if (this.active || this.state.phase === 'installing') return
    await this.work(async (signal) => {
      this.push({
        phase: 'checking',
        issue: undefined,
        progress: 0,
        release: undefined,
      })
      const feed = this.requireFeed()
      const { channel, skipped } = this.settings
      const release = await getRelease(feed, this.options.fetcher, signal)
      signal.throwIfAborted()
      const last = Date.now()
      if (!newer(release.version, this.state.current)) {
        rmSync(this.pending, { force: true })
        this.push({ phase: 'current', release, last })
        return
      }
      if (skipped[channel] === release.version) {
        this.push({ phase: 'skipped', release, last })
        return
      }
      const ready = existsSync(this.pending) && (await digest(this.pending)) === release.sha256
      this.push({
        phase: ready ? 'ready' : 'available',
        release,
        last,
        progress: ready ? 100 : 0,
      })
      if (!ready && automatic && this.settings.auto) await this.acquire(signal, false)
    })
  }
  async forAgent() {
    if (
      Date.now() - this.aiAt > 60000 &&
      !this.active &&
      this.state.phase !== 'ready' &&
      this.state.phase !== 'rollback'
    ) {
      this.aiAt = Date.now()
      await this.check()
    }
    const { current, channel, release, phase } = this.state
    return {
      current,
      channel,
      status: phase,
      ...(release && phase !== 'failed' ? { latest: release.version } : {}),
    }
  }
  async act(action: UpdateAction, patch?: UpdatePreferences) {
    if (action === 'status' || this.state.phase === 'installing') return this.state
    if (action === 'check') {
      await this.check()
      return this.state
    }
    if (this.active) {
      if (action !== 'skip' && action !== 'preferences') return this.state
      this.controller?.abort()
      await this.active
      this.push({
        phase: this.state.release ? 'available' : 'idle',
        progress: 0,
      })
    }
    const s = this.settings
    if (action === 'preferences' && patch) {
      const next = preferences(s, patch)
      this.save(next)
      if (next.auto) {
        await this.check(true)
      } else if (this.state.phase === 'downloading' || this.state.phase === 'checking') {
        this.push({
          phase: this.state.release ? 'available' : 'idle',
          progress: 0,
        })
      }
    } else if (action === 'skip' || action === 'reset') {
      const skipped = { ...s.skipped }
      if (action === 'skip' && this.state.release && newer(this.state.release.version, this.state.current))
        skipped[s.channel] = this.state.release.version
      else if (action === 'reset') delete skipped[s.channel]
      else return this.state
      this.save({ ...s, skipped })
      rmSync(this.pending, { force: true })
      if (action === 'skip') this.push({ phase: 'skipped', progress: 0 })
      else await this.check()
    } else if (
      action === 'install' &&
      this.state.release &&
      ['available', 'ready', 'failed'].includes(this.state.phase)
    ) {
      await this.work((signal) => this.acquire(signal, true))
    }
    return this.state
  }
}
