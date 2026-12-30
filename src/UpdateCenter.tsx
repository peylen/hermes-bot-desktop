import { useEffect, useState } from 'react'
import { RefreshCw, Download, ArrowUpCircle, ChevronRight, Check, LoaderCircle } from 'lucide-react'
import { ui, locale } from './i18n/index'
import { Avatar } from './characters/Avatar'
import { CompanionSetup } from './CompanionSetup'
import { Modal } from './components'
import type { Workspace } from './gateway/model'
import type { UpdateAction, UpdatePreferences, UpdateState } from './updates'
import './updates.css'

function useUpdates() {
  const [state, set] = useState<UpdateState>()
  useEffect(() => {
    let live = true
    const unsubscribe = window.hermes.onUpdates((next) => {
      if (live) set(next)
    })
    void window.hermes.updates('status').then((next) => {
      if (live) set((s) => s ?? next)
    })
    return () => {
      live = false
      unsubscribe()
    }
  }, [])
  return state
}
export function UpdateEntry({
  open,
  login = false,
  expanded,
  pluginUpdate,
}: {
  open: () => void
  login?: boolean
  expanded?: boolean
  pluginUpdate?: boolean
}) {
  const state = useUpdates(),
    ready = state && ['ready', 'available', 'rollback'].includes(state.phase)
  const loading = state?.phase === 'downloading',
    label = ui('检查更新')
  return (
    <button
      className={'updateEntry' + (login ? ' loginUpdates' : '')}
      data-alert={ready || pluginUpdate || undefined}
      onClick={open}
      type="button"
      aria-label={label}
      aria-expanded={expanded}
      data-tip={login ? undefined : label}
    >
      {loading ? <LoaderCircle className="updateSpin" size={17} /> : <ArrowUpCircle size={17} />}
      {login && label}
    </button>
  )
}

