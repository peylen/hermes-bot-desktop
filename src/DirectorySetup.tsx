import { ui } from './i18n/index.ts'
import { useEffect, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { ArrowUpRight } from 'lucide-react'
import type { Workspace } from './gateway/model'
import type { Dict } from './types'
import { clean } from './gateway/protocol'
import { rows, type Item } from './gateway/directory'
import type { DirectoryControls } from './AgentResources'

type Props = { x: Item; w: Workspace; profile: string; refresh: () => void; controls: DirectoryControls }
type Flow = 'telegram' | 'relay' | 'mcp'
export function DirectorySetup({ x, w, profile, refresh, controls }: Props) {
  const [flow, begin] = useState<Flow>(),
    [snapshot, set] = useState<Dict>({}),
    [note, notify] = useState('')
  const [relay, links] = useState<Dict>()
  const bridge = window.hermes
  const platform = x.slug
  const telegram = x.kind === 'channel' && platform === 'telegram' && !x.raw.relay_exclusive
  const shared = x.kind === 'channel' && !!x.raw.relay_fronted
  const oauth = x.kind === 'mcp' && ['http', 'sse', 'streamable-http', 'remote'].includes(x.raw.transport)
  useEffect(() => {
    if (!shared) return
    let live = true
    bridge
      .agentAction(profile, 'relay')
      .then((r) => {
        if (live) links(r)
      })
      .catch((e) => {
        if (live) notify(clean(e))
      })
    return () => {
      live = false
    }
  }, [shared, platform, profile])
  useEffect(() => {
    if (!flow) return
    let active = true,
      done = false,
      timer: number,
      session = '',
      listener = '',
      pairing = ''
    const stop = () => {
      if (listener) void bridge.mcpCancel(listener).catch(() => {})
      if (!done && session)
        void w
          .rpc('mcp.servers.oauth.cancel', { profile, name: platform, session_id: session })
          .catch(() => {})
      if (!done && pairing)
        void bridge.agentAction(profile, 'telegramCancel', { id: pairing }).catch(() => {})
    }
    const fail = (err: unknown) => {
      if (active) {
        begin(undefined)
        notify(clean(err))
      }
    }
    const finish = (text: string) => {
      done = true
      begin(undefined)
      notify(text)
      refresh()
    }
    const until = Date.now() + 360000
    const loop = (poll: () => Promise<boolean>) => {
      const run = async () => {
        if (!active) return
        if (Date.now() > until) throw Error(ui('授权等待超时，请重试'))
        if (!(await poll()) && active) timer = window.setTimeout(() => void run().catch(fail), 2300)
      }
      timer = window.setTimeout(() => void run().catch(fail), 1800)
    }
    async function start() {
      if (flow === 'mcp') {
        const local = await bridge.mcpListen()
        listener = local.id
        if (!active) return stop()
        const callback = bridge.mcpWait(listener)
        const r = await w.rpc('mcp.servers.oauth.start', {
          name: platform,
          profile,
          client_redirect_uri: local.redirectUri,
        })
        session = r.session_id
        if (!active) return stop()
        if (!r.ok || !session || !r.auth_url) throw Error(r.error_message || ui('当前服务未提供 OAuth 登录'))
        const url = new URL(r.auth_url)
        if (url.protocol !== 'https:' || url.searchParams.get('redirect_uri') !== local.redirectUri)
          throw Error(ui('此网关或服务商要求固定回调地址，请在网关所在机器完成登录。'))
        set({ url: url.href })
        const data = await callback
        if (!active) return
        if (!data.state || !data.code || data.error) throw Error(ui('授权未完成或已超时'))
        const params = { profile, name: platform, session_id: session }
        const response = await w.rpc('mcp.servers.oauth.callback', {
          ...params,
          code: data.code,
          state: data.state,
          ...(data.iss ? { iss: data.iss } : {}),
        })
        if (!active) return
        if (!response.ok) throw Error(ui('服务商授权未通过网关校验'))
        loop(async () => {
          const r = await w.rpc('mcp.servers.oauth.poll', params)
          if (!active) return true
          if (!r.ok || r.status === 'error') throw Error(r.error_message || ui('授权失败'))
          if (r.status === 'approved') {
            finish(ui('授权成功'))
            return true
          }
          return false
        })
      } else if (flow === 'telegram') {
        const r = await bridge.agentAction(profile, 'telegramStart', { body: {} })
        pairing = r.pairing_id
        if (!active) return stop()
        if (!pairing || !r.deep_link) throw Error(ui('网关未返回扫码信息'))
        set({ url: r.deep_link, qr: r.qr_payload || r.deep_link })
        loop(async () => {
          const result = await bridge.agentAction(profile, 'telegramStatus', { id: pairing })
          if (!active) return true
          if (result.status !== 'ready') return false
          set({ ready: true })
          controls.open({
            title: ui('启用 Telegram'),
            info: ui('保存后会替换当前智能体的 Telegram 配置并尝试重启网关。'),
            fields: [
              {
                key: 'users',
                label: ui('允许使用的用户 ID，用逗号分隔'),
                value: result.owner_user_id || '',
                required: true,
              },
            ],
            action: ui('保存并启用'),
            submit: async (v) => {
              const ids = String(v.users)
                .trim()
                .split(/[,，\s]+/)
              if (ids.some((id) => !/^\d+$/.test(id))) throw Error(ui('用户 ID 应为纯数字'))
              const saved = await bridge.agentAction(profile, 'telegramApply', {
                id: pairing,
                body: { allowed_user_ids: ids },
              })
              done = true
              begin(undefined)
              return { restart_required: saved.needs_restart }
            },
          })
          return true
        })
      } else {
        const r = await bridge.agentAction(profile, 'relayLink', { id: platform })
        if (!active) return
        if (!r.code || !r.command) throw Error(ui('网关未提供绑定码'))
        set({ url: r.bot_url, command: r.command })
        loop(async () => {
          const result = await bridge.agentAction(profile, 'relayState', { id: r.code })
          if (!active) return true
          if (result.state === 'pending') return false
          if (result.state === 'refused') throw Error(result.reason || ui('绑定被拒绝'))
          const updated = await bridge.agentAction(profile, 'relay')
          if (active) {
            links(updated)
            finish(ui('绑定码已失效或已使用，账号列表已同步。'))
          }
          return true
        })
      }
    }
    void start().catch(fail)
    return () => {
      active = false
      clearTimeout(timer)
      stop()
    }
  }, [flow, platform, profile])
  const run = (kind: Flow) => {
    set({})
    notify('')
    begin(kind)
  }
  if (!telegram && !shared && !oauth) return null
  const accounts = rows(rows(relay?.platforms).find((item) => item.platform === platform)?.accounts)
  const external = (url: string, label: string) =>
    typeof url === 'string' &&
    /^https:\/\//i.test(url) && (
      <button onClick={() => bridge.openWeb(url).catch(w.handle)}>
        {label}
        <ArrowUpRight size={13} />
      </button>
    )
  return (
    <div className="hubSetup">
      {flow ? (
        <>
          {snapshot.qr && snapshot.qr.length < 1800 && (
            <QRCodeSVG
              role="img"
              aria-label={ui('Telegram 授权二维码')}
              value={snapshot.qr}
              marginSize={4}
              size={158}
            />
          )}
          <p>
            {snapshot.ready
              ? ui('已扫码，请确认配置。取消后可结束本次配对。')
              : snapshot.command
                ? ui('将下方一次性指令发送给共享机器人。')
                : flow === 'telegram'
                  ? ui('使用 Telegram 扫码或打开链接，完成后返回。')
                  : ui('请完成授权，窗口将自动同步。')}
          </p>
          {snapshot.command && <code>{snapshot.command}</code>}
          <div className="hubButtons">
            {external(snapshot.url, ui('打开授权页面'))}
            <button onClick={() => begin(undefined)}>{ui('结束等待')}</button>
          </div>
        </>
      ) : (
        <>
          <div className="hubButtons">
            {oauth && (
              <button onClick={() => run('mcp')}>
                {x.raw.oauth_tokens_present ? ui('重新授权') : ui('OAuth 登录')}
              </button>
            )}
            {telegram && <button onClick={() => run('telegram')}>{ui('扫码配置 Telegram')}</button>}
            {shared &&
              relay &&
              (relay.managed_by === 'portal' ? (
                external(relay.portal_url, ui('在 Nous Portal 管理绑定'))
              ) : (
                <button onClick={() => run('relay')}>{ui('绑定共享机器人')}</button>
              ))}
          </div>
          {accounts.map((a) => (
            <button
              className="hubAccount"
              key={a.platformUserId}
              onClick={() =>
                controls.open({
                  title: ui('解除绑定'),
                  info: a.displayName || a.platformUserId,
                  danger: true,
                  action: ui('解除绑定'),
                  submit: async () => {
                    const r = await bridge.agentAction(profile, 'relayRemove', {
                      id: platform,
                      session: a.platformUserId,
                    })
                    if (!r.unlinked) throw Error(ui('网关未确认解绑'))
                    links(await bridge.agentAction(profile, 'relay'))
                  },
                })
              }
            >
              {a.displayName || a.handle || a.platformUserId}
              <small>{ui('解除绑定')}</small>
            </button>
          ))}
        </>
      )}
      {note && <p role="status">{note}</p>}
    </div>
  )
}
