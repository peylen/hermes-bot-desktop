import { ui } from './i18n/index.ts'
import { useLayoutEffect, useRef, useState } from 'react'
import { Eye, EyeOff, KeyRound, LockKeyhole, ShieldCheck, Square, UserRound } from 'lucide-react'
import type { Bot, VaultRequest } from './types'
import type { Workspace } from './gateway/model'
import './vaultPrompt.css'

export function VaultPrompt({ w, b, card }: { w: Workspace; b: Bot; card: VaultRequest }) {
  const form = useRef<HTMLFormElement>(null)
  const account = useRef<HTMLInputElement>(null)
  const secret = useRef<HTMLInputElement>(null)
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [visible, reveal] = useState(false)
  const [error, setError] = useState('')
  const login = card.method === 'vault.save_login'
  const code = card.method === 'vault.code'
  const title = login ? ui('保存网站登录信息') : code ? ui('输入一次性验证码') : ui('解锁 ') + card.target
  const label = login ? ui('网站密码') : code ? ui('验证码') : ui('主密码')
  const gateway = new URL(w.url).host
  useLayoutEffect(() => {
    const node = form.current
    const hide = () => reveal(false)
    const onVisibility = () => {
      if (document.hidden) hide()
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('blur', hide)
    return () => {
      node?.reset()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('blur', hide)
    }
  }, [])
  async function answer(cancel = false) {
    if (pending.current || w.vaultFor(b.id)?.token !== card.token) return
    const field = secret.current
    if (!field) return
    const identifier = account.current?.value.trim()
    if (!cancel) {
      if (login && !identifier) {
        account.current?.focus()
        setError(ui('请输入登录账号'))
        return
      }
      if (!field.value || (code && !field.value.replace(/[\s-]/g, ''))) {
        field.focus()
        setError(ui('请输入') + label)
        return
      }
    }
    pending.current = true
    setBusy(true)
    setError('')
    reveal(false)
    try {
      const sent = window.hermes.answerVault(
        card.token,
        card.profile,
        card.sid,
        cancel ? null : { ...(login ? { identifier } : {}), value: field.value },
      )
      form.current?.reset()
      if (!(await sent)) throw Error()
    } catch {
      pending.current = false
      setBusy(false)
      setError(ui('未能提交，请检查网关连接。请勿将凭据发送到聊天。'))
    }
  }
  const Icon = login ? LockKeyhole : code ? ShieldCheck : KeyRound
  return (
    <form
      ref={form}
      className="vaultPrompt"
      aria-label={title}
      autoComplete="off"
      onSubmit={(e) => {
        e.preventDefault()
        void answer()
      }}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.preventDefault()
          void answer(true)
        }
      }}
      onDragStart={(e) => e.preventDefault()}
      onPaste={(e) => e.stopPropagation()}
    >
      <div className="vaultHeading">
        <Icon size={18} strokeWidth={1.8} />
        <strong>{title}</strong>
        {w.chat.busy && (
          <button
            type="button"
            className="vaultStop"
            data-tip={ui('停止当前任务')}
            aria-label={ui('停止当前任务')}
            onClick={() => void w.stop(b).catch(w.handle)}
          >
            <Square size={11} fill="currentColor" />
          </button>
        )}
      </div>
      {(login || code) && (
        <bdi className="vaultSite" dir="ltr">
          {card.target || ui('网关未提供网站，请先核实来源')}
        </bdi>
      )}
      {code && card.hint && <p className="vaultHint">{card.hint}</p>}
      <div className="vaultFields">
        {login && (
          <label>
            <UserRound size={16} />
            <input
              ref={account}
              autoComplete="off"
              aria-label={ui('网站账号')}
              placeholder={ui('邮箱、手机号或用户名')}
              maxLength={512}
              spellCheck={false}
              autoCapitalize="none"
              disabled={busy}
            />
          </label>
        )}
        <label>
          {login ? <KeyRound size={16} /> : <LockKeyhole size={16} />}
          <input
            ref={secret}
            type={visible ? 'text' : 'password'}
            autoComplete="off"
            aria-label={label}
            placeholder={label}
            maxLength={code ? 128 : 8192}
            spellCheck={false}
            autoCapitalize="none"
            disabled={busy}
            onCopy={(e) => e.preventDefault()}
            onCut={(e) => e.preventDefault()}
          />
          <button
            type="button"
            aria-label={visible ? ui('隐藏') + label : ui('显示') + label}
            data-tip={visible ? ui('隐藏') + label : ui('显示') + label}
            onClick={() => reveal(!visible)}
            disabled={busy}
          >
            {visible ? <EyeOff size={16} /> : <Eye size={16} />}
          </button>
        </label>
      </div>
      <p className="vaultNote">
        {login
          ? ui('保存到网关保险库并填入网页。模型可见账号，密码不进聊天。')
          : code
            ? ui('验证码仅交给网关填入当前网页，不进入聊天。')
            : ui('网关将使用主密码解锁本次会话。请先确认你信任此网关。')}
      </p>
      <div className="vaultGateway">
        {ui('网关')} <bdi dir="ltr">{gateway}</bdi>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="vaultActions">
        <button type="button" disabled={busy} onClick={() => void answer(true)}>
          {ui('取消')}
        </button>
        <button type="submit" disabled={busy}>
          {busy ? ui('提交中…') : login ? ui('保存并填充') : code ? ui('填入验证码') : ui('解锁')}
        </button>
      </div>
    </form>
  )
}
