import { type ReactNode, type RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { usePortalRoot } from '../context'
import { formatShortcut } from '../shortcuts'
import styles from './Menu.module.css'

export interface MenuItem {
  id: string
  label?: string
  icon?: ReactNode
  shortcut?: string
  /** Muted note at the right edge (format hints such as "Smaller", "Transparent"). */
  hint?: string
  onSelect?: () => void
  disabled?: boolean
  /** Shows a check mark (toggle items). */
  checked?: boolean
  /** Shows a pill toggle switch on the right instead of a left check mark. */
  toggle?: boolean
  danger?: boolean
  separator?: boolean
  /** A small label over the items that follow it (not focusable). */
  heading?: boolean
  /** A tile: the label over the hint, in a grid of three with the tiles next to it. */
  tile?: boolean
  /** A highlighted row with this short badge at the start (a file type), the hint under the label and the icon at the end. */
  feature?: string
  /** Submenu items (Kittl-style nested View > menu). */
  children?: MenuItem[]
}

interface MenuProps {
  items: MenuItem[]
  label: string
  /** Screen position (context menu) or an anchor element (dropdown). */
  at?: { x: number; y: number }
  anchorRef?: RefObject<HTMLElement | null>
  onClose: () => void
  /** Extra class for the panel (a wider menu). */
  className?: string
  /** Set false when the anchor itself is an inline input that should keep focus. */
  autoFocus?: boolean
  /** Horizontal alignment relative to anchorRef. */
  align?: 'start' | 'center'
  /** Compact Recraft-style sizing. */
  compact?: boolean
  /** Set false to keep the menu open after selecting an item (e.g. Zoom menu). */
  closeOnSelect?: boolean
}

/** Keyboard-navigable menu (arrow keys, Home/End, Enter, Escape). */
export function Menu({ items, label, at, anchorRef, onClose, className, autoFocus = true, align = 'start', compact = false, closeOnSelect = true }: MenuProps) {
  const root = usePortalRoot()
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const [sub, setSub] = useState<{ item: MenuItem; x: number; y: number } | null>(null)

  useLayoutEffect(() => {
    const panel = ref.current
    if (!panel) return
    const r = panel.getBoundingClientRect()
    let left = at?.x ?? 0
    let top = at?.y ?? 0
    if (anchorRef?.current) {
      const a = anchorRef.current.getBoundingClientRect()
      left = align === 'center' ? a.left + a.width / 2 - r.width / 2 : a.left
      top = a.bottom + 6
      if (top + r.height + 8 > window.innerHeight && a.top - r.height - 16 >= 8) {
        top = a.top - r.height - 16
      }
    }
    left = Math.max(8, Math.min(left, window.innerWidth - r.width - 8))
    top = Math.max(8, Math.min(top, window.innerHeight - r.height - 8))
    setPos({ left, top })
  }, [at, anchorRef, items.length, align])

  useEffect(() => {
    if (autoFocus) ref.current?.querySelector<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])')?.focus({ preventScroll: true })
    const onDown = (e: PointerEvent): void => {
      const target = e.target as Node
      if (
        ref.current?.contains(target) ||
        anchorRef?.current?.contains(target) ||
        (target instanceof Element && target.closest('[role="menu"]'))
      ) {
        return
      }
      onClose()
    }
    // Escape closes the menu even when focus is still on the control that opened it.
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || e.defaultPrevented || ref.current?.contains(document.activeElement)) return
      e.stopPropagation()
      onClose()
      anchorRef?.current?.focus()
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [onClose, anchorRef, autoFocus])

  const move = (dir: 1 | -1 | 'first' | 'last'): void => {
    const nodes = [...(ref.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? [])]
    if (nodes.length === 0) return
    const current = nodes.indexOf(document.activeElement as HTMLElement)
    let next = 0
    if (dir === 'first') next = 0
    else if (dir === 'last') next = nodes.length - 1
    else next = (current + dir + nodes.length) % nodes.length
    nodes[next].focus()
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault()
        move(1)
        break
      case 'ArrowUp':
        e.preventDefault()
        move(-1)
        break
      case 'Home':
        e.preventDefault()
        move('first')
        break
      case 'End':
        e.preventDefault()
        move('last')
        break
      case 'Escape':
      case 'Tab':
        e.preventDefault()
        onClose()
        anchorRef?.current?.focus()
        break
    }
  }

  if (!root) return null
  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={label}
      className={`${styles.menu} ${compact ? styles.compact : ''} ${className ?? ''}`}
      style={{ left: pos?.left ?? 0, top: pos?.top ?? 0, opacity: pos ? undefined : 0 }}
      onKeyDown={onKeyDown}
    >
      {groupTiles(items).map((entry) =>
        Array.isArray(entry) ? (
          <div key={entry[0].id} className={styles.tiles}>
            {entry.map((item) => renderItem(item, onClose, closeOnSelect, setSub))}
          </div>
        ) : entry.separator ? (
          <div key={entry.id} role="separator" className={styles.sep} />
        ) : entry.heading ? (
          <div key={entry.id} role="presentation" className={styles.heading}>
            {entry.label}
          </div>
        ) : (
          renderItem(entry, onClose, closeOnSelect, setSub)
        ),
      )}
      {sub?.item.children ? (
        <Menu
          label={sub.item.label ?? ''}
          items={sub.item.children}
          at={{ x: sub.x, y: sub.y }}
          compact={compact}
          closeOnSelect={closeOnSelect}
          onClose={() => {
            setSub(null)
            onClose()
          }}
        />
      ) : null}
    </div>,
    root,
  )
}

