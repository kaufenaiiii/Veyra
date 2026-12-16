import { describe, expect, it } from 'vitest'
import { accelerator, comboText, matchShortcut, shortcutMatchesQuery, SHORTCUT_GROUPS, SHORTCUTS, type KeyEventLike } from './shortcuts'

const key = (k: string, mods: Partial<KeyEventLike> = {}): KeyEventLike => ({ key: k, ctrlKey: false, shiftKey: false, altKey: false, ...mods })

describe('Tastenkürzel', () => {
  it('jeder Befehl nur einmal, jede Taste nur einem Befehl, jede Gruppe bekannt', () => {
    const cmds = SHORTCUTS.map((s) => s.command)
    expect(new Set(cmds).size).toBe(cmds.length)
    for (const s of SHORTCUTS) expect(SHORTCUT_GROUPS).toContain(s.group)
    // keine zwei Befehle reagieren auf dieselbe Taste (alle Umschalt-Varianten durchprobiert)
    for (const s of SHORTCUTS)
      for (const c of s.keys)
        for (const shift of c.shift === undefined ? [false, true] : [c.shift]) {
          const e = key(c.key, { ctrlKey: !!c.ctrl, altKey: !!c.alt, shiftKey: shift })
          expect(matchShortcut(e)).toBe(s.command)
        }
  })

  it('erkennt Tasten wie bisher', () => {
    expect(matchShortcut(key('S'))).toBe('split')
    expect(matchShortcut(key('s', { ctrlKey: true }))).toBe('save')
    expect(matchShortcut(key('S', { ctrlKey: true, shiftKey: true }))).toBe('saveAs')
    expect(matchShortcut(key('z', { ctrlKey: true }))).toBe('undo')
    expect(matchShortcut(key('Z', { ctrlKey: true, shiftKey: true }))).toBe('redo')
    expect(matchShortcut(key('y', { metaKey: true }))).toBe('redo')
    expect(matchShortcut(key('ArrowLeft'))).toBe('frameBack')
    expect(matchShortcut(key('ArrowLeft', { shiftKey: true }))).toBe('secBack')
    expect(matchShortcut(key('Backspace'))).toBe('delete')
    expect(matchShortcut(key('+', { shiftKey: true }))).toBe('zoomIn') // US-Tastatur: + mit Umschalt
    expect(matchShortcut(key('F1'))).toBe('shortcuts')
    expect(matchShortcut(key(',', { ctrlKey: true }))).toBe('settings')
    expect(matchShortcut(key('d', { ctrlKey: true }))).toBe('duplicate')
    // nicht belegt
    expect(matchShortcut(key('q'))).toBeNull()
    expect(matchShortcut(key('s', { altKey: true }))).toBeNull()
    expect(matchShortcut(key('d'))).toBeNull()
  })

  it('Anzeige: deutsch in der Übersicht, englisch fürs Menü', () => {
    expect(comboText({ key: 's', ctrl: true, shift: true })).toBe('Strg+Umschalt+S')
    expect(comboText({ key: ' ' })).toBe('Leertaste')
    expect(comboText({ key: 'arrowleft', shift: true })).toBe('Umschalt+←')
    expect(comboText({ key: 'arrowleft', shift: false })).toBe('←')
    expect(comboText({ key: 'delete' })).toBe('Entf')
    expect(accelerator('saveAs')).toBe('Ctrl+Shift+S')
    expect(accelerator('split')).toBe('S')
    expect(accelerator('zoomIn')).toBe('Plus')
    expect(accelerator('prevPoint')).toBe('Up')
    expect(accelerator('frameBack')).toBe('Left')
    expect(accelerator('settings')).toBe('Ctrl+,')
    expect(accelerator('silence')).toBeUndefined()
  })

  it('Suche nach Wörtern oder Tasten', () => {
    expect(shortcutMatchesQuery('Am Abspielkopf teilen', 'S', 'teilen')).toBe(true)
    expect(shortcutMatchesQuery('Ausgewählte Clips verdoppeln', 'Strg+D', 'strg+d')).toBe(true)
    expect(shortcutMatchesQuery('Ausgewählte Clips verdoppeln', 'Strg+D', 'clips verdoppeln')).toBe(true)
    expect(shortcutMatchesQuery('Speichern', 'Strg+S', 'export')).toBe(false)
    expect(shortcutMatchesQuery('Speichern', 'Strg+S', '  ')).toBe(true)
  })
})
