import { describe, expect, it } from 'vitest'
import { clampPanel, LAYOUT_PRESETS, presetOf, sanitizeSizes } from './layout'

describe('Aufteilung des Editors', () => {
  it('Seitenbereiche: zu (0) unter der halben Mindestbreite, sonst begrenzt', () => {
    expect(clampPanel('left', 90)).toBe(0)
    expect(clampPanel('left', 150)).toBe(220)
    expect(clampPanel('left', 333.4)).toBe(333)
    expect(clampPanel('left', 900)).toBe(560)
    expect(clampPanel('right', 400, 300)).toBe(300)
  })
  it('Timeline geht nie ganz zu', () => {
    expect(clampPanel('tl', 20)).toBe(160)
    expect(clampPanel('tl', 700, 500)).toBe(500)
  })
  it('gespeicherte Werte werden geprüft', () => {
    expect(sanitizeSizes(null)).toEqual(LAYOUT_PRESETS[0].sizes)
    expect(sanitizeSizes({ left: 'x', right: 0, tl: 9999 })).toEqual({ left: 300, right: 0, tl: 900 })
  })
  it('erkennt Vorlagen', () => {
    expect(presetOf({ left: 0, right: 0, tl: 300 })).toBe('focus')
    expect(presetOf({ left: 301, right: 300, tl: 330 })).toBeNull()
  })
})
