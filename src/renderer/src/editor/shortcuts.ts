import { deleteClips, jumpTarget, projectDuration, setInPoint, setOutPoint, splitAt, toggleMarker } from '@shared/project/timeline'
import { copyClips, duplicateClips, pasteClips, type ClipboardData, type PasteResult } from '@shared/project/clipboard'
import type { Project } from '@shared/project/types'
import { matchShortcut } from '@shared/shortcuts'
import { openExportDialog, useExportDialog } from './ExportDialog'
import { openSettings, useSettingsDialog } from '../settings/settings-store'
import { closeBeatTool, openBeatTool, useBeatTool } from './beat-tool'
import { closeSilenceTool, openSilenceTool, useSilenceTool } from './silence-tool'
import { deleteSelectedKeyframe } from './keyframe-actions'
import { deleteTransition } from './transition-actions'
import { openShortcuts, useShortcutsDialog } from './ShortcutsDialog'
import { fitView, setRate, useEditor } from './store'
import { shownBeatPoints } from './beats-store'
import { openNewProjectDialog, useNewProjectDialog } from '../launcher/editor-side'
import { askOpen } from '../ui/AskDialog'
import { useLayout } from './layout-store'
import { toast } from './toast'
import { openSearch, useSearch } from './search-store'
import { tr } from '../i18n'

/**
 * Befehle des Editors (Tasten und Menü). Welche Taste zu welchem Befehl gehört,
 * steht an einer Stelle: `src/shared/shortcuts.ts` (auch für Menü und Übersicht).
 */

/** Zwischenablage für Clips (bleibt beim Wechsel in ein anderes Projekt erhalten). */
let clipboard: ClipboardData | null = null
export const hasClipboard = (): boolean => clipboard !== null

/** Steht die Schreibmarke in einem Textfeld? Dann gehören Kopieren/Einfügen dem Textfeld. */
function typingTarget(el: Element | null): boolean {
  if (!el) return false
  const h = el as HTMLElement
  if (h.tagName === 'INPUT') return !['range', 'checkbox', 'radio', 'button', 'color'].includes((h as HTMLInputElement).type)
  return h.tagName === 'TEXTAREA' || h.isContentEditable
}

/** Eingefügte Clips auswählen: alle IDs, die vorher nicht da waren. */
function pasteAndSelect(label: string, run: (p: Project) => PasteResult): void {
  const s = useEditor.getState()
  let ids: string[] = []
  s.exec({
    label,
    run: (p) => {
      const r = run(p)
      ids = r.ids
      return r.project
    }
  })
  if (!ids.length) return
  useEditor.getState().select(ids)
  // Dateien aus einem anderen Projekt: Vorschaubilder & Co. vorbereiten
  const fresh = useEditor.getState().project.media.filter((m) => !s.project.media.some((x) => x.id === m.id))
  if (fresh.length) void window.veyra.mediaPrepare(fresh)
}

export function pasteAt(time: number, trackId?: string): void {
  const data = clipboard
  if (data) pasteAndSelect(data.clips.length > 1 ? tr('Clips einfügen') : tr('Clip einfügen'), (p) => pasteClips(p, data, time, trackId))
}

