import { ChevronLeft, ChevronRight, FilePlus2, Files, Maximize2, Replace, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useLocale } from '@/i18n/useLocale'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { TemplateSummary } from '@/types/api'
import { useEditor, useEditorState, usePortalRoot } from '../context'
import { migrateDocument } from '../engine/migrations'
import { formatSize, getPageSize, sameSize } from '../engine/pageSizes'
import { useAsyncList } from '../hooks/useAsyncList'
import { useDebounced } from '../hooks/useDebounced'
import { useSentinel } from '../hooks/useSentinel'
import { t } from '../strings'
import { Menu, type MenuItem } from '../ui/Menu'
import { Skeleton } from '../ui/Skeleton'
import ed from '../chrome/ed.module.css'
import { LibrarySearch } from './library'
import { type TemplateMode, applyTemplate } from './templateOps'
import stickers from './Sticker.module.css'
import styles from './Templates.module.css'

type Orientation = TemplateSummary['orientation']
type CategoryItem = { slug: string; name: string; count: number }
type RowGroup = { key: string; title: string; categorySlug?: string; orientation?: Orientation; items: TemplateSummary[] }
type ModalTarget = { title: string; categorySlug?: string; orientation?: Orientation }

const ORIENTATIONS: readonly Orientation[] = ['portrait', 'landscape', 'square']
const PAGE_SIZE = 48

/** Width / height of a card, kept within what a carousel or grid can show cleanly. */
const cardRatio = (tpl: Pick<TemplateSummary, 'width' | 'height'>): number => Math.min(1.8, Math.max(0.55, tpl.width / Math.max(1, tpl.height)))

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

function TemplateCard({
  tpl,
  busy,
  onPick,
  className,
}: {
  tpl: TemplateSummary
  busy: string | null
  onPick: (tpl: TemplateSummary, el: HTMLElement) => void
  className?: string
}) {
  return (
    <div className={className ?? styles.item}>
      <button
        type="button"
        className={styles.card}
        style={{ aspectRatio: cardRatio(tpl) }}
        aria-label={t.templates.use(tpl.title)}
        aria-busy={busy === tpl.id || undefined}
        aria-haspopup="menu"
        disabled={busy !== null}
        data-testid="template-card"
        onClick={(e) => onPick(tpl, e.currentTarget)}
      >
        {tpl.thumbnail_url ? <img className={styles.thumb} src={tpl.thumbnail_url} alt="" loading="lazy" draggable={false} /> : <span className={styles.blank}>{tpl.title}</span>}
        {tpl.page_count > 1 ? <span className={styles.pages}>{t.templates.pageCount(tpl.page_count)}</span> : null}
      </button>
      <span className={styles.title}>{tpl.title}</span>
    </div>
  )
}

const ViewAllIcon = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 6h10M4 12h6M4 18h6" />
    <circle cx="16.5" cy="15.5" r="3.5" />
    <path d="M19 18l2.5 2.5" />
  </svg>
)

function CarouselRow({
  group,
  busy,
  onPick,
  onViewAll,
}: {
  group: RowGroup
  busy: string | null
  onPick: (tpl: TemplateSummary, el: HTMLElement) => void
  onViewAll: (group: RowGroup) => void
}) {
  const trackRef = useRef<HTMLDivElement>(null)
  return (
    <section className={styles.rowBlock} aria-label={group.title}>
      <div className={styles.rowHead}>
        <span className={styles.rowTitle}>
          <span>{group.title}</span>
        </span>
        <button type="button" className={styles.viewAllBtn} onClick={() => onViewAll(group)} aria-label={`View all ${group.title}`} title={`View all ${group.title}`}>
          {ViewAllIcon}
        </button>
      </div>
      <div className={styles.carouselWrap}>
        <button type="button" className={`${styles.scrollArrow} ${styles.arrowPrev}`} onClick={() => scrollTrack(trackRef.current, -1)} aria-label="Previous">
          <ChevronLeft size={14} aria-hidden="true" />
        </button>
        <div ref={trackRef} className={styles.carousel} onWheel={handleHorizontalWheel}>
          {group.items.map((tpl) => (
            <TemplateCard key={tpl.id} tpl={tpl} busy={busy} onPick={onPick} className={styles.carouselItem} />
          ))}
        </div>
        <button type="button" className={`${styles.scrollArrow} ${styles.arrowNext}`} onClick={() => scrollTrack(trackRef.current, 1)} aria-label="Next">
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
    </section>
  )
}

