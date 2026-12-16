import { describe, expect, it } from 'vitest'
import { clipGainAt, gainKeyframes } from './audio'
import { DEFAULT_TRANSFORM, type MediaClip } from './types'

const clip: MediaClip = { type: 'media', id: 'c', trackId: 't', mediaId: 'm', start: 10, duration: 10, sourceIn: 0, volume: 0.8, fadeIn: 2, fadeOut: 4, transform: DEFAULT_TRANSFORM, effects: [] }

describe('Lautstärke und Blenden', () => {
  it('blendet linear ein und aus', () => {
    expect(clipGainAt(clip, 10)).toBe(0)
    expect(clipGainAt(clip, 11)).toBeCloseTo(0.4)
    expect(clipGainAt(clip, 14)).toBeCloseTo(0.8)
    expect(clipGainAt(clip, 18)).toBeCloseTo(0.4)
    expect(clipGainAt(clip, 20)).toBe(0)
    expect(clipGainAt(clip, 25)).toBe(0)
  })

  it('ohne Blenden gilt die Clip-Lautstärke', () => {
    expect(clipGainAt({ ...clip, fadeIn: 0, fadeOut: 0 }, 10)).toBe(0.8)
  })

  it('liefert Stützpunkte ab dem Startpunkt', () => {
    expect(gainKeyframes(clip, 0)).toEqual([
      { t: 10, gain: 0 },
      { t: 12, gain: 0.8 },
      { t: 16, gain: 0.8 },
      { t: 20, gain: 0 }
    ])
    const mid = gainKeyframes(clip, 11)
    expect(mid[0].t).toBe(11)
    expect(mid[0].gain).toBeCloseTo(0.4)
    expect(mid).toHaveLength(4)
  })

  it('Schnitte auf krummen Bild-Zeiten: weder leiser werden noch stumm (Rundungsfehler)', () => {
    // geschnitten bei 31/30 s und 62/30 s (30 fps) – gerundet lagen Anfang/Ende knapp außerhalb des Clips
    const cut: MediaClip = { ...clip, start: 31 / 30, duration: 31 / 30, fadeIn: 0, fadeOut: 0, volume: 1 }
    for (const from of [0, cut.start, cut.start + 0.3]) {
      const kf = gainKeyframes(cut, from)
      expect(kf.length).toBeGreaterThan(0)
      for (const k of kf) expect(k.gain).toBe(1)
    }
    // dasselbe an vielen Bild-Zeiten durchprobieren
    for (let a = 1; a < 200; a++)
      for (const fps of [24, 25, 30, 60]) {
        const c: MediaClip = { ...cut, start: a / fps, duration: (a % 7) / fps + 1 / fps }
        for (const k of gainKeyframes(c, 0)) expect(k.gain).toBe(1)
      }
  })
})
