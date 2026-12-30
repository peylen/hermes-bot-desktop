import { ui } from './i18n/index.ts'
import { commonModels, readProfiles } from './gateway/bulk'
import { AgentSections } from './AgentSections'
import type { AgentSection } from './gateway/settings'
import { useEffect, useState } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { AnimatePresence, motion } from 'motion/react'
import {
  X,
  Pencil,
  Plug,
  ChevronRight,
  Search,
  RefreshCw,
  ShieldCheck,
  CloudUpload,
  Check,
  Settings2,
} from 'lucide-react'
import type { Bot, Dict } from './types'
import type { Workspace } from './gateway/model'
import { Face, Modal, ModalClose } from './components'
import { paint } from './characters/light'
import { clean } from './gateway/protocol'
import { needsTitle, configChanges, type Section } from './gateway/profile'
import { Screen } from './media'
import { SidebarVoice } from './Voice'

const names: Record<string, string> = {
  soul: '角色指令',
  model: '模型',
  skills: '技能',
  toolsets: '工具集',
  mcp_servers: 'MCP 服务',
}
const fields: Record<string, string> = {
  disabled_skills: 'skills',
  enabled_toolsets: 'toolsets',
  enabled_mcp_servers: 'mcp_servers',
  provider: 'model',
}
function Capabilities({
  section,
  value,
  update,
}: {
  section: Section
  value: Dict
  update: (v: Dict) => void
}) {
  const [query, set] = useState('')
  const items: Dict[] = value[section] || []
  const visible = items.filter((x) =>
    [x.name, x.label, x.description].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  if (!Array.isArray(value[section])) return null
  return (
    <section className="capBlock">
      <h4>
        {ui(names[section])}
        <span>
          {items.filter((i) => i.enabled).length} / {items.length} {ui('已启用')}
        </span>
      </h4>
      <div className="settingBox">
        {items.length > 6 && (
          <div className="capFilter">
            <Search size={16} />
            <input
              placeholder={ui('搜索') + ui(names[section])}
              value={query}
              onChange={(e) => set(e.target.value)}
            />
          </div>
        )}
        <div className="capList">
          {visible.map((item) => (
            <button
              className="settingRow"
              key={item.name}
              role="switch"
              aria-checked={!!item.enabled}
              onClick={() =>
                update({
                  ...value,
                  [section]: items.map((x) => (x === item ? { ...x, enabled: !x.enabled } : x)),
                })
              }
            >
              <span>
                {item.label || item.name}
                <small>
                  {[
                    item.label ? item.name : '',
                    item.description,
                    item.transport,
                    item.tool_count != null ? item.tool_count + ui(' 个工具') : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </span>
              <i className={'switch ' + (item.enabled ? 'on' : '')} />
            </button>
          ))}
          {!visible.length && (
            <p className="capEmpty">{query ? ui('没有匹配项') : ui('当前 Bot 暂无') + ui(names[section])}</p>
          )}
        </div>
      </div>
      {section === 'toolsets' && items.length > 0 && (
        <small>{ui('全部开启时使用 Hermes 默认工具集。')}</small>
      )}
    </section>
  )
}
export function ModelCatalog({
  w,
  b,
  scope,
  select,
}: {
  w: Workspace
  b: Bot
  scope?: string
  select: (provider: string, model: string) => void
}) {
  const [providers, set] = useState<Dict[]>(),
    [query, search] = useState(''),
    [error, report] = useState('')
  useEffect(() => {
    let current = true
    const ids: string[] = scope ? JSON.parse(scope) : [b.id]
    void readProfiles(
      ids,
      async (profile) => {
        const r = await w.rpc('model.options', { profile, include_unconfigured: false })
        if (!Array.isArray(r.providers)) throw Error()
        return r.providers
      },
      () => current,
    ).then((results) => {
      if (!current) return
      if (results.size !== ids.length) {
        report(
          scope
            ? ui('部分模型目录读取失败，请重试或选择单个智能体。')
            : ui('无法读取模型目录，可手动填写供应商和模型 ID。'),
        )
        return
      }
      set(commonModels(ids.map((id) => results.get(id)!)))
    })
    return () => {
      current = false
    }
  }, [w, b.id, scope])
  const records =
    providers?.flatMap((p) =>
      p.models.map((model: string) => ({ model, provider: p.slug, label: p.name || p.slug })),
    ) || []
  const filtered = records.filter((x) =>
    [x.provider, x.label, x.model].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  return (
    <div className="settingBox">
      <div className="capFilter">
        <Search size={16} />
        <input
          autoFocus
          placeholder={ui('搜索供应商或模型')}
          value={query}
          onChange={(e) => search(e.target.value)}
        />
      </div>
      <div className="capList modelSearch">
        {filtered.slice(0, 150).map((x, i) => (
          <button className="settingRow" key={i} onClick={() => select(x.provider, x.model)}>
            <span>
              {x.model}
              <small>{x.label}</small>
            </span>
            <ChevronRight size={15} />
          </button>
        ))}
        {!filtered.length && (
          <p className="capEmpty">
            {error ||
              (!providers
                ? ui('正在读取模型…')
                : query
                  ? ui('没有匹配的模型')
                  : scope
                    ? ui('没有共同可用的模型，请检查供应商授权。')
                    : ui('网关未提供模型目录，可手动填写。'))}
          </p>
        )}
        {filtered.length > 150 && <small className="capEmpty">{ui('请通过搜索继续筛选')}</small>}
      </div>
    </div>
  )
}
type Props = {
  w: Workspace
  b: Bot
  close: () => void
  overlay: (type: 'edit' | 'apps' | 'share', end: () => void) => React.ReactNode
}
export function BotSettings({ w, b, close, overlay }: Props) {
  const requested = w.settings.section?.bot === b.id ? w.settings.section.tab : undefined
  useEffect(() => {
    w.settings.section = undefined
  }, [w])
  const [nested, show] = useState<'edit' | 'apps' | 'share'>(),
    [tab, select] = useState(requested ? '高级设置' : '设置')
  const [initial, init] = useState<Dict>(),
    [value, set] = useState<Dict>(),
    [retry, load] = useState(0)
  const [busy, wait] = useState(false),
    [error, report] = useState(''),
    [message, note] = useState(''),
    [discard, ask] = useState(false),
    [guard, confirm] = useState('')
  const [section, chooseSection] = useState<AgentSection>(requested ?? 'overview'),
    [advancedDirty, dirtyChange] = useState(false)
  const [catalog, openCatalog] = useState(false)
  const [left, width] = useState(
    () => document.querySelector('.shell>.left')?.getBoundingClientRect().right || 0,
  )
  useEffect(() => {
    const side = document.querySelector('.shell>.left')
    if (!side) return
    const measure = () => width(Math.min(side.getBoundingClientRect().right, innerWidth - 465))
    const ro = new ResizeObserver(measure)
    ro.observe(side)
    measure()
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    if (w.demo) return
    let alive = true
    report('')
    note('')
    w.rpc('profiles.describe', { name: b.id })
      .then((data) => {
        if (!alive) return
        if (
          !data ||
          (data.name && data.name !== b.id) ||
          !['soul', 'model', 'skills', 'toolsets', 'mcp_servers'].some((k) => k in data)
        )
          throw Error(ui('网关未提供此智能体的配置'))
        const snap = {
          ...data,
          model: { default: data.model?.default || '', provider: data.model?.provider || '' },
        }
        init(snap)
        set(snap)
      })
      .catch((e) => {
        if (alive) report(clean(e))
      })
    return () => {
      alive = false
    }
  }, [b.id, w, retry])
  const changes = initial && value ? configChanges(initial, value) : {}
  const dirty = Object.keys(changes).length > 0
  const exit = () => {
    if (!busy) {
      if (dirty || advancedDirty) ask(true)
      else close()
    }
  }
  const change = (v: Dict) => {
    set(v)
    note('')
    report('')
  }
  async function save(expensive = false) {
    if (!value || !initial || busy) return
    if ('model' in changes && (!changes.model || !changes.provider)) {
      report(ui('请同时填写模型和供应商'))
      return
    }
    if (changes.enabled_toolsets && !value.toolsets.some((x: Dict) => x.enabled)) {
      report(ui('请至少启用一个工具集。Hermes 会将空列表解释为恢复默认。'))
      return
    }
    wait(true)
    note('')
    report('')
    try {
      const patch = expensive
        ? { model: changes.model, provider: changes.provider, confirm_expensive_model: true }
        : changes
      const r = await w.rpc('profiles.configure', { name: b.id, ...patch })
      const next = { ...initial },
        failed = new Set<string>()
      for (const key of Object.keys(patch)) {
        if (key === 'confirm_expensive_model') continue
        const field = fields[key] || key
        if (r.applied?.[field] === true) next[field] = value[field]
        else if (!(field === 'model' && r.confirm_required)) failed.add(ui(names[field]))
      }
      init(next)
      if (failed.size) report(ui('未保存 ') + Array.from(failed).join('、') + ui('，请核对网关权限后重试'))
      if (r.confirm_required) confirm(r.confirm_message || ui('此模型可能产生额外费用，请确认是否切换。'))
      else if (!failed.size) note(ui('已保存到 Hermes'))
    } catch (e) {
      report(clean(e))
    } finally {
      wait(false)
    }
  }
  async function sync() {
    wait(true)
    report('')
    try {
      await w.edit(b, false, true)
      note(ui('已同步网页端名称'))
    } catch (e) {
      report(clean(e))
    } finally {
      wait(false)
    }
  }
  const [tools, openTools] = useState(false)
  const identity = (
    <>
      {' '}
      <h4>{ui('智能体资料')}</h4>
      <div className="settingBox">
        <button className="settingRow" onClick={() => show('edit')}>
          <Face b={b} w={w} size={32} />
          <span>
            {b.name}
            <small>{b.about || ui('添加描述')}</small>
          </span>
          <ChevronRight size={16} />
        </button>
      </div>
    </>
  )
  const model = value && (
    <>
      {' '}
      <h4>
        {ui('模型')}
        <button disabled={busy} onClick={() => openCatalog(!catalog)}>
          {catalog ? ui('手动填写') : ui('选择模型')}
          <ChevronRight size={13} />
        </button>
      </h4>
      {catalog ? (
        <ModelCatalog
          w={w}
          b={b}
          select={(provider, model) => {
            change({ ...value, model: { provider, default: model } })
            openCatalog(false)
          }}
        />
      ) : (
        <div className="settingBox modelPair">
          <label>
            {ui('供应商')}
            <input
              disabled={busy}
              value={value.model.provider}
              placeholder={ui('继承默认设置')}
              onChange={(e) => change({ ...value, model: { ...value.model, provider: e.target.value } })}
            />
          </label>
          <label>
            {ui('模型 ID')}
            <input
              disabled={busy}
              placeholder={ui('继承默认设置')}
              value={value.model.default}
              onChange={(e) => change({ ...value, model: { ...value.model, default: e.target.value } })}
            />
          </label>
        </div>
      )}
    </>
  )
  const instructions = value && (
    <>
      {' '}
      {typeof value.soul === 'string' && (
        <>
          <h4>
            {ui('角色指令')}
            <span>SOUL.md</span>
          </h4>
          <textarea
            disabled={busy}
            className="profileSoul"
            aria-label={ui('角色指令')}
            placeholder={ui('描述这个 Bot 的职责、工作方式与边界')}
            value={value.soul}
            onChange={(e) => change({ ...value, soul: e.target.value })}
          />
        </>
      )}
    </>
  )
  const advancedContent =
    section === 'general' ? (
      identity
    ) : section === 'model' ? (
      model
    ) : section === 'instructions' ? (
      instructions
    ) : value && ['skills', 'tools', 'connections'].includes(section) ? (
      <Capabilities
        section={section === 'skills' ? 'skills' : section === 'tools' ? 'toolsets' : 'mcp_servers'}
        value={value}
        update={change}
      />
    ) : null
  const tint = paint(b.color)
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v && !nested && !guard && !discard) exit()
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="profileShade" />
        <Dialog.Popup
          className="botProfile"
          data-directory={tab === '高级设置'}
          style={{ left, '--tone': tint, '--accent': tint } as React.CSSProperties}
        >
          <motion.div
            className="profileScroll"
            initial={{ opacity: 0, x: 28 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.25, ease: [0.2, 0.8, 0.2, 1] }}
          >
            <div className="profileBanner" />
            <div className="profileActions">
              <button onClick={() => show('share')}>{ui('分享')}</button>
              <button aria-label={ui('关闭智能体设置')} onClick={exit}>
                <X size={18} />
              </button>
            </div>
            <div className="profileContent">
              <button
                className="profileHero"
                data-tip={ui('更换头像')}
                aria-label={ui('更换头像')}
                onClick={() => show('edit')}
              >
                <Face w={w} b={b} size={68} />
              </button>
              <Dialog.Title>
                {b.name}
                <button
                  data-tip={ui('编辑名称和头像')}
                  aria-label={ui('编辑名称和头像')}
                  onClick={() => show('edit')}
                >
                  <Pencil size={15} />
                </button>
              </Dialog.Title>
              <div className="profileSub">
                <ShieldCheck size={14} />
                {w.demo ? ui('离线预览') : ui('Hermes 智能体')}
                <span data-tip={b.id}>@{b.id}</span>
              </div>
              <div className="profileTabs">
                {['设置', '知识', '高级设置'].map((t) => (
                  <button
                    key={t}
                    aria-pressed={tab === t}
                    onClick={() => {
                      if (
                        (advancedDirty || (dirty && (tab === '高级设置' || t === '高级设置'))) &&
                        t !== tab
                      ) {
                        w.notify(ui('请先保存或还原当前更改'))
                        return
                      }
                      select(t)
                    }}
                    disabled={busy}
                  >
                    {tab === t && (
                      <motion.i
                        layoutId="profileTab"
                        transition={{ type: 'spring', stiffness: 470, damping: 36 }}
                      />
                    )}
                    <span>{ui(t)}</span>
                  </button>
                ))}
              </div>
              {needsTitle(b) && !w.demo && (
                <button className="syncName" disabled={busy} onClick={sync}>
                  <CloudUpload size={16} />
                  {ui('同步名称到网页版')}
                  <ChevronRight size={15} />
                </button>
              )}
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  className="profileSheet"
                  key={tab}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.13 }}
                >
                  {tab === '高级设置' ? (
                    <AgentSections
                      tab={section}
                      select={chooseSection}
                      w={w}
                      b={b}
                      profileBusy={busy}
                      profileDirty={dirty}
                      profileEditor={advancedContent}
                      profileMessage={error || message}
                      reloadProfile={() => {
                        load((n) => n + 1)
                        void w.refresh()
                      }}
                      apps={() => show('apps')}
                      close={close}
                      dirtyChange={dirtyChange}
                    />
                  ) : tab === '设置' ? (
                    <>
                      {identity}
                      {model}
                      {instructions}
                      <h4>{ui('Bot 连接器')}</h4>
                      <div className="settingBox">
                        <button className="settingRow" onClick={() => show('apps')}>
                          <Plug size={20} />
                          <span>
                            {ui('连接应用')}
                            <small>{ui('查看当前 Bot 可用的连接器和授权状态')}</small>
                          </span>
                          <ChevronRight size={16} />
                        </button>
                      </div>
                      {value && (
                        <>
                          <button
                            className="toolsToggle"
                            aria-expanded={tools}
                            onClick={() => openTools(!tools)}
                          >
                            <Settings2 size={17} />
                            {ui('工具与 MCP 服务')}
                            <ChevronRight size={16} />
                          </button>
                          {tools && (
                            <fieldset disabled={busy}>
                              <Capabilities section="toolsets" value={value} update={change} />
                              <Capabilities section="mcp_servers" value={value} update={change} />
                            </fieldset>
                          )}
                        </>
                      )}
                      <h4>{ui('设备')}</h4>
                      <Screen w={w} b={b} />
                      <h4>{ui('朗读与分轮语音')}</h4>
                      <SidebarVoice w={w} b={b} />
                    </>
                  ) : (
                    <>
                      {value && (
                        <fieldset disabled={busy}>
                          <Capabilities section="skills" value={value} update={change} />
                        </fieldset>
                      )}
                      <h4>{ui('参考资料')}</h4>
                      <div className="settingBox knowledgeFiles">
                        <button
                          className="settingRow"
                          disabled={dirty || busy}
                          onClick={() => {
                            w.libraryTarget = b.id
                            w.emit()
                            close()
                          }}
                        >
                          <span>
                            {ui('查看当前会话资料库')}
                            <small>
                              {dirty
                                ? ui('请先保存或还原更改')
                                : ui('按文件、图片、视频或网页查找聊天中的资料')}
                            </small>
                          </span>
                          <ChevronRight size={15} />
                        </button>
                      </div>
                      <small className="capEmpty">
                        {ui('在聊天中输入 @file: 或 @folder: 引用网关工作区资料。')}
                      </small>
                    </>
                  )}
                  {tab !== '高级设置' && !value && !error && (
                    <p className="capEmpty">
                      {w.demo ? ui('连接网关后可管理模型、角色指令、技能和工具。') : ui('正在读取配置…')}
                    </p>
                  )}
                </motion.div>
              </AnimatePresence>
            </div>
          </motion.div>
          {(dirty || (tab !== '高级设置' && (message || error))) && (
            <div className="profileSave">
              <span role="status" className={error ? 'error' : ''}>
                {error || message || ui('有未保存的更改')}
              </span>
              {dirty ? (
                <>
                  <button
                    disabled={busy}
                    onClick={() => {
                      set(initial)
                      report('')
                      note('')
                    }}
                  >
                    {ui('还原')}
                  </button>
                  <button className="profilePrimary" disabled={busy} onClick={() => save()}>
                    {busy ? ui('保存中…') : ui('保存更改')}
                  </button>
                </>
              ) : error && !value ? (
                <button onClick={() => load(retry + 1)}>
                  <RefreshCw size={14} />
                  {ui('重试')}
                </button>
              ) : (
                <button
                  aria-label={ui('关闭提示')}
                  onClick={() => {
                    note('')
                    report('')
                  }}
                >
                  <Check size={16} />
                </button>
              )}
            </div>
          )}
          {nested && overlay(nested, () => show(undefined))}
          {discard && (
            <Modal cls="confirmSettings" title={ui('放弃未保存的更改？')} close={() => ask(false)}>
              <div className="actions">
                <ModalClose>{ui('继续编辑')}</ModalClose>
                <button className="destructive" onClick={close}>
                  {ui('放弃更改')}
                </button>
              </div>
            </Modal>
          )}
          {guard && (
            <Modal cls="confirmSettings" title={ui('确认切换模型')} close={() => confirm('')}>
              <p>{guard}</p>
              <div className="actions">
                <ModalClose>{ui('取消')}</ModalClose>
                <button
                  className="primary"
                  onClick={() => {
                    confirm('')
                    void save(true)
                  }}
                >
                  {ui('确认切换')}
                </button>
              </div>
            </Modal>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
