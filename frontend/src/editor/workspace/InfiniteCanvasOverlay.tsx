import { useCallback, useEffect, useRef, useState } from 'react'
import { type FreeCanvasItem, MAX_DIMENSION_PX } from '@/types/document'
import { newId } from '@/lib/document'
import { useEditor, useEditorState } from '../context'
import { buildShapePathD, isShapeToolId } from '../engine/shapePaths'
import { FreeContextMenu, type FreeContextMenuAction } from './FreeContextMenu'
import { FreeObjectContextBar } from './FreeObjectContextBar'
import { copyFreeItemsAsPng, downloadFreeItemsAsPng } from './freeExport'
import styles from './InfiniteCanvasOverlay.module.css'

const EMPTY_FREE_OBJECTS: FreeCanvasItem[] = []

interface PenNode {
  /** Coordinates in unzoomed `.content` space. */
  x: number
  y: number
  /** Client coordinates at creation time (used if the path lands inside an artboard). */
  clientX: number
  clientY: number
  inX: number
  inY: number
  outX: number
  outY: number
}

interface InfiniteCanvasOverlayProps {
  zoom: number
  originX: number
  originY: number
  artboards: React.RefObject<Map<string, HTMLDivElement>>
  selectedFreeIds: string[]
  onSelectFreeIds: (ids: string[]) => void
}

function buildSvgPath(nodes: PenNode[], closed: boolean, offsetX = 0, offsetY = 0, scale = 1): string {
  if (nodes.length === 0) return ''
  const fx = (v: number) => ((v - offsetX) * scale).toFixed(2)
  const fy = (v: number) => ((v - offsetY) * scale).toFixed(2)
  const parts: string[] = [`M ${fx(nodes[0].x)} ${fy(nodes[0].y)}`]
  for (let i = 1; i < nodes.length; i++) {
    const prev = nodes[i - 1]
    const cur = nodes[i]
    const hasCurve = prev.outX !== prev.x || prev.outY !== prev.y || cur.inX !== cur.x || cur.inY !== cur.y
    if (hasCurve) {
      parts.push(`C ${fx(prev.outX)} ${fy(prev.outY)}, ${fx(cur.inX)} ${fy(cur.inY)}, ${fx(cur.x)} ${fy(cur.y)}`)
    } else {
      parts.push(`L ${fx(cur.x)} ${fy(cur.y)}`)
    }
  }
  if (closed && nodes.length >= 2) {
    const last = nodes[nodes.length - 1]
    const first = nodes[0]
    const hasCurve = last.outX !== last.x || last.outY !== last.y || first.inX !== first.x || first.inY !== first.y
    if (hasCurve) {
      parts.push(`C ${fx(last.outX)} ${fy(last.outY)}, ${fx(first.inX)} ${fy(first.inY)}, ${fx(first.x)} ${fy(first.y)}`)
    }
    parts.push('Z')
  }
  return parts.join(' ')
}

function computeBounds(nodes: PenNode[]): { minX: number; minY: number; width: number; height: number } {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const n of nodes) {
    for (const px of [n.x, n.inX, n.outX]) {
      if (px < minX) minX = px
      if (px > maxX) maxX = px
    }
    for (const py of [n.y, n.inY, n.outY]) {
      if (py < minY) minY = py
      if (py > maxY) maxY = py
    }
  }
  const pad = 6
  minX -= pad
  minY -= pad
  return {
    minX,
    minY,
    width: Math.max(16, maxX - minX + pad),
    height: Math.max(16, maxY - minY + pad),
  }
}

