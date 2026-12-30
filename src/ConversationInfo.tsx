import { ui } from './i18n/index.ts'
import { useState, useRef, useEffect } from 'react'
import { Plus } from 'lucide-react'
import { Face, Modal, ModalClose } from './components'
import { Float, type Point } from './MessageActions'
import type { Workspace } from './gateway/model'
import type { Bot } from './types'
import { clean } from './gateway/protocol'
type Props = { w: Workspace; b: Bot }
export function Members({ w, b }: Props) {
  const [at, setAt] = useState<Point>(),
    [q, setQuery] = useState(''),
    [pending, choose] = useState<Bot>(),
    [busy, setBusy] = useState(false),
    [error, report] = useState('')
  const search = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (at) search.current?.focus()
  }, [at])
  const editable = w.demo || (w.can('groups.members.update') && b.roomRevision != null)
  const ids = b.members || []
  const allowed = w.capabilities.seatable_profiles
  const candidates = w.bots.filter(
    (x) =>
      !x.members &&
      !ids.includes(x.id) &&
      (!allowed || allowed.includes(x.id)) &&
      [x.name, x.id].join(' ').toLowerCase().includes(q.trim().toLowerCase()),
  )
  async function change(person: Bot, add: boolean) {
    if (busy) return
    setBusy(true)
    report('')
    try {
      await w.changeMember(b, person, add)
      choose(undefined)
      setAt(undefined)
      setQuery('')
      w.notify((add ? ui('已添加 ') : ui('已移除 ')) + person.name)
    } catch (e) {
      report(clean(e))
      if (add) setAt(undefined)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="memberList">
      {ids.map((id, i) => {
        const person = w.bots.find((m) => m.id === id && !m.members)
        const seat = b.seats?.[i]
        const same = person && seat?.target?.kind !== 'peer'
        return (
          <div className="memberRow" key={seat?.member_id || id}>
            <button disabled={!same} onClick={() => same && w.inspect?.(person, false)}>
              {same ? (
                <Face w={w} b={person} size={32} />
              ) : (
                <span className="formerBot">{(seat?.display_name || id)?.[0]}</span>
              )}
              <span>{same ? person.name : seat?.display_name || id}</span>
            </button>
            {editable && same && (
              <button
                className="removeMember"
                disabled={busy || ids.length <= 2 || w.chat.busy}
                data-tip={ids.length <= 2 ? ui('至少保留两位成员') : ui('从群聊移除')}
                aria-label={ids.length <= 2 ? ui('至少保留两位成员') : ui('从群聊移除')}
                onClick={() => {
                  report('')
                  choose(person)
                }}
              >
                {ui('移除')}
              </button>
            )}
          </div>
        )
      })}
      {editable ? (
        <button
          className="memberAdd"
          disabled={busy || ids.length >= 6 || w.chat.busy}
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            setQuery('')
            report('')
            setAt({ x: rect.left + 7, y: rect.top, bottom: rect.bottom })
          }}
        >
          <Plus size={17} />
          {ids.length >= 6 ? ui('成员已满') : w.chat.busy ? ui('群聊正在工作') : ui('添加成员')}
        </button>
      ) : (
        <p className="quietStatus">{ui('当前网关未提供成员管理')}</p>
      )}
      {at && (
        <Float anchor={at} cls="botPicker" close={() => setAt(undefined)}>
          <input
            ref={search}
            autoFocus
            placeholder={ui('搜索 Bot')}
            value={q}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (!e.nativeEvent.isComposing && e.key === 'Enter' && candidates.length)
                void change(candidates[0], true)
            }}
          />
          <div>
            {candidates.map((x) => (
              <button key={x.id} disabled={busy} onClick={() => void change(x, true)}>
                <Face w={w} b={x} size={31} />
                <span>{x.name}</span>
              </button>
            ))}
            {!candidates.length && <p className="quietStatus">{ui('暂无匹配的 Bot')}</p>}
          </div>
        </Float>
      )}
      {pending ? (
        <Modal
          title={ui('要将 ') + pending.name + ui(' 从此对话中移除吗？')}
          busy={busy}
          cls="confirmRemove"
          close={() => {
            if (!busy) {
              choose(undefined)
              report('')
            }
          }}
        >
          {error && <div className="error">{error}</div>}
          <div className="actions">
            <ModalClose disabled={busy}>{ui('取消')}</ModalClose>
            <button className="destructive" disabled={busy} onClick={() => void change(pending, false)}>
              {busy ? ui('移除中…') : ui('移除')}
            </button>
          </div>
        </Modal>
      ) : (
        error && <p className="error">{error}</p>
      )}
    </div>
  )
}
export function About({ w, b }: Props) {
  const [edit, setEdit] = useState(false),
    [draft, setDraft] = useState(b.about),
    [busy, setBusy] = useState(false)
  if (!edit)
    return (
      <button
        className="option aboutEdit"
        data-empty={!b.about}
        onClick={() => {
          setDraft(b.about)
          setEdit(true)
        }}
      >
        {b.about || ui('添加描述')}
      </button>
    )
  const save = async () => {
    setBusy(true)
    try {
      await w.edit({ ...b, about: draft.trim() })
      setEdit(false)
    } catch (e) {
      w.handle(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="aboutField">
      <textarea
        autoFocus
        maxLength={280}
        placeholder={ui('添加描述')}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      <div className="actions">
        <button disabled={busy} onClick={() => setEdit(false)}>
          {ui('取消')}
        </button>
        <button className="primary" disabled={busy} onClick={save}>
          {ui('保存')}
        </button>
      </div>
    </div>
  )
}
