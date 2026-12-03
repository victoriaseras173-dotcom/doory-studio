import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignStartVertical,
  ArrowDownToLine,
  ArrowUpToLine,
  Copy,
  Download,
  FlipHorizontal2,
  FlipVertical2,
  Frame,
  Group,
  Lock,
  Minus,
  Plus,
  Trash2,
  Ungroup,
  Unlock,
} from 'lucide-react'
import type { FreeCanvasItem } from '@/types/document'
import { useEditor } from '../context'
import { Tooltip } from '../ui/Tooltip'
import { downloadFreeItemsAsPng } from './freeExport'
import styles from './FreeObjectContextBar.module.css'

interface FreeObjectContextBarProps {
  items: FreeCanvasItem[]
  zoom: number
  originX: number
  originY: number
  onSelectFreeIds: (ids: string[]) => void
}

const STROKE_STEPS = [0, 2, 4, 6, 8]
const OPACITY_STEPS = [1, 0.75, 0.5, 0.25]

function toHexColor(color: string, fallback = '#d4d4d8'): string {
  if (/^#[0-9a-f]{6}$/i.test(color)) return color
  return fallback
}

export function FreeObjectContextBar({ items, zoom, originX, originY, onSelectFreeIds }: FreeObjectContextBarProps) {
  const editor = useEditor()
  if (items.length === 0) return null

  const minX = Math.min(...items.map((i) => i.x))
  const minY = Math.min(...items.map((i) => i.y))
  const maxX = Math.max(...items.map((i) => i.x + i.width))
  const centerX = ((minX + maxX) / 2) * zoom
  const single = items.length === 1 ? items[0] : null
  const allLocked = items.every((i) => i.locked)
  const hasGrouped = items.some((i) => Boolean(i.groupId))
  const topY = minY * zoom - (single && !single.locked ? 74 : 52)
  const opacity = single?.opacity ?? 1

  const alignItems = (dir: 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom') => {
    const unlocked = items.filter((i) => !i.locked)
    if (unlocked.length < 2) return
    const bMinX = Math.min(...unlocked.map((i) => i.x))
    const bMaxX = Math.max(...unlocked.map((i) => i.x + i.width))
    const bMinY = Math.min(...unlocked.map((i) => i.y))
    const bMaxY = Math.max(...unlocked.map((i) => i.y + i.height))
    const bMidX = (bMinX + bMaxX) / 2
    const bMidY = (bMinY + bMaxY) / 2
    for (const i of unlocked) {
      if (dir === 'left') editor.updateFreeObject(i.id, { x: bMinX })
      else if (dir === 'right') editor.updateFreeObject(i.id, { x: bMaxX - i.width })
      else if (dir === 'center') editor.updateFreeObject(i.id, { x: bMidX - i.width / 2 })
      else if (dir === 'top') editor.updateFreeObject(i.id, { y: bMinY })
      else if (dir === 'bottom') editor.updateFreeObject(i.id, { y: bMaxY - i.height })
      else if (dir === 'middle') editor.updateFreeObject(i.id, { y: bMidY - i.height / 2 })
    }
  }

  const cycleStrokeWidth = () => {
    if (!single) return
    const cur = single.strokeWidth ?? 2
    const idx = STROKE_STEPS.findIndex((s) => s >= cur)
    const next = STROKE_STEPS[(idx + 1) % STROKE_STEPS.length]
    editor.updateFreeObject(single.id, { strokeWidth: next })
  }

  const cycleOpacity = () => {
    const cur = opacity
    const idx = OPACITY_STEPS.findIndex((o) => Math.abs(o - cur) < 0.08)
    const next = OPACITY_STEPS[(idx + 1) % OPACITY_STEPS.length]
    for (const item of items) {
      editor.updateFreeObject(item.id, { opacity: next })
    }
  }

  return (
    <div
      className={styles.bar}
      style={{ left: centerX, top: topY }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {single && !single.locked && single.kind === 'path' ? (
        <>
          <Tooltip label="Fill color" side="top">
            <label className={styles.swatchWrap} aria-label="Fill color">
              <span
                className={styles.swatch}
                style={{
                  background: single.fill === 'none' ? 'transparent' : single.fill,
                }}
              />
              <input
                type="color"
                className={styles.colorInput}
                value={toHexColor(single.fill, '#d4d4d8')}
                onChange={(e) => editor.updateFreeObject(single.id, { fill: e.currentTarget.value }, `fill:${single.id}`)}
              />
            </label>
          </Tooltip>
          <Tooltip label={single.fill === 'none' ? 'Restore fill' : 'No fill'} side="top">
            <button
              type="button"
              className={`${styles.btn}${single.fill === 'none' ? ` ${styles.btnActive}` : ''}`}
              onClick={() =>
                editor.updateFreeObject(single.id, {
                  fill: single.fill === 'none' ? 'rgba(212, 212, 216, 0.25)' : 'none',
                })
              }
            >
              {single.fill === 'none' ? 'Empty' : 'Fill'}
            </button>
          </Tooltip>
          <Tooltip label="Stroke color" side="top">
            <label className={styles.swatchWrap} aria-label="Stroke color">
              <span className={styles.swatchRing} style={{ color: toHexColor(single.stroke, '#f4f4f5') }} />
              <input
                type="color"
                className={styles.colorInput}
                value={toHexColor(single.stroke, '#f4f4f5')}
                onChange={(e) => editor.updateFreeObject(single.id, { stroke: e.currentTarget.value }, `stroke:${single.id}`)}
              />
            </label>
          </Tooltip>
          <Tooltip label="Stroke width" side="top">
            <button type="button" className={styles.btn} onClick={cycleStrokeWidth}>
              {Math.round(single.strokeWidth)}px
            </button>
          </Tooltip>
          <span className={styles.sep} aria-hidden="true" />
        </>
      ) : null}

      {single && !single.locked && single.kind === 'text' ? (
        <>
          <Tooltip label="Text color" side="top">
            <label className={styles.swatchWrap} aria-label="Text color">
              <span className={styles.swatch} style={{ background: single.fill }} />
              <input
                type="color"
                className={styles.colorInput}
                value={toHexColor(single.fill, '#f4f4f5')}
                onChange={(e) => editor.updateFreeObject(single.id, { fill: e.currentTarget.value }, `tfill:${single.id}`)}
              />
            </label>
          </Tooltip>
          <Tooltip label="Decrease font size" side="top">
            <button
              type="button"
              className={styles.btn}
              aria-label="Decrease font size"
              onClick={() =>
                editor.updateFreeObject(single.id, { fontSize: Math.max(10, (single.fontSize ?? 24) - 4) })
              }
            >
              <Minus size={13} aria-hidden="true" />
            </button>
          </Tooltip>
          <span className={styles.btn} style={{ cursor: 'default' }}>
            {single.fontSize ?? 24}
          </span>
          <Tooltip label="Increase font size" side="top">
            <button
              type="button"
              className={styles.btn}
              aria-label="Increase font size"
              onClick={() =>
                editor.updateFreeObject(single.id, { fontSize: Math.min(200, (single.fontSize ?? 24) + 4) })
              }
            >
              <Plus size={13} aria-hidden="true" />
            </button>
          </Tooltip>
          <span className={styles.sep} aria-hidden="true" />
        </>
      ) : null}

      {single && !single.locked && single.kind !== 'text' ? (
        <>
          <Tooltip label="Flip horizontal" side="top">
            <button
              type="button"
              className={`${styles.btn}${single.flipX ? ` ${styles.btnActive}` : ''}`}
              aria-label="Flip horizontal"
              onClick={() => editor.updateFreeObject(single.id, { flipX: !single.flipX })}
            >
              <FlipHorizontal2 size={14} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label="Flip vertical" side="top">
            <button
              type="button"
              className={`${styles.btn}${single.flipY ? ` ${styles.btnActive}` : ''}`}
              aria-label="Flip vertical"
              onClick={() => editor.updateFreeObject(single.id, { flipY: !single.flipY })}
            >
              <FlipVertical2 size={14} aria-hidden="true" />
            </button>
          </Tooltip>
        </>
      ) : null}

      <Tooltip label="Opacity" side="top">
        <button type="button" className={styles.btn} onClick={cycleOpacity}>
          {Math.round(opacity * 100)}%
        </button>
      </Tooltip>

      {single ? (
        <>
          <Tooltip label="Bring to front" side="top">
            <button
              type="button"
              className={styles.btn}
              aria-label="Bring to front"
              onClick={() => editor.reorderFreeObject(single.id, 'front')}
            >
              <ArrowUpToLine size={14} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label="Send to back" side="top">
            <button
              type="button"
              className={styles.btn}
              aria-label="Send to back"
              onClick={() => editor.reorderFreeObject(single.id, 'back')}
            >
              <ArrowDownToLine size={14} aria-hidden="true" />
            </button>
          </Tooltip>
        </>
      ) : null}

      {items.length >= 2 ? (
        <>
          <Tooltip label="Align left" side="top">
            <button type="button" className={styles.btn} aria-label="Align left" onClick={() => alignItems('left')}>
              <AlignStartVertical size={14} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label="Align center" side="top">
            <button type="button" className={styles.btn} aria-label="Align center" onClick={() => alignItems('center')}>
              <AlignCenterVertical size={14} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label="Align right" side="top">
            <button type="button" className={styles.btn} aria-label="Align right" onClick={() => alignItems('right')}>
              <AlignEndVertical size={14} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label="Align top" side="top">
            <button type="button" className={styles.btn} aria-label="Align top" onClick={() => alignItems('top')}>
              <AlignStartHorizontal size={14} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label="Align middle" side="top">
            <button type="button" className={styles.btn} aria-label="Align middle" onClick={() => alignItems('middle')}>
              <AlignCenterHorizontal size={14} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label="Align bottom" side="top">
            <button type="button" className={styles.btn} aria-label="Align bottom" onClick={() => alignItems('bottom')}>
              <AlignEndHorizontal size={14} aria-hidden="true" />
            </button>
          </Tooltip>
          <span className={styles.sep} aria-hidden="true" />
          <Tooltip label={hasGrouped ? 'Ungroup' : 'Group'} shortcut={hasGrouped ? 'Ctrl+Shift+G' : 'Ctrl+G'} side="top">
            <button
              type="button"
              className={`${styles.btn}${hasGrouped ? ` ${styles.btnActive}` : ''}`}
              aria-label={hasGrouped ? 'Ungroup' : 'Group'}
              onClick={() => {
                if (hasGrouped) editor.ungroupFreeObjects(items.map((i) => i.id))
                else editor.groupFreeObjects(items.map((i) => i.id))
              }}
            >
              {hasGrouped ? <Ungroup size={14} aria-hidden="true" /> : <Group size={14} aria-hidden="true" />}
            </button>
          </Tooltip>
        </>
      ) : null}

      <Tooltip label="Frame selection" shortcut="Ctrl+Alt+G" side="top">
        <button
          type="button"
          className={styles.btn}
          aria-label="Frame selection"
          onClick={() => {
            editor.frameFreeSelection(items.map((i) => i.id), originX, originY)
            onSelectFreeIds([])
          }}
        >
          <Frame size={14} aria-hidden="true" />
        </button>
      </Tooltip>

      <Tooltip label="Export PNG" side="top">
        <button
          type="button"
          className={styles.btn}
          aria-label="Export PNG"
          onClick={() => void downloadFreeItemsAsPng(items)}
        >
          <Download size={14} aria-hidden="true" />
        </button>
      </Tooltip>

      <Tooltip label="Duplicate" shortcut="Ctrl+D" side="top">
        <button
          type="button"
          className={styles.btn}
          aria-label="Duplicate"
          onClick={() => {
            const clones = editor.duplicateFreeObjects(items.map((i) => i.id))
            if (clones.length > 0) onSelectFreeIds(clones.map((c) => c.id))
          }}
        >
          <Copy size={14} aria-hidden="true" />
        </button>
      </Tooltip>

      <Tooltip label={allLocked ? 'Unlock' : 'Lock'} side="top">
        <button
          type="button"
          className={`${styles.btn}${allLocked ? ` ${styles.btnActive}` : ''}`}
          aria-label={allLocked ? 'Unlock' : 'Lock'}
          onClick={() => {
            for (const item of items) {
              editor.updateFreeObject(item.id, { locked: !allLocked })
            }
          }}
        >
          {allLocked ? <Lock size={14} aria-hidden="true" /> : <Unlock size={14} aria-hidden="true" />}
        </button>
      </Tooltip>

      <Tooltip label="Delete" shortcut="Del" side="top">
        <button
          type="button"
          className={`${styles.btn} ${styles.btnDanger}`}
          aria-label="Delete"
          onClick={() => {
            editor.removeFreeObjects(items.map((i) => i.id))
            onSelectFreeIds([])
          }}
        >
          <Trash2 size={14} aria-hidden="true" />
        </button>
      </Tooltip>
    </div>
  )
}