/** Runs of tiles become one group, drawn as a grid. */
function groupTiles(items: MenuItem[]): (MenuItem | MenuItem[])[] {
  const out: (MenuItem | MenuItem[])[] = []
  for (const item of items) {
    const last = out[out.length - 1]
    if (item.tile && Array.isArray(last)) last.push(item)
    else out.push(item.tile ? [item] : item)
  }
  return out
}

function renderItem(
  item: MenuItem,
  onClose: () => void,
  closeOnSelect: boolean,
  setSub: (s: { item: MenuItem; x: number; y: number } | null) => void,
) {
  const className = item.tile ? styles.tile : item.feature !== undefined ? `${styles.item} ${styles.feature}` : `${styles.item} ${item.danger ? styles.danger : ''}`
  const hasChildren = !!item.children?.length
  return (
    <button
      key={item.id}
      type="button"
      role={item.checked !== undefined ? 'menuitemcheckbox' : 'menuitem'}
      aria-checked={item.checked}
      aria-disabled={item.disabled || undefined}
      aria-haspopup={hasChildren ? 'menu' : undefined}
      tabIndex={-1}
      className={className}
      data-item={item.id}
      onPointerEnter={(e) => {
        if (hasChildren) {
          const r = e.currentTarget.getBoundingClientRect()
          setSub({ item, x: r.right + 4, y: r.top - 4 })
        } else {
          setSub(null)
        }
      }}
      onClick={(e) => {
        if (item.disabled) return
        if (hasChildren) {
          const r = e.currentTarget.getBoundingClientRect()
          setSub({ item, x: r.right + 4, y: r.top - 4 })
          return
        }
        if (closeOnSelect) onClose()
        item.onSelect?.()
      }}
    >
      {item.tile ? (
        <>
          <span className={styles.tileLabel}>{item.label}</span>
          {item.hint ? <span className={styles.tileHint}>{item.hint}</span> : null}
        </>
      ) : item.feature !== undefined ? (
        <>
          <span className={styles.badge} aria-hidden="true">
            {item.feature}
          </span>
          <span className={styles.featureText}>
            <span className={styles.featureLabel}>{item.label}</span>
            {item.hint ? <span className={styles.featureHint}>{item.hint}</span> : null}
          </span>
          {item.icon ? <span className={styles.icon}>{item.icon}</span> : null}
        </>
      ) : (
        <>
          {!item.toggle && (item.checked || item.icon) ? <span className={styles.icon}>{item.checked ? <CheckMark /> : item.icon}</span> : null}
          <span className={styles.label}>{item.label}</span>
          {item.hint ? <span className={styles.hint}>{item.hint}</span> : null}
          {item.shortcut ? <kbd className={styles.kbd}>{formatShortcut(item.shortcut)}</kbd> : null}
          {item.toggle ? (
            <span className={styles.toggleTrack} data-on={item.checked ? 'true' : undefined} aria-hidden="true">
              <span className={styles.toggleKnob} />
            </span>
          ) : null}
          {hasChildren ? <span className={styles.kbd}>›</span> : null}
        </>
      )}
    </button>
  )
}

function CheckMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="m5 12.5 4.5 4.5L19 7.5" />
    </svg>
  )
}
