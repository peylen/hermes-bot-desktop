import { projectSlug, projectUrl } from '../project.ts'
import type { Dict } from '../types'
import { ui } from '../i18n/index.ts'

export const pluginName = 'hermes-bot-settings'
export const pluginSource = projectSlug + '/plugins/' + pluginName
const sourceURL = projectUrl + '.git#plugins/' + pluginName
const day = 86400000
type State = 'unknown' | 'missing' | 'disabled' | 'enabled' | 'other'
type Action = 'list' | 'check' | 'inspect' | 'install' | 'toggle' | 'update'
type Review =
  { kind: 'install'; sha: string; hash?: string; details: string[] } | { kind: 'update'; details: string[] }
type Host = {
  profile: string
  scope: string[]
  current: () => boolean
  emit: () => void
  request: (params: Dict) => Promise<Dict>
}

const commit = /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i
const label = (value: unknown) => (typeof value === 'string' && /^[\w.+-]{1,64}$/.test(value) ? value : '')

function strings(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((s) => typeof s === 'string' && s.trim())) throw Error()
  return value
}

function inspect(result: Dict): Review {
  if (
    result.ok !== true ||
    result.agent !== true ||
    result.agent_name !== pluginName ||
    result.insecure !== false ||
    !commit.test(label(result.sha))
  )
    throw Error()
  const { capabilities: caps } = result
  const details = strings(result.warnings ?? []).slice()
  if (caps != null) {
    const declared = strings(caps.declared)
    if (!declared.length || !/^[a-f0-9]{64}$/i.test(label(caps.hash))) throw Error()
    for (const key of declared) {
      const description = caps.descriptions?.[key]
      details.push(typeof description === 'string' ? key + ' · ' + description : key)
    }
  }
  return { kind: 'install', sha: result.sha, hash: caps?.hash, details }
}

function activationNote(result: Dict, action: Action) {
  const a = result.activation
  if (a?.load_error || a?.missing_dependencies?.length) return ui('插件加载异常，请在网关检查依赖和日志。')
  if (result.restart_required) return ui('请重启网关，再新建会话使用插件。')
  if (a?.deferred?.tools?.length || a?.deferred?.prompt?.length)
    return ui('插件已启用，新建会话后可使用新工具。')
  if (action === 'update') return result.unchanged ? ui('暂无可用更新') : ui('插件已更新')
  return result.gateway_reloaded
    ? ui('插件已启用，网关已重载。')
    : ui('插件已启用。若工具未出现，请新建会话。')
}

// One instance per authenticated gateway, installation and profile. Never persist
// source responses, approvals, server names or account identifiers.
export class Companion {
  private host: Host
  private key = ''
  private fingerprint = ''
  private lastCheck = 0
  private dismissed = false
  private generation = 0
  state: State = 'unknown'
  busy?: Action
  review?: Review
  version = ''
  available = false
  target = ''
  note = ''
  constructor(host: Host) {
    this.host = host
  }

  get prompt() {
    return !this.dismissed && this.state === 'missing'
  }

  private async preferences() {
    if (this.key) return
    try {
      const data = new TextEncoder().encode(JSON.stringify([...this.host.scope, this.host.profile]))
      const digest = await crypto.subtle.digest('SHA-256', data)
      this.key =
        'hermesbot.companion.' +
        Array.from(new Uint8Array(digest), (n) => n.toString(16).padStart(2, '0')).join('')
      this.dismissed = localStorage.getItem(this.key) === 'off'
      const time = Number(localStorage.getItem(this.key + '.check'))
      if (time > 0 && time <= Date.now()) this.lastCheck = time
    } catch {
      /* Private storage may be unavailable. Keep the choice in memory. */
    }
  }

  dismiss() {
    this.dismissed = true
    try {
      if (this.key) localStorage.setItem(this.key, 'off')
    } catch {}
    this.host.emit()
  }

  forget() {
    try {
      if (this.key) {
        localStorage.removeItem(this.key)
        localStorage.removeItem(this.key + '.check')
      }
    } catch {}
    this.cancelReview()
  }

  cancelReview() {
    this.review = undefined
    this.generation++
    this.host.emit()
  }

  private async request(action: Action, params: Dict = {}) {
    if (!this.host.current()) throw Error()
    const result = await this.host.request({
      profile: this.host.profile,
      action,
      ...params,
    })
    if (!result || !this.host.current()) throw Error()
    return result
  }

