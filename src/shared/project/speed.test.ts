import { win32 } from 'node:path'
import { describe, expect, it } from 'vitest'
import { wordsOnTimeline } from '../transcript'
import { createClip, createEmptyProject } from './factory'
import { keyframeTimes, setKeyframe, transformAt } from './keyframes'
import { createPathMapper } from './path-mapper'
import { deserializeProject, serializeProject } from './serialize'
import { clipSpeed, formatSpeed, niceSpeed, sanitizeSpeed, sourceAt, sourceLength, timelineAt } from './speed'
import { canChangeSpeed, setClipSpeed } from './speed-change'
import { createTextClip, insertTextClip } from './text'
import { addClip, addMedia, setTrackFlag, splitClip, trimClipEnd, trimClipStart } from './timeline'
import { frozenSeconds, setTransition, createTransitionRef, transitionOf } from './transitions'
import type { MediaClip, MediaItem, Project, TextClip } from './types'

const VID: MediaItem = { id: 'v', path: 'C:\\Videos\\spiel.mp4', name: 'spiel', kind: 'video', duration: 60, width: 1920, height: 1080, hasVideo: true, hasAudio: true }
const IMG: MediaItem = { id: 'i', path: 'C:\\Bilder\\foto.png', name: 'foto', kind: 'image', duration: 5, width: 800, height: 600, hasVideo: true, hasAudio: false }

/** Clip A 10–20 s (Quelle 5–15), direkt dahinter B 20–30 s; Lücken schließen wahlweise */
function setup(autoCloseGaps = false): { p: Project; a: string; b: string; video: string } {
  let p = addMedia(createEmptyProject(), [VID, IMG])
  p = { ...p, settings: { ...p.settings, autoCloseGaps } }
  const video = p.tracks.find((t) => t.kind === 'video')!.id
  const a: MediaClip = { ...createClip(VID, video, 10), duration: 10, sourceIn: 5 }
  const b: MediaClip = { ...createClip(VID, video, 20), duration: 10, sourceIn: 30 }
  p = addClip(addClip(p, a), b)
  return { p, a: a.id, b: b.id, video }
}
const clip = (p: Project, id: string): MediaClip => p.clips.find((c) => c.id === id) as MediaClip

describe('Geschwindigkeit: Umrechnung', () => {
  it('Timeline ↔ Inhalt', () => {
    const c: MediaClip = { ...createClip(VID, 't', 10), duration: 5, sourceIn: 4, speed: 2 }
    expect(clipSpeed(c)).toBe(2)
    expect(sourceAt(c, 12)).toBe(8)
    expect(timelineAt(c, 8)).toBe(12)
    expect(sourceLength(c)).toBe(10)
    expect(clipSpeed({ ...c, speed: undefined })).toBe(1)
    expect(sanitizeSpeed(50)).toBe(10)
    expect(sanitizeSpeed(0.01)).toBe(0.1)
    expect(sanitizeSpeed(1.234)).toBe(1.23)
    expect(sanitizeSpeed(Number.NaN)).toBe(1)
    expect([0.3, 0.6, Math.log10(0.5), 0.85, 1].map((u) => niceSpeed(10 ** u))).toEqual([2, 4, 0.5, 7, 10])
    expect(niceSpeed(1.234)).toBe(1.25)
    expect(formatSpeed(0.5)).toBe('0,5×')
    expect(formatSpeed(2)).toBe('2×')
  })
})

