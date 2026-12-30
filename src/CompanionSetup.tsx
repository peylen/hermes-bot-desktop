import { useEffect, useState } from 'react'
import { ChevronRight, Github, LoaderCircle, Package, X } from 'lucide-react'
import { Avatar } from './characters/Avatar'
import { Modal } from './components'
import { ui } from './i18n/index'
import { pluginSource, pluginName, type Companion } from './gateway/companion'
import { saveBlob } from './attachments'

type Props = { plugin: Companion; name: string }

export function CompanionPrompt({ plugin, name }: Props) {
  const [open, setOpen] = useState(false)
  if (!plugin.prompt && !open) return null
  const hide = ui('不再提醒此智能体')
  return (
    <>
      {plugin.prompt && (
        <div className="companionPrompt">
          <button
            onClick={() => {
              setOpen(true)
              void plugin.inspect()
            }}
          >
            <Avatar bot={{ role: 13, color: '#ffa413' }} size={26} active />
            <span>{ui('启用完整桌面体验')}</span>
            <ChevronRight size={14} />
          </button>
          <button data-tip={hide} aria-label={hide} onClick={() => plugin.dismiss()}>
            <X size={14} />
          </button>
        </div>
      )}
      {open && <CompanionDialog name={name} plugin={plugin} close={() => setOpen(false)} />}
    </>
  )
}

function SourceDetails({ sha }: { sha?: string }) {
  return (
    <details className="pluginOrigin">
      <summary>
        <Github size={17} strokeWidth={1.8} />
        <span>{pluginSource.split('/').slice(0, 2).join('/')}</span>
        {sha && <code>{sha.slice(0, 8)}</code>}
        <ChevronRight size={15} />
      </summary>
      <div>
        <code>{pluginSource}</code>
        {sha && <code>Git · {sha}</code>}
      </div>
    </details>
  )
}

function CompanionDialog({ plugin, name, close }: Props & { close: () => void }) {
  const { state, busy, note, review } = plugin
  const ready = state === 'enabled'
  const install = review?.kind === 'install' ? review : undefined
  useEffect(() => () => plugin.cancelReview(), [plugin])
  const run = () => {
    if (ready) return close()
    if (install || state === 'disabled') return plugin.apply(install)
    if (state === 'missing') return plugin.inspect()
    return plugin.detect('list')
  }
  const later = () => {
    if (!busy && plugin.prompt) plugin.dismiss()
    close()
  }
  const action = ready
    ? ui('完成')
    : install
      ? ui('安装并启用')
      : state === 'disabled'
        ? ui('启用插件')
        : state === 'missing'
          ? ui('重新检查来源')
          : ui('重新检测')
  return (
    <Modal
      cls="updatesPanel companionModal"
      close={close}
      title={ready ? ui('配套插件已启用') : ui('启用完整桌面体验')}
    >
      <Avatar
        bot={{ role: 13, color: '#ffa413' }}
        size={68}
        active
        mood={busy ? 'work' : ready ? 'done' : 'idle'}
      />
      <div className="companionContent">
        {!ready && (
          <p className="pluginLead">{ui('让「{0}」直接在聊天中\n打开设置、查询功能和检查更新。', name)}</p>
        )}
        {state === 'missing' && <SourceDetails sha={install?.sha} />}
        {install && <p className="pluginRisk">{ui('插件会在网关运行代码，请确认来源可信。')}</p>}
        {state === 'disabled' && <p>{ui('将启用网关上已有的插件，请确认来源可信。')}</p>}
        {state === 'other' && <p>{ui('同名插件来源或状态不明确，请在网关核实。')}</p>}
        {!!install?.details.length && <div className="updateNotes">{install.details.join('\n')}</div>}
        {note && (
          <p className="pluginNotice" role="status">
            {note}
          </p>
        )}
        {!busy && !ready && !install && state !== 'other' && <OfflinePackage />}
      </div>
      <div className="actions">
        {!ready && (
          <button onClick={later} data-tip={!busy && plugin.prompt ? ui('不再提醒此智能体') : undefined}>
            {busy ? ui('关闭') : ui('暂不安装')}
          </button>
        )}
        <button className="primary" disabled={!!busy} onClick={run}>
          {busy && <LoaderCircle size={15} className="updateSpin" />}
          {busy ? progressLabel(busy) : action}
        </button>
      </div>
    </Modal>
  )
}

