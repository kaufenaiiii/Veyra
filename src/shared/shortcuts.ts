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
  { command: 'playPause', label: 'Abspielen / Pause', group: 'Wiedergabe', keys: [k(' ')] },
  { command: 'l', label: 'Vorwärts abspielen (nochmal = schneller)', group: 'Wiedergabe', keys: [k('l')] },
  { command: 'k', label: 'Anhalten', group: 'Wiedergabe', keys: [k('k')] },
  { command: 'j', label: 'Rückwärts abspielen (nochmal = schneller)', group: 'Wiedergabe', keys: [k('j')] },
  { command: 'frameBack', label: 'Ein Bild zurück', group: 'Wiedergabe', keys: [k('arrowleft', { shift: false })] },
  { command: 'frameFwd', label: 'Ein Bild vor', group: 'Wiedergabe', keys: [k('arrowright', { shift: false })] },
  { command: 'secBack', label: 'Eine Sekunde zurück', group: 'Wiedergabe', keys: [k('arrowleft', { shift: true })] },
  { command: 'secFwd', label: 'Eine Sekunde vor', group: 'Wiedergabe', keys: [k('arrowright', { shift: true })] },
  { command: 'prevPoint', label: 'Zum vorherigen Marker, Schnitt oder Beat', group: 'Wiedergabe', keys: [k('arrowup')] },
  { command: 'nextPoint', label: 'Zum nächsten Marker, Schnitt oder Beat', group: 'Wiedergabe', keys: [k('arrowdown')] },
  { command: 'home', label: 'Zum Anfang', group: 'Wiedergabe', keys: [k('home')] },
  { command: 'end', label: 'Zum Ende', group: 'Wiedergabe', keys: [k('end')] },
  // Schneiden & Bearbeiten
  { command: 'split', label: 'Am Abspielkopf teilen', group: 'Schneiden & Bearbeiten', keys: [k('s')] },
  { command: 'delete', label: 'Auswahl löschen (Clip, Übergang oder Keyframe)', group: 'Schneiden & Bearbeiten', keys: [k('delete'), k('backspace')] },
  { command: 'copy', label: 'Ausgewählte Clips kopieren', group: 'Schneiden & Bearbeiten', keys: [ctrl('c')] },
  { command: 'cut', label: 'Ausgewählte Clips ausschneiden', group: 'Schneiden & Bearbeiten', keys: [ctrl('x')] },
  { command: 'paste', label: 'Einfügen am Abspielkopf', group: 'Schneiden & Bearbeiten', keys: [ctrl('v')] },
  { command: 'duplicate', label: 'Ausgewählte Clips verdoppeln (direkt dahinter)', group: 'Schneiden & Bearbeiten', keys: [ctrl('d')] },
  { command: 'selectAll', label: 'Alle Clips auswählen', group: 'Schneiden & Bearbeiten', keys: [ctrl('a')] },
  { command: 'undo', label: 'Rückgängig', group: 'Schneiden & Bearbeiten', keys: [ctrl('z', false)] },
  { command: 'redo', label: 'Wiederholen', group: 'Schneiden & Bearbeiten', keys: [ctrl('y'), ctrl('z', true)] },
  { command: 'marker', label: 'Marker setzen (nochmal = entfernen)', group: 'Schneiden & Bearbeiten', keys: [k('m')] },
  { command: 'in', label: 'In-Punkt setzen', group: 'Schneiden & Bearbeiten', keys: [k('i')] },
  { command: 'out', label: 'Out-Punkt setzen', group: 'Schneiden & Bearbeiten', keys: [k('o')] },
  { command: 'clearInOut', label: 'In/Out-Bereich entfernen', group: 'Schneiden & Bearbeiten', keys: [k('x')] },
  // Timeline & Ansicht
  { command: 'snap', label: 'Magnet an/aus', group: 'Timeline & Ansicht', keys: [k('n')] },
  { command: 'fit', label: 'Ganze Timeline zeigen', group: 'Timeline & Ansicht', keys: [k('z')] },
  { command: 'zoomIn', label: 'Hineinzoomen', group: 'Timeline & Ansicht', keys: [k('+')] },
  { command: 'zoomOut', label: 'Herauszoomen', group: 'Timeline & Ansicht', keys: [k('-')] },
  // Datei & Fenster
  { command: 'new', label: 'Neues Projekt', group: 'Datei & Fenster', keys: [ctrl('n')] },
  { command: 'open', label: 'Projekt öffnen', group: 'Datei & Fenster', keys: [ctrl('o')] },
  { command: 'save', label: 'Speichern', group: 'Datei & Fenster', keys: [ctrl('s', false)] },
  { command: 'saveAs', label: 'Speichern unter', group: 'Datei & Fenster', keys: [ctrl('s', true)] },
  { command: 'import', label: 'Medien importieren', group: 'Datei & Fenster', keys: [ctrl('i')] },
  { command: 'export', label: 'Video exportieren', group: 'Datei & Fenster', keys: [ctrl('e')] },
  { command: 'settings', label: 'Einstellungen', group: 'Datei & Fenster', keys: [ctrl(',')] },
  { command: 'search', label: 'Suche „Was möchtest du tun?“', group: 'Datei & Fenster', keys: [ctrl('k')] },
  { command: 'shortcuts', label: 'Diese Übersicht', group: 'Datei & Fenster', keys: [k('f1')] }
]

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = ['Wiedergabe', 'Schneiden & Bearbeiten', 'Timeline & Ansicht', 'Datei & Fenster']

/** Maus und Sonderfälle: nur zum Nachlesen (die Stellen im Programm behandeln sie selbst). */
export const MOUSE_HINTS: readonly { keys: string; label: string }[] = [
  { keys: 'Strg+Klick / Umschalt+Klick', label: 'Mehrere Clips auswählen' },
  { keys: 'Alt beim Ziehen', label: 'Ohne Magnet (Clips in der Timeline, Texte im Vorschaubild)' },
  { keys: 'Mausrad', label: 'Spuren nach oben oder unten scrollen' },
  { keys: 'Strg+Mausrad', label: 'Timeline zoomen (um die Maus herum)' },
  { keys: 'Doppelklick auf einen Regler', label: 'Zurück auf den Standardwert' },
  { keys: 'Enter / Strg+Enter / Esc', label: 'Untertitel-Text: fertig / an der Schreibmarke teilen / verwerfen' }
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
  ' ': 'Leertaste',
  arrowleft: '←',
  arrowright: '→',
  arrowup: '↑',
  arrowdown: '↓',
  delete: 'Entf',
  backspace: 'Rücktaste',
  home: 'Pos1',
  end: 'Ende',
  escape: 'Esc',
  enter: 'Enter'
}

/** „Strg+Umschalt+S“, „Leertaste“, „Umschalt+←“ */
export function comboText(c: KeyCombo): string {
  const name = KEY_NAMES[c.key] ?? c.key.toUpperCase()
  return [c.ctrl && 'Strg', c.alt && 'Alt', c.shift && 'Umschalt', name].filter(Boolean).join('+')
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