describe('Geschwindigkeit ändern', () => {
  it('2×: halbe Länge, gleicher Inhalt; ohne „Lücken schließen“ bleibt dahinter eine Lücke', () => {
    const { p, a, b } = setup(false)
    const q = setClipSpeed(p, a, 2)
    expect(clip(q, a)).toMatchObject({ start: 10, duration: 5, sourceIn: 5, speed: 2 })
    expect(sourceLength(clip(q, a))).toBe(10)
    expect(clip(q, b).start).toBe(20)
  })

  it('2× mit „Lücken schließen“: Clips dahinter rücken nach', () => {
    const { p, a, b } = setup(true)
    const q = setClipSpeed(p, a, 2)
    expect(clip(q, b).start).toBe(15)
  })

  it('0,5×: doppelte Länge, Clips dahinter werden nach hinten geschoben (nie überlappt)', () => {
    for (const close of [false, true]) {
      const { p, a, b } = setup(close)
      const q = setClipSpeed(p, a, 0.5)
      expect(clip(q, a).duration).toBe(20)
      expect(clip(q, b).start).toBe(30)
    }
    // mit Lücke dahinter: nur so weit wie nötig
    const s = setup(false)
    const spaced = { ...s.p, clips: s.p.clips.map((c) => (c.id === s.b ? { ...c, start: 25 } : c)) }
    expect(clip(setClipSpeed(spaced, s.a, 0.5), s.b).start).toBe(30)
    expect(clip(setClipSpeed(spaced, s.a, 0.8), s.b).start).toBe(25) // 12,5 s passt noch
  })

  it('zurück auf 1×: Feld verschwindet, Länge wie vorher', () => {
    const { p, a } = setup()
    const q = setClipSpeed(setClipSpeed(p, a, 4), a, 1)
    expect(clip(q, a).duration).toBe(10)
    expect('speed' in clip(q, a)).toBe(false)
    expect(setClipSpeed(p, a, 1)).toBe(p)
  })

  it('bildgenau und nie über das Dateiende hinaus', () => {
    const { p, a } = setup()
    const q = setClipSpeed(p, a, 3)
    expect(clip(q, a).duration).toBeCloseTo(3.333333, 5)
    expect(Math.abs(clip(q, a).duration * 60 - Math.round(clip(q, a).duration * 60))).toBeLessThan(1e-6)
    expect(clip(q, a).sourceIn + sourceLength(clip(q, a))).toBeLessThanOrEqual(60)
  })

  it('Teilen und Trimmen rechnen mit der Geschwindigkeit', () => {
    const { p, a } = setup()
    let q = setClipSpeed(p, a, 2) // 10–15 s, Quelle 5–15
    q = splitClip(q, a, 12)
    const right = q.clips.find((c) => c.start === 12)! as MediaClip
    expect(clip(q, a)).toMatchObject({ duration: 2, sourceIn: 5, speed: 2 })
    expect(right).toMatchObject({ duration: 3, sourceIn: 9, speed: 2 })
    // links kürzen: 1 s Timeline = 2 s Inhalt
    const t = trimClipStart(setClipSpeed(p, a, 2), a, 11)
    expect(clip(t, a)).toMatchObject({ start: 11, duration: 4, sourceIn: 7 })
    // links verlängern: höchstens bis zum Dateianfang (Quelle 5 s = 2,5 s Timeline)
    const back = trimClipStart(setClipSpeed(p, a, 2), a, 0)
    expect(clip(back, a).start).toBe(7.5)
    expect(clip(back, a).sourceIn).toBe(0)
    // rechts verlängern: höchstens bis zum Dateiende (60 s Quelle)
    const s2 = setup(false)
    const solo = { ...s2.p, clips: s2.p.clips.filter((c) => c.id !== s2.b) }
    const long = trimClipEnd(setClipSpeed(solo, s2.a, 2), s2.a, 100)
    expect(clipEnd(clip(long, s2.a))).toBeCloseTo(10 + 55 / 2)
  })

  it('Keyframes passen sich an (hängen am Inhalt)', () => {
    let { p, a } = setup()
    p = setKeyframe(p, a, 'scale', 14, 2) // Inhalt 9 s
    p = setKeyframe(p, a, 'scale', 12, 1) // Inhalt 7 s
    const q = setClipSpeed(p, a, 2)
    expect(keyframeTimes(clip(q, a))).toEqual([11, 12])
    expect(transformAt(clip(q, a), 11.5).scale).toBeCloseTo(1.5)
  })

  it('Untertitel über dem Clip werden mitgestaucht (Wörter bleiben beim Ton), dahinter rücken sie mit', () => {
    let { p, a, b } = setup(true)
    const cap = (start: number, duration: number, text: string, words: Array<[number, number]>): TextClip => ({
      ...createTextClip('', start, text),
      duration,
      words: text.split(' ').map((w, i) => ({ text: w, start: words[i][0], end: words[i][1] }))
    })
    const c1 = cap(12, 2, 'Hallo Welt', [
      [0, 0.8],
      [1, 2]
    ])
    const c2 = cap(22, 2, 'Später', [[0, 2]])
    p = insertTextClip(insertTextClip(p, c1, 'caption'), c2, 'caption')
    const wordAt = (q: Project, id: string, i: number): number => {
      const c = q.clips.find((x) => x.id === id) as TextClip
      return c.start + (c.words![i].start - c.sourceIn)
    }
    const before = wordAt(p, c1.id, 1) // 13 s
    const q = setClipSpeed(p, a, 2)
    const n1 = q.clips.find((x) => x.id === c1.id) as TextClip
    expect(n1.start).toBe(11)
    expect(n1.duration).toBe(1)
    expect(wordAt(q, c1.id, 1)).toBeCloseTo(10 + (before - 10) / 2)
    // Untertitel hinter dem Clip: rückt mit Clip B um −5 s
    expect((q.clips.find((x) => x.id === c2.id) as TextClip).start).toBe(17)
    expect(clip(q, b).start).toBe(15)
  })

  it('Wörter aus der Spracherkennung landen bei Geschwindigkeit an der richtigen Stelle', () => {
    const { p, a } = setup()
    const q = setClipSpeed(p, a, 2)
    const words = wordsOnTimeline(q, { v: [{ text: 'hallo', start: 9, end: 9.5, p: 1 }] })
    const w = words.find((x) => x.text === 'hallo')!
    expect(w.start).toBe(12)
    expect(w.end).toBe(12.25)
  })

  it('Übergang: Standbild-Rechnung mit Geschwindigkeit', () => {
    let { p, a, b } = setup()
    p = setClipSpeed(p, b, 2) // B zeigt Quelle 30–50; davor 30 s Material = 15 s Timeline
    p = setTransition(p, a, createTransitionRef('fade', {}, 1))
    const tr = transitionOf(p, a)!
    expect(frozenSeconds(p, tr).to).toBe(0)
    const tight = { ...p, clips: p.clips.map((c) => (c.id === b ? { ...c, sourceIn: 0.4 } : c)) }
    expect(frozenSeconds(tight, transitionOf(tight, a)!).to).toBeCloseTo(0.5 - 0.2)
  })

  it('nur Videos/Ton auf nicht gesperrten Spuren; Bilder und Texte nicht', () => {
    const { p, a, video } = setup()
    const locked = setTrackFlag(p, video, 'locked', true)
    expect(setClipSpeed(locked, a, 2)).toBe(locked)
    const img = createClip(IMG, video, 40)
    const withImg = addClip(p, img)
    expect(canChangeSpeed(withImg, clip(withImg, img.id))).toBe(false)
    expect(setClipSpeed(withImg, img.id, 2)).toBe(withImg)
  })

  it('Speichern + Öffnen behält die Geschwindigkeit; kaputte Werte werden begrenzt', () => {
    const { p, a } = setup()
    const q = setClipSpeed(p, a, 2.5)
    const paths = createPathMapper('C:\\Projekte\\a.veyra', win32, () => true)
    const back = deserializeProject(serializeProject(q, paths), paths).project
    expect(clip(back, a).speed).toBe(2.5)
    expect(back).toEqual(q)
    const raw = JSON.parse(serializeProject(q, paths))
    raw.project.clips[0].speed = 99
    raw.project.clips[1].speed = 'quatsch'
    const fixed = deserializeProject(JSON.stringify(raw), paths).project
    expect(fixed.clips[0] as MediaClip).toMatchObject({ speed: 10 })
    expect('speed' in fixed.clips[1]).toBe(false)
  })
})

const clipEnd = (c: MediaClip): number => c.start + c.duration
