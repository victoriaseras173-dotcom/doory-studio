export type ShapeToolId =
  | 'rect'
  | 'ellipse'
  | 'diamond'
  | 'triangle'
  | 'star'
  | 'cross'
  | 'block-arrow-right'
  | 'block-arrow-left'
  | 'bubble'
  | 'line'
  | 'arrow'

export const SHAPE_TOOL_IDS: ReadonlySet<string> = new Set<ShapeToolId>([
  'rect',
  'ellipse',
  'diamond',
  'triangle',
  'star',
  'cross',
  'block-arrow-right',
  'block-arrow-left',
  'bubble',
  'line',
  'arrow',
])

export function isShapeToolId(tool: string): tool is ShapeToolId {
  return SHAPE_TOOL_IDS.has(tool)
}

/** Generates clean SVG path `d` for any Figma-style drag-to-draw shape inside `[x1, y1] -> [x2, y2]`. */
export function buildShapePathD(kind: ShapeToolId, x1: number, y1: number, x2: number, y2: number): string {
  const rx = Math.min(x1, x2)
  const ry = Math.min(y1, y2)
  const w = Math.max(2, Math.abs(x2 - x1))
  const h = Math.max(2, Math.abs(y2 - y1))
  const cx = rx + w / 2
  const cy = ry + h / 2

  switch (kind) {
    case 'rect':
      return `M ${rx} ${ry} H ${rx + w} V ${ry + h} H ${rx} Z`
    case 'ellipse': {
      const a = w / 2
      const b = h / 2
      return `M ${cx - a} ${cy} A ${a} ${b} 0 1 0 ${cx + a} ${cy} A ${a} ${b} 0 1 0 ${cx - a} ${cy} Z`
    }
    case 'diamond':
      return `M ${cx} ${ry} L ${rx + w} ${cy} L ${cx} ${ry + h} L ${rx} ${cy} Z`
    case 'triangle':
      return `M ${cx} ${ry} L ${rx + w} ${ry + h} L ${rx} ${ry + h} Z`
    case 'star': {
      const pts: string[] = []
      const outerR = Math.min(w, h) / 2
      const innerR = outerR * 0.42
      const sx = w / (outerR * 2 || 1)
      const sy = h / (outerR * 2 || 1)
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? outerR : innerR
        const ang = -Math.PI / 2 + (i * Math.PI) / 5
        const px = cx + Math.cos(ang) * r * sx
        const py = cy + Math.sin(ang) * r * sy
        pts.push(`${i === 0 ? 'M' : 'L'} ${px.toFixed(2)} ${py.toFixed(2)}`)
      }
      pts.push('Z')
      return pts.join(' ')
    }
    case 'cross': {
      const xA = rx + w * 0.34
      const xB = rx + w * 0.66
      const yA = ry + h * 0.34
      const yB = ry + h * 0.66
      return `M ${xA} ${ry} H ${xB} V ${yA} H ${rx + w} V ${yB} H ${xB} V ${ry + h} H ${xA} V ${yB} H ${rx} V ${yA} H ${xA} Z`
    }
    case 'block-arrow-right': {
      const shaftTop = ry + h * 0.28
      const shaftBot = ry + h * 0.72
      const headX = rx + w * 0.56
      return `M ${rx} ${shaftTop} H ${headX} V ${ry} L ${rx + w} ${cy} L ${headX} ${ry + h} V ${shaftBot} H ${rx} Z`
    }
    case 'block-arrow-left': {
      const shaftTop = ry + h * 0.28
      const shaftBot = ry + h * 0.72
      const headX = rx + w * 0.44
      return `M ${rx + w} ${shaftTop} H ${headX} V ${ry} L ${rx} ${cy} L ${headX} ${ry + h} V ${shaftBot} H ${rx + w} Z`
    }
    case 'bubble': {
      const bodyBot = ry + h * 0.76
      const r = Math.min(w * 0.16, h * 0.18, 18)
      return `M ${rx + r} ${ry} H ${rx + w - r} Q ${rx + w} ${ry} ${rx + w} ${ry + r} V ${bodyBot - r} Q ${rx + w} ${bodyBot} ${rx + w - r} ${bodyBot} H ${rx + w * 0.42} L ${rx + w * 0.2} ${ry + h} L ${rx + w * 0.26} ${bodyBot} H ${rx + r} Q ${rx} ${bodyBot} ${rx} ${bodyBot - r} V ${ry + r} Q ${rx} ${ry} ${rx + r} ${ry} Z`
    }
    case 'line':
      return `M ${x1} ${y1} L ${x2} ${y2}`
    case 'arrow': {
      const ang = Math.atan2(y2 - y1, x2 - x1)
      const head = 14
      const ax1 = x2 - head * Math.cos(ang - Math.PI / 6)
      const ay1 = y2 - head * Math.sin(ang - Math.PI / 6)
      const ax2 = x2 - head * Math.cos(ang + Math.PI / 6)
      const ay2 = y2 - head * Math.sin(ang + Math.PI / 6)
      return `M ${x1} ${y1} L ${x2} ${y2} M ${ax1} ${ay1} L ${x2} ${y2} L ${ax2} ${ay2}`
    }
  }
}
