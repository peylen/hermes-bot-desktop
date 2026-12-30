import { ui, locale } from './i18n/index.ts'
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react'
import { PreviewCard } from '@base-ui/react/preview-card'
import { ArrowUpRight, GitFork, Star } from 'lucide-react'
import { webUrl, repoKey, bareAddress } from './links'
import type { Dict } from './types'
import type { Workspace } from './gateway/model'
function Logo() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      <path d="M12 .8a11.5 11.5 0 0 0-3.63 22.4c.57.1.79-.24.79-.55v-2.14c-3.2.7-3.87-1.35-3.87-1.35-.52-1.34-1.28-1.69-1.28-1.69-1.05-.71.08-.7.08-.7 1.16.08 1.77 1.2 1.77 1.2 1.03 1.77 2.7 1.26 3.36.96.1-.74.4-1.26.73-1.55-2.55-.29-5.24-1.28-5.24-5.69 0-1.26.45-2.3 1.18-3.1-.12-.29-.51-1.46.11-3.05 0 0 .97-.31 3.17 1.18a11 11 0 0 1 5.76 0c2.2-1.49 3.17-1.18 3.17-1.18.62 1.59.23 2.76.11 3.05.74.8 1.18 1.84 1.18 3.1 0 4.42-2.7 5.4-5.26 5.68.42.36.79 1.06.79 2.14v3.14c0 .31.21.66.79.55A11.5 11.5 0 0 0 12 .8Z" />
    </svg>
  )
}
function Card({ href, repo, open }: { href: string; repo?: string; open: () => void }) {
  const [data, set] = useState<Dict>()
  useEffect(() => {
    if (!repo) return
    let alive = true
    window.hermes
      .githubCard('https://github.com/' + repo)
      .then((value) => {
        if (alive) set(value)
      })
      .catch(() => {
        if (alive) set({})
      })
    return () => {
      alive = false
    }
  }, [repo])
  const name = data?.fullName || repo || new URL(href).pathname.slice(1) || 'GitHub'
  return (
    <button type="button" onClick={open} className="repoCard" aria-label={ui('打开 ') + name}>
      {data?.image ? (
        <img src={data.image} alt={name} />
      ) : (
        <div className="repoFallback">
          <Logo />
          <span>{repo ? name.split('/')[0] + '/' : 'GitHub'}</span>
          <b>{repo ? name.split('/')[1] : name}</b>
          <small>
            {data?.stars != null ? (
              <>
                <Star size={12} />
                {data.stars.toLocaleString(locale)} <GitFork size={12} />
                {data.forks.toLocaleString(locale)}
              </>
            ) : data || !repo ? (
              'GitHub'
            ) : (
              ui('正在获取仓库信息…')
            )}
          </small>
        </div>
      )}
      <div className="repoCopy">
        <strong>
          GitHub - {name}
          {data?.description ? ' — ' + data.description : ''}
        </strong>
        {data?.description && (
          <p>
            {data.stars != null ? (
              <>
                {data.stars.toLocaleString(locale)} Stars · {data.forks.toLocaleString(locale)} Forks
              </>
            ) : (
              data.description
            )}
          </p>
        )}
        <footer>
          <Logo />
          <span>{href.replace(/^https?:\/\//i, '')}</span>
          <ArrowUpRight size={15} />
        </footer>
      </div>
    </button>
  )
}
function subscribePrefs(listener: () => void) {
  window.addEventListener('desktop-prefs', listener)
  return () => window.removeEventListener('desktop-prefs', listener)
}
const githubEnabled = () => localStorage.getItem('hermesbot.github') !== 'off'
export function WebLink({
  href,
  children,
  w,
  auto,
}: {
  href?: string
  children?: ReactNode
  w: Workspace
  auto: boolean
}) {
  const preview = useSyncExternalStore(subscribePrefs, githubEnabled)
  const label = auto && typeof children === 'string' ? children : ''
  const target = label ? bareAddress(label) : href
  const url = webUrl(target)
  if (!url) return <>{children}</>
  const repo = repoKey(url)
  const open = () => window.hermes.openWeb(url.href).catch(() => w.notify(ui('无法打开浏览器')))
  const link = (
    <a
      className="link"
      href={url.href}
      onClick={(e) => {
        e.preventDefault()
        void open()
      }}
      onAuxClick={(e) => {
        if (e.button === 1) {
          e.preventDefault()
          void open()
        }
      }}
    >
      {label ? target : children}
    </a>
  )
  return (
    <>
      {/^(www\.)?github\.com$/i.test(url.hostname) && !url.port && preview ? (
        <PreviewCard.Root>
          <PreviewCard.Trigger render={link} delay={300} closeDelay={140} />
          <PreviewCard.Portal>
            <PreviewCard.Positioner
              className="repoPosition"
              side="top"
              align="center"
              sideOffset={9}
              collisionPadding={12}
            >
              <PreviewCard.Popup className="repoPopup">
                <Card key={repo} href={url.href} repo={repo} open={open} />
              </PreviewCard.Popup>
            </PreviewCard.Positioner>
          </PreviewCard.Portal>
        </PreviewCard.Root>
      ) : (
        link
      )}
      {label && target && label.length > target.length && (
        <WebLinkText text={label.slice(target.length)} w={w} />
      )}
    </>
  )
}

export function WebLinkText({
  w,
  text,
  mention,
}: {
  w: Workspace
  text: string
  mention?: (value: ReactNode) => ReactNode
}) {
  return (
    <>
      {text.split(/((?:https?:\/\/|www\.)[^\s<>"，。！？）】]+[^\s<>"，。！？）】.,;!?)])/gi).map((t, i) =>
        i % 2 ? (
          <WebLink key={i} auto w={w} href={t}>
            {t}
          </WebLink>
        ) : mention ? (
          mention(t)
        ) : (
          t
        ),
      )}
    </>
  )
}