export function InfiniteCanvasOverlay({ zoom, originX, originY, artboards, selectedFreeIds, onSelectFreeIds }: InfiniteCanvasOverlayProps) {
  const editor = useEditor()
  const tool = useEditorState((s) => s.ui.tool)
  const docWidth = useEditorState((s) => s.doc.width)
  const docHeight = useEditorState((s) => s.doc.height)
  const readOnly = useEditorState((s) => s.readOnly)
  const freeObjects = useEditorState((s) => s.doc.freeObjects ?? EMPTY_FREE_OBJECTS)
  const layerRef = useRef<HTMLDivElement>(null)

  const [editingTextId, setEditingTextId] = useState<string | null>(null)
  const [editingPathId, setEditingPathId] = useState<string | null>(null)
  const [dragDelta, setDragDelta] = useState<{ ids: string[]; dx: number; dy: number } | null>(null)
  const [resizeBox, setResizeBox] = useState<{ id: string; x: number; y: number; width: number; height: number } | null>(null)
  const [groupResize, setGroupResize] = useState<{ sx: number; sy: number; bx: number; by: number; nx: number; ny: number } | null>(null)
  const [rotateState, setRotateState] = useState<{ id: string; deg: number } | null>(null)
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null })
  const [altDown, setAltDown] = useState(false)
  const [hoveredFreeId, setHoveredFreeId] = useState<string | null>(null)
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null)
  const clipboardRef = useRef<FreeCanvasItem[]>([])

  const [nodes, setNodes] = useState<PenNode[]>([])
  const [cursorPt, setCursorPt] = useState<{ x: number; y: number } | null>(null)
  const [frameDraft, setFrameDraft] = useState<{ x1: number; y1: number; x2: number; y2: number; clientX1: number; clientY1: number; clientX2: number; clientY2: number } | null>(null)
  const [prevTool, setPrevTool] = useState(tool)
  const draggingNodeRef = useRef(false)
  const isShapeTool = isShapeToolId(tool)

  if (prevTool !== tool) {
    setPrevTool(tool)
    if (tool !== 'pen') {
      setNodes([])
      setCursorPt(null)
    }
    if (tool !== 'frame' && !isShapeTool) {
      setFrameDraft(null)
    }
  }

  const toDocCoords = useCallback(
    (clientX: number, clientY: number) => {
      const rect = layerRef.current?.getBoundingClientRect()
      if (!rect) return { x: 0, y: 0 }
      return { x: (clientX - rect.left) / zoom, y: (clientY - rect.top) / zoom }
    },
    [zoom],
  )

  const findHitPageId = useCallback(
    (clientX: number, clientY: number): string | null => {
      for (const [pageId, el] of artboards.current.entries()) {
        const r = el.getBoundingClientRect()
        if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
          return pageId
        }
      }
      return null
    },
    [artboards],
  )

  const commitPenPath = useCallback(
    (pathNodes: PenNode[], closed: boolean) => {
      if (pathNodes.length < 2) {
        setNodes([])
        setCursorPt(null)
        return
      }
      const first = pathNodes[0]
      const onArtboard = Boolean(findHitPageId(first.clientX, first.clientY))
      const bounds = computeBounds(pathNodes)
      const d = buildSvgPath(pathNodes, closed, bounds.minX, bounds.minY, 1)
      const relNodes = pathNodes.map((n) => ({
        x: n.x - bounds.minX,
        y: n.y - bounds.minY,
        inX: n.inX - bounds.minX,
        inY: n.inY - bounds.minY,
        outX: n.outX - bounds.minX,
        outY: n.outY - bounds.minY,
      }))
      editor.addFreeObject({
        id: newId(),
        kind: 'path',
        x: bounds.minX,
        y: bounds.minY,
        width: bounds.width,
        height: bounds.height,
        d,
        penNodes: relNodes,
        penClosed: closed,
        fill: closed ? (onArtboard ? 'rgba(59, 130, 246, 0.22)' : 'rgba(59, 130, 246, 0.18)') : 'none',
        stroke: onArtboard ? '#1e293b' : '#f4f4f5',
        strokeWidth: 3,
      })
      setNodes([])
      setCursorPt(null)
    },
    [editor, findHitPageId],
  )

  useEffect(() => {
    if (tool !== 'pen') return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Enter') {
        e.preventDefault()
        commitPenPath(nodes, false)
      } else if (e.key === 'Escape') {
        e.preventDefault()
        if (nodes.length > 0) {
          setNodes([])
          setCursorPt(null)
        } else {
          editor.setTool('select')
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [tool, nodes, commitPenPath, editor])

  useEffect(() => {
    const onAltKey = (e: KeyboardEvent) => setAltDown(e.altKey)
    const onBlur = () => setAltDown(false)
    window.addEventListener('keydown', onAltKey)
    window.addEventListener('keyup', onAltKey)
    window.addEventListener('blur', onBlur)
    return () => {
      window.removeEventListener('keydown', onAltKey)
      window.removeEventListener('keyup', onAltKey)
      window.removeEventListener('blur', onBlur)
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const activeTag = (document.activeElement as HTMLElement | null)?.tagName
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || editingTextId || readOnly) return
      const mod = e.ctrlKey || e.metaKey

      if (e.key === 'Escape' && editingPathId) {
        setEditingPathId(null)
        return
      }

      if (mod && e.key.toLowerCase() === 'v' && clipboardRef.current.length > 0 && selectedFreeIds.length > 0) {
        e.preventDefault()
        const clones = clipboardRef.current.map((item) => {
          const clone: FreeCanvasItem = { ...item, id: newId(), x: item.x + 24, y: item.y + 24 }
          editor.addFreeObject(clone)
          return clone
        })
        onSelectFreeIds(clones.map((c) => c.id))
        return
      }

      if (selectedFreeIds.length === 0) return

      if (mod && e.altKey && e.key.toLowerCase() === 'g') {
        e.preventDefault()
        editor.frameFreeSelection(selectedFreeIds, originX, originY)
        onSelectFreeIds([])
        return
      }

      if (mod && e.shiftKey && e.key.toLowerCase() === 'g') {
        e.preventDefault()
        editor.ungroupFreeObjects(selectedFreeIds)
        return
      }

      if (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'g' && selectedFreeIds.length >= 2) {
        e.preventDefault()
        editor.groupFreeObjects(selectedFreeIds)
        return
      }

      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        const removable = selectedFreeIds.filter((id) => !freeObjects.find((o) => o.id === id)?.locked)
        if (removable.length > 0) {
          editor.removeFreeObjects(removable)
          onSelectFreeIds(selectedFreeIds.filter((id) => !removable.includes(id)))
        }
        return
      }

      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault()
        const clones = editor.duplicateFreeObjects(selectedFreeIds)
        if (clones.length > 0) onSelectFreeIds(clones.map((c) => c.id))
        return
      }

      if (mod && e.key.toLowerCase() === 'c') {
        const picked = freeObjects.filter((o) => selectedFreeIds.includes(o.id))
        if (picked.length > 0) clipboardRef.current = picked
        return
      }

      const step = e.shiftKey ? 10 : 1
      let ndx = 0
      let ndy = 0
      if (e.key === 'ArrowLeft') ndx = -step
      else if (e.key === 'ArrowRight') ndx = step
      else if (e.key === 'ArrowUp') ndy = -step
      else if (e.key === 'ArrowDown') ndy = step
      if (ndx !== 0 || ndy !== 0) {
        e.preventDefault()
        for (const id of selectedFreeIds) {
          const target = freeObjects.find((o) => o.id === id)
          if (target && !target.locked) {
            editor.updateFreeObject(id, { x: target.x + ndx, y: target.y + ndy }, `nudge:${id}`)
          }
        }
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedFreeIds, editingTextId, editingPathId, readOnly, freeObjects, editor, onSelectFreeIds, originX, originY])

  const onPenPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (tool !== 'pen' || e.button !== 0 || readOnly) return
    e.preventDefault()
    e.stopPropagation()

    const pt = toDocCoords(e.clientX, e.clientY)
    if (nodes.length >= 2) {
      const first = nodes[0]
      const dist = Math.hypot((pt.x - first.x) * zoom, (pt.y - first.y) * zoom)
      if (dist <= 10) {
        commitPenPath(nodes, true)
        return
      }
    }

    const nextNode: PenNode = {
      x: pt.x,
      y: pt.y,
      clientX: e.clientX,
      clientY: e.clientY,
      inX: pt.x,
      inY: pt.y,
      outX: pt.x,
      outY: pt.y,
    }
    draggingNodeRef.current = true
    setNodes((prev) => [...prev, nextNode])

    const onMove = (ev: PointerEvent) => {
      if (!draggingNodeRef.current) return
      const cur = toDocCoords(ev.clientX, ev.clientY)
      setNodes((prev) => {
        if (prev.length === 0) return prev
        const copy = prev.slice()
        const last = copy[copy.length - 1]
        const dx = cur.x - last.x
        const dy = cur.y - last.y
        copy[copy.length - 1] = {
          ...last,
          outX: last.x + dx,
          outY: last.y + dy,
          inX: last.x - dx,
          inY: last.y - dy,
        }
        return copy
      })
    }

    const onUp = () => {
      draggingNodeRef.current = false
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const onPenPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (tool !== 'pen' || draggingNodeRef.current) return
    setCursorPt(toDocCoords(e.clientX, e.clientY))
  }

  const onPenDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (tool !== 'pen') return
    e.preventDefault()
    e.stopPropagation()
    commitPenPath(nodes, false)
  }

  useEffect(() => {
    if (tool !== 'frame' && !isShapeTool) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setFrameDraft(null)
        editor.setTool('select')
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [tool, isShapeTool, editor])

  const onDrawBoxPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((tool !== 'frame' && !isShapeTool) || e.button !== 0 || readOnly) return
    e.preventDefault()
    e.stopPropagation()
    const start = toDocCoords(e.clientX, e.clientY)
    const startClient = { x: e.clientX, y: e.clientY }
    let cur = start
    let curClient = startClient
    setFrameDraft({ x1: start.x, y1: start.y, x2: start.x, y2: start.y, clientX1: startClient.x, clientY1: startClient.y, clientX2: startClient.x, clientY2: startClient.y })

    const constrain = (ev: PointerEvent, pt: { x: number; y: number }) => {
      if (!ev.shiftKey) return pt
      const dx = pt.x - start.x
      const dy = pt.y - start.y
      const side = Math.max(Math.abs(dx), Math.abs(dy))
      return { x: start.x + Math.sign(dx || 1) * side, y: start.y + Math.sign(dy || 1) * side }
    }

    const onMove = (ev: PointerEvent) => {
      cur = constrain(ev, toDocCoords(ev.clientX, ev.clientY))
      curClient = { x: ev.clientX, y: ev.clientY }
      setFrameDraft({ x1: start.x, y1: start.y, x2: cur.x, y2: cur.y, clientX1: startClient.x, clientY1: startClient.y, clientX2: curClient.x, clientY2: curClient.y })
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      setFrameDraft(null)
      const minX = Math.min(start.x, cur.x)
      const minY = Math.min(start.y, cur.y)
      const rawW = Math.abs(cur.x - start.x)
      const rawH = Math.abs(cur.y - start.y)

      if (tool === 'frame') {
        if (rawW >= 20 && rawH >= 20) {
          const w = Math.max(40, Math.min(MAX_DIMENSION_PX, Math.round(rawW)))
          const h = Math.max(40, Math.min(MAX_DIMENSION_PX, Math.round(rawH)))
          editor.pages.add(undefined, { width: w, height: h }, { x: minX - originX, y: minY - originY })
        } else {
          const w = docWidth && docWidth <= 4000 ? docWidth : 1080
          const h = docHeight && docHeight <= 4000 ? docHeight : 1080
          editor.pages.add(undefined, { width: w, height: h }, { x: start.x - originX - w / 2, y: start.y - originY - h / 2 })
        }
        editor.setTool('select')
        return
      }

      if (isShapeToolId(tool)) {
        const isOpenStroke = tool === 'line' || tool === 'arrow'
        const w = rawW >= 8 ? Math.round(rawW) : 160
        const h = rawH >= 8 ? Math.round(rawH) : isOpenStroke ? 2 : 120
        const x1 = rawW >= 8 ? start.x : start.x - w / 2
        const y1 = rawH >= 8 ? start.y : start.y - h / 2
        const x2 = rawW >= 8 ? cur.x : start.x + w / 2
        const y2 = rawH >= 8 ? cur.y : start.y + (isOpenStroke ? 0 : h / 2)
        const onArtboard = Boolean(findHitPageId(startClient.x, startClient.y))

        const pad = 8
        const bx = Math.min(x1, x2) - pad
        const by = Math.min(y1, y2) - pad
        const bw = Math.max(16, Math.abs(x2 - x1) + pad * 2)
        const bh = Math.max(16, Math.abs(y2 - y1) + pad * 2)
        const lx1 = x1 - bx
        const ly1 = y1 - by
        const lx2 = x2 - bx
        const ly2 = y2 - by
        const fill = isOpenStroke ? 'none' : onArtboard ? '#cbd5e1' : 'rgba(212, 212, 216, 0.25)'
        const stroke = onArtboard ? '#1e293b' : '#f4f4f5'
        const d = buildShapePathD(tool, lx1, ly1, lx2, ly2)
        const created = {
          id: newId(),
          kind: 'path' as const,
          x: bx,
          y: by,
          width: bw,
          height: bh,
          d,
          fill,
          stroke,
          strokeWidth: 2.5,
        }
        editor.addFreeObject(created)
        onSelectFreeIds([created.id])
        editor.setTool('select')
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const startResizeItem =
    (item: FreeCanvasItem, corner: 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w') =>
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || readOnly || tool !== 'select' || item.locked) return
      e.preventDefault()
      e.stopPropagation()
      const startX = e.clientX
      const startY = e.clientY
      const orig = { x: item.x, y: item.y, width: item.width, height: item.height }
      const ratio = orig.width / Math.max(1, orig.height)
      const isCorner = corner.length === 2
      let latest = { id: item.id, ...orig }

      const computeBox = (ev: PointerEvent) => {
        const dx = (ev.clientX - startX) / zoom
        const dy = (ev.clientY - startY) / zoom
        let x = orig.x
        let y = orig.y
        let width = orig.width
        let height = orig.height
        if (corner.includes('e')) width = Math.max(12, orig.width + dx)
        if (corner.includes('s')) height = Math.max(12, orig.height + dy)
        if (corner.includes('w')) {
          width = Math.max(12, orig.width - dx)
          x = orig.x + (orig.width - width)
        }
        if (corner.includes('n')) {
          height = Math.max(12, orig.height - dy)
          y = orig.y + (orig.height - height)
        }
        if (ev.shiftKey && isCorner) {
          if (width / height > ratio) {
            width = Math.max(12, height * ratio)
            if (corner.includes('w')) x = orig.x + (orig.width - width)
          } else {
            height = Math.max(12, width / ratio)
            if (corner.includes('n')) y = orig.y + (orig.height - height)
          }
        }
        return { id: item.id, x, y, width, height }
      }

      const onMove = (ev: PointerEvent) => {
        latest = computeBox(ev)
        setResizeBox(latest)
      }
      const onUp = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        latest = computeBox(ev)
        setResizeBox(null)
        editor.updateFreeObject(item.id, {
          x: Math.round(latest.x),
          y: Math.round(latest.y),
          width: Math.round(latest.width),
          height: Math.round(latest.height),
          ...(item.kind === 'path' && item.vbWidth == null
            ? { vbWidth: item.width, vbHeight: item.height }
            : {}),
        })
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    }

  const startRotateItem = (item: FreeCanvasItem) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || readOnly || tool !== 'select' || item.locked) return
    e.preventDefault()
    e.stopPropagation()
    const el = e.currentTarget.parentElement
    if (!el) return
    const rect = el.getBoundingClientRect()
    const cx = rect.left + rect.width / 2
    const cy = rect.top + rect.height / 2
    const startAngle = Math.atan2(e.clientY - cy, e.clientX - cx)
    const baseDeg = item.rotation ?? 0
    let latestDeg = baseDeg

    const calcDeg = (ev: PointerEvent) => {
      const curAngle = Math.atan2(ev.clientY - cy, ev.clientX - cx)
      let deg = baseDeg + ((curAngle - startAngle) * 180) / Math.PI
      if (ev.shiftKey) deg = Math.round(deg / 15) * 15
      else deg = Math.round(deg)
      return ((deg % 360) + 360) % 360
    }

    const onMove = (ev: PointerEvent) => {
      latestDeg = calcDeg(ev)
      setRotateState({ id: item.id, deg: latestDeg })
    }
    const onUp = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      latestDeg = calcDeg(ev)
      setRotateState(null)
      editor.updateFreeObject(item.id, { rotation: latestDeg })
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const startDragItem = (item: FreeCanvasItem) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || readOnly || tool !== 'select' || editingTextId === item.id || editingPathId === item.id) return
    if ((e.target as HTMLElement).closest('button')) return
    e.preventDefault()
    e.stopPropagation()
    const groupMembers =
      item.groupId && !(e.ctrlKey || e.metaKey)
        ? freeObjects.filter((o) => o.groupId === item.groupId).map((o) => o.id)
        : [item.id]
    const nextSel = selectedFreeIds.includes(item.id)
      ? selectedFreeIds
      : e.shiftKey
        ? Array.from(new Set([...selectedFreeIds, ...groupMembers]))
        : groupMembers
    onSelectFreeIds(nextSel)
    if (item.locked) return

    const startX = e.clientX
    const startY = e.clientY
    const altDup = e.altKey
    let dx = 0
    let dy = 0
    let snapDx = 0
    let snapDy = 0

    const computeSnap = (rawDx: number, rawDy: number) => {
      if (nextSel.length !== 1) return { sdx: rawDx, sdy: rawDy, gx: null as number | null, gy: null as number | null }
      const thresh = 6 / zoom
      const curX = item.x + rawDx / zoom
      const curY = item.y + rawDy / zoom
      const myXs = [curX, curX + item.width / 2, curX + item.width]
      const myYs = [curY, curY + item.height / 2, curY + item.height]
      let bestDx = 0
      let bestDy = 0
      let bestAbsX = thresh
      let bestAbsY = thresh
      let gx: number | null = null
      let gy: number | null = null
      for (const other of freeObjects) {
        if (other.id === item.id || other.visible === false) continue
        const oXs = [other.x, other.x + other.width / 2, other.x + other.width]
        const oYs = [other.y, other.y + other.height / 2, other.y + other.height]
        for (const mx of myXs) {
          for (const ox of oXs) {
            const d = ox - mx
            if (Math.abs(d) < bestAbsX) {
              bestAbsX = Math.abs(d)
              bestDx = d
              gx = ox
            }
          }
        }
        for (const my of myYs) {
          for (const oy of oYs) {
            const d = oy - my
            if (Math.abs(d) < bestAbsY) {
              bestAbsY = Math.abs(d)
              bestDy = d
              gy = oy
            }
          }
        }
      }
      return {
        sdx: rawDx + bestDx * zoom,
        sdy: rawDy + bestDy * zoom,
        gx,
        gy,
      }
    }

    const onMove = (ev: PointerEvent) => {
      dx = ev.clientX - startX
      dy = ev.clientY - startY
      const snapped = computeSnap(dx, dy)
      snapDx = snapped.sdx
      snapDy = snapped.sdy
      setGuides({ x: snapped.gx, y: snapped.gy })
      setDragDelta({ ids: nextSel, dx: snapDx, dy: snapDy })
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      setDragDelta(null)
      setGuides({ x: null, y: null })
      if (snapDx !== 0 || snapDy !== 0) {
        if (altDup) {
          const clones = editor.duplicateFreeObjects(nextSel, 0)
          for (const clone of clones) {
            editor.updateFreeObject(clone.id, { x: clone.x + snapDx / zoom, y: clone.y + snapDy / zoom }, `dup:${clone.id}`)
          }
          if (clones.length > 0) onSelectFreeIds(clones.map((c) => c.id))
          return
        }
        for (const id of nextSel) {
          const target = freeObjects.find((o) => o.id === id)
          if (target && !target.locked) {
            editor.updateFreeObject(id, { x: target.x + snapDx / zoom, y: target.y + snapDy / zoom }, `free:${id}`)
          }
        }
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const startGroupResize =
    (groupItems: FreeCanvasItem[], corner: 'nw' | 'ne' | 'sw' | 'se') =>
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || readOnly || tool !== 'select') return
      e.preventDefault()
      e.stopPropagation()
      const bx = Math.min(...groupItems.map((i) => i.x))
      const by = Math.min(...groupItems.map((i) => i.y))
      const bw = Math.max(16, Math.max(...groupItems.map((i) => i.x + i.width)) - bx)
      const bh = Math.max(16, Math.max(...groupItems.map((i) => i.y + i.height)) - by)
      const startX = e.clientX
      const startY = e.clientY
      let latest = { sx: 1, sy: 1, bx, by, nx: bx, ny: by }

      const compute = (ev: PointerEvent) => {
        const dx = (ev.clientX - startX) / zoom
        const dy = (ev.clientY - startY) / zoom
        let nx = bx
        let ny = by
        let nw = bw
        let nh = bh
        if (corner.includes('e')) nw = Math.max(20, bw + dx)
        if (corner.includes('s')) nh = Math.max(20, bh + dy)
        if (corner.includes('w')) {
          nw = Math.max(20, bw - dx)
          nx = bx + (bw - nw)
        }
        if (corner.includes('n')) {
          nh = Math.max(20, bh - dy)
          ny = by + (bh - nh)
        }
        return { sx: nw / bw, sy: nh / bh, bx, by, nx, ny }
      }

      const onMove = (ev: PointerEvent) => {
        latest = compute(ev)
        setGroupResize(latest)
      }
      const onUp = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', onUp)
        latest = compute(ev)
        setGroupResize(null)
        for (const it of groupItems) {
          if (it.locked) continue
          editor.updateFreeObject(it.id, {
            x: Math.round(latest.nx + (it.x - latest.bx) * latest.sx),
            y: Math.round(latest.ny + (it.y - latest.by) * latest.sy),
            width: Math.max(12, Math.round(it.width * latest.sx)),
            height: Math.max(12, Math.round(it.height * latest.sy)),
            ...(it.kind === 'path' && it.vbWidth == null ? { vbWidth: it.width, vbHeight: it.height } : {}),
          })
        }
      }
      window.addEventListener('pointermove', onMove)
      window.addEventListener('pointerup', onUp)
    }

  const startNodeDrag = (item: FreeCanvasItem, idx: number) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || readOnly || !item.penNodes) return
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startY = e.clientY
    const origNodes = item.penNodes
    const origNode = origNodes[idx]
    const sx = item.width / Math.max(1, item.vbWidth ?? item.width)
    const sy = item.height / Math.max(1, item.vbHeight ?? item.height)

    const onMove = (ev: PointerEvent) => {
      const dx = (ev.clientX - startX) / (zoom * sx)
      const dy = (ev.clientY - startY) / (zoom * sy)
      const nextNodes = origNodes.map((n, i) =>
        i === idx
          ? {
              x: origNode.x + dx,
              y: origNode.y + dy,
              inX: origNode.inX + dx,
              inY: origNode.inY + dy,
              outX: origNode.outX + dx,
              outY: origNode.outY + dy,
            }
          : n,
      )
      const mapped: PenNode[] = nextNodes.map((n) => ({ ...n, clientX: 0, clientY: 0 }))
      const d = buildSvgPath(mapped, item.penClosed ?? false, 0, 0, 1)
      editor.updateFreeObject(item.id, { d, penNodes: nextNodes }, `node:${item.id}`)
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const selectedItems = freeObjects.filter((o) => selectedFreeIds.includes(o.id) && o.visible !== false)
  const hoveredItem = altDown && hoveredFreeId && !selectedFreeIds.includes(hoveredFreeId)
    ? freeObjects.find((o) => o.id === hoveredFreeId && o.visible !== false) ?? null
    : null
  const selBounds =
    selectedItems.length > 0
      ? {
          x: Math.min(...selectedItems.map((i) => i.x)),
          y: Math.min(...selectedItems.map((i) => i.y)),
          maxX: Math.max(...selectedItems.map((i) => i.x + i.width)),
          maxY: Math.max(...selectedItems.map((i) => i.y + i.height)),
        }
      : null

  const previewD = nodes.length > 0 ? buildSvgPath(nodes, false, 0, 0, zoom) : ''
  const lastNode = nodes[nodes.length - 1]
  const frameBox = frameDraft
    ? {
        left: Math.min(frameDraft.x1, frameDraft.x2),
        top: Math.min(frameDraft.y1, frameDraft.y2),
        width: Math.abs(frameDraft.x2 - frameDraft.x1),
        height: Math.abs(frameDraft.y2 - frameDraft.y1),
      }
    : null

  return (
    <div ref={layerRef} className={styles.layer}>
      {tool === 'pen' || tool === 'frame' || isShapeTool ? (
        <div
          className={tool === 'pen' ? styles.capturePen : styles.captureFrame}
          onPointerDown={tool === 'pen' ? onPenPointerDown : onDrawBoxPointerDown}
          onPointerMove={tool === 'pen' ? onPenPointerMove : undefined}
          onDoubleClick={tool === 'pen' ? onPenDoubleClick : undefined}
        />
      ) : null}
      {freeObjects.map((item) => {
        if (item.visible === false) return null
        const isSelected = selectedFreeIds.includes(item.id)
        const dx = dragDelta?.ids.includes(item.id) ? dragDelta.dx : 0
        const dy = dragDelta?.ids.includes(item.id) ? dragDelta.dy : 0
        const baseX = resizeBox?.id === item.id ? resizeBox.x : item.x
        const baseY = resizeBox?.id === item.id ? resizeBox.y : item.y
        const baseW = resizeBox?.id === item.id ? resizeBox.width : item.width
        const baseH = resizeBox?.id === item.id ? resizeBox.height : item.height
        const gx = isSelected && groupResize ? groupResize.nx + (baseX - groupResize.bx) * groupResize.sx : baseX
        const gy = isSelected && groupResize ? groupResize.ny + (baseY - groupResize.by) * groupResize.sy : baseY
        const itemW = (isSelected && groupResize ? Math.max(12, baseW * groupResize.sx) : baseW) * zoom
        const itemH = (isSelected && groupResize ? Math.max(12, baseH * groupResize.sy) : baseH) * zoom
        const deg = rotateState?.id === item.id ? rotateState.deg : (item.rotation ?? 0)
        const flipScale = `${item.flipX ? ' scaleX(-1)' : ''}${item.flipY ? ' scaleY(-1)' : ''}`
        return (
          <div
            key={item.id}
            className={styles.freeItem}
            data-selected={isSelected || undefined}
            data-selectable={tool === 'select' && !readOnly ? 'true' : undefined}
            style={{
              left: gx * zoom + dx,
              top: gy * zoom + dy,
              width: item.kind === 'text' ? 'max-content' : itemW,
              height: item.kind === 'text' ? 'max-content' : itemH,
              opacity: item.opacity ?? 1,
              transform: deg !== 0 ? `rotate(${deg}deg)` : undefined,
              cursor: item.locked ? 'default' : undefined,
            }}
            onPointerEnter={() => setHoveredFreeId(item.id)}
            onPointerLeave={() => setHoveredFreeId((cur) => (cur === item.id ? null : cur))}
            onPointerDown={startDragItem(item)}
            onContextMenu={(e) => {
              if (readOnly) return
              e.preventDefault()
              e.stopPropagation()
              if (!selectedFreeIds.includes(item.id)) onSelectFreeIds([item.id])
              setCtxMenu({ x: e.clientX, y: e.clientY })
            }}
            onDoubleClick={(e) => {
              if (readOnly || item.locked) return
              if (item.kind === 'text') {
                e.stopPropagation()
                setEditingTextId(item.id)
              } else if (item.kind === 'path' && item.penNodes && item.penNodes.length > 0) {
                e.stopPropagation()
                setEditingPathId((cur) => (cur === item.id ? null : item.id))
              }
            }}
          >
            <div style={flipScale ? { transform: flipScale.trim(), width: '100%', height: '100%' } : { width: '100%', height: '100%' }}>
              {item.kind === 'path' && item.d ? (
                <svg
                  width={itemW}
                  height={itemH}
                  viewBox={`0 0 ${item.vbWidth ?? item.width} ${item.vbHeight ?? item.height}`}
                  preserveAspectRatio="none"
                  style={{ display: 'block' }}
                >
                  <path
                    d={item.d}
                    fill={item.fill}
                    stroke={item.stroke}
                    strokeWidth={item.strokeWidth}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
              ) : item.kind === 'image' && item.src ? (
                <img
                  src={item.src}
                  alt=""
                  width={itemW}
                  height={itemH}
                  draggable={false}
                  style={{ display: 'block', pointerEvents: 'none' }}
                />
              ) : editingTextId === item.id ? (
                <input
                  type="text"
                  autoFocus
                  className={styles.freeTextInput}
                  style={{ fontSize: (item.fontSize ?? 24) * zoom }}
                  defaultValue={item.text ?? 'Text'}
                  onBlur={(e) => {
                    editor.updateFreeObject(item.id, { text: e.currentTarget.value.trim() || 'Text' })
                    setEditingTextId(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                    if (e.key === 'Escape') setEditingTextId(null)
                  }}
                />
              ) : (
                <div
                  className={styles.freeText}
                  style={{ color: item.fill, fontSize: (item.fontSize ?? 24) * zoom }}
                >
                  {item.text ?? 'Text'}
                </div>
              )}
            </div>
            {isSelected && !readOnly && !item.locked && selectedFreeIds.length === 1 ? (
              <>
                <div className={styles.rotateStem} />
                <div className={styles.rotateHandle} onPointerDown={startRotateItem(item)} />
                {rotateState?.id === item.id ? <div className={styles.rotateBadge}>{rotateState.deg}°</div> : null}
                {item.kind !== 'text' ? (
                  <>
                    <div className={`${styles.resizeHandle} ${styles.handleNw}`} onPointerDown={startResizeItem(item, 'nw')} />
                    <div className={`${styles.resizeHandle} ${styles.handleN}`} onPointerDown={startResizeItem(item, 'n')} />
                    <div className={`${styles.resizeHandle} ${styles.handleNe}`} onPointerDown={startResizeItem(item, 'ne')} />
                    <div className={`${styles.resizeHandle} ${styles.handleE}`} onPointerDown={startResizeItem(item, 'e')} />
                    <div className={`${styles.resizeHandle} ${styles.handleSe}`} onPointerDown={startResizeItem(item, 'se')} />
                    <div className={`${styles.resizeHandle} ${styles.handleS}`} onPointerDown={startResizeItem(item, 's')} />
                    <div className={`${styles.resizeHandle} ${styles.handleSw}`} onPointerDown={startResizeItem(item, 'sw')} />
                    <div className={`${styles.resizeHandle} ${styles.handleW}`} onPointerDown={startResizeItem(item, 'w')} />
                  </>
                ) : null}
              </>
            ) : null}
            {editingPathId === item.id && item.penNodes && !readOnly ? (
              <>
                {item.penNodes.map((n, ni) => {
                  const sx = item.width / Math.max(1, item.vbWidth ?? item.width)
                  const sy = item.height / Math.max(1, item.vbHeight ?? item.height)
                  return (
                    <div
                      key={ni}
                      className={styles.nodeDot}
                      style={{ left: n.x * sx * zoom, top: n.y * sy * zoom }}
                      onPointerDown={startNodeDrag(item, ni)}
                    />
                  )
                })}
              </>
            ) : null}
          </div>
        )
      })}

      {selectedItems.length >= 2 && selBounds && !readOnly && !dragDelta ? (
        <div
          className={styles.groupBox}
          style={{
            left: (groupResize ? groupResize.nx : selBounds.x) * zoom,
            top: (groupResize ? groupResize.ny : selBounds.y) * zoom,
            width: (groupResize ? (selBounds.maxX - selBounds.x) * groupResize.sx : selBounds.maxX - selBounds.x) * zoom,
            height: (groupResize ? (selBounds.maxY - selBounds.y) * groupResize.sy : selBounds.maxY - selBounds.y) * zoom,
          }}
        >
          <div className={`${styles.resizeHandle} ${styles.groupBoxHandle} ${styles.handleNw}`} onPointerDown={startGroupResize(selectedItems, 'nw')} />
          <div className={`${styles.resizeHandle} ${styles.groupBoxHandle} ${styles.handleNe}`} onPointerDown={startGroupResize(selectedItems, 'ne')} />
          <div className={`${styles.resizeHandle} ${styles.groupBoxHandle} ${styles.handleSw}`} onPointerDown={startGroupResize(selectedItems, 'sw')} />
          <div className={`${styles.resizeHandle} ${styles.groupBoxHandle} ${styles.handleSe}`} onPointerDown={startGroupResize(selectedItems, 'se')} />
        </div>
      ) : null}

      {selBounds && hoveredItem ? (
        <>
          {hoveredItem.x >= selBounds.maxX ? (
            <>
              <div
                className={styles.distLineH}
                style={{
                  left: selBounds.maxX * zoom,
                  top: ((selBounds.y + selBounds.maxY) / 2) * zoom,
                  width: (hoveredItem.x - selBounds.maxX) * zoom,
                }}
              />
              <div
                className={styles.distBadge}
                style={{
                  left: ((selBounds.maxX + hoveredItem.x) / 2) * zoom,
                  top: ((selBounds.y + selBounds.maxY) / 2) * zoom - 12,
                }}
              >
                {Math.round(hoveredItem.x - selBounds.maxX)}px
              </div>
            </>
          ) : selBounds.x >= hoveredItem.x + hoveredItem.width ? (
            <>
              <div
                className={styles.distLineH}
                style={{
                  left: (hoveredItem.x + hoveredItem.width) * zoom,
                  top: ((selBounds.y + selBounds.maxY) / 2) * zoom,
                  width: (selBounds.x - (hoveredItem.x + hoveredItem.width)) * zoom,
                }}
              />
              <div
                className={styles.distBadge}
                style={{
                  left: ((hoveredItem.x + hoveredItem.width + selBounds.x) / 2) * zoom,
                  top: ((selBounds.y + selBounds.maxY) / 2) * zoom - 12,
                }}
              >
                {Math.round(selBounds.x - (hoveredItem.x + hoveredItem.width))}px
              </div>
            </>
          ) : null}
          {hoveredItem.y >= selBounds.maxY ? (
            <>
              <div
                className={styles.distLineV}
                style={{
                  left: ((selBounds.x + selBounds.maxX) / 2) * zoom,
                  top: selBounds.maxY * zoom,
                  height: (hoveredItem.y - selBounds.maxY) * zoom,
                }}
              />
              <div
                className={styles.distBadge}
                style={{
                  left: ((selBounds.x + selBounds.maxX) / 2) * zoom + 22,
                  top: ((selBounds.maxY + hoveredItem.y) / 2) * zoom,
                }}
              >
                {Math.round(hoveredItem.y - selBounds.maxY)}px
              </div>
            </>
          ) : selBounds.y >= hoveredItem.y + hoveredItem.height ? (
            <>
              <div
                className={styles.distLineV}
                style={{
                  left: ((selBounds.x + selBounds.maxX) / 2) * zoom,
                  top: (hoveredItem.y + hoveredItem.height) * zoom,
                  height: (selBounds.y - (hoveredItem.y + hoveredItem.height)) * zoom,
                }}
              />
              <div
                className={styles.distBadge}
                style={{
                  left: ((selBounds.x + selBounds.maxX) / 2) * zoom + 22,
                  top: ((hoveredItem.y + hoveredItem.height + selBounds.y) / 2) * zoom,
                }}
              >
                {Math.round(selBounds.y - (hoveredItem.y + hoveredItem.height))}px
              </div>
            </>
          ) : null}
        </>
      ) : null}

      {guides.x !== null ? <div className={styles.guideX} style={{ left: guides.x * zoom }} /> : null}
      {guides.y !== null ? <div className={styles.guideY} style={{ top: guides.y * zoom }} /> : null}

      {!readOnly && selectedFreeIds.length > 0 && !dragDelta && !resizeBox && !groupResize && !rotateState && !editingTextId && !editingPathId ? (
        <FreeObjectContextBar
          items={selectedItems}
          zoom={zoom}
          originX={originX}
          originY={originY}
          onSelectFreeIds={onSelectFreeIds}
        />
      ) : null}

      {ctxMenu && selectedItems.length > 0 ? (
        <FreeContextMenu
          x={ctxMenu.x}
          y={ctxMenu.y}
          onClose={() => setCtxMenu(null)}
          items={(() => {
            const hasGroup = selectedItems.some((i) => Boolean(i.groupId))
            const allLocked = selectedItems.every((i) => i.locked)
            const list: (FreeContextMenuAction | 'sep')[] = [
              {
                id: 'dup',
                label: 'Duplicate',
                shortcut: 'Ctrl+D',
                onSelect: () => {
                  const clones = editor.duplicateFreeObjects(selectedItems.map((i) => i.id))
                  if (clones.length > 0) onSelectFreeIds(clones.map((c) => c.id))
                },
              },
              {
                id: 'copy-png',
                label: 'Copy as PNG',
                onSelect: () => void copyFreeItemsAsPng(selectedItems),
              },
              {
                id: 'export-png',
                label: 'Export PNG',
                onSelect: () => void downloadFreeItemsAsPng(selectedItems),
              },
              'sep',
              ...(selectedItems.length === 1
                ? [
                    {
                      id: 'front',
                      label: 'Bring to front',
                      onSelect: () => editor.reorderFreeObject(selectedItems[0].id, 'front'),
                    },
                    {
                      id: 'back',
                      label: 'Send to back',
                      onSelect: () => editor.reorderFreeObject(selectedItems[0].id, 'back'),
                    },
                  ]
                : []),
              ...(selectedItems.length >= 2
                ? [
                    {
                      id: 'group',
                      label: hasGroup ? 'Ungroup' : 'Group',
                      shortcut: hasGroup ? 'Ctrl+Shift+G' : 'Ctrl+G',
                      onSelect: () => {
                        if (hasGroup) editor.ungroupFreeObjects(selectedItems.map((i) => i.id))
                        else editor.groupFreeObjects(selectedItems.map((i) => i.id))
                      },
                    },
                  ]
                : []),
              {
                id: 'frame',
                label: 'Frame selection',
                shortcut: 'Ctrl+Alt+G',
                onSelect: () => {
                  editor.frameFreeSelection(selectedItems.map((i) => i.id), originX, originY)
                  onSelectFreeIds([])
                },
              },
              'sep',
              {
                id: 'lock',
                label: allLocked ? 'Unlock' : 'Lock',
                onSelect: () => {
                  for (const it of selectedItems) editor.updateFreeObject(it.id, { locked: !allLocked })
                },
              },
              {
                id: 'del',
                label: 'Delete',
                shortcut: 'Del',
                danger: true,
                onSelect: () => {
                  editor.removeFreeObjects(selectedItems.map((i) => i.id))
                  onSelectFreeIds([])
                },
              },
            ]
            return list
          })()}
        />
      ) : null}

      {tool === 'frame' || isShapeTool ? (
        <>
          {frameBox ? (
            <div
              className={styles.frameDraft}
              style={{
                left: frameBox.left * zoom,
                top: frameBox.top * zoom,
                width: Math.max(2, frameBox.width * zoom),
                height: Math.max(2, frameBox.height * zoom),
                borderRadius: tool === 'ellipse' ? '50%' : undefined,
              }}
            >
              <div className={styles.frameBadge}>
                {Math.round(frameBox.width)} × {Math.round(frameBox.height)}
              </div>
            </div>
          ) : null}
          <div className={styles.penHint}>
            {tool === 'frame'
              ? 'Drag anywhere to draw an Artboard · Click for default size · Esc to cancel'
              : 'Drag anywhere to draw · Hold Shift for square/circle · Esc to cancel'}
          </div>
        </>
      ) : null}

      {tool === 'pen' ? (
        <>
          <svg className={styles.penSvg}>
            {previewD ? (
              <path
                d={previewD}
                fill="none"
                stroke="#3b82f6"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}
            {lastNode && cursorPt ? (
              <line
                x1={lastNode.x * zoom}
                y1={lastNode.y * zoom}
                x2={cursorPt.x * zoom}
                y2={cursorPt.y * zoom}
                stroke="#60a5fa"
                strokeWidth={1.5}
                strokeDasharray="4 4"
              />
            ) : null}
            {nodes.map((n, idx) => (
              <g key={idx}>
                {(n.inX !== n.x || n.inY !== n.y || n.outX !== n.x || n.outY !== n.y) ? (
                  <>
                    <line x1={n.inX * zoom} y1={n.inY * zoom} x2={n.outX * zoom} y2={n.outY * zoom} stroke="#60a5fa" strokeWidth={1} />
                    <circle cx={n.inX * zoom} cy={n.inY * zoom} r={3} fill="#ffffff" stroke="#3b82f6" strokeWidth={1.5} />
                    <circle cx={n.outX * zoom} cy={n.outY * zoom} r={3} fill="#ffffff" stroke="#3b82f6" strokeWidth={1.5} />
                  </>
                ) : null}
                <rect
                  x={n.x * zoom - 4}
                  y={n.y * zoom - 4}
                  width={8}
                  height={8}
                  rx={idx === 0 ? 4 : 1}
                  fill="#ffffff"
                  stroke="#3b82f6"
                  strokeWidth={2}
                />
              </g>
            ))}
          </svg>
          <div className={styles.penHint}>
            Click for corners · Drag for curves · Click start or press Enter to finish · Esc to exit
          </div>
        </>
      ) : null}
    </div>
  )
}
