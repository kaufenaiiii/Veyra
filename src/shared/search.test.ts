import { describe, expect, it } from 'vitest'
import { normalize, searchEntries, type SearchEntry } from './search'

const E: SearchEntry[] = [
  { id: 'captions', label: 'Untertitel erstellen', words: 'text sprache transkription ki', suggest: 1 },
  { id: 'silence', label: 'Stille entfernen', words: 'pause leise lücke', suggest: 2 },
  { id: 'portrait', label: 'Bildformat: Hochkant 9:16', words: 'tiktok shorts reels handy' },
  { id: 'split', label: 'Am Abspielkopf teilen', words: 'schneiden cut' },
  { id: 'export', label: 'Video exportieren', words: 'rendern speichern fertig', suggest: 3 },
  { id: 'text', label: 'Text hinzufügen', words: 'titel schrift' },
  { id: 'gaps', label: 'Lücken schließen an/aus' }
]
const ids = (q: string): string[] => searchEntries(E, q).map((e) => e.id)

describe('Suche „Was möchtest du tun?“', () => {
  it('leeres Feld zeigt die Vorschläge in ihrer Reihenfolge', () => {
    expect(ids('')).toEqual(['captions', 'silence', 'export'])
    expect(ids('   ')).toEqual(['captions', 'silence', 'export'])
  })
  it('findet über Namen und Stichwörter', () => {
    expect(ids('hochkant')).toEqual(['portrait'])
    expect(ids('tiktok')).toEqual(['portrait'])
    expect(ids('schneiden')).toEqual(['split'])
  })
  it('Name schlägt Stichwort: „Text hinzufügen“ vor „Untertitel“ (Stichwort text)', () => {
    expect(ids('text')).toEqual(['text', 'captions'])
  })
  it('alle Wörter müssen passen', () => {
    expect(ids('stille entf')).toEqual(['silence'])
    expect(ids('stille tiktok')).toEqual([])
  })
  it('Umlaute und Groß/klein egal', () => {
    expect(ids('LÜCKEN')).toEqual(['gaps'])
    expect(ids('luecken')).toEqual(['gaps'])
    expect(ids('lücke')).toEqual(['gaps', 'silence'])
    expect(ids('schliessen')).toEqual(['gaps'])
    expect(normalize('Größe Übergänge')).toBe('grosse ubergange')
  })
  it('kleine Tippfehler werden verziehen', () => {
    expect(ids('untertitl')).toEqual(['captions'])
    expect(ids('exportiren')).toEqual(['export'])
    expect(ids('xyzq')).toEqual([])
  })
  it('Tippfehler-Treffer nur, wenn nichts genau passt', () => {
    const list: SearchEntry[] = [
      { id: 'silence', label: 'Stille entfernen' },
      { id: 'styles', label: 'Text-Vorlagen', words: 'stile' }
    ]
    expect(searchEntries(list, 'stille').map((e) => e.id)).toEqual(['silence'])
    expect(searchEntries(list, 'stile').map((e) => e.id)).toEqual(['styles'])
  })
  it('höchstens so viele Treffer wie verlangt', () => {
    expect(searchEntries(E, 'e', 2)).toHaveLength(2)
  })
})
