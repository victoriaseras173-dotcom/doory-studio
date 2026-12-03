import type { DocPage, FreeCanvasItem } from '@/types/document'

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = reject
    img.src = src
  })
}

export async function renderFreeItemsToBlob(items: FreeCanvasItem[], scale = 2): Promise<Blob | null> {
  if (items.length === 0) return null
  const pad = 16
  const minX = Math.min(...items.map((i) => i.x)) - pad
  const minY = Math.min(...items.map((i) => i.y)) - pad
  const maxX = Math.max(...items.map((i) => i.x + i.width)) + pad
  const maxY = Math.max(...items.map((i) => i.y + i.height)) + pad
  const w = Math.max(1, Math.round((maxX - minX) * scale))
  const h = Math.max(1, Math.round((maxY - minY) * scale))

  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(scale, scale)

  for (const item of items) {
    if (item.visible === false) continue
    ctx.save()
    ctx.globalAlpha = item.opacity ?? 1
    const cx = item.x - minX + item.width / 2
    const cy = item.y - minY + item.height / 2
    ctx.translate(cx, cy)
    if (item.rotation) ctx.rotate((item.rotation * Math.PI) / 180)
    if (item.flipX || item.flipY) ctx.scale(item.flipX ? -1 : 1, item.flipY ? -1 : 1)
    ctx.translate(-item.width / 2, -item.height / 2)

    if (item.kind === 'path' && item.d) {
      const sx = item.width / Math.max(1, item.vbWidth ?? item.width)
      const sy = item.height / Math.max(1, item.vbHeight ?? item.height)
      ctx.save()
      ctx.scale(sx, sy)
      const p = new Path2D(item.d)
      if (item.fill && item.fill !== 'none') {
        ctx.fillStyle = item.fill
        ctx.fill(p)
      }
      if (item.stroke && item.stroke !== 'none' && item.strokeWidth > 0) {
        ctx.strokeStyle = item.stroke
        ctx.lineWidth = item.strokeWidth / Math.max(0.01, (sx + sy) / 2)
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.stroke(p)
      }
      ctx.restore()
    } else if (item.kind === 'image' && item.src) {
      try {
        const img = await loadImage(item.src)
        ctx.drawImage(img, 0, 0, item.width, item.height)
      } catch {
        // Ignore broken image during export
      }
    } else if (item.kind === 'text') {
      const fontSize = item.fontSize ?? 24
      ctx.font = `500 ${fontSize}px sans-serif`
      ctx.fillStyle = item.fill || '#f4f4f5'
      ctx.textBaseline = 'top'
      ctx.fillText(item.text ?? 'Text', 0, 0)
    }

    ctx.restore()
  }

  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), 'image/png'))
}

export async function copyFreeItemsAsPng(items: FreeCanvasItem[]): Promise<boolean> {
  const blob = await renderFreeItemsToBlob(items)
  if (!blob || !navigator.clipboard?.write || typeof ClipboardItem === 'undefined') return false
  try {
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
    return true
  } catch {
    return false
  }
}

export async function compositeFreeObjectsOnPageCanvas(
  canvas: HTMLCanvasElement,
  page: DocPage,
  size: { width: number; height: number },
  freeObjects: readonly FreeCanvasItem[] | undefined,
  multiplier: number,
): Promise<void> {
  if (!freeObjects || freeObjects.length === 0) return
  const ax = 25000 + (typeof page.x === 'number' ? page.x : 0)
  const ay = 25000 + (typeof page.y === 'number' ? page.y : 0)
  const hits = freeObjects.filter(
    (item) =>
      item.visible !== false &&
      item.x < ax + size.width &&
      item.x + item.width > ax &&
      item.y < ay + size.height &&
      item.y + item.height > ay,
  )
  if (hits.length === 0) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.save()
  ctx.scale(multiplier, multiplier)
  for (const item of hits) {
    ctx.save()
    ctx.globalAlpha = item.opacity ?? 1
    const cx = item.x - ax + item.width / 2
    const cy = item.y - ay + item.height / 2
    ctx.translate(cx, cy)
    if (item.rotation) ctx.rotate((item.rotation * Math.PI) / 180)
    if (item.flipX || item.flipY) ctx.scale(item.flipX ? -1 : 1, item.flipY ? -1 : 1)
    ctx.translate(-item.width / 2, -item.height / 2)

    if (item.kind === 'path' && item.d) {
      const sx = item.width / Math.max(1, item.vbWidth ?? item.width)
      const sy = item.height / Math.max(1, item.vbHeight ?? item.height)
      ctx.save()
      ctx.scale(sx, sy)
      const p = new Path2D(item.d)
      if (item.fill && item.fill !== 'none') {
        ctx.fillStyle = item.fill
        ctx.fill(p)
      }
      if (item.stroke && item.stroke !== 'none' && item.strokeWidth > 0) {
        ctx.strokeStyle = item.stroke
        ctx.lineWidth = item.strokeWidth / Math.max(0.01, (sx + sy) / 2)
        ctx.lineCap = 'round'
        ctx.lineJoin = 'round'
        ctx.stroke(p)
      }
      ctx.restore()
    } else if (item.kind === 'image' && item.src) {
      try {
        const img = await loadImage(item.src)
        ctx.drawImage(img, 0, 0, item.width, item.height)
      } catch {
        // Ignore broken image during export
      }
    } else if (item.kind === 'text') {
      const fontSize = item.fontSize ?? 24
      ctx.font = `500 ${fontSize}px sans-serif`
      ctx.fillStyle = item.fill || '#111827'
      ctx.textBaseline = 'top'
      ctx.fillText(item.text ?? 'Text', 0, 0)
    }
    ctx.restore()
  }
  ctx.restore()
}

export async function downloadFreeItemsAsPng(items: FreeCanvasItem[], filename = 'selection.png'): Promise<boolean> {
  const blob = await renderFreeItemsToBlob(items)
  if (!blob) return false
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  return true
}
