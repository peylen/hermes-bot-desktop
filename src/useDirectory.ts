import { ui } from './i18n/index.ts'
import { useEffect, useMemo, useState } from 'react'
import type { Workspace } from './gateway/model'
import type { Dict, Method } from './types'
import { connections, inventory, rows, type Area } from './gateway/directory'
import { clean } from './gateway/protocol'
import type { AgentOperation } from '../electron/agentApi'

export function useDirectory(w: Workspace, profile: string, area: Area, revision: number) {
  const [meta, metadata] = useState<Dict>({})
  const [local, base] = useState<Dict[]>([]),
    [online, remote] = useState<Dict[]>([])
  const [live, update] = useState<Dict>({}),
    [issues, warn] = useState<string[]>([])
  const [pending, wait] = useState(false),
    [sync, syncing] = useState(false)
  const [hits, setHits] = useState<Dict[]>([]),
    [scanning, busy] = useState(false),
    [cursor, next] = useState('')
  const [request, search] = useState<{ q: string; source: string; cursor?: string }>(),
    [problem, error] = useState('')
  useEffect(() => {
    let active = true
    const failed = (message: string) => {
      if (active) warn((old) => [...old, message])
    }
    warn([])
    wait(true)
    const jobs: Promise<void>[] = []
    function read(key: string, label: string, fn: () => Promise<any>) {
      jobs.push(
        fn()
          .then((data) => {
            if (active) update((old) => ({ ...old, [key]: data }))
          })
          .catch(() => failed(label)),
      )
    }
    const rpc = (name: Method, extra: Dict = {}) => w.rpc(name, { profile, ...extra })
    const api = (a: AgentOperation) => window.hermes.agentAction(profile, a)
    jobs.push(
      window.hermes
        .market('directory')
        .then((data) => {
          if (active) metadata(data)
        })
        .catch(() => failed(ui('应用分类'))),
    )
    if (area === 'apps') {
      if (!w.demo) {
        read('apps', ui('应用目录'), async () => (await rpc('connectors.catalog')).connectors)
        read(
          'states',
          ui('连接状态'),
          async () => (await rpc('connectors.list', { owner: { type: 'account' } })).connectors,
        )
        read('accounts', ui('应用账号'), async () => (await rpc('connectors.accounts')).accounts)
        read('servers', ui('MCP 服务'), async () => (await rpc('mcp.servers.list')).servers)
        read(
          'runtime',
          ui('MCP 运行状态'),
          async () => (await rpc('mcp.servers.status').catch(() => null))?.servers,
        )
        read('providers', ui('供应商登录'), async () => (await api('accounts')).providers)
        read('channels', ui('消息渠道'), () => api('channels'))
        read('pairing', ui('用户配对'), () => api('pairing'))
      }
    } else {
      jobs.push(
        window.hermes
          .market(area)
          .then((data) => {
            if (active) base(data.rows)
          })
          .catch(() => failed(ui('本地目录'))),
      )
      if (!w.demo) {
        syncing(true)
        void window.hermes
          .market(area, true)
          .then((data) => {
            if (active) remote(data.rows)
          })
          .catch(() => failed(ui('公共目录更新')))
          .finally(() => {
            if (active) syncing(false)
          })
        if (area === 'plugins')
          read('installed', ui('已安装插件'), async () => {
            const value = await rpc('plugins.manage', { action: 'list' }).catch(() => null)
            if (Array.isArray(value?.plugins)) return value.plugins
            // plugins.list has no profile parameter; only the default profile can use the legacy snapshot.
            const legacy = await w.rpc('plugins.list')
            if (!Array.isArray(legacy?.plugins)) throw Error(ui('无法读取插件'))
            return legacy.plugins.map((x: Dict) => ({ ...x, legacy: true, global: profile !== 'default' }))
          })
        else {
          read('installed', ui('已安装技能'), async () => {
            const result = await api('installedSkills').catch(() => null)
            if (Array.isArray(result)) return result
            if (Array.isArray(result?.skills)) return result.skills
            return (await w.rpc('profiles.describe', { name: profile })).skills
          })
          read('official', ui('官方技能'), async () => (await api('officialSkills')).skills)
          read('sources', ui('技能来源'), () => api('skillSources'))
        }
      }
    }
    void Promise.all(jobs).then(() => {
      if (active) wait(false)
    })
    return () => {
      active = false
    }
  }, [w, profile, area, revision])
  useEffect(() => {
    let active = true
    if (!request) {
      setHits([])
      next('')
      busy(false)
      error('')
      return
    }
    busy(true)
    error('')
    void window.hermes
      .agentAction(profile, 'skills', request)
      .then((data) => {
        if (!active) return
        setHits((old) => [
          ...(request.cursor ? old : []),
          ...rows(data.results).map((r) => ({
            ...r,
            installed: !!(r.installed || data.installed?.[r.identifier]),
          })),
        ])
        next(data.next_cursor || '')
        if (data.provider_errors?.length || data.timed_out?.length) error(ui('部分来源未返回结果'))
        else if (!data.results?.length) error(ui('当前来源没有更多匹配结果'))
      })
      .catch((e) => {
        if (active) error(clean(e))
      })
      .finally(() => {
        if (active) busy(false)
      })
    return () => {
      active = false
    }
  }, [profile, request])
  const items = useMemo(
    () =>
      area === 'apps' ? connections(live, meta, w.demo) : inventory(area, meta, local, online, live, hits),
    [area, live, meta, w.demo, local, online, hits],
  )
  return {
    meta,
    items,
    issues,
    pending,
    sync,
    problem,
    scanning,
    search,
    request,
    cursor,
    sources: rows(live.sources?.sources),
  }
}
