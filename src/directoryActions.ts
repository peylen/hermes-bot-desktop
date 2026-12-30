import { ui } from './i18n/index.ts'
import type { DirectoryControls, Dialog } from './AgentResources'
import type { Workspace } from './gateway/model'
import { rows, isEnabled, type Item } from './gateway/directory'
import type { Dict, Method } from './types'
import type { AgentOperation } from '../electron/agentApi'

export function directoryActions(
  w: Workspace,
  profile: string,
  c: DirectoryControls,
  start: (r: Dict, slug: string) => void,
) {
  const rpc = async (method: Method, params: Dict) => {
    const r = await w.rpc(method, { ...params, profile })
    if (!r || r.error || r.ok === false || r.success === false) throw Error(r?.error || ui('网关未确认操作'))
    return r
  }
  const api = (action: AgentOperation, body?: Dict, id?: string, params?: Dict) =>
    window.hermes.agentAction(profile, action, { id, body, ...params })
  const open = c.open
  const confirm = (
    title: string,
    info: string,
    submit: NonNullable<Dialog['submit']>,
    action = ui('确认'),
    danger = false,
  ) => open({ title, info, submit, action, danger })
  function connect(x: Item, account?: Dict) {
    const reconnect = !!account || (x.managed && !x.accounts?.length)
    open({
      title: (reconnect ? ui('重新连接 ') : ui('连接 ')) + x.name,
      info: ui('授权由服务商确认。账号可能由多个智能体共享。'),
      action: ui('继续'),
      fields:
        !account && x.accounts?.length ? [{ key: 'alias', label: ui('新账号别名'), required: true }] : [],
      submit: async (v) => {
        const result = await rpc('connectors.connect', {
          connectors: [x.slug],
          owner: { type: 'account' },
          reconnect,
          ...(account?.alias || v.alias
            ? { alias: account?.alias || v.alias }
            : { connection_id: account?.connection_id }),
        })
        const target = rows(result.targets).find((t) => t.name === x.slug) || result.targets?.[0]
        if (!target || ['failed', 'expired', 'skipped', 'not_connected'].includes(target.state))
          throw Error(target?.detail || result.note || ui('网关未提供连接方式'))
        if (target.state === 'connected') return { notice: ui('已连接 ') + x.name }
        start(result, x.slug)
        return { notice: ui('等待授权') }
      },
    })
  }
  function tools(x: Item) {
    void c.inspect(async () => {
      const [r, policy] = await Promise.all([
        rpc('connectors.tools', { slug: x.slug, refresh: true }),
        rpc('connectors.policy.get', {}).catch(() => null),
      ])
      const layers = rows(policy?.layers),
        member = layers.find((l) => l.kind === 'member')
      const disabled = new Set<string>(member?.body?.tools?.[x.slug] || [])
      const all = rows(r.tools),
        editable = all.filter(
          (t) =>
            !t.deprecated &&
            !layers.some((l) => {
              const tags = l.body?.tags
              if (
                l.kind !== 'member' &&
                (l.body?.mode === 'deny-all' ||
                  l.body?.disabled_connectors?.includes(x.slug) ||
                  (l.body?.mode === 'allow' && !l.body?.connectors?.includes(x.slug)))
              )
                return true
              return (
                l.kind !== 'member' &&
                (l.body?.tools?.[x.slug]?.includes(t.slug) ||
                  tags?.disable?.some((v: string) => t.hints?.includes(v)) ||
                  (tags?.enable?.length && !tags.enable.some((v: string) => t.hints?.includes(v))))
              )
            }),
        )
      if (!all.length) return { title: x.name + ui(' · 工具'), info: ui('当前连接没有可用工具。') }
      if (!member?.revision || !editable.length)
        return {
          title: x.name + ui(' · 工具'),
          info: all.map((t) => t.name + ' · ' + t.description).join('\n'),
        }
      return {
        title: x.name + ui(' · 工具权限'),
        info:
          ui('仅修改当前账号可调整的工具。') +
          (all.length > editable.length ? ui('部分工具受组织策略限制。') : ''),
        fields: editable.map((t, i) => ({
          key: 'tool' + i,
          label: t.name || t.slug,
          kind: 'boolean' as const,
          value: !disabled.has(t.slug),
          hint: t.description,
        })),
        submit: async (v: Dict) => {
          const off = new Set(disabled)
          editable.forEach((t, i) => (v['tool' + i] ? off.delete(t.slug) : off.add(t.slug)))
          return rpc('connectors.policy.set', {
            change: { type: 'tools', connector: x.slug, disabled_tools: [...off] },
            expected_revision: member.revision,
          })
        },
      }
    })
  }
  function account(a: Dict, x: Item) {
    const label = a.alias || a.label || x.name
    open({
      title: label,
      options: {
        重新连接: () => connect(x, a),
        修改别名: () =>
          open({
            title: ui('修改别名'),
            fields: [{ key: 'alias', label: ui('账号别名'), value: a.alias || '', required: true }],
            submit: (v) =>
              rpc('connectors.accounts.rename', { connection_id: a.connection_id, alias: v.alias.trim() }),
          }),
        断开连接: () =>
          confirm(
            ui('断开 ') + label + '？',
            ui('共享这个账号的智能体也会失去连接。'),
            () => rpc('connectors.accounts.remove', { connection_id: a.connection_id }),
            ui('断开连接'),
            true,
          ),
      },
    })
  }
  async function review(x: Item, action: string): Promise<Dialog> {
    const identifier = x.target || x.raw.identifier
    const data = await api('skillReview', { identifier, action })
    const needed: string[] = data.acknowledgements_required || []
    const info = [
      data.summary,
      data.target_relative_path,
      data.scan?.summary,
      ...rows(data.scan?.findings).map((f) => f.severity + ' · ' + f.description),
      ...rows(data.files).map((f) => f.change + ' · ' + f.path),
    ]
      .filter(Boolean)
      .join('\n')
    if (
      data.scan?.policy === 'block' ||
      !data.confirmable ||
      !data.review_token ||
      data.action !== action ||
      data.identifier !== identifier
    )
      return { title: ui('网关暂不允许操作'), info }
    return {
      title: x.name,
      info,
      action: ui('确认操作'),
      fields: needed.map((key, i) => ({
        key: 'accept' + i,
        kind: 'boolean',
        value: false,
        label: ui('确认 ') + key,
      })),
      submit: async (v) => {
        if (needed.some((_, i) => !v['accept' + i])) throw Error(ui('请确认所有风险提示后再继续'))
        const result = await api('skillConfirm', {
          identifier,
          action,
          review_token: data.review_token,
          acknowledgements: needed,
        })
        if (!['pending', 'completed'].includes(result.state)) throw Error(result.message || ui('操作未完成'))
        return { notice: result.message || ui('已提交') }
      },
    }
  }
  function install(x: Item) {
    void c.inspect(async () => {
      if (x.kind === 'plugin') {
        const r = await rpc('plugins.manage', { action: 'inspect', catalog_name: x.slug })
        if (!r.agent || r.insecure || !r.sha)
          return {
            title: ui('暂不可安装'),
            info: r.desktop
              ? ui('这是为 Hermes 原版桌面程序编写的界面扩展，当前客户端无法加载。')
              : ui('未通过网关检查，请检查插件来源或版本。'),
          }
        if (x.raw.sha && x.raw.sha !== r.sha) throw Error(ui('网关与目录的插件版本不同，请刷新后核对。'))
        const capabilities = r.capabilities
        const info = [
          x.name,
          x.raw.repo,
          r.sha,
          ...(r.warnings || []),
          ...(capabilities?.declared || []).map(
            (key: string) => key + ' · ' + (capabilities.descriptions?.[key] || ''),
          ),
          ui('插件会在网关执行代码，请确认来源与权限。'),
        ]
          .filter(Boolean)
          .join('\n')
        return {
          title: ui('确认安装插件'),
          info,
          action: ui('安装'),
          submit: () =>
            rpc('plugins.manage', {
              action: 'install',
              catalog_name: x.slug,
              ref: r.sha,
              inspected_sha: r.sha,
              enable: false,
              ...(capabilities?.hash ? { capability_consent: { sha: r.sha, hash: capabilities.hash } } : {}),
            }),
        }
      }
      if (x.raw.provider) return review(x, 'install')
      const identifier = x.target
      const r = await api('skillScan', undefined, undefined, { identifier })
      const allowed = ['allow', 'ask'].includes(r.policy)
      return {
        title: allowed ? ui('确认安装技能') : ui('网关已阻止安装'),
        info: [identifier, r.summary, r.policy_reason, ...rows(r.findings).map((f) => f.description)]
          .filter(Boolean)
          .join('\n'),
        action: ui('安装'),
        submit: allowed
          ? async () => {
              const job = await api('skillInstall', { identifier })
              return { ...job, notice: ui('已提交安装请求') }
            }
          : undefined,
      }
    })
  }
  function primary(x: Item) {
    const r = x.installed || x.raw
    switch (x.kind) {
      case 'app':
        return connect(x)
      case 'mcp':
        return c.mcp(r)
      case 'provider':
        return c.signIn(r)
      case 'channel':
        if (r.relay_exclusive || r.blocked)
          return open({ title: x.name, info: r.blocked_reason || ui('由团队网关统一管理') })
        if (!r.id)
          return confirm(
            ui('安装消息平台'),
            r.disclosure || ui('将在当前网关安装插件及依赖。'),
            () => api('channelInstall', {}, r.name),
            ui('安装'),
          )
        return c.channel(r)
      case 'pair':
        return r.request_id
          ? confirm(
              ui('批准配对'),
              x.description,
              () => api('approve', { platform: r.platform, request_id: r.request_id }),
              ui('批准'),
            )
          : confirm(
              ui('撤销配对'),
              x.description,
              () => api('revoke', { platform: r.platform, user_id: r.user_id }),
              ui('撤销'),
              true,
            )
      case 'plugin':
        return r.legacy
          ? open({ title: x.name, info: ui('旧版网关仅提供全局插件列表，无法按智能体管理。') })
          : x.managed
            ? c.plugin(r)
            : install(x)
      case 'skill':
        if (x.raw.provider && x.managed) {
          const options: Record<string, () => void> = {}
          for (const action of x.raw.provider.actions || [])
            options[action === 'update' ? ui('更新') : action === 'uninstall' ? ui('卸载') : ui('安装')] =
              () => c.inspect(() => review(x, action))
          return open({ title: x.name, info: x.description, options })
        }
        return x.managed ? c.skill(r.name, r) : install(x)
    }
  }
  function toggle(x: Item) {
    const r = x.installed || x.raw,
      enable = !isEnabled(r)
    confirm((enable ? ui('启用 ') : ui('停用 ')) + x.name, ui('将在当前智能体中应用。'), () =>
      x.kind === 'mcp'
        ? api('mcpToggle', { enabled: enable }, x.name)
        : api('skillToggle', { name: r.name, path: r.path, enabled: enable }),
    )
  }
  function policy(x: Item) {
    void c.inspect(async () => {
      const r = await rpc('connectors.policy.get', {})
      const layer = rows(r.layers).find((l) => l.kind === 'member')
      if (!layer?.revision) throw Error(ui('没有修改此账号连接权限的权限'))
      return {
        title: (x.state?.enabled ? ui('停用 ') : ui('启用 ')) + x.name,
        info: ui('此权限影响当前账号，其他已授权智能体也可能受影响。'),
        submit: () =>
          rpc('connectors.policy.set', {
            expected_revision: layer.revision,
            change: { type: 'connector', connector: x.slug, enabled: !x.state?.enabled },
          }),
      }
    })
  }
  function updateSkills() {
    void c.inspect(async () => {
      const r = await api('skillUpdates')
      const list = rows(r.updates)
      return {
        title: ui('技能更新'),
        info: list.length ? list.map((x) => x.name || x.identifier).join('\n') : ui('暂无可用更新'),
        action: ui('更新全部'),
        submit: list.length
          ? async () => {
              const job = await api('skillUpdate', {})
              return { ...job, notice: ui('已提交更新请求') }
            }
          : undefined,
      }
    })
  }
  function updatePlugins() {
    void c.inspect(async () => {
      const r = await rpc('plugins.manage', { action: 'check' })
      if (!Array.isArray(r.check_results)) throw Error(ui('当前网关不支持检查插件更新'))
      const updates = rows(r.check_results).filter((x) => x.update_available)
      const unknown = rows(r.check_results).filter((x) => x.update_available == null)
      const info = [
        updates.length
          ? updates.map((x) => [x.name, x.current, x.latest].filter(Boolean).join(' · ')).join('\n')
          : ui('暂无可用更新'),
        ...unknown.map((x) => x.name + ' · ' + (x.reason || ui('无法确定版本'))),
      ].join('\n')
      return {
        title: ui('插件更新'),
        info,
        action: ui('更新全部'),
        submit: updates.length
          ? async () => {
              const result = await rpc('plugins.manage', { action: 'update_all' })
              const counts = (state: string) => rows(result.results).filter((x) => x.status === state).length
              return {
                notice:
                  ui('已更新 ') +
                  counts('updated') +
                  ui(' 个，需审核 ') +
                  counts('needs_review') +
                  ui(' 个，失败 ') +
                  counts('failed') +
                  ui(' 个，跳过 ') +
                  rows(result.skipped).length +
                  ui(' 个'),
              }
            }
          : undefined,
      }
    })
  }
  function autoUpdate() {
    void c.inspect(async () => {
      const r = await rpc('plugins.manage', { action: 'auto_update' })
      if (typeof r.auto_apply !== 'boolean') throw Error(ui('当前网关不支持自动更新'))
      return {
        title: ui('自动更新设置'),
        info: ui('由网关定期检查并应用允许自动更新的插件。'),
        fields: [{ kind: 'boolean', label: ui('自动更新插件'), key: 'enable', value: r.auto_apply }],
        submit: (v) => rpc('plugins.manage', { action: 'auto_update', enable: v.enable }),
      }
    })
  }
  return { updatePlugins, autoUpdate, primary, toggle, account, connect, policy, tools, updateSkills }
}
