import { ui } from './i18n/index.ts'
import { useId, type CSSProperties } from 'react'
import type { Dict } from './types'
import { kind } from './gateway/content'
import { bytesLabel } from './attachments'

// Display families are independent of what the gateway can open.
const families = {
  web: ['#368fe5', '网页'],
  pdf: ['#fc485a', 'PDF 文档'],
  sheet: ['#19b57d', '电子表格'],
  csv: ['#16ad9d', '分隔值表格'],
  word: ['#397efa', '文本文档'],
  slides: ['#f47737', '演示文稿'],
  text: ['#77889e', '文本文件'],
  markdown: ['#498ae5', 'Markdown 文档'],
  code: ['#7068ed', '源代码'],
  data: ['#2997da', '数据文件'],
  archive: ['#eb9d2e', '压缩包'],
  audio: ['#a374f5', '音频'],
  video: ['#fc527e', '视频'],
  image: ['#239cce', '图片'],
  design: ['#db60a7', '设计文件'],
  font: ['#8a77bc', '字体文件'],
  file: ['#7b8799', '文件'],
} as const
type Family = keyof typeof families
function family(file: Dict, ext: string): Family {
  if (ext === 'htm' || ext === 'html' || file.web || file.mime === 'text/html') return 'web'
  const k = kind(file)
  if (k === 'sheet') return ext === 'csv' || ext === 'tsv' ? 'csv' : 'sheet'
  if (k !== 'file' && k !== 'text') return k
  if (['tgz', 'zst', 'lz', 'lzma', 'tbz', 'tbz2', 'txz', 'cab', 'bz', 'br'].includes(ext)) return 'archive'
  if (['ico', 'tiff', 'tif', 'heic', 'heif', 'jfif', 'raw', 'dng', 'jxl'].includes(ext)) return 'image'
  if (['avi', 'flv', 'wmv', 'mpg', 'mpeg', '3gp', 'm2ts', 'rmvb'].includes(ext)) return 'video'
  if (['aiff', 'wma', 'amr', 'aif', 'oga', 'mid', 'midi'].includes(ext)) return 'audio'
  if (['doc', 'docx', 'odt', 'rtf', 'pages', 'wps'].includes(ext)) return 'word'
  if (['ppt', 'pptx', 'key', 'odp', 'dps'].includes(ext)) return 'slides'
  if (['xls', 'xlsb', 'xlsm', 'ods', 'et', 'numbers'].includes(ext)) return 'sheet'
  if (['md', 'markdown', 'mdx'].includes(ext)) return 'markdown'
  if (['json', 'jsonl', 'yaml', 'yml', 'toml', 'xml', 'sql', 'db', 'sqlite'].includes(ext)) return 'data'
  if (['svg', 'fig', 'ai', 'psd', 'sketch', 'eps', 'xd'].includes(ext)) return 'design'
  if (['ttf', 'otf', 'woff', 'woff2'].includes(ext)) return 'font'
  if (!ext && k === 'text') return 'text'
  if (['txt', 'log', 'ini', 'srt', 'vtt'].includes(ext)) return 'text'
  if (
    k === 'text' ||
    [
      'cjs',
      'vue',
      'swift',
      'kt',
      'dart',
      'lua',
      'php',
      'rb',
      'cs',
      'gradle',
      'ps1',
      'bat',
      'cpp',
      'h',
    ].includes(ext)
  )
    return 'code'
  return 'file'
}
export function identity(file: Dict) {
  const suffix =
    String(file.name || '')
      .match(/\.([a-z0-9]{1,10})$/i)?.[1]
      ?.toLowerCase() || ''
  const type = family(file, suffix)
  const [tone, description] = families[type]
  const format = suffix.toUpperCase()
  const badge =
    format.length <= 5 && format
      ? format
      : (
          {
            markdown: 'MD',
            archive: 'ARC',
            image: 'IMG',
            audio: 'AUDIO',
            video: 'VIDEO',
            code: 'CODE',
            font: 'FONT',
            file: 'FILE',
            slides: 'PPT',
            sheet: 'XLS',
            csv: 'CSV',
            design: 'ART',
            text: 'TXT',
            data: 'DATA',
            web: 'HTML',
            pdf: 'PDF',
            word: 'DOC',
          } as const
        )[type]
  return { type, description: ui(description), format, badge, style: { '--fileTone': tone } as CSSProperties }
}

