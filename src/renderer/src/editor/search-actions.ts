import type { LucideIcon } from 'lucide-react'
import { checkForUpdates } from '../ui/UpdateButton'
import { setSectionOpen } from '../ui/Section'
import {
  ArrowDownToLine,
  ArrowLeftRight,
  AudioWaveform,
  Blend,
  Captions,
  Download,
  FileVideo,
  House,
  Keyboard,
  Layers,
  Magnet,
  Maximize,
  Music2,
  PanelsTopLeft,
  Play,
  RectangleHorizontal,
  RectangleVertical,
  Scissors,
  ScrollText,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Square,
  Type,
  UserRound,
  Wand2
} from 'lucide-react'
import { canCutout } from '@shared/matte'
import { FORMATS, formatOf, setFormat, type FormatId } from '@shared/project/format'
import { getPreset } from '@shared/project/text-presets'
import { getMedia } from '@shared/project/timeline'
import type { MediaClip } from '@shared/project/types'
import { LAYOUT_PRESETS } from '@shared/layout'
import type { SearchEntry } from '@shared/search'
import { comboText, SHORTCUTS, type ShortcutGroup } from '@shared/shortcuts'
import { showView } from '../app-view'
import { goHome } from '../launcher/editor-side'
import { setSetting, useSettings } from '../settings/settings-store'
import { applyPreset, setPanel, useLayout, type InspectorTab } from './layout-store'
import { hasClipboard, runCommand } from './shortcuts'
import { addTextFromPreset, useLibrary } from './text-library'
import { useEditor } from './store'
import { toast } from './toast'
import { closeSearch } from './search-store'
import { t, tx } from '../i18n'

export { closeSearch, openSearch, useSearch } from './search-store'

export interface SearchAction extends SearchEntry {
  hint: string
  icon: LucideIcon
  /** Taste, angezeigt rechts (z. B. „Strg+E“) */
  keys?: string
  /** Grund, warum es gerade nicht geht (dann grau, Enter erklärt es nur) */
  blocked?: string
  run: () => void
}

/** Linken Bereich (Bibliothek) auf einen Reiter stellen – war er zugezogen, geht er wieder auf */
function openLibrary(tab: ReturnType<typeof useLibrary.getState>['tab']): void {
  if (useLayout.getState().sizes.left === 0) setPanel('left', 300, false)
  useLibrary.setState({ tab })
}

/** Eigenschaften auf einen Reiter stellen und einen Abschnitt zeigen (kurz blau umrandet) */
function openInspector(tab: InspectorTab, selector: string, section?: string): void {
  if (useLayout.getState().sizes.right === 0) setPanel('right', 300, false)
  useLayout.setState({ inspectorTab: tab })
  if (section) setSectionOpen(section, true)
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(selector)
      if (!el) return
      el.scrollIntoView({ block: 'center', behavior: 'smooth' })
      el.animate([{ boxShadow: '0 0 0 2px #0a84ff, 0 0 22px rgba(10,132,255,.6)' }, { boxShadow: '0 0 0 0 rgba(10,132,255,0)' }], { duration: 1400, easing: 'ease-out' })
    })
  )
}

/** Genau ein Medien-Clip ausgewählt? */
function selectedMediaClip(): MediaClip | null {
  const s = useEditor.getState()
  if (s.selection.length !== 1) return null
  const c = s.project.clips.find((x) => x.id === s.selection[0])
  return c?.type === 'media' ? c : null
}

/** Andere Namen/Stichwörter für Befehle aus der Tastenkürzel-Liste */
const LABELS: Record<string, string> = {
  shortcuts: tx('Alle Tastenkürzel anzeigen'),
  settings: tx('Einstellungen öffnen'),
  export: tx('Exportieren'),
  split: tx('Clip teilen (am Abspielkopf)'),
  import: tx('Videos importieren')
}
/** Kurze Beschreibung statt des Gruppennamens */
const HINTS: Record<string, string> = {
  export: tx('Fertiges Video speichern'),
  import: tx('Videos, Musik und Bilder ins Projekt holen'),
  settings: tx('Speicherplatz, KI-Modelle, Sicherung'),
  shortcuts: tx('Übersicht aller Tasten'),
  new: tx('Leeres Projekt anlegen'),
  open: tx('Gespeichertes Projekt laden'),
  save: tx('Projekt sichern'),
  split: tx('Clip an der roten Linie in zwei Teile schneiden'),
  snap: tx('Clips rasten an Kanten und Markern ein'),
  fit: tx('Das ganze Projekt in die Timeline einpassen'),
  duplicate: tx('Kopie direkt dahinter einfügen')
}
const WORDS: Record<string, string> = {
  playPause: tx('play start stop wiedergabe'),
  split: tx('schneiden cut klinge zerteilen trennen'),
  delete: tx('entfernen weg wegmachen löschen'),
  copy: tx('kopie'),
  paste: tx('einsetzen'),
  duplicate: tx('doppeln kopie verdoppeln'),
  undo: tx('zurück fehler'),
  redo: tx('nochmal'),
  marker: tx('markierung merken'),
  snap: tx('einrasten magnetisch'),
  fit: tx('alles zeigen übersicht'),
  zoomIn: tx('größer näher vergrößern'),
  zoomOut: tx('kleiner weiter verkleinern'),
  new: tx('anlegen leer'),
  open: tx('laden datei'),
  save: tx('sichern'),
  import: tx('medien hinzufügen laden dateien musik bilder fotos'),
  export: tx('video speichern rendern fertig mp4 hochladen youtube'),
  settings: tx('optionen speicherplatz ki modelle sicherung'),
  shortcuts: tx('tasten hilfe kürzel'),
  home: tx('anfang start'),
  end: tx('schluss ende')
}
const GROUP_ICON: Record<ShortcutGroup, LucideIcon> = {
  Wiedergabe: Play,
  'Schneiden & Bearbeiten': Scissors,
  'Timeline & Ansicht': SlidersHorizontal,
  'Datei & Fenster': FileVideo
}
const ICON: Record<string, LucideIcon> = { export: Download, settings: Settings, shortcuts: Keyboard, snap: Magnet }

