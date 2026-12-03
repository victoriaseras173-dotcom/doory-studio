import {
  ArrowBigLeft,
  ArrowBigRight,
  ArrowUpRight,
  ChevronUp,
  Circle,
  Clapperboard,
  Diamond,
  Hand,
  Hash,
  HelpCircle,
  History,
  ImagePlus,
  LayoutGrid,
  MessageCircle,
  MessageSquare,
  Minus,
  MousePointer2,
  PenTool,
  Plus,
  Redo2,
  Sparkles,
  Square,
  Star,
  StickyNote,
  Triangle,
  Type,
  Undo2,
} from 'lucide-react'
import { type ReactNode, useRef, useState } from 'react'
import { commands } from '../commands'
import { ColorTool } from '../chrome/ColorTool'
import { useOpenTool } from '../chrome/ChromeContext'
import { useEditor, useEditorState } from '../context'
import type { ToolId } from '../engine/pageCanvas'
import { isShapeToolId } from '../engine/shapePaths'
import { zoomLabel } from '../engine/zoom'
import { backgroundFill, fillToBackground } from '../panels/backgroundFill'
import { toggleNotes, useNotesOpen } from '../panels/notesVisibility'
import { t } from '../strings'
import { Menu, type MenuItem } from '../ui/Menu'
import { Popover } from '../ui/Popover'
import { Tooltip } from '../ui/Tooltip'
import { LazyTimelineHost } from './TimelineLoader'
import { toggleTimeline, useTimelineView } from './timelineVisibility'
import styles from './FloatingBottomBar.module.css'

interface FloatingBottomBarProps {
  stripOpen: boolean
  onToggleStrip: () => void
}

