import { ArrowLeft, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useEditor, usePortalRoot } from '../context'
import { TEXT_PRESETS, createTextbox } from '../engine/objects/factories'
import { fontStack, primaryFamily } from '../engine/text/fontStack'
import { LibrarySearch } from '../panels/library'
import type { PanelProps } from '../panels/registry'
import { t } from '../strings'
import ed from '../chrome/ed.module.css'
import { pageCentre } from './insertAt'
import { PAIRINGS, type Pairing, faceOptions } from './pairings'
import drawerStyles from './Drawers.module.css'
import styles from './TextDrawer.module.css'

const ARC_UP = <path d="M2 18 Q20 0 38 18" stroke="currentColor" strokeWidth="2" fill="none" />
const ARC_DOWN = <path d="M2 2 Q20 20 38 2" stroke="currentColor" strokeWidth="2" fill="none" />

const ViewAllIcon = (
  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 6h10M4 12h6M4 18h6" />
    <circle cx="16.5" cy="15.5" r="3.5" />
    <path d="M19 18l2.5 2.5" />
  </svg>
)

type StyleCategory = { id: string; name: string; sample: string; bg: string; fg: string }
type PresetItem = { id: string; title: string; subtitle: string; bg: string; fg: string; onClick?: () => void }
type ModalState = { title: string; items: PresetItem[]; emptyMessage: string }

const KITTL_CATEGORIES: readonly StyleCategory[] = [
  { id: 'vintage', name: 'Vintage', sample: 'BOURBON', bg: '#292524', fg: '#f5f5f4' },
  { id: 'paragraphs', name: 'Paragraphs', sample: 'SUMMER', bg: '#1f2937', fg: '#e5e7eb' },
  { id: 'titles', name: 'Titles', sample: 'SALE', bg: '#312e81', fg: '#eef2ff' },
  { id: 'decorated', name: 'Decorated', sample: 'Golden', bg: '#451a03', fg: '#fde68a' },
  { id: 'badges', name: 'Badges', sample: 'EST.19', bg: '#7f1d1d', fg: '#fecaca' },
  { id: 'paper-letters', name: 'Paper Letters', sample: 'A B C', bg: '#be185d', fg: '#fdf2f8' },
  { id: 'gradients', name: 'Gradients', sample: 'CHROME', bg: 'linear-gradient(135deg,#0f172a,#38bdf8)', fg: '#ffffff' },
  { id: 'title-pairs', name: 'Title Pairs', sample: 'MAJESTY', bg: '#1e1b4b', fg: '#e0e7ff' },
  { id: 'buttons', name: 'Buttons', sample: 'JOIN NOW', bg: '#065f46', fg: '#ecfdf5' },
  { id: 'retro-titles', name: 'Retro Titles', sample: '80s VIBES', bg: '#701a75', fg: '#fae8ff' },
  { id: 'y2k-tech-frames', name: 'Y2K Tech Frames', sample: 'SYS.2000', bg: '#eab308', fg: '#111827' },
  { id: 'globetrotter', name: 'Globetrotter', sample: 'PARIS', bg: '#134e4a', fg: '#ccfbf1' },
  { id: 'element-layouts', name: 'Element Layouts', sample: 'FRAME', bg: '#374151', fg: '#f9fafb' },
  { id: 'monographics', name: 'Monographics', sample: 'MONO-01', bg: '#18181b', fg: '#d4d4d8' },
  { id: 'text-badge-styles', name: 'Text Badge Styles', sample: 'NEW POST', bg: '#991b1b', fg: '#ffffff' },
]

const CANVA_APPS: readonly StyleCategory[] = [
  { id: 'typestudio', name: 'TypeStudio', sample: 'TypeStudio', bg: '#f97316', fg: '#ffffff' },
  { id: 'typecraft', name: 'TypeCraft', sample: 'TypeCraft', bg: '#6d28d9', fg: '#fde047' },
  { id: 'motiontext', name: 'MotionText', sample: 'MotionText', bg: '#f59e0b', fg: '#111827' },
]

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

