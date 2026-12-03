import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ElementItem, ElementPack } from '@/types/api'
import { useLocale } from '@/i18n/useLocale'
import { useEditor, usePortalRoot } from '../context'
import { CHART_KINDS, type ChartKind, chartSvg } from '../drawers/charts'
import { pageCentre } from '../drawers/insertAt'
import type { ShapeKind } from '../engine/api/insert'
import { createLine, defaultShapeSize } from '../engine/objects/factories'
import { PATH_SHAPES } from '../engine/objects/shapeGeometry'
import { useAsyncList } from '../hooks/useAsyncList'
import { useDebounced } from '../hooks/useDebounced'
import { t } from '../strings'
import { Skeleton } from '../ui/Skeleton'
import { type CategoryEntry, CategoryMenu, LibrarySearch } from './library'
import styles from './ElementsPanel.module.css'

type CategoryId =
  | 'all'
  | 'shape'
  | 'line'
  | 'graphic'
  | 'illustrative'
  | 'icon'
  | 'sticker'
  | 'frame'
  | 'chart'
  | 'tools'
  | '3d'
  | 'abstract'
  | 'ornaments'
  | 'mockups'

interface QuickItem {
  id: string
  label: string
  icon: React.ReactNode
  run: () => void
}

interface RowMeta {
  id: string
  cat: Exclude<CategoryId, 'all'>
  name: string
  packSlug?: string
  quickItems?: QuickItem[]
  reserved?: boolean
}

const CATEGORIES: readonly { id: CategoryId; label: string }[] = [
  { id: 'all', label: 'All Elements' },
  { id: 'shape', label: 'Shapes' },
  { id: 'line', label: 'Lines' },
  { id: 'graphic', label: 'Graphics' },
  { id: 'illustrative', label: 'Illustrative' },
  { id: 'icon', label: 'Icons' },
  { id: 'sticker', label: 'Stickers' },
  { id: 'frame', label: 'Frames & Grids' },
  { id: 'chart', label: 'Charts' },
  { id: 'tools', label: 'Tools' },
  { id: '3d', label: '3D' },
  { id: 'abstract', label: 'Abstract' },
  { id: 'ornaments', label: 'Ornaments' },
  { id: 'mockups', label: 'Mockups' },
]

const RESERVED_ROWS: readonly Omit<RowMeta, 'quickItems'>[] = [
  { id: 'res-polygons', cat: 'shape', name: 'Polygons', reserved: true },
  { id: 'res-stars', cat: 'shape', name: 'Stars', reserved: true },
  { id: 'res-hearts', cat: 'shape', name: 'Hearts', reserved: true },
  { id: 'res-clouds', cat: 'shape', name: 'Clouds', reserved: true },
  { id: 'res-banners', cat: 'shape', name: 'Banners', reserved: true },
  { id: 'res-badges', cat: 'shape', name: 'Badges', reserved: true },
  { id: 'res-masks', cat: 'shape', name: 'Masks', reserved: true },
  { id: 'res-letter-masks', cat: 'shape', name: 'Letter Masks', reserved: true },
  { id: 'res-grungy', cat: 'shape', name: 'Grungy Shapes', reserved: true },
  { id: 'res-complex', cat: 'shape', name: 'Complex Shapes', reserved: true },
  { id: 'res-gradient-gfx', cat: 'graphic', name: 'Gradient', reserved: true },
  { id: 'res-flowers', cat: 'graphic', name: 'Sketchy Flowers', reserved: true },
  { id: 'res-leaves', cat: 'graphic', name: 'Bright Leaves', reserved: true },
  { id: 'res-rainbows', cat: 'graphic', name: 'Organic Rainbows', reserved: true },
  { id: 'res-foliage', cat: 'graphic', name: 'Bold Foliage', reserved: true },
  { id: 'res-clothing', cat: 'illustrative', name: 'Clothing', reserved: true },
  { id: 'res-y2k-ill', cat: 'illustrative', name: 'Y2K Illustrations', reserved: true },
  { id: 'res-outdoor', cat: 'illustrative', name: 'Outdoor Pictograms', reserved: true },
  { id: 'res-streetart', cat: 'illustrative', name: 'Streetart Stencils', reserved: true },
  { id: 'res-skulls', cat: 'illustrative', name: 'Skulls Creator', reserved: true },
  { id: 'res-vintage-flowers', cat: 'illustrative', name: 'Vintage Flowers', reserved: true },
  { id: 'res-tattoos', cat: 'illustrative', name: 'Traditional Tattoos', reserved: true },
  { id: 'res-naive', cat: 'illustrative', name: 'Naive Doodles', reserved: true },
  { id: 'res-grids', cat: 'frame', name: 'Grids', reserved: true },
  { id: 'res-3d-icons', cat: '3d', name: '3D Icons & Stickers', reserved: true },
  { id: 'res-3d-work', cat: '3d', name: 'Work & Lifestyle', reserved: true },
  { id: 'res-3d-shapes', cat: '3d', name: 'Shapes & Decorative', reserved: true },
  { id: 'res-3d-chars', cat: '3d', name: 'Characters & Emojis', reserved: true },
  { id: 'res-3d-nature', cat: '3d', name: 'Animals & Nature', reserved: true },
  { id: 'res-abs-shapes', cat: 'abstract', name: 'Abstract Shapes', reserved: true },
  { id: 'res-abs-grad', cat: 'abstract', name: 'Abstract Gradient Shapes', reserved: true },
  { id: 'res-orn-flourish', cat: 'ornaments', name: 'Ornaments & Flourishes', reserved: true },
  { id: 'res-mk-apparel', cat: 'mockups', name: 'Apparel & T-Shirts', reserved: true },
  { id: 'res-mk-devices', cat: 'mockups', name: 'Devices', reserved: true },
  { id: 'res-mk-pack', cat: 'mockups', name: 'Packaging', reserved: true },
  { id: 'res-mk-print', cat: 'mockups', name: 'Print', reserved: true },
]