export function runCommand(command: string): void {
  const s = useEditor.getState()
  const t = s.playhead
  switch (command) {
    case 'new':
      return openNewProjectDialog()
    case 'open':
      return void s.openProject()
    case 'save':
      return void s.save()
    case 'saveAs':
      return void s.saveAs()
    case 'import':
      return void window.veyra.pickMedia().then((paths) => s.importPaths(paths))
    case 'export':
      setRate(0)
      return openExportDialog()
    case 'settings':
      return openSettings()
    case 'shortcuts':
      return openShortcuts()
    case 'search':
      setRate(0)
      return openSearch()
    case 'silence':
      if (useSilenceTool.getState().open) return closeSilenceTool()
      closeBeatTool()
      return openSilenceTool()
    case 'beatSync':
      return useBeatTool.getState().open ? closeBeatTool() : openBeatTool()
    case 'undo':
      return s.undo()
    case 'redo':
      return s.redo()
    case 'split':
      return s.exec({ label: tr('Clip teilen'), run: (p) => splitAt(p, t, s.selection) })
    case 'delete':
      if (s.transitionSel) return deleteTransition(s.transitionSel)
      if (s.keyframeSel) return deleteSelectedKeyframe()
      return deleteWithUndoHint(s.selection)
    case 'copy':
    case 'cut': {
      if (typingTarget(document.activeElement)) return void document.execCommand(command)
      const data = copyClips(s.project, s.selection)
      if (!data) return
      clipboard = data
      if (command === 'cut') s.exec({ label: s.selection.length > 1 ? tr('Clips ausschneiden') : tr('Clip ausschneiden'), run: (p) => deleteClips(p, s.selection) })
      return
    }
    case 'paste': {
      if (typingTarget(document.activeElement)) return void document.execCommand('paste')
      return pasteAt(t)
    }
    case 'duplicate':
      if (!s.selection.length) return
      return pasteAndSelect(s.selection.length > 1 ? tr('Clips verdoppeln') : tr('Clip verdoppeln'), (p) => duplicateClips(p, s.selection))
    case 'selectAll': {
      if (typingTarget(document.activeElement)) return void document.execCommand('selectAll')
      const locked = new Set(s.project.tracks.filter((tr) => tr.locked).map((tr) => tr.id))
      return s.select(s.project.clips.filter((c) => !locked.has(c.trackId)).map((c) => c.id))
    }
    case 'marker': {
      const has = s.project.markers.some((m) => Math.abs(m.time - t) < 0.5 / s.project.settings.fps)
      return s.exec({ label: has ? tr('Marker entfernen') : tr('Marker setzen'), run: (p) => toggleMarker(p, t) })
    }
    case 'prevPoint':
    case 'nextPoint': {
      setRate(0)
      const target = jumpTarget(s.project, useEditor.getState().playhead, command === 'nextPoint' ? 1 : -1, shownBeatPoints(s.project))
      if (target !== null) s.setPlayhead(target)
      return
    }
    case 'in':
      return s.exec({ label: tr('In-Punkt setzen'), run: (p) => setInPoint(p, t) })
    case 'out':
      return s.exec({ label: tr('Out-Punkt setzen'), run: (p) => setOutPoint(p, t) })
    case 'clearInOut':
      return s.exec({ label: tr('In/Out entfernen'), run: (p) => setOutPoint(setInPoint(p, null), null) })
    case 'snap':
      return s.exec({ label: tr('Magnet umschalten'), run: (p) => ({ ...p, settings: { ...p.settings, snapping: !p.settings.snapping } }) })
    case 'fit':
      return fitView()
    case 'zoomIn':
      return s.setView(s.pxPerSec * 1.5, s.scrollTime)
    case 'zoomOut':
      return s.setView(s.pxPerSec / 1.5, s.scrollTime)
    case 'home':
      return s.setPlayhead(0)
    case 'end':
      return s.setPlayhead(projectDuration(s.project))
    case 'playPause':
      return setRate(s.rate === 0 ? 1 : 0)
    case 'k':
      return setRate(0)
    case 'l':
      // vorwärts; nochmal drücken = doppelt so schnell (bis 8×)
      return setRate(s.rate <= 0 ? 1 : Math.min(8, s.rate * 2))
    case 'j':
      return setRate(s.rate >= 0 ? -1 : Math.max(-8, s.rate * 2))
    case 'frameBack':
    case 'frameFwd':
    case 'secBack':
    case 'secFwd': {
      setRate(0)
      const fps = s.project.settings.fps
      const step = command.startsWith('frame') ? 1 / fps : 1
      const dir = command.endsWith('Back') ? -1 : 1
      // auf ganze Bilder runden, damit wiederholtes Drücken genau Bild für Bild geht
      const frame = Math.round(useEditor.getState().playhead * fps) / fps
      return s.setPlayhead(Math.min(projectDuration(s.project), frame + dir * step))
    }
  }
}

export function handleKeyDown(e: KeyboardEvent): void {
  if (useSearch.getState().open) return // die Suche hat ihre eigenen Tasten
  // Strg+K öffnet die Suche auch, während man in einem Textfeld schreibt
  if (matchShortcut(e) === 'search' && !useExportDialog.getState().open && !useSettingsDialog.getState().open && !askOpen()) {
    e.preventDefault()
    return runCommand('search')
  }
  // nicht eingreifen, während in ein Textfeld getippt wird
  const el = e.target as HTMLElement
  if (typingTarget(el) || el.closest('select')) return
  if (el.matches('input[type="range"]') && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(e.key)) return
  // Dialog offen → Editor-Tasten ruhen (Esc schließt den Dialog selbst)
  if (useExportDialog.getState().open || useSettingsDialog.getState().open || useShortcutsDialog.getState().open) return
  if (useNewProjectDialog.getState().format || askOpen()) return
  const cmd = matchShortcut(e)
  if (!cmd) return
  e.preventDefault()
  runCommand(cmd)
}

/**
 * Clips löschen (ein Rückgängig-Schritt) und unten „Clip gelöscht · Rückgängig“ zeigen. Rücken dabei
 * Clips nach („Lücken schließen“), steht das dabei – und der Knopf „Lücken schließen“ blitzt auf.
 */
export function deleteWithUndoHint(ids: readonly string[]): void {
  if (!ids.length) return
  const ed = useEditor.getState()
  const before = new Map(ed.project.clips.map((c) => [c.id, c.start]))
  ed.exec({ label: ids.length > 1 ? tr('Clips löschen') : tr('Clip löschen'), run: (p) => deleteClips(p, ids) })
  const after = useEditor.getState().project
  const ripple = after.clips.some((c) => before.has(c.id) && Math.abs(before.get(c.id)! - c.start) > 1e-6)
  if (ripple) useLayout.setState({ gapFlash: Date.now() })
  toast(`${ids.length > 1 ? tr('{n} Clips gelöscht', { n: ids.length }) : tr('Clip gelöscht')}${ripple ? ` · ${tr('Lücke geschlossen')}` : ''}`, 'info', { label: tr('Rückgängig'), run: () => useEditor.getState().undo() }, 6000)
}
