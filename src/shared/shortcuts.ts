import { t, tx } from './i18n'

/**
 * Alle Tastenkürzel an EINER Stelle: Die Oberfläche erkennt Tasten hiermit (`matchShortcut`),
 * das Menü zeigt die Kürzel hieraus an (`accelerator`), und die Übersicht (Hilfe → Tastenkürzel) listet sie.
 */

export interface KeyCombo {
  /** `KeyboardEvent.key` in Kleinbuchstaben, z. B. 's', 'delete', 'arrowleft', ' ', '+', ',' */
  key: string
  ctrl?: boolean
  alt?: boolean
  /** true/false = muss (nicht) gedrückt sein; fehlt = egal */
  shift?: boolean
}

export type ShortcutGroup = 'Wiedergabe' | 'Schneiden & Bearbeiten' | 'Timeline & Ansicht' | 'Datei & Fenster'

export interface Shortcut {
  command: string
  label: string
  group: ShortcutGroup
  keys: readonly KeyCombo[]
}

const k = (key: string, mods: Omit<KeyCombo, 'key'> = {}): KeyCombo => ({ key, ...mods })
const ctrl = (key: string, shift?: boolean): KeyCombo => (shift === undefined ? { key, ctrl: true } : { key, ctrl: true, shift })

export const SHORTCUTS: readonly Shortcut[] = [
  // Wiedergabe
  { command: 'playPause', label: tx('Abspielen / Pause'), group: 'Wiedergabe', keys: [k(' ')] },
  { command: 'l', label: tx('Vorwärts abspielen (nochmal = schneller)'), group: 'Wiedergabe', keys: [k('l')] },
  { command: 'k', label: tx('Anhalten'), group: 'Wiedergabe', keys: [k('k')] },
  { command: 'j', label: tx('Rückwärts abspielen (nochmal = schneller)'), group: 'Wiedergabe', keys: [k('j')] },
  { command: 'frameBack', label: tx('Ein Bild zurück'), group: 'Wiedergabe', keys: [k('arrowleft', { shift: false })] },
  { command: 'frameFwd', label: tx('Ein Bild vor'), group: 'Wiedergabe', keys: [k('arrowright', { shift: false })] },
  { command: 'secBack', label: tx('Eine Sekunde zurück'), group: 'Wiedergabe', keys: [k('arrowleft', { shift: true })] },
  { command: 'secFwd', label: tx('Eine Sekunde vor'), group: 'Wiedergabe', keys: [k('arrowright', { shift: true })] },
  { command: 'prevPoint', label: tx('Zum vorherigen Marker, Schnitt oder Beat'), group: 'Wiedergabe', keys: [k('arrowup')] },
  { command: 'nextPoint', label: tx('Zum nächsten Marker, Schnitt oder Beat'), group: 'Wiedergabe', keys: [k('arrowdown')] },
  { command: 'home', label: tx('Zum Anfang'), group: 'Wiedergabe', keys: [k('home')] },
  { command: 'end', label: tx('Zum Ende'), group: 'Wiedergabe', keys: [k('end')] },
  // Schneiden & Bearbeiten
  { command: 'split', label: tx('Am Abspielkopf teilen'), group: 'Schneiden & Bearbeiten', keys: [k('s')] },
  { command: 'delete', label: tx('Auswahl löschen (Clip, Übergang oder Keyframe)'), group: 'Schneiden & Bearbeiten', keys: [k('delete'), k('backspace')] },
  { command: 'copy', label: tx('Ausgewählte Clips kopieren'), group: 'Schneiden & Bearbeiten', keys: [ctrl('c')] },
  { command: 'cut', label: tx('Ausgewählte Clips ausschneiden'), group: 'Schneiden & Bearbeiten', keys: [ctrl('x')] },
  { command: 'paste', label: tx('Einfügen am Abspielkopf'), group: 'Schneiden & Bearbeiten', keys: [ctrl('v')] },
  { command: 'duplicate', label: tx('Ausgewählte Clips verdoppeln (direkt dahinter)'), group: 'Schneiden & Bearbeiten', keys: [ctrl('d')] },
  { command: 'selectAll', label: tx('Alle Clips auswählen'), group: 'Schneiden & Bearbeiten', keys: [ctrl('a')] },
  { command: 'undo', label: tx('Rückgängig'), group: 'Schneiden & Bearbeiten', keys: [ctrl('z', false)] },
  { command: 'redo', label: tx('Wiederholen'), group: 'Schneiden & Bearbeiten', keys: [ctrl('y'), ctrl('z', true)] },
  { command: 'marker', label: tx('Marker setzen (nochmal = entfernen)'), group: 'Schneiden & Bearbeiten', keys: [k('m')] },
  { command: 'in', label: tx('In-Punkt setzen'), group: 'Schneiden & Bearbeiten', keys: [k('i')] },
  { command: 'out', label: tx('Out-Punkt setzen'), group: 'Schneiden & Bearbeiten', keys: [k('o')] },
  { command: 'clearInOut', label: tx('In/Out-Bereich entfernen'), group: 'Schneiden & Bearbeiten', keys: [k('x')] },
  // Timeline & Ansicht
  { command: 'snap', label: tx('Magnet an/aus'), group: 'Timeline & Ansicht', keys: [k('n')] },
  { command: 'fit', label: tx('Ganze Timeline zeigen'), group: 'Timeline & Ansicht', keys: [k('z')] },
  { command: 'zoomIn', label: tx('Hineinzoomen'), group: 'Timeline & Ansicht', keys: [k('+')] },
  { command: 'zoomOut', label: tx('Herauszoomen'), group: 'Timeline & Ansicht', keys: [k('-')] },
  // Datei & Fenster
  { command: 'new', label: tx('Neues Projekt'), group: 'Datei & Fenster', keys: [ctrl('n')] },
  { command: 'open', label: tx('Projekt öffnen'), group: 'Datei & Fenster', keys: [ctrl('o')] },
  { command: 'save', label: tx('Speichern'), group: 'Datei & Fenster', keys: [ctrl('s', false)] },
  { command: 'saveAs', label: tx('Speichern unter'), group: 'Datei & Fenster', keys: [ctrl('s', true)] },
  { command: 'import', label: tx('Medien importieren'), group: 'Datei & Fenster', keys: [ctrl('i')] },
  { command: 'export', label: tx('Video exportieren'), group: 'Datei & Fenster', keys: [ctrl('e')] },
  { command: 'settings', label: tx('Einstellungen'), group: 'Datei & Fenster', keys: [ctrl(',')] },
  { command: 'search', label: tx('Suche „Was möchtest du tun?“'), group: 'Datei & Fenster', keys: [ctrl('k')] },
  { command: 'shortcuts', label: tx('Diese Übersicht'), group: 'Datei & Fenster', keys: [k('f1')] }
]

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [tx('Wiedergabe'), tx('Schneiden & Bearbeiten'), tx('Timeline & Ansicht'), tx('Datei & Fenster')]

