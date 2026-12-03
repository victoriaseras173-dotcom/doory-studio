import { useLocale } from '@/i18n/useLocale'
import { Lock } from 'lucide-react'
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type DocPage, MAX_DIMENSION_PX } from '@/types/document'
import { useEditor, useEditorState } from '../context'
import { gradientCss } from '../engine/objects/fills'
import { backgroundToFill } from '../engine/objects/background'
import { t } from '../strings'
import { Skeleton } from '../ui/Skeleton'
import { PresenceLayer } from './PresenceLayer'
import { usePageSnapshot } from './useSnapshot'
import styles from './PageSlot.module.css'

interface PageSlotProps {
  page: DocPage
  index: number
  total: number
  width: number
  height: number
  zoom: number
  headerHeight: number
  gap: number
  live: boolean
  /** The page is within a few screens of the viewport: only then is its picture prepared while it has no live canvas. */
  near: boolean
  active: boolean
  baseX: number
  baseY: number
  planeLeft: number
  planeTop: number
  onDragSnap?: (pageId: string, candX: number, candY: number) => { x: number; y: number }
  onDragEndSnap?: () => void
  registerArtboard: (id: string, el: HTMLDivElement | null) => void
}

type ResizeDir = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'
const RESIZE_DIRS: ResizeDir[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
const MIN_ARTBOARD_PX = 40

function backgroundCss(page: DocPage): string | undefined {
  const bg = page.background
  if (bg.type === 'image') return undefined
  const fill = backgroundToFill(bg)
  return fill.type === 'gradient' ? gradientCss(fill) : fill.color
}

/** One page in the stack: header chrome, artboard, and either a live Fabric canvas or a cached bitmap. */
export const PageSlot = memo(function PageSlot({ page, index, total, width, height, zoom, headerHeight, gap, live, near, active, baseX, baseY, planeLeft, planeTop, onDragSnap, onDragEndSnap, registerArtboard }: PageSlotProps) {
  useLocale()
  const editor = useEditor()
  const readOnly = useEditorState((s) => s.readOnly)
  const tool = useEditorState((s) => s.ui.tool)
  const loading = useEditorState((s) => s.loadingPages.includes(page.id))
  const hostRef = useRef<HTMLDivElement>(null)
  const artRef = useRef<HTMLDivElement>(null)
  const [renaming, setRenaming] = useState(false)
  const [dragDelta, setDragDelta] = useState<{ x: number; y: number }>({ x: 0, y: 0 })
  const [resizePreview, setResizePreview] = useState<{ dw: number; dh: number; tx: number; ty: number } | null>(null)
  const pageSize = editor.pageSizeOf(page.id)
  const snapshot = usePageSnapshot(page, pageSize, near && (!live || loading))

  useLayoutEffect(() => {
    registerArtboard(page.id, artRef.current)
    return () => registerArtboard(page.id, null)
  }, [page.id, registerArtboard])

  useLayoutEffect(() => {
    const host = hostRef.current
    if (!live || !host) return
    editor.mountPage(page.id, host)
    editor.view.relayout()
    return () => editor.unmountPage(page.id)
  }, [live, editor, page.id])

  useEffect(() => {
    if (live) editor.view.relayout()
  }, [live, zoom, width, height, editor])

  const label = page.name?.trim() || `Artboard ${index + 1}`

  const startDragArtboard = (e: React.PointerEvent<HTMLElement>): void => {
    if (e.button !== 0 || readOnly || page.locked) return
    if ((e.target as HTMLElement).closest('button:not([data-artboard-name]), input, [data-resize-handle]')) return
    const onNameBtn = Boolean((e.target as HTMLElement).closest('[data-artboard-name]'))
    if (!onNameBtn) {
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    e.stopPropagation()
    if (!active) editor.setActivePage(page.id)
    const altDup = e.altKey
    const startX = e.clientX
    const startY = e.clientY
    let snappedX = baseX
    let snappedY = baseY
    const onMove = (ev: PointerEvent) => {
      const candX = baseX + (ev.clientX - startX) / zoom
      const candY = baseY + (ev.clientY - startY) / zoom
      const res = onDragSnap ? onDragSnap(page.id, candX, candY) : { x: candX, y: candY }
      snappedX = res.x
      snappedY = res.y
      setDragDelta({ x: (snappedX - baseX) * zoom, y: (snappedY - baseY) * zoom })
    }
    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      setDragDelta({ x: 0, y: 0 })
      onDragEndSnap?.()
      if (snappedX !== baseX || snappedY !== baseY) {
        if (altDup) editor.pages.duplicateAt(page.id, snappedX, snappedY)
        else {
          const dx = snappedX - baseX
          const dy = snappedY - baseY
          const ax = planeLeft / zoom
          const ay = planeTop / zoom
          editor.pages.setPosition(page.id, snappedX, snappedY)
          const freeList = editor.state.doc.freeObjects ?? []
          for (const item of freeList) {
            if (item.locked) continue
            const cx = item.x + item.width / 2
            const cy = item.y + item.height / 2
            if (cx >= ax && cx <= ax + pageSize.width && cy >= ay && cy <= ay + pageSize.height) {
              editor.updateFreeObject(item.id, { x: item.x + dx, y: item.y + dy }, `art-move:${item.id}`)
            }
          }
        }
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const startResizeArtboard = (dir: ResizeDir) => (e: React.PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0 || readOnly || page.locked) return
    e.preventDefault()
    e.stopPropagation()
    e.currentTarget.setPointerCapture(e.pointerId)
    const startX = e.clientX
    const startY = e.clientY
    const hasW = dir.includes('w')
    const hasE = dir.includes('e')
    const hasN = dir.includes('n')
    const hasS = dir.includes('s')
    const minW = MIN_ARTBOARD_PX * zoom
    const minH = MIN_ARTBOARD_PX * zoom
    const maxW = MAX_DIMENSION_PX * zoom
    const maxH = MAX_DIMENSION_PX * zoom
    let latest = { dw: 0, dh: 0, tx: 0, ty: 0 }

    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX
      const dy = ev.clientY - startY
      const rawDw = hasE ? dx : hasW ? -dx : 0
      const rawDh = hasS ? dy : hasN ? -dy : 0
      const dw = Math.max(minW, Math.min(maxW, width + rawDw)) - width
      const dh = Math.max(minH, Math.min(maxH, height + rawDh)) - height
      latest = { dw, dh, tx: hasW ? -dw : 0, ty: hasN ? -dh : 0 }
      setResizePreview(latest)
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      setResizePreview(null)
      const nextW = Math.max(MIN_ARTBOARD_PX, Math.min(MAX_DIMENSION_PX, Math.round((width + latest.dw) / zoom)))
      const nextH = Math.max(MIN_ARTBOARD_PX, Math.min(MAX_DIMENSION_PX, Math.round((height + latest.dh) / zoom)))
      if (nextW !== pageSize.width || nextH !== pageSize.height) {
        editor.pages.setSize(page.id, nextW, nextH, 'keep', true)
        if (latest.tx !== 0 || latest.ty !== 0) {
          editor.pages.setPosition(page.id, baseX + latest.tx / zoom, baseY + latest.ty / zoom)
        }
      }
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
  }

  const slotTx = dragDelta.x + (resizePreview?.tx ?? 0)
  const slotTy = dragDelta.y + (resizePreview?.ty ?? 0)
  const artW = width + (resizePreview?.dw ?? 0)
  const artH = height + (resizePreview?.dh ?? 0)

  return (
    <section
      className={styles.slot}
      data-page-id={page.id}
      data-active={active || undefined}
      data-multi={total > 1 || undefined}
      style={{
        left: planeLeft,
        top: planeTop,
        width,
        height: headerHeight + height,
        paddingTop: headerHeight,
        boxSizing: 'border-box',
        marginBottom: gap,
        transform: slotTx || slotTy ? `translate(${slotTx}px, ${slotTy}px)` : undefined,
      }}
      aria-label={label}
    >
      <div
        ref={artRef}
        className={styles.artboard}
        style={{ width: artW, height: artH, background: backgroundCss(page) }}
        data-artboard
        data-page-id={page.id}
        onPointerDownCapture={tool === 'select' && page.objects.length === 0 && !readOnly ? startDragArtboard : undefined}
      >
        <header
          className={styles.header}
          style={renaming ? undefined : { maxWidth: Math.max(36, artW) }}
          hidden={headerHeight === 0}
          onPointerDown={startDragArtboard}
          onContextMenu={(e) => {
            if (readOnly) return
            e.preventDefault()
            e.stopPropagation()
            editor.onContextMenu(page.id, e.clientX, e.clientY)
          }}
        >
          <div className={styles.lead}>
            {renaming ? (
              <input
                className={styles.nameInput}
                defaultValue={label}
                placeholder={`Artboard ${index + 1}`}
                aria-label={t.panels.pageName}
                autoFocus
                maxLength={60}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={(e) => {
                  editor.pages.rename(page.id, e.currentTarget.value)
                  setRenaming(false)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                  if (e.key === 'Escape') setRenaming(false)
                }}
              />
            ) : (
              <button
                type="button"
                data-artboard-name
                className={styles.name}
                disabled={readOnly}
                onDoubleClick={(e) => {
                  if (readOnly) return
                  e.stopPropagation()
                  setRenaming(true)
                }}
                title={readOnly ? undefined : t.workspace.renamePage}
              >
                {page.locked ? <Lock size={11} aria-hidden="true" /> : null}
                <span className={styles.label}>{label}</span>
              </button>
            )}
          </div>
        </header>
        {snapshot && (!live || loading) ? <img className={styles.snapshot} src={snapshot} alt={t.workspace.snapshotAlt(index + 1)} draggable={false} /> : null}
        {live ? <div ref={hostRef} className={styles.host} role="img" aria-label={t.workspace.canvasLabel(index + 1)} /> : null}
        {(loading || (!live && !snapshot)) && page.objects.length > 0 ? <Skeleton className={styles.skeleton} height="100%" width="100%" radius={0} /> : null}
        <PresenceLayer pageId={page.id} zoom={zoom} />
        {!readOnly && tool === 'select' && !page.locked
          ? (['n', 's', 'w', 'e'] as const).map((edge) => (
              <div key={edge} className={`${styles.borderDrag} ${styles[`borderDrag_${edge}`]}`} onPointerDown={startDragArtboard} />
            ))
          : null}
        {active && !readOnly && !page.locked
          ? RESIZE_DIRS.map((dir) => (
              <div
                key={dir}
                data-resize-handle
                className={`${styles.resizeHandle} ${styles[`handle_${dir}`]}`}
                onPointerDown={startResizeArtboard(dir)}
              />
            ))
          : null}
        {resizePreview ? (
          <div className={styles.resizeBadge}>
            {Math.max(MIN_ARTBOARD_PX, Math.round(artW / zoom))} × {Math.max(MIN_ARTBOARD_PX, Math.round(artH / zoom))}
          </div>
        ) : null}
      </div>
    </section>
  )
})
