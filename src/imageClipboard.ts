import { ui } from './i18n/index.ts'
import type { Workspace } from './gateway/model'

export type Stroke = { x: number; y: number }[]
export type ImageSource = () => Promise<Blob>

// Render the source pixels, never the displayed thumbnail or zoomed viewport.
export async function rasterize(blob: Blob, strokes: Stroke[] = [], maxSide = Infinity) {
  const im = await createImageBitmap(blob).catch(() => {
    throw Error(ui('无法复制这张图片'))
  })
  const canvas = document.createElement('canvas')
  try {
    const factor = Math.min(1, maxSide / Math.max(im.width, im.height))
    const width = Math.max(1, Math.round(im.width * factor))
    const height = Math.max(1, Math.round(im.height * factor))
    if (width * height > 32 * 1024 * 1024) throw Error(ui('图片过大，无法复制，请下载原文件'))
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw Error(ui('无法复制这张图片'))
    ctx.drawImage(im, 0, 0, width, height)
    ctx.lineWidth = width * 0.005
    ctx.strokeStyle = '#ff3b45'
    ctx.lineJoin = ctx.lineCap = 'round'
    for (const stroke of strokes) {
      ctx.beginPath()
      for (const point of stroke) ctx.lineTo(point.x * width, point.y * height)
      ctx.stroke()
    }
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((png) => png ? resolve(png) : reject(Error(ui('无法复制这张图片'))), 'image/png'),
    )
  } finally {
    im.close()
    canvas.width = canvas.height = 0
  }
}

export async function copyPicture(w: Workspace, source: ImageSource, strokes?: Stroke[]) {
  const png = await rasterize(await source(), strokes)
  if (png.size > 64 * 1024 * 1024) throw Error(ui('图片过大，无法复制，请下载原文件'))
  if (!w.active) return
  await window.hermes.copyImage(new Uint8Array(await png.arrayBuffer()))
  w.notify(ui('图片已复制'))
}
