import { commands, isCommandEnabled } from './commands'
import type { EditorEngine } from './engine/editor'
import { canFitKind } from './engine/api/arrange'
import type { SelectionState } from './store/editorStore'
import { t } from './strings'
import type { MenuItem } from './ui/Menu'

function itemFor(editor: EditorEngine, id: string, label?: string): MenuItem | null {
  const cmd = commands.get(id)
  if (!cmd) return null
  return {
    id,
    label: label ?? cmd.label,
    icon: cmd.icon,
    shortcut: cmd.shortcut,
    disabled: !isCommandEnabled(cmd, { editor, state: editor.state }),
    onSelect: () => void cmd.run(editor),
  }
}

/** Build the actions shared by the canvas context menu and the top bar Edit menu. */
export function contextMenuItems(editor: EditorEngine, selection: SelectionState, includePageActions = true): MenuItem[] {
  const sep = (id: string): MenuItem => ({ id, separator: true })
  const pick = (...ids: string[]): MenuItem[] => ids.map((id) => itemFor(editor, id)).filter((i): i is MenuItem => !!i)
  if (selection.ids.length === 0) {
    const menu = editor.state.ui.contextMenu
    if (includePageActions && menu && !menu.pageId) {
      return [
        {
          id: 'canvas.addArtboardHere',
          label: 'Add Artboard here',
          onSelect: () => {
            const w = editor.state.doc.width || 1080
            const h = editor.state.doc.height || 1080
            const pos =
              menu.canvasX !== undefined && menu.canvasY !== undefined
                ? { x: menu.canvasX - w / 2, y: menu.canvasY - h / 2 }
                : undefined
            editor.pages.add(undefined, { width: w, height: h }, pos)
          },
        },
        ...pick('edit.paste'),
        sep('s1'),
        ...pick('view.fit', 'view.actual'),
        {
          id: 'view.toggleGridMenu',
          label: editor.state.ui.snapping ? 'Hide Grid' : 'Show Grid',
          onSelect: () => editor.patchUi({ snapping: !editor.state.ui.snapping }),
        },
        sep('s2'),
        ...pick('edit.selectAll'),
      ]
    }
    if (includePageActions && menu?.pageId) {
      const targetPageId = menu.pageId
      const targetPage = editor.state.doc.pages.find((p) => p.id === targetPageId)
      const targetSize = targetPage ? editor.pageSizeOf(targetPageId) : null
      return [
        ...pick('edit.paste', 'edit.selectAll'),
        sep('s1'),
        ...(targetSize
          ? [
              {
                id: 'page.swapMenu',
                label: 'Swap orientation',
                disabled: Boolean(targetPage?.locked),
                onSelect: () => editor.pages.setSize(targetPageId, targetSize.height, targetSize.width, 'keep'),
              },
            ]
          : []),
        {
          id: 'page.lockMenu',
          label: targetPage?.locked ? 'Unlock Artboard' : 'Lock Artboard',
          onSelect: () => {
            const doc = editor.getDocument()
            editor.applyDocument(
              { ...doc, pages: doc.pages.map((p) => (p.id === targetPageId ? { ...p, locked: !targetPage?.locked } : p)) },
              { label: targetPage?.locked ? 'Unlock Artboard' : 'Lock Artboard' },
            )
          },
        },
        {
          id: 'page.duplicateMenu',
          label: t.workspace.duplicatePage,
          onSelect: () => editor.pages.duplicate(targetPageId),
        },
        {
          id: 'page.deleteMenu',
          label: t.workspace.deletePage,
          onSelect: () => editor.pages.remove(targetPageId),
        },
        ...pick('page.add'),
        sep('s2'),
        ...pick('view.fit', 'file.resize'),
        {
          id: 'page.exportMenu',
          label: 'Export Artboard',
          onSelect: () => editor.openDialog('download'),
        },
      ]
    }
    return [...pick('edit.paste', 'edit.selectAll'), ...(includePageActions ? [sep('s1'), ...pick('page.add', 'file.resize')] : [])]
  }
  const lockLabel = selection.locked ? t.menuMisc.unlock : t.menuMisc.lock
  const list: MenuItem[] = [...pick('edit.cut', 'edit.copy', 'edit.paste', 'edit.duplicate', 'edit.delete'), sep('s1'), ...pick('arrange.front', 'arrange.forward', 'arrange.backward', 'arrange.back'), sep('s2')]
  if (selection.ids.length > 1) list.push(...pick('edit.group'))
  if (selection.kinds.includes('group') && selection.ids.length === 1) list.push(...pick('edit.ungroup'))
  if (selection.ids.length === 1 && includePageActions) {
    const pid = editor.state.activePageId
    const pg = editor.state.doc.pages.find((p) => p.id === pid)
    list.push(sep('s_free'), {
      id: 'arrange.moveToFree',
      label: 'Move to Free Canvas',
      onSelect: () => {
        const px = typeof pg?.x === 'number' ? pg.x : 0
        const py = typeof pg?.y === 'number' ? pg.y : 0
        const pw = pg?.width ?? 1080
        editor.extractObjectToFree(pid, selection.ids[0], { x: 25000 + px + pw + 40, y: 25000 + py })
      },
    })
  }
  const lock = itemFor(editor, 'edit.lock', lockLabel)
  if (lock) list.push(lock)
  if (selection.ids.length === 1 && canFitKind(selection.kinds[0])) list.push(...pick('arrange.fitToPage'))
  if (selection.ids.length === 1 && selection.kinds[0] === 'image') list.push(sep('s3'), ...pick('image.replace', 'image.crop'))
  else if (selection.ids.length === 1 && selection.kinds[0] === 'placeholder') list.push(sep('s3'), ...pick('image.replace'))
  else if (selection.ids.length === 1 && selection.kinds[0] === 'video') list.push(sep('s3'), ...pick('image.crop', 'video.split', 'video.replace', 'video.blurredBackground', 'video.detachAudio', 'video.background'))
  return list
}