function HorizontalSection({
  title,
  onViewAll,
  children,
}: {
  title: string
  onViewAll?: () => void
  children: React.ReactNode
}) {
  const trackRef = useRef<HTMLDivElement>(null)
  return (
    <div className={styles.rowBlock}>
      <div className={styles.rowHead}>
        <span className={styles.rowTitle}>{title}</span>
        {onViewAll ? (
          <button type="button" className={styles.viewAllBtn} onClick={onViewAll} aria-label={`View all ${title}`} title={`View all ${title}`}>
            {ViewAllIcon}
          </button>
        ) : null}
      </div>
      <div className={styles.carouselWrap}>
        <button type="button" className={`${styles.scrollArrow} ${styles.arrowPrev}`} onClick={() => scrollTrack(trackRef.current, -1)} aria-label="Previous">
          <ChevronLeft size={14} aria-hidden="true" />
        </button>
        <div ref={trackRef} className={styles.carousel} onWheel={handleHorizontalWheel}>
          {children}
        </div>
        <button type="button" className={`${styles.scrollArrow} ${styles.arrowNext}`} onClick={() => scrollTrack(trackRef.current, 1)} aria-label="Next">
          <ChevronRight size={14} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

function TextPresetModal({ state, onClose }: { state: ModalState; onClose: () => void }) {
  const portalRoot = usePortalRoot()
  const [query, setQuery] = useState('')
  const lower = query.trim().toLowerCase()
  const filtered = useMemo(
    () => state.items.filter((it) => !lower || it.title.toLowerCase().includes(lower) || it.subtitle.toLowerCase().includes(lower)),
    [lower, state.items],
  )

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
    <div className={styles.overlay} onClick={(e) => e.target === e.currentTarget && onClose()} role="dialog" aria-modal="true" aria-label={state.title}>
      <div className={styles.modal}>
        <div className={styles.modalHead}>
          <h3 className={styles.modalTitle}>{state.title}</h3>
          <button type="button" className={styles.modalClose} onClick={onClose} aria-label="Close">
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <div className={styles.modalSearchRow}>
          <div className={styles.modalSearchWrap}>
            <LibrarySearch value={query} onChange={setQuery} placeholder={`Search ${state.title}...`} clearLabel={t.templates.clearSearch} testId="text-modal-search" />
          </div>
          <span className={styles.modalCounter}>{filtered.length}</span>
        </div>
        <div className={styles.modalGrid}>
          {filtered.length === 0 ? (
            <div className={styles.modalEmpty}>{state.emptyMessage}</div>
          ) : (
            filtered.map((item) => (
              <button
                key={item.id}
                type="button"
                className={styles.presetTile}
                style={{ background: item.bg, color: item.fg }}
                onClick={() => {
                  item.onClick?.()
                  onClose()
                }}
              >
                <span className={styles.tileSample}>{item.title}</span>
                <span className={styles.tileLabel}>{item.subtitle}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>,
    portalRoot ?? document.body,
  )
}

/** Text drawer: quick add, dynamic text, 2-level Kittl Text Styles, Canva sections, and built-in curved text, pairings & lists. */
export function TextDrawer({ close }: PanelProps) {
  const editor = useEditor()
  const [subView, setSubView] = useState<'main' | 'kittl'>('main')
  const [kittlQuery, setKittlQuery] = useState('')
  const [modal, setModal] = useState<ModalState | null>(null)
  const [recent, setRecent] = useState<PresetItem[]>([])

  // The cards preview the fonts they insert.
  useEffect(() => {
    for (const spec of Object.values(TEXT_PRESETS)) void editor.fonts.load(primaryFamily(spec.font), spec.weight)
    for (const p of PAIRINGS) {
      void editor.fonts.load(p.heading.family, p.heading.weight)
      void editor.fonts.load(p.body.family, p.body.weight)
    }
  }, [editor])

  const add = (preset: 'heading' | 'subheading' | 'body'): void => {
    void editor.insert.text(preset)
    close()
  }

  const addParagraph = async (): Promise<void> => {
    close()
    const spec = TEXT_PRESETS.body
    await editor.fonts.load(primaryFamily(spec.font), spec.weight)
    const page = editor.pageSizeOf(editor.state.activePageId)
    const at = pageCentre(editor)
    const box = createTextbox(page, at, {
      preset: 'body',
      text: 'Add a paragraph of text here to describe your design, story, or product details.',
      width: Math.round(page.width * 0.56),
    })
    await editor.insert.add([box], t.drawers.addBody)
  }

  const addPageNumber = async (): Promise<void> => {
    close()
    const doc = editor.getDocument()
    const idx = Math.max(0, doc.pages.findIndex((p) => p.id === editor.state.activePageId))
    const page = editor.pageSizeOf(editor.state.activePageId)
    const spec = TEXT_PRESETS.body
    await editor.fonts.load(primaryFamily(spec.font), spec.weight)
    const box = createTextbox(page, pageCentre(editor), {
      preset: 'body',
      text: `${idx + 1} / ${doc.pages.length}`,
      fontWeight: 600,
    })
    await editor.insert.add([box], 'Page numbers')
  }

  const addPairing = async (pairing: Pairing): Promise<void> => {
    close()
    await Promise.all([editor.fonts.load(pairing.heading.family, pairing.heading.weight), editor.fonts.load(pairing.body.family, pairing.body.weight)])
    const page = editor.pageSizeOf(editor.state.activePageId)
    const at = pageCentre(editor)
    const heading = createTextbox(page, { x: at.x, y: at.y - page.height * 0.03 }, faceOptions(pairing.heading, 'heading', t.drawers.pairingHeading))
    const body = createTextbox(page, { x: at.x, y: at.y + page.height * 0.045 }, faceOptions(pairing.body, 'body', t.drawers.pairingBody))
    await editor.insert.add([heading, body], t.history.addTextPairing)
    const label = t.drawers.pairingNames[pairing.id]
    setRecent((prev) => [
      { id: `pairing-${pairing.id}`, title: label, subtitle: 'Font pairing', bg: '#1e293b', fg: '#f8fafc', onClick: () => void addPairing(pairing) },
      ...prev.filter((x) => x.id !== `pairing-${pairing.id}`),
    ].slice(0, 8))
  }

  const list = (style: 'bullet' | 'number'): void => {
    void editor.insert.list(style)
    close()
  }
  const arc = (direction: 'up' | 'down'): void => {
    void editor.insert.curvedText(direction)
    close()
  }

  const openKittlCategory = (cat: StyleCategory): void => {
    setModal({
      title: cat.name,
      items: [],
      emptyMessage: `${cat.name} — ready for presets and text styles.`,
    })
  }

  const filteredKittl = useMemo(() => {
    const q = kittlQuery.trim().toLowerCase()
    return KITTL_CATEGORIES.filter((c) => !q || c.name.toLowerCase().includes(q))
  }, [kittlQuery])

  if (subView === 'kittl') {
    return (
      <div className={styles.stack}>
        <div className={styles.subViewHead}>
          <button type="button" className={styles.backBtn} onClick={() => setSubView('main')} data-testid="text-kittl-back">
            <ArrowLeft size={14} aria-hidden="true" />
            <span>{t.rail.text}</span>
          </button>
          <span className={styles.rowTitle}>Text Styles</span>
        </div>
        <LibrarySearch value={kittlQuery} onChange={setKittlQuery} placeholder="Search text styles..." clearLabel={t.templates.clearSearch} testId="text-kittl-search" />
        {filteredKittl.map((cat) => (
          <HorizontalSection key={cat.id} title={cat.name} onViewAll={() => openKittlCategory(cat)}>
            <button type="button" className={styles.presetTile} style={{ background: cat.bg, color: cat.fg }} onClick={() => openKittlCategory(cat)}>
              <span className={styles.tileSample}>{cat.sample}</span>
              <span className={styles.tileLabel}>{cat.name}</span>
            </button>
          </HorizontalSection>
        ))}
        {modal ? <TextPresetModal state={modal} onClose={() => setModal(null)} /> : null}
      </div>
    )
  }

  return (
    <div className={styles.stack}>
      <div className={styles.quickAdd}>
        <p className={ed.sectionTitle}>{t.drawers.addText}</p>
        <button type="button" className={ed.presetBtn} data-testid="text-preset-heading" onClick={() => add('heading')}>
          <span className={ed.presetLabel}>{t.drawers.heading}</span>
          <span className={ed.presetHeading} style={{ fontFamily: TEXT_PRESETS.heading.font }}>
            {t.drawers.addHeading}
          </span>
        </button>
        <button type="button" className={ed.presetBtn} data-testid="text-preset-subheading" onClick={() => add('subheading')}>
          <span className={ed.presetLabel}>{t.drawers.subheading}</span>
          <span className={ed.presetSub}>{t.drawers.addSubheading}</span>
        </button>
        <button type="button" className={ed.presetBtn} data-testid="text-preset-body" onClick={() => add('body')}>
          <span className={ed.presetLabel}>{t.drawers.body}</span>
          <span className={ed.presetBody}>{t.drawers.addBody}</span>
        </button>
        <button type="button" className={`${ed.presetBtn} ${styles.paraBtn}`} data-testid="text-preset-paragraph" onClick={() => void addParagraph()}>
          <span className={ed.presetBody}>Add Paragraph</span>
          <span className={styles.paraHint}>Multi-line</span>
        </button>
      </div>

      <div>
        <p className={ed.sectionTitle}>Dynamic text</p>
        <button type="button" className={styles.dynBtn} data-testid="text-dynamic-page-numbers" onClick={() => void addPageNumber()}>
          <span className={styles.dynIcon}>1/2</span>
          <span className={styles.dynMeta}>
            <span className={styles.dynTitle}>Page numbers</span>
            <span className={styles.dynSub}>Insert current page number</span>
          </span>
        </button>
      </div>

      <HorizontalSection title="Text Styles" onViewAll={() => setSubView('kittl')}>
        {KITTL_CATEGORIES.map((cat) => (
          <button key={cat.id} type="button" className={styles.presetTile} style={{ background: cat.bg, color: cat.fg }} onClick={() => openKittlCategory(cat)}>
            <span className={styles.tileSample}>{cat.sample}</span>
            <span className={styles.tileLabel}>{cat.name}</span>
          </button>
        ))}
      </HorizontalSection>

      <HorizontalSection
        title="Apps"
        onViewAll={() =>
          setModal({
            title: 'Apps',
            items: CANVA_APPS.map((a) => ({ id: a.id, title: a.name, subtitle: 'Text effect app', bg: a.bg, fg: a.fg })),
            emptyMessage: 'Text effect apps will be connected in the text effects step.',
          })
        }
      >
        {CANVA_APPS.map((app) => (
          <button
            key={app.id}
            type="button"
            className={styles.presetTile}
            style={{ background: app.bg, color: app.fg }}
            onClick={() => editor.toast(`${app.name} — ready for text effects step`, 'info')}
          >
            <span className={styles.tileSample}>{app.sample}</span>
            <span className={styles.tileLabel}>Text App</span>
          </button>
        ))}
      </HorizontalSection>

      <HorizontalSection title="Recently used">
        {recent.length === 0 ? (
          <div className={styles.emptySlot}>Recently used text styles will appear here.</div>
        ) : (
          recent.map((item) => (
            <button key={item.id} type="button" className={styles.presetTile} style={{ background: item.bg, color: item.fg }} onClick={() => item.onClick?.()}>
              <span className={styles.tileSample}>{item.title}</span>
              <span className={styles.tileLabel}>{item.subtitle}</span>
            </button>
          ))
        )}
      </HorizontalSection>

      <HorizontalSection
        title="Font combinations"
        onViewAll={() =>
          setModal({
            title: 'Font combinations',
            items: [],
            emptyMessage: 'Font combinations — ready for styled combinations data.',
          })
        }
      >
        <div className={styles.emptySlot}>Font combinations — ready for styled combinations data.</div>
      </HorizontalSection>

      <p className={ed.sectionTitle}>{t.drawers.curvedText}</p>
      <div className={ed.presetRow}>
        <button type="button" className={ed.presetBtn} data-testid="text-arc-up" onClick={() => arc('up')}>
          <span className={ed.presetLabel}>{t.drawers.arcUp}</span>
          <svg width="40" height="20" viewBox="0 0 40 20" fill="none" aria-hidden="true">
            {ARC_UP}
          </svg>
        </button>
        <button type="button" className={ed.presetBtn} data-testid="text-arc-down" onClick={() => arc('down')}>
          <span className={ed.presetLabel}>{t.drawers.arcDown}</span>
          <svg width="40" height="20" viewBox="0 0 40 20" fill="none" aria-hidden="true">
            {ARC_DOWN}
          </svg>
        </button>
      </div>

      <p className={ed.sectionTitle}>{t.drawers.pairings}</p>
      <div className={drawerStyles.pairings}>
        {PAIRINGS.map((p) => (
          <button key={p.id} type="button" className={ed.presetBtn} aria-label={t.drawers.addPairing(t.drawers.pairingNames[p.id])} data-testid={`text-pairing-${p.id}`} onClick={() => void addPairing(p)}>
            <span className={ed.presetLabel}>{t.drawers.pairingNames[p.id]}</span>
            <span className={drawerStyles.pairHead} style={{ fontFamily: fontStack(p.heading.family, p.heading.category), fontWeight: p.heading.weight, color: p.heading.color }}>
              {t.drawers.pairingHeading}
            </span>
            <span className={drawerStyles.pairBody} style={{ fontFamily: fontStack(p.body.family, p.body.category), fontWeight: p.body.weight }}>
              {t.drawers.pairingBody}
            </span>
          </button>
        ))}
      </div>

      <p className={ed.sectionTitle}>{t.drawers.lists}</p>
      <div className={ed.presetRow}>
        <button type="button" className={ed.presetBtn} data-testid="text-list-bullet" onClick={() => list('bullet')}>
          <span className={ed.presetLabel}>{t.drawers.bulleted}</span>
          <span className={drawerStyles.listGlyph} aria-hidden="true">
            • — • — • —
          </span>
        </button>
        <button type="button" className={ed.presetBtn} data-testid="text-list-number" onClick={() => list('number')}>
          <span className={ed.presetLabel}>{t.drawers.numbered}</span>
          <span className={drawerStyles.listGlyph} aria-hidden="true">
            1. 2. 3.
          </span>
        </button>
      </div>

      {modal ? <TextPresetModal state={modal} onClose={() => setModal(null)} /> : null}
    </div>
  )
}