/** Floating bottom dock (Kittl / Figma style): tools, pages/panels, history+zoom, and history/help capsules. */
export function FloatingBottomBar({ stripOpen, onToggleStrip }: FloatingBottomBarProps) {
  const editor = useEditor()
  const tool = useEditorState((s) => s.ui.tool)
  const spaceDown = useEditorState((s) => s.ui.spaceDown)
  const effectiveTool = spaceDown ? 'hand' : tool
  const doc = useEditorState((s) => s.doc)
  const activePageId = useEditorState((s) => s.activePageId)
  const zoom = useEditorState((s) => s.zoom)
  const snapping = useEditorState((s) => s.ui.snapping)
  const hasSelection = useEditorState((s) => s.selection.ids.length > 0)
  const history = useEditorState((s) => s.history)
  const readOnly = useEditorState((s) => s.readOnly)
  const notesOpen = useNotesOpen()
  const timelineOpen = useTimelineView().open
  const { openId, toggle } = useOpenTool()
  const [aiOpen, setAiOpen] = useState(false)
  const [prompt, setPrompt] = useState('')
  const [zoomMenu, setZoomMenu] = useState(false)
  const [panelMode, setPanelMode] = useState<'timeline' | 'notes'>('timeline')
  const [panelMenu, setPanelMenu] = useState(false)
  const [frameMenu, setFrameMenu] = useState(false)
  const [navMenu, setNavMenu] = useState(false)
  const [editingZoom, setEditingZoom] = useState(false)
  const zoomAnchor = useRef<HTMLButtonElement>(null)
  const zoomInputRef = useRef<HTMLDivElement>(null)
  const panelAnchor = useRef<HTMLButtonElement>(null)
  const frameAnchor = useRef<HTMLButtonElement>(null)
  const navAnchor = useRef<HTMLButtonElement>(null)

  if (readOnly) return null

  const activePage = doc.pages.find((p) => p.id === activePageId) ?? doc.pages[0]
  const isShapeTool = isShapeToolId(tool)

  const panelMenuItems: MenuItem[] = [
    {
      id: 'timeline',
      label: timelineOpen ? t.animation.timeline.hide : t.animation.timeline.show,
      icon: <Clapperboard size={16} />,
      shortcut: 'Shift+T',
      checked: timelineOpen,
      onSelect: () => {
        setPanelMode('timeline')
        toggleTimeline(editor)
      },
    },
    {
      id: 'notes',
      label: t.notes.title,
      icon: <StickyNote size={16} />,
      shortcut: 'Shift+N',
      checked: notesOpen,
      onSelect: () => {
        setPanelMode('notes')
        toggleNotes(editor)
      },
    },
  ]

  const shapeGridItems: { id: ToolId; label: string; shortcut?: string; icon: ReactNode }[] = [
    { id: 'rect', label: 'Rectangle', shortcut: 'R', icon: <Square size={16} aria-hidden="true" /> },
    { id: 'ellipse', label: 'Ellipse', shortcut: 'O', icon: <Circle size={16} aria-hidden="true" /> },
    { id: 'diamond', label: 'Diamond', icon: <Diamond size={16} aria-hidden="true" /> },
    { id: 'triangle', label: 'Triangle', icon: <Triangle size={16} aria-hidden="true" /> },
    { id: 'star', label: 'Star', icon: <Star size={16} aria-hidden="true" /> },
    { id: 'cross', label: 'Cross', icon: <Plus size={16} aria-hidden="true" /> },
    { id: 'block-arrow-right', label: 'Right arrow', icon: <ArrowBigRight size={16} aria-hidden="true" /> },
    { id: 'bubble', label: 'Speech bubble', icon: <MessageCircle size={16} aria-hidden="true" /> },
    { id: 'line', label: 'Line', shortcut: 'L', icon: <Minus size={16} aria-hidden="true" /> },
    { id: 'arrow', label: 'Arrow', shortcut: 'Shift+L', icon: <ArrowUpRight size={16} aria-hidden="true" /> },
    { id: 'block-arrow-left', label: 'Left arrow', icon: <ArrowBigLeft size={16} aria-hidden="true" /> },
    { id: 'frame', label: 'Draw custom Artboard', shortcut: 'F', icon: <Hash size={16} aria-hidden="true" /> },
  ]
  const activeShapeItem = shapeGridItems.find((item) => item.id === tool) ?? shapeGridItems[0]

  const navMenuItems: MenuItem[] = [
    {
      id: 'nav-move',
      label: 'Move',
      icon: <MousePointer2 size={15} />,
      shortcut: 'V',
      onSelect: () => editor.setTool('select'),
    },
    {
      id: 'nav-hand',
      label: 'Hand',
      icon: <Hand size={15} />,
      shortcut: 'H / Space',
      onSelect: () => editor.setTool('hand'),
    },
  ]

  const zoomMenuItems: MenuItem[] = [
    { id: 'zoom-in', label: t.workspace.zoomIn, shortcut: 'Mod+=', onSelect: () => editor.view.zoomIn() },
    { id: 'zoom-out', label: t.workspace.zoomOut, shortcut: 'Mod+-', onSelect: () => editor.view.zoomOut() },
    { id: 'z50', label: 'Zoom to 50%', onSelect: () => editor.view.setZoom(0.5) },
    { id: 'z100', label: 'Zoom to 100%', shortcut: 'Shift+0', onSelect: () => editor.view.setZoom(1) },
    { id: 'z200', label: 'Zoom to 200%', onSelect: () => editor.view.setZoom(2) },
    { id: 'sep1', separator: true },
    {
      id: 'fit-page',
      label: 'Zoom to fit project',
      shortcut: 'Shift+1',
      onSelect: () => {
        editor.view.fit('fit-page')
        const targetId = activePageId || doc.pages[0]?.id
        if (targetId) editor.view.scrollToPage(targetId)
      },
    },
    { id: 'fit-width', label: t.workspace.fitWidth, onSelect: () => editor.view.fit('fit-width') },
    {
      id: 'fit-selection',
      label: 'Zoom to fit selection',
      shortcut: 'Shift+2',
      disabled: !hasSelection && !activePageId,
      onSelect: () => {
        editor.view.fit('fit-page')
        if (activePageId) editor.view.scrollToPage(activePageId)
      },
    },
    { id: 'sep2', separator: true },
    { id: 'snap', label: 'Snap to grid', toggle: true, checked: snapping, onSelect: () => editor.patchUi({ snapping: !snapping }) },
  ]

  const submitPrompt = (e: React.FormEvent) => {
    e.preventDefault()
    if (!prompt.trim()) return
    editor.toast('AI Prompt — ready for AI generation step', 'info')
    setPrompt('')
  }

  return (
    <div className={styles.dock} data-testid="ed-floating-bottom-bar">
      {aiOpen ? (
        <form className={styles.promptBar} onSubmit={submitPrompt}>
          <Sparkles size={15} aria-hidden="true" />
          <input
            type="text"
            className={styles.promptInput}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe what you want to create..."
            aria-label="AI prompt"
          />
          <button type="submit" className={styles.btn} aria-label="Generate" title="Generate">
            <Plus size={15} aria-hidden="true" />
          </button>
        </form>
      ) : null}

      <div className={styles.row}>
        {/* Capsule 1: Canvas & Drawing Tools */}
        <div className={styles.capsule} role="toolbar" aria-label="Canvas tools">
          <div className={styles.splitWrap}>
            <button
              type="button"
              className={`${styles.btn}${effectiveTool === 'select' || effectiveTool === 'hand' ? ` ${styles.btnActive}` : ''}`}
              onClick={() => editor.setTool(effectiveTool === 'hand' ? 'hand' : 'select')}
              aria-label={effectiveTool === 'hand' ? t.cmd.toolHand : t.cmd.toolSelect}
              title={effectiveTool === 'hand' ? `${t.cmd.toolHand} (H / Hold Space)` : `${t.cmd.toolSelect} (V)`}
            >
              {effectiveTool === 'hand' ? <Hand size={16} aria-hidden="true" /> : <MousePointer2 size={16} aria-hidden="true" />}
            </button>
            <button
              ref={navAnchor}
              type="button"
              className={styles.splitArrow}
              onClick={() => setNavMenu((v) => !v)}
              aria-label="Move or Hand tool"
              aria-expanded={navMenu}
              title="Move (V) / Hand (H)"
            >
              <ChevronUp size={10} aria-hidden="true" />
            </button>
          </div>
          {navMenu ? <Menu label="Navigation tools" items={navMenuItems} anchorRef={navAnchor} compact align="center" onClose={() => setNavMenu(false)} /> : null}
          <span className={styles.sep} aria-hidden="true" />
          <Tooltip label={t.rail.image} side="top">
            <button
              type="button"
              className={`${styles.btn}${openId === 'image' ? ` ${styles.btnActive}` : ''}`}
              onClick={() => toggle('image')}
              aria-label={t.rail.image}
            >
              <ImagePlus size={16} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label={t.rail.text} shortcut="T" side="top">
            <button
              type="button"
              className={`${styles.btn}${tool === 'text' ? ` ${styles.btnActive}` : ''}`}
              onClick={() => editor.setTool('text')}
              aria-label={t.rail.text}
            >
              <Type size={16} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label="Add Artboard" shortcut="A" side="top">
            <button
              type="button"
              className={styles.btn}
              onClick={() =>
                editor.pages.add(
                  undefined,
                  doc.width > 4000 || doc.height > 4000 ? { width: 1080, height: 1080 } : undefined,
                )
              }
              aria-label="Add Artboard"
            >
              <Hash size={16} aria-hidden="true" />
            </button>
          </Tooltip>
          <div className={styles.splitWrap}>
            <Tooltip label={activeShapeItem.label} shortcut={activeShapeItem.shortcut} side="top">
              <button
                type="button"
                className={`${styles.btn}${tool === 'frame' || isShapeTool ? ` ${styles.btnActive}` : ''}`}
                onClick={() => editor.setTool(tool === 'frame' || isShapeTool ? 'select' : activeShapeItem.id)}
                aria-label={activeShapeItem.label}
              >
                {activeShapeItem.icon}
              </button>
            </Tooltip>
            <button
              ref={frameAnchor}
              type="button"
              className={styles.splitArrow}
              onClick={() => setFrameMenu((v) => !v)}
              aria-label="Shapes"
              aria-expanded={frameMenu}
            >
              <ChevronUp size={10} aria-hidden="true" />
            </button>
          </div>
          <Popover
            open={frameMenu}
            onClose={() => setFrameMenu(false)}
            anchorRef={frameAnchor}
            placement="top"
            gap={16}
            label="Shapes"
            variant="plain"
          >
            <div className={styles.shapeGrid}>
              {shapeGridItems.map((item) => (
                <Tooltip key={item.id} label={item.label} shortcut={item.shortcut} side="top">
                  <button
                    type="button"
                    className={`${styles.shapeGridBtn}${tool === item.id ? ` ${styles.shapeGridBtnActive}` : ''}`}
                    aria-label={item.label}
                    onClick={() => {
                      editor.setTool(item.id)
                      setFrameMenu(false)
                    }}
                  >
                    {item.icon}
                  </button>
                </Tooltip>
              ))}
            </div>
          </Popover>
          <Tooltip label="Pen tool" shortcut="P" side="top">
            <button
              type="button"
              className={`${styles.btn}${tool === 'pen' ? ` ${styles.btnActive}` : ''}`}
              onClick={() => editor.setTool(tool === 'pen' ? 'select' : 'pen')}
              aria-label="Pen tool"
            >
              <PenTool size={16} aria-hidden="true" />
            </button>
          </Tooltip>
          <span className={styles.sep} aria-hidden="true" />
          <Tooltip label={t.rail.comments} side="top">
            <button
              type="button"
              className={`${styles.btn}${openId === 'comments' ? ` ${styles.btnActive}` : ''}`}
              onClick={() => toggle('comments')}
              aria-label={t.rail.comments}
            >
              <MessageSquare size={16} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label="AI Prompt" side="top">
            <button
              type="button"
              className={`${styles.btn}${aiOpen ? ` ${styles.btnActive}` : ''}`}
              onClick={() => setAiOpen((v) => !v)}
              aria-label="AI Prompt"
            >
              <Sparkles size={16} aria-hidden="true" />
            </button>
          </Tooltip>
        </div>

        {/* Capsule 2: Pages Strip, Page Navigation, and Combined Timeline/Notes */}
        <div className={styles.capsule} role="group" aria-label={t.pagesPill.group} data-testid="ed-pages-pill">
          <Tooltip label={stripOpen ? t.pagesPill.hide : t.pagesPill.toggle} side="top">
            <button
              type="button"
              className={`${styles.btn}${stripOpen ? ` ${styles.btnActive}` : ''}`}
              onClick={onToggleStrip}
              aria-label={stripOpen ? t.pagesPill.hide : t.pagesPill.toggle}
              aria-pressed={stripOpen}
              data-testid="ed-pages-toggle"
            >
              <LayoutGrid size={15} aria-hidden="true" />
            </button>
          </Tooltip>
          {activePage ? (
            <ColorTool
              label={t.panels.pageBackground}
              value={backgroundFill(activePage.background)}
              allowGradient
              testId="ed-page-bg"
              onChange={(f, key) => editor.pages.setBackground(activePage.id, fillToBackground(f), key ?? 'bg-fill')}
            />
          ) : null}
          <span className={styles.sep} aria-hidden="true" />
          <div className={styles.splitWrap}>
            <Tooltip label={panelMode === 'timeline' ? t.animation.timeline.show : t.notes.title} shortcut={panelMode === 'timeline' ? 'Shift+T' : 'Shift+N'} side="top">
              <button
                type="button"
                className={`${styles.btn}${(panelMode === 'timeline' ? timelineOpen : notesOpen) ? ` ${styles.btnActive}` : ''}`}
                onPointerEnter={() => void LazyTimelineHost.preload()}
                onClick={() => (panelMode === 'timeline' ? toggleTimeline(editor) : toggleNotes(editor))}
                aria-label={panelMode === 'timeline' ? t.animation.timeline.show : t.notes.title}
                data-testid={panelMode === 'timeline' ? 'ed-timeline-toggle' : 'ed-notes-toggle'}
              >
                {panelMode === 'timeline' ? <Clapperboard size={15} aria-hidden="true" /> : <StickyNote size={15} aria-hidden="true" />}
              </button>
            </Tooltip>
            <button
              ref={panelAnchor}
              type="button"
              className={styles.splitArrow}
              aria-haspopup="menu"
              aria-expanded={panelMenu}
              onClick={() => setPanelMenu((m) => !m)}
              aria-label="Timeline or Notes"
              title="Timeline / Notes"
            >
              <ChevronUp size={12} aria-hidden="true" />
            </button>
            {panelMenu ? <Menu label="Timeline / Notes" items={panelMenuItems} anchorRef={panelAnchor} onClose={() => setPanelMenu(false)} /> : null}
          </div>
        </div>

        {/* Capsule 3: Undo/Redo + Zoom */}
        <div className={styles.capsule} role="toolbar" aria-label="History and zoom">
          <Tooltip label="Undo" shortcut="Mod+Z" side="top">
            <button
              type="button"
              className={styles.btn}
              disabled={!history.canUndo}
              onClick={() => void editor.undo()}
              aria-label="Undo"
            >
              <Undo2 size={15} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label="Redo" shortcut="Mod+X" side="top">
            <button
              type="button"
              className={styles.btn}
              disabled={!history.canRedo}
              onClick={() => void editor.redo()}
              aria-label="Redo"
            >
              <Redo2 size={15} aria-hidden="true" />
            </button>
          </Tooltip>
          <span className={styles.sep} aria-hidden="true" />
          {editingZoom ? (
            <div ref={zoomInputRef} className={styles.zoomInputWrap}>
              <input
                type="text"
                autoFocus
                className={styles.zoomInput}
                defaultValue={String(Math.round(zoom * 100))}
                aria-label={t.workspace.zoomLevel}
                onBlur={(e) => {
                  const parsed = Number.parseFloat(e.currentTarget.value.replace('%', '').trim())
                  if (Number.isFinite(parsed) && parsed > 0) editor.view.setZoom(parsed / 100)
                  setEditingZoom(false)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.currentTarget.blur()
                    setZoomMenu(false)
                  }
                  if (e.key === 'Escape') {
                    setEditingZoom(false)
                    setZoomMenu(false)
                  }
                }}
              />
              <span className={styles.zoomSuffix}>%</span>
            </div>
          ) : (
            <button
              ref={zoomAnchor}
              type="button"
              className={styles.zoomPct}
              aria-haspopup="menu"
              aria-expanded={zoomMenu}
              onClick={() => {
                setEditingZoom(true)
                setZoomMenu(true)
              }}
              aria-label={`${t.workspace.zoomLevel}: ${zoomLabel(zoom)}`}
              title={t.workspace.zoomLevel}
            >
              {zoomLabel(zoom)}
            </button>
          )}
          {zoomMenu ? (
            <Menu
              label={t.workspace.zoomLevel}
              items={zoomMenuItems}
              anchorRef={editingZoom ? zoomInputRef : zoomAnchor}
              autoFocus={false}
              align="center"
              compact
              closeOnSelect={false}
              onClose={() => {
                setZoomMenu(false)
                setEditingZoom(false)
              }}
            />
          ) : null}
        </div>

        {/* Capsule 4: Version History & Shortcuts */}
        <div className={styles.capsule} role="toolbar" aria-label="History and help">
          <Tooltip label="Version history" side="top">
            <button
              type="button"
              className={styles.btn}
              onClick={() => void commands.get('file.history')?.run(editor)}
              aria-label="Version history"
            >
              <History size={15} aria-hidden="true" />
            </button>
          </Tooltip>
          <Tooltip label={t.cmd.fileShortcuts} shortcut="?" side="top">
            <button
              type="button"
              className={styles.btn}
              onClick={() => editor.openDialog('shortcuts')}
              aria-label={t.cmd.fileShortcuts}
            >
              <HelpCircle size={15} aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
      </div>
    </div>
  )
}
