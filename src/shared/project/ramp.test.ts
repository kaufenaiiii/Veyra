import { win32 } from 'node:path'
import { describe, expect, it } from 'vitest'
import { wordsOnTimeline } from '../transcript'
import { createClip, createEmptyProject } from './factory'
import { keyframeTimes, setKeyframe } from './keyframes'
import { createPathMapper } from './path-mapper'
import { applyRampPreset, presetPoints, RAMP_PRESETS } from './ramp-presets'
import { deserializeProject, serializeProject } from './serialize'
import { clipSpeed, maxSpeedOf, rampOf, rampSpeedAt, sanitizeRamp, sourceAt, sourceLength, speedAt, timelineAt } from './speed'
import { addRampPoint, moveRampPoint, removeRampPoint, setClipRamp, setClipSpeed } from './speed-change'
import { createTextClip, insertTextClip } from './text'
import { addClip, addMedia, splitClip, trimClipStart } from './timeline'
import type { MediaClip, MediaItem, Project, SpeedPoint, TextClip } from './types'

const VID: MediaItem = { id: 'v', path: 'C:\\Videos\\spiel.mp4', name: 'spiel', kind: 'video', duration: 600, width: 1920, height: 1080, hasVideo: true, hasAudio: true }

/** Clip A 10–20 s (Quelle 100–110), direkt dahinter B 20–30 s */
function setup(autoCloseGaps = true): { p: Project; a: string; b: string } {
  let p = addMedia(createEmptyProject(), [VID])
  p = { ...p, settings: { ...p.settings, autoCloseGaps } }
  const video = p.tracks.find((t) => t.kind === 'video')!.id
  const a: MediaClip = { ...createClip(VID, video, 10), duration: 10, sourceIn: 100 }
  const b: MediaClip = { ...createClip(VID, video, 20), duration: 10, sourceIn: 300 }
  return { p: addClip(addClip(p, a), b), a: a.id, b: b.id }
}
const clip = (p: Project, id: string): MediaClip => p.clips.find((c) => c.id === id) as MediaClip
const ramped = (points: SpeedPoint[], over: Partial<MediaClip> = {}): MediaClip => ({ ...createClip(VID, 't', 10), duration: 10, sourceIn: 100, ramp: points, ...over })
/** Timeline-Länge eines Quellbereichs, sehr fein numerisch integriert (unabhängige Kontrolle) */
const integrate = (pts: SpeedPoint[], s0: number, s1: number): number => {
  const n = 200000
  const h = (s1 - s0) / n
  let t = 0
  for (let i = 0; i < n; i++) t += h / rampSpeedAt(pts, s0 + (i + 0.5) * h)
  return t
}
const DIP: SpeedPoint[] = [
  { src: 102, speed: 1 },
  { src: 105, speed: 0.25 },
  { src: 108, speed: 1 }
]

describe('Speed-Ramp: Umrechnung', () => {
  it('Kurve mit gleichen Punkten = gleichmäßige Geschwindigkeit', () => {
    const c = ramped([
      { src: 100, speed: 2 },
      { src: 110, speed: 2 }
    ])
    expect(sourceAt(c, 13)).toBeCloseTo(106, 9)
    expect(timelineAt(c, 106)).toBeCloseTo(13, 9)
    expect(sourceLength(c)).toBeCloseTo(20, 9)
    expect(clipSpeed(c)).toBe(1)
  })

  it('weich zwischen den Punkten, an den Punkten genau, davor/danach konstant', () => {
    expect(rampSpeedAt(DIP, 105)).toBeCloseTo(0.25)
    expect(rampSpeedAt(DIP, 102)).toBeCloseTo(1)
    expect(rampSpeedAt(DIP, 50)).toBe(1)
    expect(rampSpeedAt(DIP, 103.5)).toBeCloseTo(0.5) // Mitte im Log-Maßstab
    // fällt bis zur Mitte, steigt danach (keine Ausreißer)
    for (let s = 102; s < 104.9; s += 0.1) expect(rampSpeedAt(DIP, s + 0.1)).toBeLessThanOrEqual(rampSpeedAt(DIP, s))
    for (let s = 105; s < 107.9; s += 0.1) expect(rampSpeedAt(DIP, s + 0.1)).toBeGreaterThanOrEqual(rampSpeedAt(DIP, s))
  })

  it('Timeline-Länge = ∫ 1/Geschwindigkeit; Umrechnung in beide Richtungen passt zusammen', () => {
    const c = ramped(DIP)
    expect(timelineAt(c, 108) - timelineAt(c, 102)).toBeCloseTo(integrate(DIP, 102, 108), 4)
    for (let t = 9; t < 25; t += 0.37) expect(timelineAt(c, sourceAt(c, t))).toBeCloseTo(t, 9)
    for (let t = 10; t < 20; t += 0.5) expect(sourceAt(c, t + 0.01)).toBeGreaterThan(sourceAt(c, t))
    expect(speedAt(c, timelineAt(c, 105))).toBeCloseTo(0.25, 3)
    expect(maxSpeedOf(c)).toBe(1)
  })

  it('aufräumen: sortiert, Mindestabstand, begrenzt, < 2 Punkte = keine Kurve', () => {
    expect(
      sanitizeRamp([
        { src: 5, speed: 99 },
        { src: 1, speed: 0 },
        { src: 1.001, speed: 2 },
        { src: 'x', speed: 1 }
      ])
    ).toEqual([
      { src: 1, speed: 0.1 },
      { src: 5, speed: 10 }
    ])
    expect(sanitizeRamp([{ src: 1, speed: 1 }])).toBeNull()
    expect(sanitizeRamp(null)).toBeNull()
  })
})