  private async list() {
    const result = await this.request('list')
    if (
      result.ok === false ||
      !Array.isArray(result.plugins) ||
      result.plugins.some((row: Dict) => !row || typeof row.name !== 'string')
    )
      throw Error()
    const matches = result.plugins.filter((row: Dict) => row.name === pluginName || row.key === pluginName)
    const row = matches[0]
    const identity = JSON.stringify([
      matches.length,
      row?.name,
      row?.status,
      row?.version,
      row?.installed_sha,
      row?.installed_source,
      row?.key,
    ])
    if (this.fingerprint && identity !== this.fingerprint) {
      this.available = false
      this.target = ''
      this.lastCheck = 0
      this.note = ''
      this.review = undefined
    }
    this.fingerprint = identity
    this.version = label(row?.version)
    if (!row) this.state = 'missing'
    else if (
      matches.length !== 1 ||
      row.name !== pluginName ||
      (row.key && row.key !== pluginName) ||
      (row.installed_source && ![sourceURL, pluginSource].includes(row.installed_source))
    )
      this.state = 'other'
    else if (['active', 'enabled', 'default', 'always on'].includes(row.status)) this.state = 'enabled'
    else if (['disabled', 'not enabled', 'inactive'].includes(row.status)) this.state = 'disabled'
    else this.state = 'other'
    if (this.state === 'enabled' && row.update_available === true) {
      this.available = true
      this.target = label(row.update_target)
    }
  }

  private async run(action: Action, task: () => Promise<void>) {
    if (this.busy || !this.host.current()) return
    this.busy = action
    this.host.emit()
    try {
      await task()
    } catch {
      this.review = undefined
      if (this.busy === 'list') {
        this.version = ''
        this.state = 'unknown'
        this.available = false
        this.note = ui('无法读取插件列表，请检查网关版本、连接和管理权限。')
      } else if (this.busy === 'inspect') {
        this.note = ui('无法验证插件来源。请确认网关有仓库读取权限，或使用离线包。')
      } else if (this.busy === 'check') {
        this.note = ui('暂时无法检查插件更新，请稍后重试。')
      } else {
        // A lost receipt can follow a successful write. Require a new list before retrying.
        this.state = 'unknown'
        this.available = false
        this.note = ui('操作未确认。请检查网关权限和安全扫描结果，再重新检测。')
      }
    } finally {
      this.busy = undefined
      if (this.host.current()) this.host.emit()
    }
  }

  async detect(mode: 'auto' | 'list' | 'manual' = 'auto') {
    return this.run('list', async () => {
      await this.preferences()
      if (this.state === 'unknown') this.note = ''
      await this.list()
      if (
        this.state !== 'enabled' ||
        mode === 'list' ||
        (mode === 'auto' && Date.now() - this.lastCheck < day)
      )
        return
      this.lastCheck = Date.now()
      this.busy = 'check'
      this.host.emit()
      const result = await this.request('check')
      if (result.ok === false || !Array.isArray(result.check_results)) throw Error()
      const row = result.check_results.find((r: Dict) => r?.name === pluginName)
      this.available = row?.update_available === true
      this.target = this.available ? label(row.latest) : ''
      if (typeof row?.update_available !== 'boolean') {
        this.note = row ? ui('网关未提供此插件的更新信息') : ui('请在网关更新手动安装的插件')
        return
      }
      try {
        if (this.key) localStorage.setItem(this.key + '.check', String(this.lastCheck))
      } catch {}
      if (mode === 'manual' || this.available)
        this.note = this.available ? ui('有新版本') : ui('暂无可用更新')
    })
  }

  async inspect() {
    if (this.state !== 'missing') return
    const generation = this.generation
    return this.run('inspect', async () => {
      this.note = ''
      const review = inspect(await this.request('inspect', { identifier: pluginSource }))
      if (generation === this.generation) this.review = review
    })
  }

  async apply(review?: Review) {
    if (review !== this.review) return
    const action =
      this.state === 'missing' && review?.kind === 'install'
        ? 'install'
        : this.state === 'disabled'
          ? 'toggle'
          : this.state === 'enabled' && this.available
            ? 'update'
            : undefined
    if (!action) return
    const generation = this.generation
    const identity = this.fingerprint
    return this.run(action, async () => {
      this.review = undefined
      this.note = ''
      // Reconcile changes made in the web dashboard or a second desktop window.
      await this.list()
      if (identity !== this.fingerprint || generation !== this.generation) return
      const params =
        review?.kind === 'install'
          ? {
              identifier: pluginSource,
              inspected_sha: review.sha,
              enable: true,
              ...(review.hash ? { capability_consent: { sha: review.sha, hash: review.hash } } : {}),
            }
          : action === 'toggle'
            ? { key: pluginName, enable: true }
            : {
                name: pluginName,
                ...(review?.kind === 'update' ? { accept_capabilities: true } : {}),
              }
      const r = await this.request(action, params)
      if (r.scan_blocked) {
        this.note = ui('安全检查阻止了此次更新')
        return
      }
      if (action === 'update' && r.consent_required && !review) {
        const details = strings(r.delta_lines)
        if (!details.length) throw Error()
        if (generation === this.generation) this.review = { kind: 'update', details }
        return
      }
      if (r.ok !== true || r.consent_required || (r.plugin_name && r.plugin_name !== pluginName))
        throw Error()
      await this.list()
      this.available = false
      this.target = ''
      this.note =
        this.state === 'enabled'
          ? activationNote(r, action)
          : this.state === 'disabled'
            ? ui('插件已安装，尚未启用。')
            : ui('未能确认插件状态，请重新检测。')
    })
  }
}
