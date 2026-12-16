import { describe, expect, it } from 'vitest'
import type { Clip } from '@shared/project/types'
import { diffClips, MAX_ANIMATED } from './clip-anim'

const clip = (id: string, start: number, duration: number, trackId = 't1'): Clip => ({ id, trackId, start, duration }) as unknown as Clip

describe('Timeline-Animationen: Unterschied erkennen', () => {
  it('Teilen: gekürzter Clip und neue Hälfte blitzen auf', () => {
    const a = clip('a', 0, 10)
    const d = diffClips([a], [{ ...a, duration: 4 }, clip('b', 4, 6)])!
    expect(d.flash.sort()).toEqual(['a', 'b'])
    expect(d.moved.size).toBe(0)
    expect(d.ripple).toBe(false)
  })
  it('Löschen mit Nachrücken: ripple, der nachfolgende Clip gleitet', () => {
    const a = clip('a', 0, 5)
    const b = clip('b', 5, 5)
    const d = diffClips([a, b], [{ ...b, start: 0 }])!
    expect(d.removed.map((c) => c.id)).toEqual(['a'])
    expect(d.moved.get('b')).toBe(5)
    expect(d.ripple).toBe(true)
  })
  it('nichts geändert / zu viel geändert → keine Animation', () => {
    const list = [clip('a', 0, 5)]
    expect(diffClips(list, list)).toBeNull()
    expect(diffClips(list, [...list])).toBeNull()
    const many = Array.from({ length: MAX_ANIMATED + 1 }, (_, i) => clip(`c${i}`, i, 1))
    expect(diffClips([], many)).toBeNull()
  })
  it('blendet auch den letzten Clip aus, aber keinen vollständig ersetzten Bestand', () => {
    const a = clip('a', 0, 5)
    expect(diffClips([a], [])?.removed).toEqual([a])
    expect(diffClips([a], [clip('b', 0, 2)])).toBeNull()
  })
  it('Spurwechsel gleitet nicht', () => {
    const a = clip('a', 0, 5)
    expect(diffClips([a], [{ ...a, start: 3, trackId: 't2' }])).toBeNull()
  })
})
