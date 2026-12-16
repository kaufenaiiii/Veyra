import { describe, expect, it } from 'vitest'
import { balanceLines } from './caption-lines'

const w = (s: string): string[] => s.split(' ')

describe('balanceLines (Untertitel umbrechen)', () => {
  it('zwei etwa gleich lange Zeilen, Wörter bleiben in Reihenfolge', () => {
    const out = balanceLines(w('Das ist ein ziemlich langer Untertitel für ein Video'), 2)
    const lines = out.split('\n')
    expect(lines).toHaveLength(2)
    expect(lines.join(' ')).toBe('Das ist ein ziemlich langer Untertitel für ein Video')
    expect(Math.abs(lines[0].length - lines[1].length)).toBeLessThan(12)
  })
  it('drei Zeilen; nie eine leere Zeile, auch bei wenigen Wörtern', () => {
    expect(balanceLines(w('eins zwei drei'), 3)).toBe('eins\nzwei\ndrei')
    const out = balanceLines(w('a bb ccc dddd eeeee ffffff ggggggg'), 3).split('\n')
    expect(out).toHaveLength(3)
    expect(out.every((l) => l.length > 0)).toBe(true)
  })
  it('gleiche Wortzahl wie vorher (Wort-Hervorhebung zählt Wörter über alle Zeilen)', () => {
    const text = 'Hallo und willkommen zurück auf meinem Kanal heute'
    expect(balanceLines(w(text), 3).split(/\s+/)).toEqual(w(text))
  })
})
