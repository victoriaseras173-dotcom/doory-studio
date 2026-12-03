import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { newId } from '@/lib/document'
import { useEditor, useEditorState, useEditorStateShallow } from '../context'
import { pageSize } from '../engine/docOps'
import { imageFilesFrom } from '../engine/files'
import { endImageAssetDrag, hasImageAssetDrag, readImageAssetDrag } from '../drawers/imageAssetDrag'
import { DEFAULT_METRICS, type CanvasWindow, type StackMetrics, computeCanvasWindow, computeStack, windowContains } from '../engine/layout'
import { pageSizes } from '../engine/pageSizes'
import { wheelZoom } from '../engine/zoom'
import { useLatest } from '../hooks/useLatest'
import { t } from '../strings'
import { LazyCommentPins } from './CommentPinsLoader'
import { PageSlot } from './PageSlot'
import { Rulers } from './Rulers'
import { CanvasSizeButton } from './CanvasSizeButton'
import { FollowBadge } from '../chrome/FollowBadge'
import { LazyTimelinePreview } from './TimelineLoader'
import { FloatingBottomBar } from './FloatingBottomBar'
import { InfiniteCanvasOverlay } from './InfiniteCanvasOverlay'
import { useFreeSelection } from './freeSelection'
import { computeArtboardSnap, type SnapGuideLine } from './artboardSnap'
import { usePresenceTracking } from './usePresenceTracking'
import styles from './Workspace.module.css'

/** 32 px around the page; the per-page header only exists once there are several pages. */
const metricsFor = (_pages: number): StackMetrics => ({ ...DEFAULT_METRICS, padding: 32, header: DEFAULT_METRICS.header })
const BLEED = 56
const OVERSCAN = 360
/** Pages this many viewport heights from the visible area (above and below) get their picture prepared in the background. */
const NEAR_SCREENS = 2
/** Scrolling faster than this (px per ms) is a fling: pages are mounted once it has slowed down for `SETTLE_MS`. */
const FLING_PX_PER_MS = 2
const SETTLE_MS = 120
const ORIGIN_X = 0
const ORIGIN_Y = 0

function sameSet(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false
  for (const x of a) if (!b.has(x)) return false
  return true
}

/**
 * The scrolling page stack: every page is laid out vertically at the current zoom; only pages near the
 * viewport get a live Fabric canvas (others show a cached bitmap), and each live canvas covers just the
 * visible window of its artboard so memory stays bounded at any zoom.
 */
interface WorkspaceProps {
  stripOpen: boolean
  onToggleStrip: () => void
}