describe('Speed-Ramp setzen', () => {
  it('Inhalt bleibt, Länge = Integral (bildgenau), Clip dahinter rückt mit', () => {
    const { p, a, b } = setup(true)
    const q = setClipRamp(p, a, DIP)
    const c = clip(q, a)
    expect(rampOf(c)).toEqual(DIP)
    expect(c.start).toBe(10)
    expect(c.sourceIn).toBe(100)
    const expected = 2 + integrate(DIP, 102, 108) + 2
    expect(Math.abs(c.duration - expected)).toBeLessThan(1 / 60 + 1e-6)
    expect(Math.abs(c.duration * 60 - Math.round(c.duration * 60))).toBeLessThan(1e-6)
    expect(Math.abs(sourceLength(c) - 10)).toBeLessThan(0.02)
    expect(clip(q, b).start).toBeCloseTo(10 + c.duration, 9)
  })

  it('Teilen und Trimmen: jedes Stück zeigt zur gleichen Zeit dasselbe Bild', () => {
    const { p, a } = setup()
    const q = setClipRamp(p, a, DIP)
    const orig = clip(q, a)
    const cut = orig.start + orig.duration * 0.45
    const s = splitClip(q, a, Math.round(cut * 60) / 60)
    const pieces = s.clips.filter((c) => c.trackId === orig.trackId && c.start < orig.start + orig.duration - 1e-6) as MediaClip[]
    expect(pieces).toHaveLength(2)
    for (const piece of pieces) for (let t = piece.start; t < piece.start + piece.duration; t += 0.13) expect(sourceAt(piece, t)).toBeCloseTo(sourceAt(orig, t), 6)
    const tr = clip(trimClipStart(q, a, 12.5), a)
    expect(tr.sourceIn).toBeCloseTo(sourceAt(orig, 12.5), 6)
    for (let t = 12.5; t < 18; t += 0.29) expect(sourceAt(tr, t)).toBeCloseTo(sourceAt(orig, t), 6)
  })

  it('gleichmäßige Geschwindigkeit wählen entfernt die Kurve, Inhalt bleibt', () => {
    const { p, a } = setup()
    const q = setClipSpeed(setClipRamp(p, a, DIP), a, 2)
    expect(rampOf(clip(q, a))).toBeNull()
    expect(clip(q, a).speed).toBe(2)
    expect(Math.abs(clip(q, a).duration - 5)).toBeLessThan(0.02)
    const r = setClipRamp(setClipRamp(p, a, DIP), a, null)
    expect(rampOf(clip(r, a))).toBeNull()
    expect('speed' in clip(r, a)).toBe(false)
    expect(Math.abs(clip(r, a).duration - 10)).toBeLessThan(0.02)
  })

  it('alle Vorlagen: Inhalt bleibt, Länge passt, Zeitlupe verlängert, Zeitraffer verkürzt', () => {
    for (const preset of RAMP_PRESETS) {
      const { p, a } = setup()
      const q = applyRampPreset(p, a, preset.id)
      const c = clip(q, a)
      expect(rampOf(c)?.length).toBe(preset.points.length)
      expect(Number.isFinite(c.duration) && c.duration > 0).toBe(true)
      expect(Math.abs(sourceLength(c) - 10)).toBeLessThan(0.05)
    }
    const { p, a } = setup()
    expect(clip(applyRampPreset(p, a, 'zeitlupen-moment'), a).duration).toBeGreaterThan(12)
    expect(clip(applyRampPreset(p, a, 'zeitraffer-moment'), a).duration).toBeLessThan(8)
    const pts = presetPoints(clip(p, a), RAMP_PRESETS[0])
    expect(pts[0].src).toBe(100)
    expect(pts[pts.length - 1].src).toBe(110)
  })

  it('Untertitel über dem Clip: jedes Wort bleibt bei seinem Ton', () => {
    let { p, a } = setup()
    const cap: TextClip = {
      ...createTextClip('', 14, 'eins zwei drei'),
      duration: 2,
      words: [
        { text: 'eins', start: 0, end: 0.5 },
        { text: 'zwei', start: 0.8, end: 1.2 },
        { text: 'drei', start: 1.5, end: 2 }
      ]
    }
    p = insertTextClip(p, cap, 'caption')
    const old = clip(p, a)
    const q = setClipRamp(p, a, DIP)
    const c = clip(q, a)
    const n = q.clips.find((x) => x.id === cap.id) as TextClip
    cap.words!.forEach((w, i) => {
      const src = sourceAt(old, cap.start + w.start) // Ton dieses Worts in der Datei
      expect(n.start + (n.words![i].start - n.sourceIn)).toBeCloseTo(timelineAt(c, src), 6)
    })
    expect(n.duration).toBeGreaterThan(2) // liegt in der Zeitlupe → länger
  })

  it('Wörter der Spracherkennung und Keyframes folgen der Kurve', () => {
    let { p, a } = setup()
    p = setKeyframe(p, a, 'scale', 15, 2) // Inhalt 105 s
    const q = setClipRamp(p, a, DIP)
    const c = clip(q, a)
    expect(keyframeTimes(c)[0]).toBeCloseTo(timelineAt(c, 105), 5)
    const w = wordsOnTimeline(q, { v: [{ text: 'hey', start: 105, end: 105.2, p: 1 }] })[0]
    expect(w.start).toBeCloseTo(timelineAt(c, 105), 9)
    expect(w.end - w.start).toBeGreaterThan(0.2 / 0.25 - 0.05) // Zeitlupe: Wort dauert länger
  })

  it('Speichern + Öffnen; Kurve gilt statt Geschwindigkeit', () => {
    const { p, a } = setup()
    const q = setClipRamp(p, a, DIP)
    const paths = createPathMapper('C:\\Projekte\\a.veyra', win32, () => true)
    const back = deserializeProject(serializeProject(q, paths), paths).project
    expect(back).toEqual(q)
    const raw = JSON.parse(serializeProject(q, paths))
    raw.project.clips[0].speed = 3
    raw.project.clips[1].ramp = [{ src: 1, speed: 2 }]
    const fixed = deserializeProject(JSON.stringify(raw), paths).project
    expect((fixed.clips[0] as MediaClip).ramp).toEqual(DIP)
    expect('speed' in fixed.clips[0]).toBe(false)
    expect('ramp' in fixed.clips[1]).toBe(false)
  })
})

describe('Kurve bearbeiten', () => {
  it('Punkt verschieben bleibt zwischen den Nachbarn; einfügen ändert nichts; löschen lässt 2 übrig', () => {
    const m = moveRampPoint(DIP, 1, 200, 50)
    expect(m[1].src).toBeCloseTo(108 - 1 / 30)
    expect(m[1].speed).toBe(10)
    const added = addRampPoint(DIP, 103.5)
    expect(added).toHaveLength(4)
    expect(added[1].speed).toBeCloseTo(0.5, 2)
    expect(removeRampPoint(DIP, 1)).toHaveLength(2)
    expect(removeRampPoint(removeRampPoint(DIP, 1), 0)).toHaveLength(2)
  })
})