function Mark({ type }: { type: Family }) {
  switch (type) {
    case 'pdf':
      return <path d="M10 28C9 25 29 20 30 24C31 28 20 23 19 14C18 8 24 10 21 17C19 23 12 32 10 28Z" />
    case 'csv':
    case 'sheet':
      return (
        <>
          <rect x="10.5" y="13" width="18" height="13.5" rx="1.7" />
          <path d="M11 17.5H28M11 22H28M17 14V26M23 17.5V26" />
        </>
      )
    case 'audio':
      return <path strokeWidth="2.6" d="M10 19v4m5-8v12m5-16v18m5-14v11m5-8v4" />
    case 'video':
      return <path d="M14 13Q14 11 16 12L28 19Q30 20 28 21L16 28Q14 29 14 27Z" fill="white" stroke="none" />
    case 'image':
      return (
        <>
          <circle cx="15" cy="16" r="2.6" />
          <path d="M9 27l6-6 4 3 6-7 6 10Z" />
        </>
      )
    case 'data':
      return (
        <path d="M16 12c-4 0-3 3-3 5s-1 3-3 3q3 0 3 3c0 2-1 5 3 5M24 12c4 0 3 3 3 5s1 3 3 3q-3 0-3 3c0 2 1 5-3 5" />
      )
    case 'code':
      return <path d="M14 15l-5 5 5 5m12-10 5 5-5 5M22 12l-4 16" />
    case 'archive':
      return (
        <>
          <path strokeWidth="2.8" d="M17 8h3m0 3h3m-6 3h3m0 3h3m-6 3h3" />
          <rect x="17" y="23" width="6" height="5.5" rx="1.5" />
        </>
      )
    case 'slides':
      return (
        <>
          <rect x="10" y="13" width="20" height="12" rx="2" />
          <path d="M20 25v4m-4 0h8m-10-8 4-3 3 2 5-4" />
        </>
      )
    case 'design':
      return <path d="M19 11l-9 11 8 7 12-7-8-11v8h-3z" />
    case 'font':
      return (
        <text
          x="20"
          y="26"
          fontSize="17"
          fontFamily="Georgia,serif"
          fill="white"
          stroke="none"
          textAnchor="middle"
        >
          Aa
        </text>
      )
    case 'markdown':
      return <path strokeWidth="2.3" d="M10 25V15l5 6 5-6v10m7-10v10m-3-3 3 3 3-3" />
    default:
      return <path d="M11 14h11m-11 6h18m-18 6h14" />
  }
}
export function DocIcon({ file }: { file: Dict }) {
  const id = useId().replace(/[^a-z0-9]/gi, '')
  const { type, badge, style } = identity(file)
  return (
    <i className={'docIcon ' + type} style={style} aria-hidden>
      <svg viewBox="0 0 40 48" fill="none">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2=".4" y2="1">
            <stop stopColor="var(--pageTop)" />
            <stop offset="1" stopColor="var(--pageBase)" />
          </linearGradient>
        </defs>
        <path fill={'url(#' + id + ')'} d="M8 1h17l13 13v27q0 6-6 6H8q-6 0-6-6V7q0-6 6-6Z" />
        <path d="M25 1v9q0 5 5 5h8L25 1Z" fill="#000" opacity=".13" />
        <path d="M25 1v8q0 5 5 5h8Z" fill="#fff" opacity=".62" />
        <g stroke="white" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <Mark type={type} />
        </g>
        <text
          x="20"
          y="40.5"
          textAnchor="middle"
          fill="white"
          fontSize={badge.length > 4 ? '7' : '8.5'}
          fontWeight="750"
          letterSpacing=".25"
        >
          {badge}
        </text>
      </svg>
    </i>
  )
}
export function FileName({ name, tooltip = true }: { name: string; tooltip?: boolean }) {
  name = String(name || ui('附件'))
  const suffix = name.match(/\.[a-z0-9]{1,10}$/i)?.[0]
  return (
    <strong className="fileName" data-tip={tooltip ? name : undefined}>
      <bdi>{suffix ? name.slice(0, -suffix.length) : name}</bdi>
      {suffix && <bdi>{suffix}</bdi>}
    </strong>
  )
}
export function FileLabel({ file, detail }: { file: Dict; detail?: string }) {
  const { description, format, type } = identity(file)
  const meta = [type === 'file' && format ? format + ui(' 文件') : description, detail, bytesLabel(file.size)]
    .filter(Boolean)
    .join(' · ')
  return (
    <span className="fileLabel">
      <FileName name={file.name} />
      <small data-tip={meta}>{meta}</small>
    </span>
  )
}
