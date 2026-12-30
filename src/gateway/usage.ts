import type { RPC } from './protocol'
import type { Dict } from '../types'

// Session-authority gateways can expose only session.stats. Keep the older
// usage shape for the account menu and the detailed usage view.
export async function readUsage(rpc: RPC, profile: string, sid: string): Promise<Dict> {
  const params = { profile, session_id: sid }
  const usage = await rpc('session.usage', params).catch(() => null)
  if (usage && !usage.error && Object.keys(usage).length) return usage
  const stats = await rpc('session.stats', params)
  if (!stats || stats.error || !Object.keys(stats).length) return {}
  const max = stats.context_length || stats.config_context_length
  return {
    model: stats.model,
    input: stats.input_tokens ?? stats.prompt_tokens,
    output: stats.output_tokens ?? stats.completion_tokens,
    calls: stats.api_calls,
    reasoning: stats.reasoning_tokens,
    cache_read: stats.cache_read_tokens,
    cache_write: stats.cache_write_tokens,
    context_used: stats.context_tokens,
    context_max: max,
    context_percent:
      max > 0 && Number.isFinite(stats.context_tokens) ? (stats.context_tokens * 100) / max : undefined,
    compressions: stats.compression_count,
    avg_tps: stats.tokens_per_s,
    cost_usd: stats.cost_usd,
    plan_gauge: stats.plan_gauge,
  }
}
