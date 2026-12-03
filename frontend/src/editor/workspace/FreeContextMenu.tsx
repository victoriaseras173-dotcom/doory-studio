import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { usePortalRoot } from '../context'
import styles from './FreeContextMenu.module.css'

export interface FreeContextMenuAction {
  id: string
  label: string
  shortcut?: string
  danger?: boolean
  disabled?: boolean
  onSelect: () => void
}

interface FreeContextMenuProps {
  x: number
  y: number
  items: (FreeContextMenuAction | 'sep')[]
  onClose: () => void
}

export function FreeContextMenu({ x, y, items, onClose }: FreeContextMenuProps) {
  const root = usePortalRoot()

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement)?.closest('[data-free-ctx]')) return
      onClose()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', onDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  const left = Math.min(x, window.innerWidth - 220)
  const top = Math.min(y, window.innerHeight - Math.min(360, items.length * 32 + 16))

  return createPortal(
    <div
      data-free-ctx
      className={styles.menu}
      style={{ left: Math.max(8, left), top: Math.max(8, top) }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {items.map((item, idx) =>
        item === 'sep' ? (
          <div key={`sep-${idx}`} className={styles.sep} />
        ) : (
          <button
            key={item.id}
            type="button"
            disabled={item.disabled}
            className={`${styles.item}${item.danger ? ` ${styles.danger}` : ''}`}
            onClick={() => {
              item.onSelect()
              onClose()
            }}
          >
            <span>{item.label}</span>
            {item.shortcut ? <span className={styles.shortcut}>{item.shortcut}</span> : null}
          </button>
        ),
      )}
    </div>,
    root ?? document.body,
  )
}
