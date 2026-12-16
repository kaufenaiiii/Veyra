import { describe, expect, it } from 'vitest'
import { createClip, createEmptyProject } from './factory'
import { keyframeTimes, setKeyframe, transformAt } from './keyframes'
import { createTextClip, insertTextClip } from './text'
import { addClip, addMedia, setTrackFlag } from './timeline'
import type { MediaClip, MediaItem, Project } from './types'
import { applyZoomPreset, canZoom, STRENGTH_FACTOR, ZOOM_PRESETS, ZOOM_STRENGTHS, zoomRange, type ZoomStrength } from './zoom-presets'

const VID: MediaItem = { id: 'v', path: 'C:\\Videos\\spiel.mp4', name: 'spiel', kind: 'video', duration: 60, width: 1920, height: 1080, hasVideo: true, hasAudio: true }

/** Video-Clip 10–20 s auf der Timeline */
function setup(patch: Partial<MediaClip> = {}): { p: Project; id: string; video: string } {
  let p = addMedia(createEmptyProject(), [VID])
  const video = p.tracks.find((t) => t.kind === 'video')!.id
  const c: MediaClip = { ...createClip(VID, video, 10), duration: 10, sourceIn: 5, ...patch }
  p = addClip(p, c)
  return { p, id: c.id, video }
}
const clip = (p: Project, id: string): MediaClip => p.clips.find((c) => c.id === id) as MediaClip
const scaleAt = (p: Project, id: string, t: number): number => transformAt(clip(p, id), t).scale