/** Alle Aktionen – bei jedem Öffnen neu, damit Namen und „geht gerade nicht“ stimmen */
export function buildSearchActions(): SearchAction[] {
  const s = useEditor.getState()
  const hasClips = s.project.clips.length > 0
  const sel = s.selection.length > 0
  const one = selectedMediaClip()
  const format = formatOf(s.project)
  const glass = useSettings.getState().glass

  const ai: SearchAction[] = [
    {
      id: 'captions',
      label: t('Untertitel erstellen'),
      hint: t('Gesprochenes automatisch als Text – öffnet den Bereich „Untertitel“'),
      words: t('untertitel text sprache transkription caption ki automatisch mitschreiben srt'),
      icon: Captions,
      suggest: 1,
      run: () => openLibrary('captions')
    },
    {
      id: 'silence',
      label: t('Stille entfernen'),
      hint: t('Pausen ohne Ton finden und herausschneiden'),
      words: t('pause leise lücke ruhe ki automatisch'),
      icon: AudioWaveform,
      suggest: 2,
      blocked: hasClips ? undefined : t('Erst ein Video in die Timeline legen'),
      run: () => runCommand('silence')
    },
    {
      id: 'beatSync',
      label: t('Auf den Beat schneiden'),
      hint: t('Schnitte und Clips im Takt der Musik'),
      words: t('beat musik rhythmus takt ki automatisch'),
      icon: Music2,
      suggest: 3,
      blocked: hasClips ? undefined : t('Erst Musik und Videos in die Timeline legen'),
      run: () => runCommand('beatSync')
    },
    {
      id: 'beats',
      label: t('Beats finden'),
      hint: t('Takt-Striche auf dem ausgewählten Clip anzeigen'),
      words: t('beat musik rhythmus takt bpm tempo ki'),
      icon: Music2,
      blocked: one && getMedia(s.project, one.mediaId)?.hasAudio ? undefined : t('Erst einen Clip mit Ton (Musik) auswählen'),
      run: () => openInspector('ton', '[data-beats-panel]', 'beats')
    },
    {
      id: 'cutout',
      label: t('Hintergrund entfernen'),
      hint: t('Person freistellen, ohne Greenscreen – im ausgewählten Video-Clip'),
      words: t('hintergrund freistellen greenscreen person ki maske ausschneiden'),
      icon: UserRound,
      suggest: 5,
      blocked: one && canCutout(s.project, one) ? undefined : t('Erst einen Video-Clip auswählen'),
      run: () => openInspector('bild', '[data-cutout-panel]', 'cutout')
    },
    {
      id: 'text',
      label: t('Text hinzufügen'),
      hint: t('Titel oder Beschriftung am Abspielkopf'),
      words: t('text titel schrift beschriftung überschrift'),
      icon: Type,
      suggest: 4,
      run: () => {
        addTextFromPreset(getPreset('standard'))
        openLibrary('text')
      }
    },
    { id: 'effects', label: t('Effekte ansehen'), hint: t('Farbe, Licht, Unschärfe … – öffnet den Bereich „Effekte“'), words: t('effekt filter farbe look'), icon: Sparkles, run: () => openLibrary('effects') },
    { id: 'transitions', label: t('Übergänge ansehen'), hint: t('Blenden zwischen zwei Clips'), words: t('übergang blende überblenden wischen'), icon: ArrowLeftRight, run: () => openLibrary('transitions') },
    { id: 'textPresets', label: t('Text-Vorlagen ansehen'), hint: t('Fertige Schrift-Stile'), words: t('text vorlagen stile schrift'), icon: Layers, run: () => openLibrary('text') }
  ]

  const formats: SearchAction[] = FORMATS.map((f) => ({
    id: `format:${f.id}`,
    label: `${t('Bildformat')}: ${t(f.name)} ${f.id}`,
    hint: t('Für {what}', { what: t(f.hint) }),
    words: t({ '16:9': tx('quer breit youtube fernseher 16 9'), '9:16': tx('hochkant vertikal handy tiktok shorts reels story 9 16'), '1:1': tx('quadrat quadratisch instagram 1 1') }[f.id]),
    icon: f.id === '16:9' ? RectangleHorizontal : f.id === '9:16' ? RectangleVertical : Square,
    blocked: format === f.id ? t('Ist schon eingestellt') : undefined,
    run: () => useEditor.getState().exec({ label: t('Format {id} ({name})', { id: f.id, name: t(f.name) }), run: (p) => setFormat(p, f.id as FormatId) })
  }))

  const view: SearchAction[] = [
    ...LAYOUT_PRESETS.map((p) => ({
      id: `layout:${p.id}`,
      label: `${t('Layout')}: ${t(p.name)}`,
      hint: t(p.hint),
      words: t('layout aufteilung bereiche ansicht anordnung'),
      icon: PanelsTopLeft,
      run: () => applyPreset(p.id)
    })),
    {
      id: 'glass',
      label: glass ? t('Glas-Effekt ausschalten') : t('Glas-Effekt einschalten'),
      hint: t('Hintergrundbild schimmert leicht durch (Windows 11)'),
      words: t('glas durchsichtig transparent mica hintergrund'),
      icon: Blend,
      run: () => void setSetting({ glass: !glass })
    },
    {
      id: 'gaps',
      label: s.project.settings.autoCloseGaps ? t('Lücken schließen ausschalten') : t('Lücken schließen einschalten'),
      hint: t('Beim Löschen rücken nachfolgende Clips nach'),
      words: t('lücke nachrücken ripple'),
      icon: Wand2,
      run: () =>
        useEditor.getState().exec({ label: t('Lücken schließen umschalten'), run: (p) => ({ ...p, settings: { ...p.settings, autoCloseGaps: !p.settings.autoCloseGaps } }) })
    },
    { id: 'home', label: t('Zu den Projekten'), hint: t('Startfenster mit allen Projekten'), words: t('start übersicht launcher zurück projekte'), icon: House, run: () => void goHome() },
    { id: 'fullscreen', label: t('Vollbild an/aus'), hint: t('F11'), words: t('vollbild ganzer bildschirm'), icon: Maximize, run: () => window.veyra.windowControl('fullscreen') },
    { id: 'logs', label: t('Logs öffnen'), hint: t('Fehlermeldungen nachlesen'), words: t('log fehler protokoll hilfe problem'), icon: ScrollText, run: () => void window.veyra.openLogs() },
    { id: 'update', label: t('Nach Updates suchen'), hint: t('Neue Veyra-Version installieren'), words: t('update aktualisieren neue version installieren'), icon: ArrowDownToLine, run: () => void checkForUpdates() },
    { id: 'techtest', label: t('Technik-Test'), hint: t('Prüft Grafikkarte und Video-Wiedergabe'), words: t('test technik grafikkarte gpu'), icon: Settings, run: () => showView('techtest') }
  ]

  const why = (command: string): string | undefined => {
    switch (command) {
      case 'delete':
        return sel || s.transitionSel || s.keyframeSel ? undefined : t('Erst etwas in der Timeline auswählen')
      case 'copy':
      case 'cut':
      case 'duplicate':
        return sel ? undefined : t('Erst einen Clip auswählen')
      case 'paste':
        return hasClipboard() ? undefined : t('Erst einen Clip kopieren')
      case 'undo':
        return s.undoLabel ? undefined : t('Nichts rückgängig zu machen')
      case 'redo':
        return s.redoLabel ? undefined : t('Nichts zu wiederholen')
      case 'split':
      case 'selectAll':
        return hasClips ? undefined : t('Noch keine Clips in der Timeline')
    }
    return undefined
  }
  const commands: SearchAction[] = SHORTCUTS.filter((k) => k.command !== 'search').map((k) => ({
    id: k.command,
    label: t(LABELS[k.command] ?? k.label),
    hint:
      k.command === 'undo' && s.undoLabel
        ? t('Rückgängig: {action}', { action: s.undoLabel })
        : k.command === 'redo' && s.redoLabel
          ? t('Wiederholen: {action}', { action: s.redoLabel })
          : t(HINTS[k.command] ?? k.group),
    words: WORDS[k.command] ? t(WORDS[k.command]!) : undefined,
    keys: comboText(k.keys[0]),
    icon: ICON[k.command] ?? GROUP_ICON[k.group],
    suggest: k.command === 'export' ? 6 : undefined,
    blocked: why(k.command),
    run: () => runCommand(k.command)
  }))

  return [...ai, ...formats, ...commands, ...view]
}

/** Aktion ausführen: Suche zu, dann los – oder erklären, warum es gerade nicht geht */
export function runSearchAction(a: SearchAction): void {
  closeSearch()
  if (a.blocked) return toast(a.blocked)
  a.run()
}
