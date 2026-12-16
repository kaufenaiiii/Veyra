import { describe, expect, it } from 'vitest'
import { freeProjectPath, safeFileName } from './project-file-name'

describe('Dateiname für neue Projekte', () => {
  it('entfernt verbotene Zeichen', () => {
    expect(safeFileName('  Mein: Video/Teil*2? ')).toBe('Mein VideoTeil2')
    expect(safeFileName('Urlaub.')).toBe('Urlaub')
    expect(safeFileName('')).toBe('Unbenanntes Projekt')
    expect(safeFileName('CON')).toBe('Unbenanntes Projekt')
  })
  it('hängt (2), (3) … an, wenn es den Namen schon gibt', () => {
    const taken = new Set(['C:\\P\\Urlaub.veyra', 'C:\\P\\Urlaub (2).veyra'])
    expect(freeProjectPath('C:\\P', 'Urlaub', (f) => taken.has(f))).toBe('C:\\P\\Urlaub (3).veyra')
    expect(freeProjectPath('C:\\P', 'Neu', (f) => taken.has(f))).toBe('C:\\P\\Neu.veyra')
  })
})