describe('Zoom-Vorlagen', () => {
  it('jede Vorlage hat Namen, Erklärung, betroffene Werte; die vier aus dem Plan sind dabei', () => {
    const ids = ZOOM_PRESETS.map((z) => z.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const id of ['punch-in', 'slow-in', 'ken-burns', 'zoom-shake']) expect(ids).toContain(id)
    for (const z of ZOOM_PRESETS) {
      expect(z.name.length).toBeGreaterThan(2)
      expect(z.description.length).toBeGreaterThan(20)
      expect(z.props.length).toBeGreaterThan(0)
      if (z.scope === 'playhead') expect(z.duration).toBeGreaterThan(0)
    }
    expect(STRENGTH_FACTOR.leicht).toBeLessThan(STRENGTH_FACTOR.stark)
  })

  it('Punch-in: ab dem Abspielkopf schnell heran, kurz halten, zurück – davor und danach unverändert', () => {
    const { p, id } = setup()
    const q = applyZoomPreset(p, id, 'punch-in', 14)
    expect(keyframeTimes(clip(q, id))).toEqual([14, 14.12, 15.08, 15.2])
    expect(scaleAt(q, id, 13)).toBe(1)
    expect(scaleAt(q, id, 14)).toBe(1)
    expect(scaleAt(q, id, 14.6)).toBeCloseTo(1.25)
    expect(scaleAt(q, id, 15.2)).toBe(1)
    expect(scaleAt(q, id, 18)).toBe(1)
    // nur die Größe hat Keyframes
    expect(Object.keys(clip(q, id).keyframes!)).toEqual(['scale'])
  })

  it('am Clip-Ende rückt die Vorlage nach vorn, bei kurzen Clips wird sie gestaucht', () => {
    const { p, id } = setup()
    const punch = ZOOM_PRESETS.find((z) => z.id === 'punch-in')!
    expect(zoomRange(clip(p, id), punch, 19.5)).toEqual({ t0: 18.8, t1: 20 })
    const q = applyZoomPreset(p, id, 'punch-in', 19.5)
    expect(keyframeTimes(clip(q, id))[0]).toBeCloseTo(18.8)
    const short = setup({ duration: 0.6 })
    const r = applyZoomPreset(short.p, short.id, 'punch-in', 10)
    const times = keyframeTimes(clip(r, short.id))
    expect(times.length).toBe(4)
    expect(times[0]).toBe(10)
    expect(times[3]).toBeCloseTo(10.6)
    expect(scaleAt(r, short.id, 10.3)).toBeCloseTo(1.25)
  })

  it('Langsam rein/raus und Ken Burns gehen über den ganzen Clip', () => {
    const { p, id } = setup()
    const zin = applyZoomPreset(p, id, 'slow-in', 99)
    expect(keyframeTimes(clip(zin, id))).toEqual([10, 20])
    expect(scaleAt(zin, id, 10)).toBe(1)
    expect(scaleAt(zin, id, 15)).toBeCloseTo(1.1)
    expect(scaleAt(zin, id, 20)).toBeCloseTo(1.2)
    const zout = applyZoomPreset(p, id, 'slow-out', 0)
    expect(scaleAt(zout, id, 10)).toBeCloseTo(1.2)
    expect(scaleAt(zout, id, 20)).toBe(1)
    const kb = applyZoomPreset(p, id, 'ken-burns', 12)
    const a = transformAt(clip(kb, id), 10)
    const b = transformAt(clip(kb, id), 20)
    expect(b.scale).toBeGreaterThan(a.scale)
    expect(b.x).toBeGreaterThan(a.x)
    expect(b.y).toBeLessThan(a.y)
  })

  it('kein schwarzer Rand: Bewegung bleibt immer innerhalb des Zooms (alle Stärken)', () => {
    for (const strength of ZOOM_STRENGTHS) {
      for (const id of ['ken-burns', 'zoom-shake', 'punch-in', 'slow-in', 'slow-out']) {
        const s = setup()
        const q = applyZoomPreset(s.p, s.id, id, 12, strength)
        for (let t = 10; t <= 20; t += 0.01) {
          const tf = transformAt(clip(q, s.id), t)
          const margin = (tf.scale - 1) / 2 + 1e-9
          expect(Math.abs(tf.x - 0.5), `${id} ${strength} ${t}`).toBeLessThanOrEqual(margin)
          expect(Math.abs(tf.y - 0.5), `${id} ${strength} ${t}`).toBeLessThanOrEqual(margin)
          expect(tf.scale).toBeGreaterThanOrEqual(1 - 1e-9)
        }
      }
    }
  })

  it('Stärke: leicht < mittel < stark', () => {
    const peak = (strength: ZoomStrength): number => {
      const s = setup()
      return scaleAt(applyZoomPreset(s.p, s.id, 'punch-in', 14, strength), s.id, 14.6)
    }
    expect(peak('leicht')).toBeCloseTo(1.15)
    expect(peak('mittel')).toBeCloseTo(1.25)
    expect(peak('stark')).toBeCloseTo(1.4)
  })

  it('Zoom-Shake: wackelt und endet genau in der Lage von vorher', () => {
    const { p, id } = setup()
    const q = applyZoomPreset(p, id, 'zoom-shake', 14)
    const c = clip(q, id)
    expect(Object.keys(c.keyframes!).sort()).toEqual(['rotation', 'scale', 'x', 'y'])
    expect(transformAt(c, 14.06).scale).toBeGreaterThan(1.1)
    expect(transformAt(c, 14.06).x).not.toBe(0.5)
    expect(transformAt(c, 14.6)).toEqual(transformAt(clip(p, id), 14.6))
    expect(transformAt(c, 14)).toEqual(transformAt(clip(p, id), 14))
  })

  it('relativ zur momentanen Lage (verkleinerte Facecam bleibt an ihrem Platz)', () => {
    const { p, id } = setup({ transform: { x: 0.8, y: 0.25, scale: 0.3, rotation: 0, opacity: 1 } })
    const q = applyZoomPreset(p, id, 'punch-in', 14)
    expect(scaleAt(q, id, 14.6)).toBeCloseTo(0.375)
    expect(transformAt(clip(q, id), 14.6).x).toBe(0.8)
  })

  it('ersetzt Keyframes nur im eigenen Bereich; andere bleiben', () => {
    const { p, id } = setup()
    let q = applyZoomPreset(p, id, 'punch-in', 11)
    q = applyZoomPreset(q, id, 'punch-in', 16)
    expect(keyframeTimes(clip(q, id))).toEqual([11, 11.12, 12.08, 12.2, 16, 16.12, 17.08, 17.2])
    // nochmal an derselben Stelle (stärker) → ersetzt, keine doppelten
    q = applyZoomPreset(q, id, 'punch-in', 16, 'stark')
    expect(keyframeTimes(clip(q, id)).length).toBe(8)
    expect(scaleAt(q, id, 16.6)).toBeCloseTo(1.4)
    expect(scaleAt(q, id, 11.6)).toBeCloseTo(1.25)
    // eigene Keyframes anderer Werte bleiben unberührt
    let r = setKeyframe(p, id, 'opacity', 15, 0.5)
    r = applyZoomPreset(r, id, 'slow-in', 0)
    expect(clip(r, id).keyframes!.opacity!.length).toBe(1)
  })

  it('nur Videos/Bilder auf nicht gesperrten Videospuren', () => {
    const { p, id, video } = setup()
    const locked = setTrackFlag(p, video, 'locked', true)
    expect(canZoom(locked, id)).toBe(false)
    expect(applyZoomPreset(locked, id, 'punch-in', 14)).toBe(locked)
    expect(applyZoomPreset(p, id, 'gibtsnicht', 14)).toBe(p)
    const tc = createTextClip('', 2)
    const withText = insertTextClip(p, tc)
    expect(canZoom(withText, tc.id)).toBe(false)
  })
})