function progressLabel(busy: NonNullable<Companion['busy']>) {
  return {
    list: ui('正在检测…'),
    check: ui('正在检查更新…'),
    inspect: ui('正在检查来源…'),
    install: ui('正在安装…'),
    toggle: ui('正在启用…'),
    update: ui('正在更新…'),
  }[busy]
}

function OfflinePackage() {
  const [failed, setFailed] = useState(false)
  const download = async () => {
    try {
      const { pluginZip } = await import('./pluginZip')
      saveBlob(pluginZip(), pluginName + '.zip')
      setFailed(false)
    } catch {
      setFailed(true)
    }
  }
  return (
    <details className="companionOffline">
      <summary>{ui('手动安装')}</summary>
      <p>
        {ui(
          '在网关上将解压出的 hermes-bot-settings 文件夹放入此智能体的 plugins 目录，启用后重新检测。手动安装的插件需手动更新。',
        )}
      </p>
      <button className="updateSub" onClick={download}>
        {ui('导出插件 ZIP')}
      </button>
      {failed && <p role="alert">{ui('导出失败，请重试。')}</p>}
    </details>
  )
}

export function CompanionSetup({ plugin, name }: Props) {
  const { state, busy, version, available, target, review, note } = plugin
  const missing = state === 'missing'
  const disabled = state === 'disabled'
  const updating = state === 'enabled' && available
  const description = {
    unknown: ui('状态未知'),
    missing: ui('未安装'),
    disabled: ui('未启用'),
    enabled: ui('已启用'),
    other: ui('同名插件来源或状态不明确，请在网关核实。'),
  }[state]
  const action = busy
    ? progressLabel(busy)
    : review?.kind === 'install'
      ? ui('安装并启用')
      : review?.kind === 'update'
        ? ui('同意并更新')
        : missing
          ? ui('检查来源')
          : disabled
            ? ui('启用插件')
            : updating
              ? ui('更新插件')
              : state === 'enabled'
                ? ui('检查插件更新')
                : ui('重新检测')
  const run = () => {
    if (missing && !review) return plugin.inspect()
    if (review || disabled || updating) return plugin.apply(review)
    return plugin.detect('manual')
  }
  useEffect(() => () => plugin.cancelReview(), [plugin])
  return (
    <section className="updatePlugin">
      <div className="updateRow">
        <span>
          <Package size={15} />
          {ui('配套插件')}
        </span>
        {!review && (
          <button disabled={!!busy} onClick={run}>
            {busy && <LoaderCircle size={13} className="updateSpin" />}
            {action}
          </button>
        )}
      </div>
      <small>
        {name} · {description}
        {version && ' · ' + version}
        {updating && target && ' → ' + target}
      </small>
      {(missing || disabled) && (
        <p>{ui('让智能体查询桌面功能、打开设置卡片和检查更新。不安装也能正常聊天。')}</p>
      )}
      {missing && <SourceDetails sha={review?.kind === 'install' ? review.sha : undefined} />}
      {disabled && <div className="companionSource">{pluginName}</div>}
      {disabled && <p>{ui('将启用网关上已有的插件，请确认来源可信。')}</p>}
      {note && <p role="status">{note}</p>}
      {review && (
        <>
          <p>
            {review.kind === 'update' ? ui('确认新增权限') : ui('插件会在网关运行代码，请确认来源可信。')}
          </p>
          {!!review.details.length && <div className="updateNotes">{review.details.join('\n')}</div>}
          <div className="actions">
            <button onClick={() => plugin.cancelReview()}>{ui('取消')}</button>
            <button className="primary" onClick={run}>
              {action}
            </button>
          </div>
        </>
      )}
      {!busy && !review && (missing || disabled || updating) && (
        <button className="updateSub" onClick={() => plugin.detect('manual')}>
          {ui('重新检测')}
        </button>
      )}
      {!busy && !review && state !== 'other' && <OfflinePackage />}
    </section>
  )
}
