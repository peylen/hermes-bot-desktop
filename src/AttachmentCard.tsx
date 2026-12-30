import { ui } from './i18n/index.ts'
import { useState, useEffect, useContext, useId, useRef, createContext } from 'react'
import {
  Play,
  Pause,
  Download,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Volume2,
  VolumeX,
  Check,
} from 'lucide-react'
import { Dropdown } from './Dropdown'
import { DocIcon, FileLabel, FileName, identity } from './FileIdentity'
import { kind } from './gateway/content'
import type { Workspace } from './gateway/model'
import type { Bot, Line, Dict } from './types'
import {
  previewOrigin,
  saveBlob,
  canRead,
  downloadFile,
  readFile,
  bytesLabel,
  useAttachment,
  playable,
  type OpenFile,
} from './attachments'

export const ViewerContext = createContext<(v: OpenFile) => void>(() => {})
function clock(time: number) {
  return Number.isFinite(time)
    ? Math.floor(time / 60) + ':' + ('0' + Math.floor(time % 60)).slice(-2)
    : '0:00'
}
export function MediaControls({
  src,
  file,
  video = false,
  autoplay = false,
  mini = false,
  onDuration,
  failed,
}: {
  src: string
  file?: Dict
  video?: boolean
  autoplay?: boolean
  mini?: boolean
  onDuration?: (seconds: number) => void
  failed: () => void
}) {
  const volumeId = useId()
  const container = useRef<HTMLDivElement>(null)
  const [fullscreen, full] = useState(false),
    [volume, setVolume] = useState(1),
    [muted, mute] = useState(false)
  useEffect(() => {
    if (!video) return
    const sync = () => full(document.fullscreenElement === container.current)
    const player = container.current!
    const resize = new ResizeObserver(([entry]) => {
      player.style.setProperty('--movie-width', entry.contentRect.width + 'px')
    })
    resize.observe(ref.current!)
    document.addEventListener('fullscreenchange', sync)
    return () => {
      resize.disconnect()
      document.removeEventListener('fullscreenchange', sync)
    }
  }, [video])
  const ref = useRef<HTMLVideoElement>(null),
    [playing, play] = useState(false),
    [duration, length] = useState(0),
    [position, seek] = useState(0),
    [speed, rate] = useState(1),
    [wave, bars] = useState<number[]>([])
  useEffect(() => {
    if (video) return
    let active = true
    const audio = ref.current!
    const sample = async () => {
      if (!Number.isFinite(audio.duration) || audio.duration > 300) return
      const bytes = await (await fetch(src)).arrayBuffer()
      if (!active || bytes.byteLength > 10 * 1024 * 1024) return
      const ctx = new OfflineAudioContext(1, 1, 12000)
      const buffer = await ctx.decodeAudioData(bytes)
      const channel = buffer.getChannelData(0),
        step = Math.max(1, Math.floor(channel.length / 54))
      if (active)
        bars(
          Array.from({ length: 54 }, (_, i) => {
            let peak = 0
            for (let n = i * step; n < Math.min(channel.length, (i + 1) * step); n += 3)
              peak = Math.max(peak, Math.abs(channel[n]))
            return peak
          }),
        )
    }
    const loaded = () => void sample().catch(() => {})
    if (audio.readyState) loaded()
    else audio.addEventListener('loadedmetadata', loaded, { once: true })
    return () => {
      active = false
      audio.removeEventListener('loadedmetadata', loaded)
    }
  }, [src, video, mini])
  const pause = () => {
    const el = ref.current!
    if (el.paused) void el.play().catch(failed)
    else el.pause()
  }
  const speeds = [2, 1.5, 1.25, 1, 0.75, 0.5]
  const peak = Math.max(0.001, ...wave)
  const elapsed = duration > 0 && Number.isFinite(duration) ? position / duration : 0
  const change = (n: number) => {
    rate(n)
    ref.current!.playbackRate = n
  }
  const volumeControls = (
    <>
      <button
        data-tip={muted || !volume ? ui('取消静音') : ui('静音')}
        aria-label={muted || !volume ? ui('取消静音') : ui('静音')}
        onClick={() => {
          const el = ref.current!
          if (!volume) {
            el.volume = 1
            setVolume(1)
          }
          el.muted = !muted && volume > 0
          mute(el.muted)
        }}
      >
        {muted || !volume ? <VolumeX /> : <Volume2 />}
      </button>
      <input
        type="range"
        aria-label={ui('音量')}
        min="0"
        max="1"
        step=".01"
        value={muted ? 0 : volume}
        style={{ '--progress': (muted ? 0 : volume * 100) + '%' } as React.CSSProperties}
        onChange={(e) => {
          const el = ref.current!
          el.volume = +e.target.value
          el.muted = false
          mute(false)
          setVolume(el.volume)
        }}
      />
    </>
  )
  const timing = clock(position) + ' / ' + clock(duration)
  return (
    <div
      ref={container}
      className={
        'player ' +
        (video ? 'moviePlayer' : mini ? 'compactPlayer' : 'soundPlayer') +
        (playing ? ' playing' : '')
      }
      onClick={(e) => e.stopPropagation()}
    >
      <video
        ref={ref}
        src={src}
        hidden={!video}
        autoPlay={autoplay}
        onError={failed}
        onClick={pause}
        onLoadedMetadata={(e) => {
          e.currentTarget.dataset.ready = 'true'
          length(e.currentTarget.duration)
          onDuration?.(e.currentTarget.duration)
        }}
        onTimeUpdate={(e) => seek(e.currentTarget.currentTime)}
        onPlay={(e) => {
          play(true)
          document.querySelectorAll('video,audio').forEach((v) => {
            if (v !== e.currentTarget) (v as HTMLMediaElement).pause()
          })
        }}
        onPause={() => play(false)}
      />
      {!video && !mini && file && (
        <div className="album">
          <DocIcon file={file} />
          <FileName name={file.name} />
          <small>{[clock(duration), bytesLabel(file.size)].filter(Boolean).join(' · ')}</small>
        </div>
      )}
      <div className="transport">
        <button className="togglePlay" aria-label={playing ? ui('暂停') : ui('播放')} onClick={pause}>
          {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </button>
        <div className="scrub" style={{ '--progress': 100 * elapsed + '%' } as React.CSSProperties}>
          {!video && !!wave.length && (
            <div className="waveBars">
              {wave.map((n, i) => (
                <i
                  className={i / wave.length < elapsed ? 'past' : ''}
                  key={i}
                  style={{ height: Math.max(3, ((mini ? 22 : 34) * n) / peak) }}
                />
              ))}
            </div>
          )}
          <input
            className={wave.length ? 'overWave' : ''}
            type="range"
            aria-label={ui('播放进度')}
            aria-valuetext={timing}
            min={0}
            max={Number.isFinite(duration) ? duration : 0}
            step=".01"
            value={position}
            onChange={(e) => {
              const n = +e.target.value
              ref.current!.currentTime = n
              seek(n)
            }}
          />
        </div>
        {video ? (
          <>
            <button
              className="movieTime"
              popoverTarget={volumeId}
              data-tip={ui('调节音量 · ') + timing}
              aria-label={ui('调节音量')}
            >
              {clock(Math.max(0, Math.ceil(duration - position)))}
            </button>
            <div
              className="movieVolume"
              id={volumeId}
              popover="auto"
              role="group"
              aria-label={ui('视频音量')}
            >
              <small>{timing}</small>
              {volumeControls}
            </div>
          </>
        ) : (
          <small>{mini ? clock(position) : timing}</small>
        )}
        <Dropdown
          label={ui('播放速度')}
          compact
          side="top"
          className="speedDrop"
          value={String(speed)}
          onChange={(v) => change(Number(v))}
          items={speeds.map((n) => ({ value: String(n), label: n + '×' }))}
        />
        {!mini && !video && volumeControls}
        {video && (
          <button
            data-tip={fullscreen ? ui('退出全屏') : ui('全屏')}
            aria-label={fullscreen ? ui('退出全屏') : ui('全屏')}
            onClick={() => {
              void (fullscreen ? document.exitFullscreen() : container.current!.requestFullscreen()).catch(
                failed,
              )
            }}
          >
            {fullscreen ? <Minimize2 /> : <Maximize2 />}
          </button>
        )}
      </div>
    </div>
  )
}
export function AttachmentCard({ w, b, file, line, imageMenu }: {
  w: Workspace
  b: Bot
  file: Dict
  line: Line
  imageMenu: (event: React.MouseEvent, source: () => Promise<Blob>) => void
}) {
  const open = useContext(ViewerContext),
    wrap = useRef<HTMLDivElement>(null),
    [visible, set] = useState(false),
    [broken, fail] = useState(false),
    [duration, length] = useState(0)
  const k = kind(file),
    media = playable(file),
    ok = canRead(w, b, file)
  useEffect(() => {
    if (!media) return
    const obs = new IntersectionObserver(
      ([item]) => {
        set(item.isIntersecting)
      },
      { rootMargin: '160px' },
    )
    obs.observe(wrap.current!)
    return () => obs.disconnect()
  }, [media])
  const data = useAttachment(w, b, file, media && visible && ok)
  const [frame, reserve] = useState<{ file: Dict; width: number; aspectRatio: string }>()
  const measure = (width: number, height: number) => {
    if (!width || !height) return
    const size = Math.min(width, (410 * width) / height)
    reserve((old) =>
      old?.file === file && old.width === size
        ? old
        : { file, width: size, aspectRatio: width + '/' + height },
    )
  }
  const [saving, setSaving] = useState(false),
    [downloaded, mark] = useState(false)
  useEffect(() => {
    if (downloaded) {
      const timer = setTimeout(() => mark(false), 1400)
      return () => clearTimeout(timer)
    }
  }, [downloaded])
  async function save() {
    if (saving) return
    setSaving(true)
    try {
      if (data.blob) saveBlob(data.blob, file.name)
      else await downloadFile(w, b, file)
      mark(true)
    } catch (e) {
      w.handle(e)
    } finally {
      setSaving(false)
    }
  }
  const launch = () => {
    if (!ok) {
      w.notify(ui('此条历史消息没有可读取的附件'))
      return
    }
    if (k === 'archive' || k === 'file') void save()
    else open({ line, file, autoplay: k === 'video', origin: previewOrigin(wrap.current) })
  }
  const available = !broken && !data.error
  return (
    <div
      ref={wrap}
      style={identity(file).style}
      data-kind={k}
      data-readable={!!ok}
      className={'fileCard ' + (available && ['image', 'video'].includes(k) && ok ? 'visualCard' : '')}
    >
      {available && ok && (k === 'image' || k === 'video') ? (
        <button
          className="visual"
          style={frame?.file === file ? { width: frame.width, aspectRatio: frame.aspectRatio } : undefined}
          onClick={launch}
          onContextMenu={k === 'image' ? (e) => imageMenu(e, async () => data.blob ?? readFile(w, b, file)) : undefined}
          data-tip={file.title || file.name}
        >
          {k === 'image' ? (
            data.url || (/^data:image\/(?:png|webp|jpeg);base64,/.test(file.thumb) && file.thumb) ? (
              <img
                src={data.url || file.thumb}
                onLoad={(e) => {
                  if (data.url) measure(e.currentTarget.naturalWidth, e.currentTarget.naturalHeight)
                }}
                alt={file.name}
                onError={() => fail(true)}
              />
            ) : (
              <DocIcon file={file} />
            )
          ) : (
            <>
              {data.url && (
                <video
                  muted
                  preload="metadata"
                  src={data.url + '#t=0.1'}
                  onLoadedMetadata={(e) => {
                    length(e.currentTarget.duration)
                    measure(e.currentTarget.videoWidth, e.currentTarget.videoHeight)
                  }}
                  onError={() => fail(true)}
                />
              )}
              <i>
                <Play fill="currentColor" />
              </i>
              {duration > 0 && <small>{clock(duration)}</small>}
            </>
          )}
          <span className="visualName">{file.title || file.name}</span>
        </button>
      ) : (
        <>
          <button className="fileMain" onClick={launch} data-tip={file.name}>
            <DocIcon file={file} />
            <FileLabel
              file={{ ...file, size: file.size ?? data.blob?.size }}
              detail={
                data.error
                  ? ui('加载失败')
                  : broken
                    ? ui('暂无法播放')
                    : k === 'audio' && duration > 0
                      ? clock(duration)
                      : undefined
              }
            />
          </button>
          {k === 'audio' && data.url && available && (
            <MediaControls onDuration={length} src={data.url} mini failed={() => fail(true)} />
          )}
        </>
      )}
      {ok && (
        <button
          className="download"
          data-tip={ui('下载')}
          disabled={saving}
          aria-label={ui('下载 ') + file.name}
          onClick={() => void save()}
        >
          {saving ? <LoaderCircle className="spin" /> : downloaded ? <Check /> : <Download />}
        </button>
      )}
    </div>
  )
}