export function Workspace({ stripOpen, onToggleStrip }: WorkspaceProps) {
  const editor = useEditor()
  const doc = useEditorState((s) => s.doc)
  const zoom = useEditorState((s) => s.zoom)
  const activePageId = useEditorState((s) => s.activePageId)
  const readOnly = useEditorState((s) => s.readOnly)
  const spaceDown = useEditorState((s) => s.ui.spaceDown)
  const tool = useEditorState((s) => s.ui.tool)
  const rulers = useEditorState((s) => s.ui.rulers)
  const snapping = useEditorState((s) => s.ui.snapping)
  const pageIds = useEditorStateShallow((s) => s.doc.pages.map((p) => p.id))
  /** Changes whenever a page changes size, so the live windows are laid out again. */
  const sizesKey = useEditorState((s) => pageSizes(s.doc).map((z) => `${z.width}x${z.height}`).join(','))
  const workspaceRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const camRef = useRef({ x: 0, y: 0 })
  const artboards = useRef(new Map<string, HTMLDivElement>())
  const windows = useRef(new Map<string, { zoom: number; win: CanvasWindow; w: number; h: number }>())
  const [live, setLive] = useState<ReadonlySet<string>>(() => new Set(doc.pages[0] ? [doc.pages[0].id] : []))
  /** Pages within a couple of screens: the ones whose picture is prepared while they have no live canvas (a long design must not render all of them at once). */
  const [near, setNear] = useState<ReadonlySet<string>>(() => new Set(doc.pages[0] ? [doc.pages[0].id] : []))
  const [dropping, setDropping] = useState(false)
  const [snapGuides, setSnapGuides] = useState<SnapGuideLine[]>([])
  const [marquee, setMarquee] = useState<{ x1: number; y1: number; x2: number; y2: number } | null>(null)
  const [selectedFreeIds, setSelectedFreeIds] = useFreeSelection()
  const [offscreen, setOffscreen] = useState(false)
  const centeredRef = useRef(false)

  const prev = useRef<{ zoom: number; layout: ReturnType<typeof computeStack> } | null>(null)
  /** Where the scroller was before the last change of layout: scrolling does not re-render, so it is tracked here. */
  const lastScroll = useRef({ top: 0, left: 0 })
  const [viewport, setViewport] = useState({ width: 0, height: 0 })
  const panning = spaceDown || tool === 'hand'
  usePresenceTracking(scrollRef, artboards)

  const metrics = useMemo(() => metricsFor(doc.pages.length), [doc.pages.length])
  const layout = useMemo(
    () => computeStack(doc.pages.map((p) => ({ id: p.id, ...pageSize(doc, p) })), zoom, metrics),
    [doc, zoom, metrics],
  )
  const pagePositions = useMemo(() => {
    return doc.pages.map((page, index) => {
      const slot = layout.slots[index]
      const w = slot?.width ?? pageSize(doc, page).width * zoom
      const h = slot?.height ?? pageSize(doc, page).height * zoom
      const baseX = page.x ?? -(w / zoom) / 2
      const baseY = page.y ?? ((slot?.top ?? metrics.padding) - metrics.padding) / zoom
      return {
        id: page.id,
        baseX,
        baseY,
        planeLeft: (ORIGIN_X + baseX) * zoom,
        planeTop: (ORIGIN_Y + baseY) * zoom,
        width: w,
        height: h + metrics.header,
      }
    })
  }, [doc, layout, zoom, metrics])
  const pagePositionsRef = useLatest(pagePositions)

  const onDragSnap = useCallback(
    (pageId: string, candX: number, candY: number) => {
      const z = zoom
      const posList = pagePositionsRef.current
      const self = posList.find((p) => p.id === pageId)
      if (!self) return { x: candX, y: candY }
      const others = posList
        .filter((p) => p.id !== pageId)
        .map((p) => ({
          id: p.id,
          x: p.baseX,
          y: p.baseY,
          w: p.width / z,
          h: Math.max(1, (p.height - metrics.header) / z),
        }))
      const res = computeArtboardSnap(
        pageId,
        candX,
        candY,
        self.width / z,
        Math.max(1, (self.height - metrics.header) / z),
        others,
        8 / z,
      )
      setSnapGuides(res.guides)
      return { x: res.x, y: res.y }
    },
    [metrics.header, pagePositionsRef, zoom],
  )

  const onDragEndSnap = useCallback(() => {
    setSnapGuides([])
  }, [])
  /** Scrolls caused by commands (add page, go to page) must not re-activate other pages on the way. */
  const quietUntil = useRef(0)
  const zoomRef = useLatest(zoom)
  const pendingScroll = useRef<{ id: string; behavior: ScrollBehavior } | null>(null)

  const registerArtboard = useCallback((id: string, el: HTMLDivElement | null) => {
    if (el) artboards.current.set(id, el)
    else artboards.current.delete(id)
  }, [])

  /** Positions every live canvas window over the visible part of its artboard. */
  const relayout = useCallback(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    const rect = scroller.getBoundingClientRect()
    const z = zoomRef.current
    for (const [id, el] of artboards.current) {
      const view = editor.viewOf(id)
      if (!view) continue
      const a = el.getBoundingClientRect()
      const size = editor.pageSizeOf(id)
      const art = { width: size.width * z, height: size.height * z }
      const visible = { x: rect.left - a.left, y: rect.top - a.top, width: rect.width, height: rect.height }
      const last = windows.current.get(id)
      const inner = { x: visible.x - 40, y: visible.y - 40, width: visible.width + 80, height: visible.height + 80 }
      if (last && last.zoom === z && last.w === size.width && last.h === size.height) {
        const clipped = {
          x: Math.max(inner.x, -BLEED),
          y: Math.max(inner.y, -BLEED),
          width: Math.min(inner.x + inner.width, art.width + BLEED) - Math.max(inner.x, -BLEED),
          height: Math.min(inner.y + inner.height, art.height + BLEED) - Math.max(inner.y, -BLEED),
        }
        if (clipped.width <= 0 || clipped.height <= 0 || windowContains(last.win, clipped)) continue
      }
      const win = computeCanvasWindow(art, visible, OVERSCAN, BLEED)
      windows.current.set(id, { zoom: z, win, w: size.width, h: size.height })
      editor.layoutPage(id, z, win)
    }
  }, [editor, zoomRef])

  const updateLive = useCallback(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    const positions = pagePositionsRef.current
    const c = camRef.current
    const vw = scroller.clientWidth
    const vh = scroller.clientHeight
    const padLive = vh * 0.75
    const padNear = vh * NEAR_SCREENS

    const ids = new Set<string>()
    const close = new Set<string>()
    let centre: string | null = null
    let bestDist = Infinity
    const cx = vw / 2
    const cy = vh / 2

    let hasVisibleContent = false
    for (const p of positions) {
      const left = c.x + p.planeLeft
      const top = c.y + p.planeTop
      const right = left + p.width
      const bottom = top + p.height
      if (right >= 0 && left <= vw && bottom >= 0 && top <= vh) hasVisibleContent = true
      if (right >= -padLive && left <= vw + padLive && bottom >= -padLive && top <= vh + padLive) {
        ids.add(p.id)
      }
      if (right >= -padNear && left <= vw + padNear && bottom >= -padNear && top <= vh + padNear) {
        close.add(p.id)
      }
      const d = Math.hypot(left + p.width / 2 - cx, top + p.height / 2 - cy)
      if (d < bestDist) {
        bestDist = d
        centre = p.id
      }
    }
    const freeList = editor.state.doc.freeObjects ?? []
    if (!hasVisibleContent) {
      for (const f of freeList) {
        const fx = c.x + f.x * zoomRef.current
        const fy = c.y + f.y * zoomRef.current
        const fw = f.width * zoomRef.current
        const fh = f.height * zoomRef.current
        if (fx + fw >= 0 && fx <= vw && fy + fh >= 0 && fy <= vh) {
          hasVisibleContent = true
          break
        }
      }
    }
    setOffscreen((positions.length > 0 || freeList.length > 0) && !hasVisibleContent)
    if (ids.size === 0 && positions[0]) ids.add(positions[0].id)
    setLive((cur) => (sameSet(cur, ids) ? cur : ids))
    if (close.size === 0 && positions[0]) close.add(positions[0].id)
    setNear((cur) => (sameSet(cur, close) ? cur : close))
    if (centre && !editor.state.selection.ids.length && performance.now() > quietUntil.current) {
      if (editor.state.activePageId !== centre) editor.setActivePage(centre)
    }
    relayout()
  }, [editor, relayout, pagePositionsRef, zoomRef])

  const applyCam = useCallback(
    (x: number, y: number) => {
      camRef.current = { x, y }
      if (contentRef.current) contentRef.current.style.transform = `translate(${x}px, ${y}px)`
      if (workspaceRef.current) workspaceRef.current.style.backgroundPosition = `${x}px ${y}px`
      updateLive()
    },
    [updateLive],
  )

  /** Performs the pending scroll-to-page once the page's slot exists. */
  const flushScroll = useCallback(() => {
    const pending = pendingScroll.current
    const el = scrollRef.current
    const pos = pending ? pagePositionsRef.current.find((p) => p.id === pending.id) : undefined
    if (!pending || !el || !pos) return
    pendingScroll.current = null
    const targetX = el.clientWidth / 2 - (pos.planeLeft + pos.width / 2)
    const targetY = Math.max(48, el.clientHeight / 2 - pos.height / 2) - pos.planeTop
    applyCam(targetX, targetY)
  }, [pagePositionsRef, applyCam])

  useEffect(() => {
    if (centeredRef.current) return
    const scroller = scrollRef.current
    if (!scroller || scroller.clientWidth === 0) return
    centeredRef.current = true
    const first = pagePositions[0]
    if (first) {
      applyCam(scroller.clientWidth / 2 - (first.planeLeft + first.width / 2), 48 - first.planeTop)
    } else {
      applyCam(scroller.clientWidth / 2, scroller.clientHeight / 2)
    }
  }, [pagePositions, zoom, applyCam])

  // Viewport size + scroll → live set and windows. During a fling (a fast drag of the scrollbar, a flick on a touch pad) the
  // pages that fly past are not mounted: the live set follows once the scrolling has slowed down, so a long design stays smooth.
  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    let raf = 0
    let settle = 0
    let last = { top: scroller.scrollTop, at: performance.now() }
    const schedule = (): void => {
      if (raf) return
      raf = requestAnimationFrame((now) => {
        raf = 0
        const top = scroller.scrollTop
        const speed = Math.abs(top - last.top) / Math.max(1, now - last.at)
        last = { top, at: now }
        window.clearTimeout(settle)
        if (speed > FLING_PX_PER_MS) {
          settle = window.setTimeout(updateLive, SETTLE_MS)
          return
        }
        updateLive()
      })
    }
    const onScroll = (): void => {
      lastScroll.current = { top: scroller.scrollTop, left: scroller.scrollLeft }
      schedule()
    }
    scroller.addEventListener('scroll', onScroll, { passive: true })
    const ro = new ResizeObserver(() => {
      setViewport({ width: scroller.clientWidth, height: scroller.clientHeight })
      schedule()
    })
    ro.observe(scroller)
    return () => {
      scroller.removeEventListener('scroll', onScroll)
      ro.disconnect()
      if (raf) cancelAnimationFrame(raf)
      window.clearTimeout(settle)
    }
  }, [updateLive])

  // Fit modes follow the window and the size of the page in view (and the widest page, for fit width); the first fit
  // also scrolls to the top. A change of the workspace's own height alone (the contextual
  // row or the page strip appearing) does not refit, otherwise selecting an object would make the page jump to
  // another zoom. Scrolling to a page of another size does not refit either: the zoom is the user's until they ask.
  const fitted = useRef(false)
  useEffect(() => {
    if (viewport.width === 0) return
    if (!fitted.current) {
      fitted.current = true
      editor.view.fit('fit-page')
    }
  }, [viewport.width, editor])

  // Keep the point under the cursor (or the viewport centre) fixed while zooming in the unbounded 2D plane.
  useLayoutEffect(() => {
    const scroller = scrollRef.current
    const before = prev.current
    prev.current = { zoom, layout }
    if (!scroller || !before || before.zoom === zoom) {
      updateLive()
      return
    }
    const anchor = editor.view.consumeAnchor()
    const rect = scroller.getBoundingClientRect()
    const cx = anchor ? anchor.clientX - rect.left : rect.width / 2
    const cy = anchor ? anchor.clientY - rect.top : rect.height / 2
    const ratio = zoom / before.zoom
    const c = camRef.current
    applyCam(cx - (cx - c.x) * ratio, cy - (cy - c.y) * ratio)
    windows.current.clear()
  }, [zoom, layout, editor, updateLive, applyCam])

  // A scroll asked for by a command (go to page, add page, resize) lands after the layout and the zoom it may have
  // changed have been applied, so it is not undone by keeping the point under the cursor still.
  useLayoutEffect(() => {
    flushScroll()
  }, [pagePositions, flushScroll])

  // Pages added/removed/resized: recompute windows.
  useEffect(() => {
    windows.current.clear()
    updateLive()
  }, [sizesKey, updateLive])

  useEffect(() => {
    const ids = new Set(pageIds)
    for (const id of [...windows.current.keys()]) if (!ids.has(id)) windows.current.delete(id)
  }, [pageIds])

  // Viewport controller for engine commands.
  useEffect(() => {
    editor.setViewportController({
      scrollToPage(id, behavior = 'smooth') {
        // A page that was just added has no slot until the next render: remember the request until it has.
        quietUntil.current = performance.now() + (behavior === 'smooth' ? 900 : 100)
        pendingScroll.current = { id, behavior }
        // The zoom may be about to change (a resize refits it): scroll once the new layout is in place.
        requestAnimationFrame(flushScroll)
      },
      viewportSize: () => ({ width: scrollRef.current?.clientWidth ?? 0, height: scrollRef.current?.clientHeight ?? 0 }),
      relayout: () => {
        windows.current.clear()
        updateLive()
      },
      artboardRect: (id) => {
        const box = artboards.current.get(id)?.getBoundingClientRect()
        return box ? { left: box.left, top: box.top, width: box.width, height: box.height } : null
      },
    })
    return () => editor.setViewportController(null)
  }, [editor, updateLive, flushScroll])

  // Wheel zoom (ctrl/cmd + wheel, trackpad pinch) and unbounded 2D wheel/trackpad panning.
  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    const onWheel = (e: WheelEvent): void => {
      e.preventDefault()
      if (e.ctrlKey || e.metaKey) {
        editor.view.setZoom(wheelZoom(editor.state.zoom, e.deltaY), { clientX: e.clientX, clientY: e.clientY })
      } else {
        const c = camRef.current
        applyCam(c.x - e.deltaX, c.y - e.deltaY)
      }
    }
    scroller.addEventListener('wheel', onWheel, { passive: false })
    return () => scroller.removeEventListener('wheel', onWheel)
  }, [editor, applyCam])

  // Unbounded 2D pan (space / hand tool / middle mouse) and two-finger pinch.
  useEffect(() => {
    const scroller = scrollRef.current
    if (!scroller) return
    const pointers = new Map<number, { x: number; y: number }>()
    let pan: { x: number; y: number; camX: number; camY: number; id: number } | null = null
    let pinch: { dist: number; zoom: number } | null = null

    const down = (e: PointerEvent): void => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        pinch = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: editor.state.zoom }
        pan = null
        return
      }
      const handTool = editor.state.ui.spaceDown || editor.state.ui.tool === 'hand'
      if (e.button === 1 || (handTool && e.button === 0)) {
        e.preventDefault()
        e.stopPropagation()
        const c = camRef.current
        pan = { x: e.clientX, y: e.clientY, camX: c.x, camY: c.y, id: e.pointerId }
        scroller.setPointerCapture(e.pointerId)
        scroller.classList.add(styles.grabbing)
      }
    }
    const move = (e: PointerEvent): void => {
      if (pointers.has(e.pointerId)) pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pinch && pointers.size === 2) {
        const [a, b] = [...pointers.values()]
        const dist = Math.hypot(a.x - b.x, a.y - b.y)
        if (pinch.dist > 0) editor.view.setZoom(pinch.zoom * (dist / pinch.dist), { clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 })
        return
      }
      if (pan && e.pointerId === pan.id) {
        applyCam(pan.camX + (e.clientX - pan.x), pan.camY + (e.clientY - pan.y))
      }
    }
    const up = (e: PointerEvent): void => {
      pointers.delete(e.pointerId)
      if (pointers.size < 2) pinch = null
      if (pan && e.pointerId === pan.id) {
        pan = null
        scroller.classList.remove(styles.grabbing)
      }
    }
    scroller.addEventListener('pointerdown', down, true)
    scroller.addEventListener('pointermove', move)
    scroller.addEventListener('pointerup', up)
    scroller.addEventListener('pointercancel', up)
    return () => {
      scroller.removeEventListener('pointerdown', down, true)
      scroller.removeEventListener('pointermove', move)
      scroller.removeEventListener('pointerup', up)
      scroller.removeEventListener('pointercancel', up)
    }
  }, [editor, applyCam])

  // Keyboard nudge (Arrow keys) and Delete for the active Artboard when no inner object is selected.
  useEffect(() => {
    if (readOnly) return
    const onKeyDown = (e: KeyboardEvent) => {
      const activeTag = (document.activeElement as HTMLElement | null)?.tagName
      if (activeTag === 'INPUT' || activeTag === 'TEXTAREA' || (document.activeElement as HTMLElement | null)?.isContentEditable) return
      if (editor.state.selection.ids.length > 0 || editor.state.selection.editing || selectedFreeIds.length > 0) return
      if (!activePageId) return
      const pos = pagePositionsRef.current.find((p) => p.id === activePageId)
      if (!pos) return
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        editor.pages.remove(activePageId)
        return
      }
      const step = e.shiftKey ? 10 : 1
      if (e.key === 'ArrowLeft') {
        e.preventDefault()
        editor.pages.setPosition(activePageId, pos.baseX - step, pos.baseY)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        editor.pages.setPosition(activePageId, pos.baseX + step, pos.baseY)
      } else if (e.key === 'ArrowUp') {
        e.preventDefault()
        editor.pages.setPosition(activePageId, pos.baseX, pos.baseY - step)
      } else if (e.key === 'ArrowDown') {
        e.preventDefault()
        editor.pages.setPosition(activePageId, pos.baseX, pos.baseY + step)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [readOnly, activePageId, selectedFreeIds.length, editor, pagePositionsRef])

  // Clicking the empty workspace clears the selection, or places free text when Text tool is active.
  const onBackgroundPointerDown = (e: React.PointerEvent): void => {
    if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.workspaceBg !== undefined) {
      if (tool === 'text' && !readOnly && e.button === 0) {
        const contentEl = scrollRef.current?.firstElementChild as HTMLElement | null
        if (contentEl) {
          const rect = contentEl.getBoundingClientRect()
          editor.addFreeObject({
            id: newId(),
            kind: 'text',
            x: (e.clientX - rect.left) / zoom,
            y: (e.clientY - rect.top) / zoom,
            width: 160,
            height: 36,
            text: 'Text',
            fill: '#f4f4f5',
            stroke: 'none',
            strokeWidth: 0,
            fontSize: Math.max(24, Math.round(24 / Math.max(0.02, zoom))),
          })
          editor.setTool('select')
          return
        }
      }
      editor.clearSelection()
      editor.patchUi({ contextMenu: null })
      setSelectedFreeIds([])
      if (tool === 'select' && !spaceDown && !readOnly && e.button === 0) {
        const contentEl = scrollRef.current?.firstElementChild as HTMLElement | null
        if (!contentEl) return
        const rect = contentEl.getBoundingClientRect()
        const sx = e.clientX - rect.left
        const sy = e.clientY - rect.top
        let cx = sx
        let cy = sy
        const onMove = (ev: PointerEvent) => {
          cx = ev.clientX - rect.left
          cy = ev.clientY - rect.top
          if (Math.hypot(cx - sx, cy - sy) >= 4) setMarquee({ x1: sx, y1: sy, x2: cx, y2: cy })
        }
        const onUp = () => {
          window.removeEventListener('pointermove', onMove)
          window.removeEventListener('pointerup', onUp)
          setMarquee(null)
          const minX = Math.min(sx, cx)
          const maxX = Math.max(sx, cx)
          const minY = Math.min(sy, cy)
          const maxY = Math.max(sy, cy)
          if (maxX - minX >= 6 || maxY - minY >= 6) {
            const freeHits = (editor.state.doc.freeObjects ?? [])
              .filter((f) => {
                const fx = f.x * zoom
                const fy = f.y * zoom
                return fx <= maxX && fx + f.width * zoom >= minX && fy <= maxY && fy + f.height * zoom >= minY
              })
              .map((f) => f.id)
            if (freeHits.length > 0) setSelectedFreeIds(freeHits)
            const hit = pagePositionsRef.current.find(
              (p) => p.planeLeft <= maxX && p.planeLeft + p.width >= minX && p.planeTop <= maxY && p.planeTop + p.height >= minY,
            )
            if (hit) editor.setActivePage(hit.id)
          }
        }
        window.addEventListener('pointermove', onMove)
        window.addEventListener('pointerup', onUp)
      }
    }
  }

  const clearImageAssetDrop = useCallback(() => {
    for (const view of editor.allViews()) view.setImageAssetDrop(null)
  }, [editor])

  const finishImageAssetDrag = useCallback(() => {
    clearImageAssetDrop()
    endImageAssetDrag()
  }, [clearImageAssetDrop])

  useEffect(() => {
    document.addEventListener('dragend', finishImageAssetDrag)
    return () => {
      document.removeEventListener('dragend', finishImageAssetDrag)
      finishImageAssetDrag()
    }
  }, [finishImageAssetDrag])

  const imageAssetTargetAt = (clientX: number, clientY: number): { pageId: string; gridId: string; gridCellId: string } | null => {
    const pageId = editor.view.pageAt(clientX, clientY)
    const point = pageId ? editor.view.clientToPage(pageId, clientX, clientY) : null
    let target: { pageId: string; gridId: string; gridCellId: string } | null = null
    for (const view of editor.allViews()) {
      const hit = pageId === view.pageId ? view.setImageAssetDrop(point) : view.setImageAssetDrop(null)
      if (hit) target = { pageId: view.pageId, ...hit }
    }
    return target
  }

  const onDragOver = (e: React.DragEvent): void => {
    if (readOnly) return
    if (hasImageAssetDrag(e.dataTransfer)) {
      setDropping(false)
      if (!imageAssetTargetAt(e.clientX, e.clientY)) return
      e.preventDefault()
      e.dataTransfer.dropEffect = 'copy'
      return
    }
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    setDropping(true)
  }
  const onDrop = (e: React.DragEvent): void => {
    setDropping(false)
    if (readOnly) {
      if (hasImageAssetDrag(e.dataTransfer)) finishImageAssetDrag()
      else clearImageAssetDrop()
      return
    }
    if (hasImageAssetDrag(e.dataTransfer)) {
      e.preventDefault()
      const asset = readImageAssetDrag(e.dataTransfer)
      const target = asset ? imageAssetTargetAt(e.clientX, e.clientY) : null
      finishImageAssetDrag()
      if (!asset || !target) return
      void editor.imageGrids.fillCellWith(target.pageId, target.gridId, target.gridCellId, asset)
      return
    }
    const files = imageFilesFrom(e.dataTransfer)
    if (files.length === 0) return
    e.preventDefault()
    const el = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest<HTMLElement>('[data-page-id]')
    if (!el?.dataset.pageId) {
      const contentEl = contentRef.current
      const rect = contentEl?.getBoundingClientRect()
      const dropX = rect ? (e.clientX - rect.left) / zoom : 0
      const dropY = rect ? (e.clientY - rect.top) / zoom : 0
      files.forEach((file, idx) => {
        const reader = new FileReader()
        reader.onload = () => {
          const src = typeof reader.result === 'string' ? reader.result : ''
          if (!src) return
          const img = new Image()
          img.onload = () => {
            const maxDim = 480
            const scale = Math.min(1, maxDim / Math.max(1, img.naturalWidth, img.naturalHeight))
            const w = Math.max(40, Math.round(img.naturalWidth * scale))
            const h = Math.max(40, Math.round(img.naturalHeight * scale))
            editor.addFreeObject({
              id: newId(),
              kind: 'image',
              x: dropX - w / 2 + idx * 24,
              y: dropY - h / 2 + idx * 24,
              width: w,
              height: h,
              src,
              fill: 'transparent',
              stroke: 'none',
              strokeWidth: 0,
            })
          }
          img.src = src
        }
        reader.readAsDataURL(file)
      })
      return
    }
    const pageId = el.dataset.pageId
    const point = editor.view.clientToPage(pageId, e.clientX, e.clientY)
    const size = editor.pageSizeOf(pageId)
    const inside = point && point.x >= 0 && point.y >= 0 && point.x <= size.width && point.y <= size.height ? point : undefined
    void editor.insert.imageFiles(files, inside, pageId)
  }

  return (
    <div
      ref={workspaceRef}
      className={styles.workspace}
      data-dropping={dropping || undefined}
      data-grid={snapping ? 'true' : undefined}
      style={snapping ? { backgroundSize: `${Math.max(8, 20 * zoom)}px ${Math.max(8, 20 * zoom)}px` } : undefined}
    >
      {rulers ? <Rulers scrollRef={scrollRef} artboards={artboards} /> : null}
      <div
        ref={scrollRef}
        className={`${styles.scroller} ${rulers ? styles.withRulers : ''} ${panning ? styles.hand : ''} ${tool === 'text' ? styles.textTool : ''}`}
        data-workspace-bg
        onPointerDown={onBackgroundPointerDown}
        onDragOver={onDragOver}
        onDragLeave={(event) => {
          if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return
          setDropping(false)
          clearImageAssetDrop()
        }}
        onDrop={onDrop}
        onContextMenu={(e) => {
          if (e.target === e.currentTarget || (e.target as HTMLElement).dataset.workspaceBg !== undefined) {
            e.preventDefault()
            const contentEl = scrollRef.current?.firstElementChild as HTMLElement | null
            const rect = contentEl?.getBoundingClientRect()
            const canvasX = rect ? (e.clientX - rect.left) / zoom - ORIGIN_X : undefined
            const canvasY = rect ? (e.clientY - rect.top) / zoom - ORIGIN_Y : undefined
            editor.patchUi({ contextMenu: { x: e.clientX, y: e.clientY, pageId: '', canvasX, canvasY } })
          }
        }}
      >
        <div ref={contentRef} className={styles.content} data-workspace-bg>
          <InfiniteCanvasOverlay
            zoom={zoom}
            originX={ORIGIN_X}
            originY={ORIGIN_Y}
            artboards={artboards}
            selectedFreeIds={selectedFreeIds}
            onSelectFreeIds={setSelectedFreeIds}
          />
          {doc.pages.map((page, index) => {
            const slot = layout.slots[index]
            const pos = pagePositions[index]
            return (
              <PageSlot
                key={page.id}
                page={page}
                index={index}
                total={doc.pages.length}
                width={slot.width}
                height={slot.height}
                zoom={zoom}
                headerHeight={metrics.header}
                gap={metrics.gap}
                live={live.has(page.id)}
                near={near.has(page.id)}
                active={page.id === activePageId}
                baseX={pos.baseX}
                baseY={pos.baseY}
                planeLeft={pos.planeLeft}
                planeTop={pos.planeTop}
                onDragSnap={onDragSnap}
                onDragEndSnap={onDragEndSnap}
                registerArtboard={registerArtboard}
              />
            )
          })}
          {marquee ? (
            <div
              style={{
                position: 'absolute',
                left: Math.min(marquee.x1, marquee.x2),
                top: Math.min(marquee.y1, marquee.y2),
                width: Math.abs(marquee.x2 - marquee.x1),
                height: Math.abs(marquee.y2 - marquee.y1),
                border: '1px solid #3b82f6',
                background: 'rgba(59, 130, 246, 0.12)',
                pointerEvents: 'none',
                zIndex: 30,
              }}
            />
          ) : null}
          {snapGuides.length > 0 ? (
            <svg
              style={{
                position: 'absolute',
                inset: 0,
                width: '100%',
                height: '100%',
                pointerEvents: 'none',
                zIndex: 25,
                overflow: 'visible',
              }}
            >
              {snapGuides.map((g, idx) =>
                g.axis === 'x' ? (
                  <g key={idx}>
                    <line
                      x1={(ORIGIN_X + g.pos) * zoom}
                      y1={(ORIGIN_Y + g.start) * zoom + metrics.header}
                      x2={(ORIGIN_X + g.pos) * zoom}
                      y2={(ORIGIN_Y + g.end) * zoom + metrics.header}
                      stroke="#f43f5e"
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                    />
                    {g.gapLabel && g.gapX !== undefined && g.gapY !== undefined ? (
                      <g transform={`translate(${(ORIGIN_X + g.gapX) * zoom}, ${(ORIGIN_Y + g.gapY) * zoom + metrics.header})`}>
                        <rect x={-18} y={-9} width={36} height={18} rx={4} fill="#f43f5e" />
                        <text x={0} y={4} textAnchor="middle" fill="#ffffff" fontSize={10} fontWeight={600}>
                          {g.gapLabel}
                        </text>
                      </g>
                    ) : null}
                  </g>
                ) : (
                  <g key={idx}>
                    <line
                      x1={(ORIGIN_X + g.start) * zoom}
                      y1={(ORIGIN_Y + g.pos) * zoom + metrics.header}
                      x2={(ORIGIN_X + g.end) * zoom}
                      y2={(ORIGIN_Y + g.pos) * zoom + metrics.header}
                      stroke="#f43f5e"
                      strokeWidth={1.5}
                      strokeDasharray="4 3"
                    />
                    {g.gapLabel && g.gapX !== undefined && g.gapY !== undefined ? (
                      <g transform={`translate(${(ORIGIN_X + g.gapX) * zoom}, ${(ORIGIN_Y + g.gapY) * zoom + metrics.header})`}>
                        <rect x={-18} y={-9} width={36} height={18} rx={4} fill="#f43f5e" />
                        <text x={0} y={4} textAnchor="middle" fill="#ffffff" fontSize={10} fontWeight={600}>
                          {g.gapLabel}
                        </text>
                      </g>
                    ) : null}
                  </g>
                ),
              )}
            </svg>
          ) : null}
        </div>
      </div>
      {offscreen ? (
        <button
          type="button"
          onClick={() => {
            const pos = pagePositionsRef.current[0]
            const scroller = scrollRef.current
            if (!scroller) return
            if (pos) {
              editor.view.fit('fit-page')
              applyCam(scroller.clientWidth / 2 - (pos.planeLeft + pos.width / 2), Math.max(48, scroller.clientHeight / 2 - pos.height / 2) - pos.planeTop)
            } else {
              const firstFree = editor.state.doc.freeObjects?.[0]
              if (firstFree) {
                applyCam(scroller.clientWidth / 2 - (firstFree.x + firstFree.width / 2) * zoom, scroller.clientHeight / 2 - (firstFree.y + firstFree.height / 2) * zoom)
              }
            }
          }}
          style={{
            position: 'fixed',
            top: 64,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 25,
            padding: '7px 14px',
            borderRadius: 999,
            border: '1px solid #3e3e42',
            background: '#2c2c2c',
            color: '#f4f4f5',
            font: '600 12px / 1.2 var(--font-sans)',
            cursor: 'pointer',
            boxShadow: '0 6px 20px rgba(0, 0, 0, 0.35)',
          }}
        >
          Return to design
        </button>
      ) : null}
      <LazyCommentPins scrollRef={scrollRef} artboards={artboards} />
      {readOnly || doc.pages.length === 0 ? null : <CanvasSizeButton />}
      <FollowBadge />
      <FloatingBottomBar stripOpen={stripOpen} onToggleStrip={onToggleStrip} />
      <LazyTimelinePreview scrollRef={scrollRef} />
      {dropping ? <div className={styles.dropHint}>{t.panels.uploadHint}</div> : null}
    </div>
  )
}
