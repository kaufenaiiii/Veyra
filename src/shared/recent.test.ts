import { describe, expect, it } from 'vitest'
import { addRecent, fileTitle, formatLength, formatOpenedAt, parseRecent, removeRecent, shortPath, type RecentEntry } from './recent'

const e = (file: string, name = 'P', openedAt = '2026-12-11T10:00:00.000Z'): RecentEntry => ({ file, name, openedAt })

describe('Zuletzt geöffnet', () => {
  it('neuester Eintrag oben, doppelte Pfade (auch andere Schreibweise) nur einmal, höchstens max', () => {
    let list: RecentEntry[] = []
    list = addRecent(list, e('C:\\a.veyra', 'A'))
    list = addRecent(list, e('C:\\b.veyra', 'B'))
    list = addRecent(list, e('c:\\A.VEYRA', 'A neu'))
    expect(list.map((x) => x.name)).toEqual(['A neu', 'B'])
    for (let i = 0; i < 20; i++) list = addRecent(list, e(`C:\\p${i}.veyra`), 5)
    expect(list).toHaveLength(5)
    expect(list[0].file).toBe('C:\\p19.veyra')
  })

  it('Entfernen und Einlesen einer kaputten oder fremden Liste', () => {
    const list = [e('C:\\a.veyra'), e('C:\\b.veyra')]
    expect(removeRecent(list, 'c:\\A.veyra').map((x) => x.file)).toEqual(['C:\\b.veyra'])
    expect(parseRecent('quatsch')).toEqual([])
    expect(parseRecent(null)).toEqual([])
    const parsed = parseRecent([
      e('C:\\Projekte\\Urlaub.veyra', ''),
      { file: 5, name: 'x', openedAt: '2026-12-11T10:00:00Z' },
      { file: 'C:\\x.veyra', name: 'x', openedAt: 'gestern' },
      null,
      e('c:\\projekte\\urlaub.veyra', 'doppelt'),
      e('C:\\b.veyra', 'B')
    ])
    expect(parsed.map((x) => x.name)).toEqual(['Urlaub', 'B'])
    expect(parseRecent([e('C:\\a.veyra'), e('C:\\b.veyra'), e('C:\\c.veyra')], 2)).toHaveLength(2)
  })

  it('Zeitangabe: heute, gestern, sonst Datum', () => {
    const now = new Date(2026, 11, 11, 15, 0)
    expect(formatOpenedAt(new Date(2026, 11, 11, 9, 5).toISOString(), now)).toBe('Heute, 09:05')
    expect(formatOpenedAt(new Date(2026, 11, 10, 23, 59).toISOString(), now)).toBe('Gestern, 23:59')
    expect(formatOpenedAt(new Date(2026, 11, 3, 12, 0).toISOString(), now)).toBe('3. Dezember 2026')
    expect(formatOpenedAt(new Date(2026, 0, 31, 12, 0).toISOString(), new Date(2026, 1, 1, 8, 0))).toBe('Gestern, 12:00')
    expect(formatOpenedAt('kaputt', now)).toBe('')
  })

  it('Name aus der Datei, Ordner vorne gekürzt', () => {
    expect(fileTitle('C:\\Videos\\Mein Let\'s Play.v2.veyra')).toBe("Mein Let's Play.v2")
    expect(shortPath('C:\\a\\b', 40)).toBe('C:\\a\\b')
    const long = 'C:\\Users\\demo\\Documents\\Videos\\YouTube\\2026\\Dezember'
    expect(shortPath(long, 20)).toBe(`…${long.slice(-19)}`)
    expect(shortPath(long, 20)).toHaveLength(20)
  })

  it('Länge kurz', () => {
    expect(formatLength(42.4)).toBe('0:42')
    expect(formatLength(725)).toBe('12:05')
    expect(formatLength(7390)).toBe('2:03:10')
    expect(formatLength(-3)).toBe('0:00')
  })
})
