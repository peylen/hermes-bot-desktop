import { ui } from './i18n/index.ts'
import { Face } from './components'
import type { Workspace } from './gateway/model'
import type { Bot } from './types'
import './chatSync.css'

function Dots() {
  return (
    <span className="syncDots" aria-hidden>
      <i />
      <i />
      <i />
    </span>
  )
}

// Cached messages stay in the scroll area. Only the header changes during a refresh.
export function SyncBadge() {
  return (
    <>
      <span className="syncBadge" aria-hidden>
        <Dots />
      </span>
      <svg className="syncOrbit" aria-hidden fill="none" stroke="currentColor" strokeLinecap="round">
        {/* A shared leading edge keeps the fading trail together around both bends. */}
        {[24, 21, 18, 15, 12, 9, 6, 4, 2].map((length, i) => (
          <rect
            key={length}
            width="100%"
            height="100%"
            ry="50%"
            pathLength="100"
            strokeDasharray={`0 ${100 - length} ${length} 0`}
            strokeOpacity={0.06 + i * 0.04}
          />
        ))}
      </svg>
    </>
  )
}

function Trails() {
  return (
    <svg viewBox="0 0 320 152" className="syncTrails" fill="none">
      <g stroke="currentColor" strokeLinecap="round" strokeWidth="1.6" strokeDasharray="1 6" opacity=".38">
        <path d="M13 96Q65 18 139 79" />
        <path d="M306 48Q257 128 181 70" />
      </g>
      <g className="syncSpark" fill="currentColor">
        <path d="M106 18q1 8 8 8-7 1-8 8-1-7-8-8 7 0 8-8" />
        <path d="M224 100q1 10 10 10-9 1-10 10-1-9-10-10 9 0 10-10" />
        <circle cx="48" cy="112" r="2.1" />
        <circle cx="261" cy="25" r="2.2" />
      </g>
      <g className="syncSpark late" fill="currentColor">
        <path d="M56 28q1 6 6 6-5 1-6 6-1-5-6-6 5 0 6-6" />
        <path d="M277 96q1 6 6 6-5 1-6 6-1-5-6-6 5 0 6-6" />
        <circle cx="207" cy="25" r="2.4" />
        <circle cx="92" cy="106" r="2.7" />
      </g>
      <g transform="translate(72 60)">
        <g className="syncLetter">
          <path
            className="syncPaper"
            d="M-10-14H10Q21-14 21-3V0Q21 11 11 11H8L11 18 0 11H-10Q-21 11-21 0V-3Q-21-14-10-14Z"
          />
          <path d="M-11-5h22M-11 2h14" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" />
        </g>
      </g>
      <g transform="translate(249 83)">
        <g className="syncLetter incoming">
          <path
            className="syncPaper"
            d="M-7-13H7Q19-13 19-1Q19 11 7 11H0L-10 17-8 11Q-19 10-19-1Q-19-13-7-13Z"
          />
          <g fill="currentColor">
            <circle cx="-8" cy="-1" r="2.3" />
            <circle cy="-1" r="2.3" />
            <circle cx="8" cy="-1" r="2.3" />
          </g>
        </g>
      </g>
    </svg>
  )
}

export function ChatSync({ w, b }: { w: Workspace; b: Bot }) {
  return (
    <div className="syncScene" role="status" aria-live="polite">
      <div className="syncArt" aria-hidden>
        <Trails />
        <div className="syncHero">
          <Face w={w} b={b} size={78} />
        </div>
      </div>
      <div className="syncLabel">
        <span>{b.members ? ui('正在同步群聊消息') : ui('正在同步消息')}</span>
        <Dots />
      </div>
    </div>
  )
}
