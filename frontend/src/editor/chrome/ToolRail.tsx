import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useEditorState } from '../context'
import { type PanelDefinition } from '../panels/registry'
import { useVisiblePanels } from '../panels/useVisiblePanels'
import { t } from '../strings'
import { useChrome, useOpenTool } from './ChromeContext'
import styles from './ToolRail.module.css'

function RailEntry({ panel, open, onToggle }: { panel: PanelDefinition; open: boolean; onToggle: () => void }) {
  const chrome = useChrome()
  const ref = useCallback((el: HTMLButtonElement | null) => chrome.setAnchor(panel.id, el), [chrome, panel.id])
  return (
    <button
      ref={ref}
      type="button"
      className={styles.entry}
      aria-pressed={open}
      title={panel.shortcut ? `${panel.label} (${panel.shortcut})` : panel.label}
      data-testid={`ed-add-entry-${panel.id}`}
      data-tool={panel.id}
      onPointerEnter={panel.preload}
      onFocus={panel.preload}
      onClick={(e) => {
        chrome.setKeyboardOpen(e.detail === 0)
        onToggle()
      }}
    >
      <span className={styles.icon}>{panel.icon}</span>
      <span className={styles.label}>{panel.label}</span>
    </button>
  )
}

/**
 * The tools that add to the design: a rail down the left edge on wide screens, a scrolling bar along the bottom
 * below the desktop breakpoint. A tool's panel stays open beside the rail until its entry is pressed again or the
 * panel is closed, so several things can be added in a row.
 */
export function ToolRail({ edge }: { edge: 'side' | 'bottom' }) {
  const readOnly = useEditorState((s) => s.readOnly)
  const compact = useEditorState((s) => s.ui.compact)
  const visible = useVisiblePanels()
  const { openId, toggle, close } = useOpenTool()
  const [collapsed, setCollapsed] = useState(false)
  const [railVisible, setRailVisible] = useState(false)
  const [edgeVisible, setEdgeVisible] = useState(false)
  const collapseBtnRef = useRef<HTMLButtonElement>(null)
  const restoreBtnRef = useRef<HTMLButtonElement>(null)
  const tools = visible.filter((p) => p.slot !== 'end' && (!readOnly || p.readOnly))

  useEffect(() => {
    if (edge !== 'side') return
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && (e.code === 'Slash' || e.key === '/')) {
        e.preventDefault()
        setCollapsed((prev) => {
          const next = !prev
          if (next) close()
          return next
        })
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [close, edge])

  if (tools.length === 0 || compact !== (edge === 'bottom')) return null

  if (edge === 'side' && collapsed) {
    return (
      <div
        className={styles.edgeReveal}
        onMouseMove={(e) => {
          const y = Math.max(84, Math.min(window.innerHeight - 40, e.clientY))
          if (restoreBtnRef.current) restoreBtnRef.current.style.top = `${y}px`
          if (!edgeVisible) setEdgeVisible(true)
        }}
        onMouseLeave={() => setEdgeVisible(false)}
      >
        <button
          ref={restoreBtnRef}
          type="button"
          className={`${styles.restoreBtn}${edgeVisible ? ` ${styles.restoreBtnVisible}` : ''}`}
          style={{ top: '50%' }}
          onClick={() => {
            setEdgeVisible(false)
            setCollapsed(false)
          }}
          aria-label="Expand sidebar (Ctrl+/)"
          data-testid="ed-rail-restore"
        >
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    )
  }

  const showCollapse = edge === 'side' && openId === null && railVisible

  if (edge !== 'side') {
    return (
      <nav className={styles.rail} data-orientation="horizontal" aria-label={t.chrome.tools} data-testid="ed-tool-rail">
        {tools.map((p) => (
          <RailEntry key={p.id} panel={p} open={openId === p.id} onToggle={() => toggle(p.id)} />
        ))}
      </nav>
    )
  }

  return (
    <div
      className={styles.railWrap}
      onMouseMove={(e) => {
        if (openId !== null) return
        const y = Math.max(92, Math.min(window.innerHeight - 40, e.clientY))
        if (collapseBtnRef.current) collapseBtnRef.current.style.top = `${y}px`
        if (!railVisible) setRailVisible(true)
      }}
      onMouseLeave={() => setRailVisible(false)}
    >
      <nav className={styles.rail} data-orientation="vertical" aria-label={t.chrome.tools} data-testid="ed-tool-rail">
        {tools.map((p) => (
          <RailEntry key={p.id} panel={p} open={openId === p.id} onToggle={() => toggle(p.id)} />
        ))}
      </nav>
      <button
        ref={collapseBtnRef}
        type="button"
        className={`${styles.floatingCollapseBtn}${showCollapse ? ` ${styles.floatingCollapseBtnVisible}` : ''}`}
        style={{ top: 120 }}
        onClick={() => {
          setRailVisible(false)
          close()
          setCollapsed(true)
        }}
        aria-label="Collapse sidebar (Ctrl+/)"
        data-testid="ed-rail-collapse"
      >
        <ChevronLeft size={16} aria-hidden="true" />
      </button>
    </div>
  )
}
