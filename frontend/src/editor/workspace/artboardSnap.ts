export interface ArtboardRect {
  id: string
  x: number
  y: number
  w: number
  h: number
}

export interface SnapGuideLine {
  axis: 'x' | 'y'
  pos: number
  start: number
  end: number
  gapLabel?: string
  gapX?: number
  gapY?: number
}

export interface SnapResult {
  x: number
  y: number
  guides: SnapGuideLine[]
}

/**
 * Computes Figma-style alignment snapping and guide lines when dragging an Artboard
 * near other Artboards on the 2D Infinite Canvas.
 */
export function computeArtboardSnap(
  draggingId: string,
  candX: number,
  candY: number,
  candW: number,
  candH: number,
  others: ArtboardRect[],
  threshold: number,
): SnapResult {
  let bestDx = threshold + 1
  let snapX = candX
  let bestXLine: SnapGuideLine | null = null

  let bestDy = threshold + 1
  let snapY = candY
  let bestYLine: SnapGuideLine | null = null

  const xAnchors = [
    { offset: 0, val: candX },
    { offset: candW / 2, val: candX + candW / 2 },
    { offset: candW, val: candX + candW },
  ]
  const yAnchors = [
    { offset: 0, val: candY },
    { offset: candH / 2, val: candY + candH / 2 },
    { offset: candH, val: candY + candH },
  ]

  for (const o of others) {
    if (o.id === draggingId) continue
    const oxTargets = [o.x, o.x + o.w / 2, o.x + o.w]
    const oyTargets = [o.y, o.y + o.h / 2, o.y + o.h]

    for (const a of xAnchors) {
      for (const t of oxTargets) {
        const d = Math.abs(a.val - t)
        if (d <= threshold && d < bestDx) {
          bestDx = d
          snapX = t - a.offset
          const gap = Math.max(0, Math.round(Math.max(candY - (o.y + o.h), o.y - (candY + candH))))
          const gapY = candY > o.y + o.h ? (o.y + o.h + candY) / 2 : candY + candH < o.y ? (candY + candH + o.y) / 2 : undefined
          bestXLine = {
            axis: 'x',
            pos: t,
            start: Math.min(candY, o.y) - 24,
            end: Math.max(candY + candH, o.y + o.h) + 24,
            ...(gap > 0 && gapY !== undefined ? { gapLabel: `${gap}px`, gapX: t, gapY } : {}),
          }
        }
      }
    }

    for (const a of yAnchors) {
      for (const t of oyTargets) {
        const d = Math.abs(a.val - t)
        if (d <= threshold && d < bestDy) {
          bestDy = d
          snapY = t - a.offset
          const gap = Math.max(0, Math.round(Math.max(candX - (o.x + o.w), o.x - (candX + candW))))
          const gapX = candX > o.x + o.w ? (o.x + o.w + candX) / 2 : candX + candW < o.x ? (candX + candW + o.x) / 2 : undefined
          bestYLine = {
            axis: 'y',
            pos: t,
            start: Math.min(candX, o.x) - 24,
            end: Math.max(candX + candW, o.x + o.w) + 24,
            ...(gap > 0 && gapX !== undefined ? { gapLabel: `${gap}px`, gapX, gapY: t } : {}),
          }
        }
      }
    }
  }

  const guides: SnapGuideLine[] = []
  if (bestXLine) guides.push(bestXLine)
  if (bestYLine) guides.push(bestYLine)
  return { x: snapX, y: snapY, guides }
}