function TemplatesModal({
  target,
  busy,
  onPick,
  onClose,
}: {
  target: ModalTarget
  busy: string | null
  onPick: (tpl: TemplateSummary, el: HTMLElement) => void
  onClose: () => void
}) {
  const editor = useEditor()
  const portalRoot = usePortalRoot()
  const [query, setQuery] = useState('')
  const [orientation, setOrientation] = useState<Orientation | 'all'>(target.orientation ?? 'all')
  const q = useDebounced(query.trim(), 200)
  const templates = editor.adapter.services.templates

  const list = useAsyncList<TemplateSummary>(
    (page) =>
      templates.list({
        page,
        page_size: 100,
        category: target.categorySlug,
      }),
    `modal|${target.categorySlug ?? 'all'}`,
  )

  const displayItems = useMemo(() => {
    const lowerQ = q.toLowerCase()
    return list.items.filter((tpl) => {
      if (orientation !== 'all' && tpl.orientation !== orientation) return false
      if (lowerQ && !tpl.title.toLowerCase().includes(lowerQ)) return false
      return true
    })
  }, [list.items, orientation, q])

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

  return createPortal(
    <div className={styles.overlay} onClick={(e) => e.target === e.currentTarget && onClose()} role="dialog" aria-modal="true" aria-label={target.title}>
      <div className={styles.modal}>
        <div className={styles.modalHead}>
          <h3 className={styles.modalTitle}>{target.title}</h3>
          <button type="button" className={styles.modalClose} onClick={onClose} aria-label="Close">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className={styles.modalSearchRow}>
          <div className={styles.modalSearchWrap}>
            <LibrarySearch value={query} onChange={setQuery} placeholder={t.templates.search} clearLabel={t.templates.clearSearch} testId="template-modal-search" />
          </div>
          <span className={styles.modalCounter}>{displayItems.length}</span>
        </div>
        <div className={styles.chipRow} onWheel={handleHorizontalWheel}>
          <button type="button" className={`${styles.chip}${orientation === 'all' ? ` ${styles.chipActive}` : ''}`} onClick={() => setOrientation('all')}>
            {t.templates.all}
          </button>
          {ORIENTATIONS.map((ori) => (
            <button key={ori} type="button" className={`${styles.chip}${orientation === ori ? ` ${styles.chipActive}` : ''}`} onClick={() => setOrientation(ori)}>
              {t.templates.orientation[ori]}
            </button>
          ))}
        </div>
        <div className={styles.modalGrid}>
          {list.loading && displayItems.length === 0 ? (
            Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className={styles.skel} height={150} />)
          ) : !list.loading && displayItems.length === 0 ? (
            <div className={stickers.state}>{q ? t.templates.noMatch(q) : t.templates.empty}</div>
          ) : (
            displayItems.map((tpl) => <TemplateCard key={tpl.id} tpl={tpl} busy={busy} onPick={onPick} />)
          )}
        </div>
      </div>
    </div>,
    portalRoot ?? document.body,
  )
}

