import type { Dict } from '../types'
import type { Workspace } from './model'

// Catalog entries are scoped to the current profile. Never carry over credentials or profile instructions.
export async function integrations(w: Workspace, profile: string): Promise<Dict[]> {
  if (w.demo) return []
  const [catalog, plugins, agent] = await Promise.allSettled([
    w.rpc('connectors.catalog', { profile }),
    w.rpc('plugins.list'),
    w.rpc('profiles.describe', { name: profile }).then((r) => r.skills || []),
  ])
  if ([catalog, plugins, agent].every((result) => result.status === 'rejected'))
    throw Error('当前网关未提供应用和技能目录')
  const result: Dict[] = catalog.status === 'fulfilled' ? [...(catalog.value.connectors || [])] : []
  if (plugins.status === 'fulfilled')
    for (const p of plugins.value.plugins || [])
      result.push({
        name: p.name,
        category: '插件',
        slug: 'plugin:' + p.name,
        description: [p.version, p.tools ? p.tools + ' 个工具' : ''].filter(Boolean).join(' · '),
        enabled: !!p.enabled,
      })
  if (agent.status === 'fulfilled')
    for (const s of agent.value)
      result.push({
        name: s.name,
        category: '技能',
        slug: 'skill:' + s.name,
        description: '当前 Bot 的技能',
        enabled: !!s.enabled,
      })
  return result
}