export function UpdatesPanel({ close, w }: { close: () => void; w?: Workspace }) {
  const s = useUpdates()
  const [error, setError] = useState('')
  const act = async (action: UpdateAction, patch?: UpdatePreferences) => {
    setError('')
    try {
      await window.hermes.updates(action, patch)
      if (patch?.auto) void w?.companion?.detect()
    } catch {
      setError(ui('设置未保存，请重试'))
    }
  }
  useEffect(() => {
    void window.hermes.updates('status').then((st) => {
      if (!['ready', 'downloading', 'installing', 'checking', 'rollback', 'available'].includes(st.phase))
        void act('check')
    })
  }, [])
  const phase = s?.phase || 'checking',
    busy = ['checking', 'downloading', 'installing'].includes(phase)
  const available = phase === 'available' || phase === 'ready'
  const title =
    s?.issue === 'not-installed' || s?.issue === 'unconfigured'
      ? ui('版本信息')
      : {
          idle: ui('检查更新'),
          checking: ui('正在检查更新…'),
          current: ui('暂无可用更新'),
          available: ui('有新版本'),
          downloading: ui('正在后台下载'),
          ready: ui('已下载，重启即可升级'),
          skipped: ui('已跳过此版本'),
          installing: ui('正在准备安装…'),
          failed: ui('更新失败'),
          rollback: ui('更新未完成'),
        }[phase]
  const issues: Record<string, string> = {
    'not-installed': ui('请通过安装程序安装后再检查更新'),
    unconfigured: ui('开发环境未配置更新源'),
    unpublished: ui('GitHub 上的更新清单尚未发布或不可访问。'),
    network: ui('暂时无法连接 GitHub，请稍后重试。'),
    signature: ui('更新清单签名无效，已停止更新。'),
    integrity: ui('安装包校验未通过，请重新下载。'),
    disk: ui('磁盘空间不足'),
    backup: ui('无法准备恢复文件，已保留当前版本。'),
    rollback: ui('已回滚到上一版本，并跳过此次更新。'),
    recovery: ui('自动恢复未完成，请重新安装。'),
    failed: ui('无法完成更新，请重试。'),
  }
  const release = s?.release
  const tip = s?.issue
    ? issues[s.issue]
    : available
      ? ui('升级会重启所有窗口，请先保存草稿并结束通话。')
      : ''
  const notes =
    release?.notes ||
    [
      ui('自动检测配套插件，确认后安装并启用。'),
      ui('软件更新统一从 GitHub Releases 获取。'),
      ui('长对话按需加载更早的消息，向上翻页时保持阅读位置。'),
      ui('新增本机加密聊天缓存，可在通用设置中调整上限或清空。'),
      ui('重新设计「关于」页，修复小窗口下的布局问题。'),
    ].join('\n')
  return (
    <Modal cls="updatesPanel" close={close} title={ui('软件更新')} busy={phase === 'installing'}>
      <div className="updateBody">
        <section className="updateIntro">
          <Avatar bot={{ role: 13, color: '#ffa413' }} size={60} active mood={busy ? 'work' : 'idle'} />
          <div>
            <strong>
              Hermes Bot <span>v{s?.current}</span>
            </strong>
            <div role="status" data-phase={phase} key={phase}>
              {phase === 'current' || phase === 'ready' ? (
                <Check size={15} />
              ) : busy ? (
                <LoaderCircle className="updateSpin" size={14} />
              ) : null}
              {title}
              {release && phase !== 'current' ? ' · ' + release.version : ''}
              {phase === 'downloading' ? ' · ' + s?.progress + '%' : ''}
            </div>
          </div>
        </section>
        {phase === 'downloading' && <progress aria-label={title} max={100} value={s?.progress} />}
        {tip && <p className="updateTip">{tip}</p>}
        <details className="updateLog" key={release?.version || 'local'} open={available}>
          <summary>
            <ChevronRight size={15} />
            {ui('更新日志')}
            <span>{release?.notes ? release.version : s?.current}</span>
          </summary>
          <ul className="updateNotes">
            {notes
              .split(/\r?\n/)
              .filter((line) => line.trim())
              .map((line, i) => (
                <li key={i}>{line.replace(/^\s*[-*]\s+/, '')}</li>
              ))}
          </ul>
        </details>
        {s && (
          <div className="updateOptions">
            <button
              className="updateRow"
              role="switch"
              aria-label={ui('自动更新')}
              aria-checked={s.auto}
              disabled={phase === 'installing'}
              onClick={() => act('preferences', { auto: !s.auto })}
            >
              <span>
                {ui('自动更新')}
                <small>{ui('自动检查并静默下载，安装前由你确认。')}</small>
              </span>
              <i className={'switch ' + (s.auto ? 'on' : '')} />
            </button>
          </div>
        )}
        {error && <p className="error">{error}</p>}
        {w?.companion && w.bot && <CompanionSetup key={w.bot.id} plugin={w.companion} name={w.bot.name} />}
      </div>
      <div className="actions updateFooter">
        <small>
          GitHub Releases
          {s?.last && !busy && (
            <time>
              {ui('上次检查')} ·{' '}
              {new Date(s.last).toLocaleTimeString(locale, {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </time>
          )}
        </small>
        {(available || phase === 'downloading') && (
          <button onClick={() => act('skip')}>{ui('跳过此版本')}</button>
        )}
        {s?.skipped.stable && !available && (
          <button disabled={busy} onClick={() => act('reset')}>
            {ui('恢复已跳过版本')}
          </button>
        )}
        {available ? (
          <button className="primary" onClick={() => act('install')}>
            {phase === 'ready' ? <Check size={16} /> : <Download size={16} />}
            {ui('立即更新并重启')}
          </button>
        ) : (
          <button className="primary" disabled={busy} onClick={() => act('check')}>
            <RefreshCw className={busy ? 'updateSpin' : ''} size={15} />
            {ui('检查更新')}
          </button>
        )}
      </div>
    </Modal>
  )
}