/** Templates sidebar: search, 26-category horizontal bar, horizontal carousel rows (Level 1) and full modal (Level 2). */
export function TemplatesPanel({ close }: { close: () => void }) {
  useLocale()
  const editor = useEditor()
  const compact = useEditorState((s) => s.ui.compact)
  const [query, setQuery] = useState('')
  const [activeCategory, setActiveCategory] = useState<string>('all')
  const [modalTarget, setModalTarget] = useState<ModalTarget | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [choose, setChoose] = useState<TemplateSummary | null>(null)
  const anchor = useRef<HTMLElement | null>(null)
  const catTrackRef = useRef<HTMLDivElement>(null)
  const q = useDebounced(query.trim(), 250)
  const templates = editor.adapter.services.templates

  const categories = useAsyncList<CategoryItem>(
    () =>
      templates.categories().then((cats) => {
        const results = cats.map((c) => ({ slug: c.slug, name: c.name, count: c.template_count }))
        return { count: results.length, next: null, previous: null, results }
      }),
    'categories',
  )
  const list = useAsyncList<TemplateSummary>(
    (page) =>
      templates.list({
        page,
        page_size: PAGE_SIZE,
        q: q || undefined,
        category: activeCategory === 'all' ? undefined : activeCategory,
      }),
    `${q}|${activeCategory}`,
  )
  const { loadMore } = list
  const sentinel = useSentinel(list.hasMore && !list.loading && !list.error && list.items.length > 0, loadMore)

  const apply = useCallback(
    async (tpl: TemplateSummary, mode: TemplateMode): Promise<void> => {
      setBusy(tpl.id)
      try {
        const detail = await templates.get(tpl.slug)
        const applied = applyTemplate(editor.getDocument(), editor.state.activePageId, migrateDocument(detail.document), mode)
        if (!applied) {
          editor.toast(t.templates.noRoom, 'error')
          return
        }
        editor.applyDocument(applied.doc, { label: t.history.applyTemplate, activePageId: applied.activePageId })
        editor.view.scrollToPage(applied.activePageId)
        editor.announce(t.templates.applied(tpl.title))
        editor.toast(t.templates.applied(tpl.title), 'success', { label: t.templates.undo, run: () => void editor.undo() })
        setModalTarget(null)
        if (compact) close()
      } catch {
        editor.toast(t.templates.applyFailed, 'error')
      } finally {
        setBusy(null)
      }
    },
    [close, compact, editor, templates],
  )

  const pick = useCallback(
    (tpl: TemplateSummary, el: HTMLElement): void => {
      const empty = editor.getDocument().pages.every((p) => p.objects.length === 0)
      if (empty) {
        void apply(tpl, 'replace')
        return
      }
      anchor.current = el
      setChoose(tpl)
    },
    [apply, editor],
  )

  const rowGroups = useMemo<RowGroup[]>(() => {
    if (list.items.length === 0) return []
    if (activeCategory !== 'all') {
      const catName = categories.items.find((c) => c.slug === activeCategory)?.name ?? activeCategory
      const byOrientation = new Map<Orientation, TemplateSummary[]>()
      for (const tpl of list.items) {
        const arr = byOrientation.get(tpl.orientation) ?? []
        arr.push(tpl)
        byOrientation.set(tpl.orientation, arr)
      }
      if (byOrientation.size <= 1) {
        return [{ key: activeCategory, title: catName, categorySlug: activeCategory, items: list.items }]
      }
      return Array.from(byOrientation.entries()).map(([ori, items]) => ({
        key: `${activeCategory}-${ori}`,
        title: `${catName} · ${t.templates.orientation[ori]}`,
        categorySlug: activeCategory,
        orientation: ori,
        items,
      }))
    }
    const byCat = new Map<string, RowGroup>()
    for (const tpl of list.items) {
      const slug = tpl.category?.slug ?? 'other'
      const title = tpl.category?.name ?? t.templates.all
      let group = byCat.get(slug)
      if (!group) {
        group = { key: slug, title, categorySlug: tpl.category?.slug, items: [] }
        byCat.set(slug, group)
      }
      group.items.push(tpl)
    }
    return Array.from(byCat.values())
  }, [activeCategory, categories.items, list.items])

  const chosenSize = choose ? { width: choose.width, height: choose.height } : null
  const sizeHint = chosenSize ? formatSize(chosenSize, editor.state.doc.unit) : ''
  const sameAsPage = !chosenSize || sameSize(chosenSize, getPageSize(editor.state.doc, editor.state.activePageId))
  const items: MenuItem[] = choose
    ? [
        { id: 'replace', label: t.templates.replacePage, icon: <Replace size={16} aria-hidden="true" />, onSelect: () => void apply(choose, 'replace') },
        ...(sameAsPage ? [] : [{ id: 'replace-resize', label: t.templates.replaceResize, hint: sizeHint, icon: <Maximize2 size={16} aria-hidden="true" />, onSelect: () => void apply(choose, 'replace-resize') }]),
        { id: 'add', label: t.templates.addPage, hint: sizeHint, icon: <FilePlus2 size={16} aria-hidden="true" />, onSelect: () => void apply(choose, 'add') },
        ...(choose.page_count > 1 ? [{ id: 'all', label: t.templates.addAll(choose.page_count), icon: <Files size={16} aria-hidden="true" />, onSelect: () => void apply(choose, 'add-all') }] : []),
      ]
    : []

  const loading = list.loading && list.items.length === 0
  return (
    <>
      <LibrarySearch value={query} onChange={setQuery} placeholder={t.templates.search} clearLabel={t.templates.clearSearch} testId="template-search" />

      <div className={styles.catWrap} data-testid="template-category">
        <button type="button" className={`${styles.scrollArrow} ${styles.arrowPrev}`} onClick={() => scrollTrack(catTrackRef.current, -1)} aria-label="Previous categories">
          <ChevronLeft size={14} aria-hidden="true" />
        </button>
        <div ref={catTrackRef} className={styles.chipRow} onWheel={handleHorizontalWheel}>
          <button type="button" className={`${styles.chip}${activeCategory === 'all' ? ` ${styles.chipActive}` : ''}`} onClick={() => setActiveCategory('all')}>
            {t.templates.all}
          </button>
          {categories.items.map((c) => (
            <button
              key={c.slug}
              type="button"
              className={`${styles.chip}${activeCategory === c.slug ? ` ${styles.chipActive}` : ''}`}
              onClick={() => setActiveCategory(c.slug)}
            >
              <span>{c.name}</span>
              {c.count > 0 ? <span className={styles.chipCount}>{c.count}</span> : null}
            </button>
          ))}
        </div>
        <button type="button" className={`${styles.scrollArrow} ${styles.arrowNext}`} onClick={() => scrollTrack(catTrackRef.current, 1)} aria-label="Next categories">
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>

      <div className={stickers.gridWrap} data-testid="template-grid-wrap">
        {list.error && list.items.length === 0 ? (
          <div className={stickers.state} role="alert">
            <span>{t.templates.failed}</span>
            <button type="button" className={`${ed.btn} ${ed.ghost}`} onClick={list.reload}>
              {t.templates.retry}
            </button>
          </div>
        ) : null}
        {loading ? (
          <div className={styles.grid} aria-busy="true" aria-label={t.templates.loading}>
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className={styles.skel} height="auto" style={{ aspectRatio: i % 3 === 1 ? '4 / 3' : '3 / 4' }} />
            ))}
          </div>
        ) : null}
        {!list.error && !list.loading && list.items.length === 0 ? <div className={stickers.state}>{q ? t.templates.noMatch(q) : t.templates.empty}</div> : null}
        {rowGroups.length > 0 ? (
          <div className={styles.rows} data-testid="template-grid">
            {rowGroups.map((group) => (
              <CarouselRow
                key={group.key}
                group={group}
                busy={busy}
                onPick={pick}
                onViewAll={(g) => setModalTarget({ title: g.title, categorySlug: g.categorySlug, orientation: g.orientation })}
              />
            ))}
          </div>
        ) : null}
        {list.loading && list.items.length > 0 ? <div className={stickers.state}>{t.templates.loadingMore}</div> : null}
        {list.error && list.items.length > 0 ? (
          <div className={stickers.state} role="alert">
            <span>{t.templates.failed}</span>
            <button type="button" className={`${ed.btn} ${ed.ghost}`} onClick={loadMore}>
              {t.templates.retry}
            </button>
          </div>
        ) : null}
        <div ref={sentinel} className={stickers.sentinel} />
      </div>
      {modalTarget ? <TemplatesModal target={modalTarget} busy={busy} onPick={pick} onClose={() => setModalTarget(null)} /> : null}
      {choose ? <Menu label={t.templates.use(choose.title)} items={items} anchorRef={anchor} onClose={() => setChoose(null)} /> : null}
    </>
  )
}