/** Maus und Sonderfälle: nur zum Nachlesen (die Stellen im Programm behandeln sie selbst). */
export const MOUSE_HINTS: readonly { keys: string; label: string }[] = [
  { keys: tx('Strg+Klick / Umschalt+Klick'), label: tx('Mehrere Clips auswählen') },
  { keys: tx('Alt beim Ziehen'), label: tx('Ohne Magnet (Clips in der Timeline, Texte im Vorschaubild)') },
  { keys: tx('Mausrad'), label: tx('Spuren nach oben oder unten scrollen') },
  { keys: tx('Strg+Mausrad'), label: tx('Timeline zoomen (um die Maus herum)') },
  { keys: tx('Doppelklick auf einen Regler'), label: tx('Zurück auf den Standardwert') },
  { keys: tx('Enter / Strg+Enter / Esc'), label: tx('Untertitel-Text: fertig / an der Schreibmarke teilen / verwerfen') }
]

export interface KeyEventLike {
  key: string
  ctrlKey: boolean
  metaKey?: boolean
  shiftKey: boolean
  altKey: boolean
}

function matches(c: KeyCombo, e: KeyEventLike): boolean {
  if (c.key !== e.key.toLowerCase()) return false
  if (!!c.ctrl !== (e.ctrlKey || !!e.metaKey)) return false
  if (!!c.alt !== e.altKey) return false
  return c.shift === undefined || c.shift === e.shiftKey
}

/** Welcher Befehl gehört zu dieser Taste? (null = keiner) */
export function matchShortcut(e: KeyEventLike, list: readonly Shortcut[] = SHORTCUTS): string | null {
  return list.find((s) => s.keys.some((c) => matches(c, e)))?.command ?? null
}

const KEY_NAMES: Record<string, string> = {
  ' ': tx('Leertaste'),
  arrowleft: '←',
  arrowright: '→',
  arrowup: '↑',
  arrowdown: '↓',
  delete: tx('Entf'),
  backspace: tx('Rücktaste'),
  home: tx('Pos1'),
  end: tx('Ende'),
  escape: 'Esc',
  enter: 'Enter'
}

/** „Strg+Umschalt+S“, „Leertaste“, „Umschalt+←“ */
export function comboText(c: KeyCombo): string {
  const name = KEY_NAMES[c.key] ? t(KEY_NAMES[c.key]!) : c.key.toUpperCase()
  return [c.ctrl && t('Strg'), c.alt && 'Alt', c.shift && t('Umschalt'), name].filter(Boolean).join('+')
}

const ACCEL_NAMES: Record<string, string> = {
  ' ': 'Space',
  arrowleft: 'Left',
  arrowright: 'Right',
  arrowup: 'Up',
  arrowdown: 'Down',
  delete: 'Delete',
  backspace: 'Backspace',
  home: 'Home',
  end: 'End',
  '+': 'Plus'
}

/** Anzeige im Electron-Menü (erste Taste des Befehls), z. B. „Ctrl+Shift+S“. */
export function accelerator(command: string): string | undefined {
  const c = SHORTCUTS.find((s) => s.command === command)?.keys[0]
  if (!c) return undefined
  const name = ACCEL_NAMES[c.key] ?? c.key.toUpperCase()
  return [c.ctrl && 'Ctrl', c.alt && 'Alt', c.shift && 'Shift', name].filter(Boolean).join('+')
}

/** Suche in der Übersicht: Wörter der Beschreibung oder die Taste selbst („strg+d“, „teilen“). */
export function shortcutMatchesQuery(label: string, keysText: string, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  const hay = `${label} ${keysText}`.toLowerCase()
  return q.split(/\s+/).every((w) => hay.includes(w))
}