const ViewAllIcon = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 6h10M4 12h6M4 18h6" />
    <circle cx="16.5" cy="15.5" r="3.5" />
    <path d="M19 18l2.5 2.5" />
  </svg>
)

const sv = (children: React.ReactNode): React.ReactNode => (
  <svg width="28" height="28" viewBox="0 0 28 28" fill="none" aria-hidden="true">
    {children}
  </svg>
)

const chartPreview = (kind: ChartKind): string => `data:image/svg+xml;utf8,${encodeURIComponent(chartSvg(kind))}`

function scrollTrack(el: HTMLElement | null, dir: -1 | 1): void {
  if (!el) return
  const isRtl = getComputedStyle(el).direction === 'rtl'
  el.scrollBy({ left: (isRtl ? -dir : dir) * 220, behavior: 'smooth' })
}

function handleHorizontalWheel(e: React.WheelEvent<HTMLElement>): void {
  const el = e.currentTarget
  if (Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return
  if (el.scrollWidth - el.clientWidth <= 2) return
  e.preventDefault()
  const isRtl = getComputedStyle(el).direction === 'rtl'
  el.scrollLeft += isRtl ? -e.deltaY : e.deltaY
}

function mapPackCategory(pack: ElementPack): Exclude<CategoryId, 'all'> {
  if (pack.slug === 'charts') return 'chart'
  if (pack.kind === 'illustration') return 'graphic'
  if (pack.kind === 'shape' || pack.kind === 'line' || pack.kind === 'graphic' || pack.kind === 'icon' || pack.kind === 'sticker' || pack.kind === 'frame') {
    return pack.kind
  }
  return 'graphic'
}

function PackCarouselRow({
  row,
  query,
  onInsertElement,
  onViewAll,
}: {
  row: RowMeta
  query: string
  onInsertElement: (item: ElementItem) => void
  onViewAll: (row: RowMeta) => void
}) {
  const editor = useEditor()
  const trackRef = useRef<HTMLDivElement>(null)
  const elementsService = editor.adapter.services.elements

  const list = useAsyncList<ElementItem>(
    (page) =>
      row.packSlug
        ? elementsService.list({ page, page_size: 16, pack: row.packSlug, q: query || undefined })
        : Promise.resolve({ count: 0, next: null, previous: null, results: [] }),
    `row|${row.packSlug ?? row.id}|${query}`,
  )

  const filteredQuick = useMemo(() => {
    if (!row.quickItems) return []
    const lower = query.toLowerCase()
    return row.quickItems.filter((item) => !lower || item.label.toLowerCase().includes(lower))
  }, [query, row.quickItems])

  if (row.quickItems && filteredQuick.length === 0 && query) return null
  if (row.packSlug && !list.loading && list.items.length === 0 && query) return null

  return (
    <section className={styles.rowBlock} aria-label={row.name}>
      <div className={styles.rowHead}>
        <span className={styles.rowTitle}>
          <span>{row.name}</span>
          {row.reserved ? <span className={styles.reservedTag}>Reserved</span> : null}
        </span>
        <button type="button" className={styles.viewAllBtn} onClick={() => onViewAll(row)} aria-label={`View all ${row.name}`} title={`View all ${row.name}`}>
          {ViewAllIcon}
        </button>
      </div>
      {row.reserved ? (
        <div className={styles.emptySlot}>{row.name} — ready for elements data.</div>
      ) : (
        <div className={styles.carouselWrap}>
          <button type="button" className={`${styles.scrollArrow} ${styles.arrowPrev}`} onClick={() => scrollTrack(trackRef.current, -1)} aria-label="Previous">
            <ChevronLeft size={14} aria-hidden="true" />
          </button>
          <div ref={trackRef} className={styles.carousel} onWheel={handleHorizontalWheel}>
            {row.quickItems
              ? filteredQuick.map((item) => (
                  <button key={item.id} type="button" className={styles.tile} data-testid={`shape-${item.id}`} title={item.label} onClick={item.run}>
                    {item.icon}
                    <span className={styles.tileLabel}>{item.label}</span>
                  </button>
                ))
              : list.loading && list.items.length === 0
                ? Array.from({ length: 5 }, (_, i) => <Skeleton key={i} width={84} height={80} />)
                : list.items.map((item) => (
                    <button key={item.id} type="button" className={styles.tile} data-testid="sticker-cell" title={item.name} onClick={() => onInsertElement(item)}>
                      <img src={item.svg_url} alt="" loading="lazy" draggable={false} />
                      <span className={styles.tileLabel}>{item.name}</span>
                    </button>
                  ))}
          </div>
          <button type="button" className={`${styles.scrollArrow} ${styles.arrowNext}`} onClick={() => scrollTrack(trackRef.current, 1)} aria-label="Next">
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </div>
      )}
    </section>
  )
}

function ElementsModal({
  row,
  onInsertElement,
  onClose,
}: {
  row: RowMeta
  onInsertElement: (item: ElementItem) => void
  onClose: () => void
}) {
  const editor = useEditor()
  const portalRoot = usePortalRoot()
  const [query, setQuery] = useState('')
  const q = useDebounced(query.trim(), 180)
  const elementsService = editor.adapter.services.elements

  const list = useAsyncList<ElementItem>(
    (page) =>
      row.packSlug
        ? elementsService.list({ page, page_size: 80, pack: row.packSlug })
        : Promise.resolve({ count: 0, next: null, previous: null, results: [] }),
    `modal|${row.packSlug ?? row.id}`,
  )

  const filteredQuick = useMemo(() => {
    if (!row.quickItems) return []
    const lower = q.toLowerCase()
    return row.quickItems.filter((item) => !lower || item.label.toLowerCase().includes(lower))
  }, [q, row.quickItems])

  const filteredPack = useMemo(() => {
    const lower = q.toLowerCase()
    return list.items.filter((item) => !lower || item.name.toLowerCase().includes(lower))
  }, [list.items, q])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const count = row.quickItems ? filteredQuick.length : filteredPack.length

  return createPortal(
    <div className={styles.overlay} onClick={(e) => e.target === e.currentTarget && onClose()} role="dialog" aria-modal="true" aria-label={row.name}>
      <div className={styles.modal}>
        <div className={styles.modalHead}>
          <h3 className={styles.modalTitle}>{row.name}</h3>
          <button type="button" className={styles.modalClose} onClick={onClose} aria-label="Close">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className={styles.modalSearchRow}>
          <div className={styles.modalSearchWrap}>
            <LibrarySearch value={query} onChange={setQuery} placeholder={`Search ${row.name}...`} clearLabel={t.stickers.clearSearch} testId="elements-modal-search" />
          </div>
          <span className={styles.modalCounter}>{count}</span>
        </div>
        <div className={styles.modalGrid}>
          {row.reserved ? (
            <div className={styles.modalEmpty}>{row.name} — ready for elements data.</div>
          ) : row.quickItems ? (
            filteredQuick.length === 0 ? (
              <div className={styles.modalEmpty}>{t.stickers.noMatch(q)}</div>
            ) : (
              filteredQuick.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={styles.tile}
                  onClick={() => {
                    item.run()
                    onClose()
                  }}
                >
                  {item.icon}
                  <span className={styles.tileLabel}>{item.label}</span>
                </button>
              ))
            )
          ) : list.loading && list.items.length === 0 ? (
            Array.from({ length: 12 }, (_, i) => <Skeleton key={i} height={98} />)
          ) : filteredPack.length === 0 ? (
            <div className={styles.modalEmpty}>{q ? t.stickers.noMatch(q) : t.stickers.empty}</div>
          ) : (
            filteredPack.map((item) => (
              <button
                key={item.id}
                type="button"
                className={styles.tile}
                data-testid="sticker-cell"
                onClick={() => {
                  onInsertElement(item)
                  onClose()
                }}
              >
                <img src={item.svg_url} alt="" loading="lazy" draggable={false} />
                <span className={styles.tileLabel}>{item.name}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>,
    portalRoot ?? document.body,
  )
}

/** Unified Elements library: search, 14-category dropdown, filtered pack chips, horizontal rows (Level 1) and modal (Level 2). */
export function StickerPanel() {
  useLocale()
  const editor = useEditor()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<CategoryId>('all')
  const [activeRowId, setActiveRowId] = useState<string>('all')
  const [modalRow, setModalRow] = useState<RowMeta | null>(null)
  const [recent, setRecent] = useState<ElementItem[]>([])
  const chipTrackRef = useRef<HTMLDivElement>(null)
  const q = useDebounced(query.trim(), 250)

  const packs = useAsyncList<ElementPack>(() => editor.adapter.services.elements.packs().then((p) => ({ count: p.length, next: null, previous: null, results: p })), 'packs')

  const quickRows = useMemo<RowMeta[]>(() => {
    const shape = (kind: ShapeKind) => (): void => void editor.insert.shape(kind)
    const arrowBoth = (): void => {
      const page = editor.pageSizeOf(editor.state.activePageId)
      const line = createLine(pageCentre(editor), { length: defaultShapeSize(page) * 1.4, arrowStart: 'triangle', arrowEnd: 'triangle' })
      void editor.insert.add([line], t.history.addArrow)
    }
    const dotted = (): void => {
      const page = editor.pageSizeOf(editor.state.activePageId)
      const line = createLine(pageCentre(editor), { length: defaultShapeSize(page) * 1.4, width: 6, dash: [0.1, 12] })
      line.set({ strokeLineCap: 'round' })
      void editor.insert.add([line], t.history.addLine)
    }
    const insertChart = (kind: ChartKind): void => {
      void editor.insert.svgElement(chartSvg(kind), `chart-${kind}`, t.drawers.chartNames[kind])
    }

    const shapesQuick: QuickItem[] = [
      { id: 'rect', label: t.basicShapes.rectangle, icon: sv(<rect x="4" y="6" width="20" height="16" rx="2" stroke="currentColor" strokeWidth="1.5" />), run: shape('rect') },
      { id: 'ellipse', label: t.basicShapes.circle, icon: sv(<circle cx="14" cy="14" r="10" stroke="currentColor" strokeWidth="1.5" />), run: shape('ellipse') },
      { id: 'triangle', label: t.basicShapes.triangle, icon: sv(<path d="M14 4L24 24H4L14 4z" stroke="currentColor" strokeWidth="1.5" />), run: shape('triangle') },
      { id: 'rounded', label: t.basicShapes.roundedRectangle, icon: sv(<rect x="4" y="6" width="20" height="16" rx="7" stroke="currentColor" strokeWidth="1.5" />), run: shape('rounded') },
      { id: 'polygon', label: t.basicShapes.polygon, icon: sv(<path d="M14 3l9 5v12l-9 5-9-5V8z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />), run: shape('polygon') },
      { id: 'star', label: t.basicShapes.star, icon: sv(<path d="M14 2l3.5 7.5L25 11l-5.5 5 1.5 8L14 20.5 7 24l1.5-8L3 11l7.5-1.5L14 2z" stroke="currentColor" strokeWidth="1.5" />), run: shape('star') },
      { id: 'diamond', label: t.shapes.diamond, icon: sv(<path d="M14 2L26 14 14 26 2 14z" stroke="currentColor" strokeWidth="1.5" />), run: shape('diamond') },
      ...PATH_SHAPES.map((s) => ({
        id: s.id,
        label: s.label,
        icon: (
          <svg width="28" height="28" viewBox="0 0 100 100" aria-hidden="true">
            <path d={s.path} fill="currentColor" fillRule={s.evenOdd ? 'evenodd' : 'nonzero'} />
          </svg>
        ),
        run: () => void editor.insert.pathShape(s.id, s.label),
      })),
    ]

    const linesQuick: QuickItem[] = [
      { id: 'line', label: t.basicShapes.line, icon: sv(<line x1="4" y1="14" x2="24" y2="14" stroke="currentColor" strokeWidth="2" />), run: shape('line') },
      { id: 'divider', label: t.drawers.divider, icon: sv(<line x1="2" y1="14" x2="26" y2="14" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 3" />), run: shape('divider') },
      { id: 'arrow', label: t.drawers.arrow, icon: sv(<path d="M4 14h18M16 7l7 7-7 7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />), run: shape('arrow') },
      { id: 'arrow-both', label: t.drawers.doubleArrow, icon: sv(<path d="M5 14h18M10 8l-6 6 6 6M18 8l6 6-6 6" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />), run: arrowBoth },
      { id: 'dotted', label: t.drawers.dottedLine, icon: sv(<path d="M4 14h.01M9 14h.01M14 14h.01M19 14h.01M24 14h.01" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />), run: dotted },
    ]

    const frameQuick: QuickItem[] = [
      { id: 'frame', label: t.drawers.frame, icon: sv(<rect x="4" y="2" width="20" height="24" rx="2" stroke="currentColor" strokeWidth="1.5" />), run: shape('frame') },
    ]

    const chartsQuick: QuickItem[] = CHART_KINDS.map((kind) => ({
      id: `chart-${kind}`,
      label: t.drawers.chartNames[kind],
      icon: <img src={chartPreview(kind)} alt="" loading="lazy" draggable={false} />,
      run: () => insertChart(kind),
    }))

    const toolsQuick: QuickItem[] = [
      { id: 'qr', label: t.drawers.qrCode, icon: sv(<path d="M4 4h8v8H4zM16 4h8v8h-8zM4 16h8v8H4zM16 16h3v3h-3zM21 21h3v3h-3zM21 16h3M16 21h3" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />), run: () => void editor.insert.qr() },
      { id: 'placeholder', label: t.drawers.photoPlaceholder, icon: sv(<path d="M5 6h18v16H5zM5 18l5-5 4 4 3-3 6 6" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />), run: () => void editor.insert.placeholder() },
    ]

    return [
      { id: 'quick-shapes', cat: 'shape', name: 'Quick Shapes', quickItems: shapesQuick },
      { id: 'quick-lines', cat: 'line', name: 'Quick Lines & Arrows', quickItems: linesQuick },
      { id: 'quick-frame', cat: 'frame', name: 'Quick Frame', quickItems: frameQuick },
      { id: 'quick-charts', cat: 'chart', name: 'Quick Charts', quickItems: chartsQuick },
      { id: 'quick-tools', cat: 'tools', name: 'Smart Tools', quickItems: toolsQuick },
    ]
  }, [editor])

  const allRows = useMemo<RowMeta[]>(() => {
    const dbRows: RowMeta[] = packs.items.map((p) => ({
      id: `pack-${p.slug}`,
      cat: mapPackCategory(p),
      name: p.name,
      packSlug: p.slug,
    }))
    return [...quickRows, ...dbRows, ...RESERVED_ROWS]
  }, [packs.items, quickRows])

  const categoryRows = useMemo(
    () => (category === 'all' ? allRows.filter((r) => !r.reserved) : allRows.filter((r) => r.cat === category)),
    [allRows, category],
  )

  const visibleRows = useMemo(
    () => (activeRowId === 'all' ? categoryRows : categoryRows.filter((r) => r.id === activeRowId)),
    [activeRowId, categoryRows],
  )

  const insertElement = useCallback(
    (item: ElementItem): void => {
      void editor.insert.element(item)
      setRecent((prev) => [item, ...prev.filter((x) => x.id !== item.id)].slice(0, 12))
    },
    [editor],
  )

  const menuEntries: CategoryEntry[] = CATEGORIES.map((c) => ({ kind: 'option', id: c.id, label: c.label }))
  const activeCatLabel = CATEGORIES.find((c) => c.id === category)?.label ?? 'All Elements'

  return (
    <div className={styles.wrap}>
      <LibrarySearch value={query} onChange={setQuery} placeholder={t.stickers.search} clearLabel={t.stickers.clearSearch} testId="sticker-search" />
      <CategoryMenu
        name={t.stickers.category}
        label={activeCatLabel}
        entries={menuEntries}
        activeId={category}
        onSelect={(id) => {
          setCategory(id as CategoryId)
          setActiveRowId('all')
        }}
        testId="sticker-category"
      />

      <div className={styles.chipWrap} role="group" aria-label={t.stickers.packs} data-testid="sticker-packs">
        <button type="button" className={`${styles.scrollArrow} ${styles.arrowPrev}`} onClick={() => scrollTrack(chipTrackRef.current, -1)} aria-label="Previous">
          <ChevronLeft size={14} aria-hidden="true" />
        </button>
        <div ref={chipTrackRef} className={styles.chipRow} onWheel={handleHorizontalWheel}>
          <button
            type="button"
            className={`${styles.chip}${activeRowId === 'all' ? ` ${styles.chipActive}` : ''}`}
            data-testid="sticker-pack-all"
            onClick={() => setActiveRowId('all')}
          >
            {t.stickers.allPacks}
          </button>
          {categoryRows.map((row) => (
            <button
              key={row.id}
              type="button"
              className={`${styles.chip}${activeRowId === row.id ? ` ${styles.chipActive}` : ''}`}
              data-testid={`sticker-pack-${row.packSlug ?? row.id}`}
              onClick={() => setActiveRowId(row.id)}
            >
              {row.name}
            </button>
          ))}
        </div>
        <button type="button" className={`${styles.scrollArrow} ${styles.arrowNext}`} onClick={() => scrollTrack(chipTrackRef.current, 1)} aria-label="Next">
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>

      <div className={styles.body} data-testid="sticker-grid-wrap">
        {category === 'all' && activeRowId === 'all' && !q && recent.length > 0 ? (
          <section className={styles.rowBlock} aria-label="Recently used">
            <div className={styles.rowHead}>
              <span className={styles.rowTitle}>Recently used</span>
            </div>
            <div className={styles.carousel} onWheel={handleHorizontalWheel}>
              {recent.map((item) => (
                <button key={item.id} type="button" className={styles.tile} onClick={() => insertElement(item)}>
                  <img src={item.svg_url} alt="" loading="lazy" draggable={false} />
                  <span className={styles.tileLabel}>{item.name}</span>
                </button>
              ))}
            </div>
          </section>
        ) : null}

        <div data-testid="sticker-grid">
          {visibleRows.map((row) => (
            <PackCarouselRow key={row.id} row={row} query={q} onInsertElement={insertElement} onViewAll={setModalRow} />
          ))}
        </div>
      </div>

      {modalRow ? <ElementsModal row={modalRow} onInsertElement={insertElement} onClose={() => setModalRow(null)} /> : null}
    </div>
  )
}
