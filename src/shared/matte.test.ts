import { win32 } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  canCutout,
  cutoutLook,
  CUTOUT_DEFAULTS,
  updateCutout,
  chunkRanges,
  maskFrameAt,
  matteRate,
  MATTE_MODELS,
  mergeRanges,
  missingForIndex,
  missingRanges,
  neededRanges,
  netFor,
  setClipCutout,
  type MatteIndex
} from './matte'
import { createClip, createEmptyProject } from './project/factory'
import { createPathMapper } from './project/path-mapper'
import { deserializeProject, serializeProject } from './project/serialize'
import { setClipSpeed } from './project/speed-change'
import { addMedia, splitClip } from './project/timeline'
import type { MediaClip, MediaItem, Project } from './project/types'

const VID: MediaItem = { id: 'v', path: 'C:\\Videos\\vlog.mp4', name: 'vlog', kind: 'video', duration: 600, width: 1920, height: 1080, fps: 60, hasVideo: true, hasAudio: true }
const TALL: MediaItem = { ...VID, id: 't', path: 'C:\\Videos\\handy.mp4', width: 1080, height: 1920 }
const IMG: MediaItem = { id: 'i', path: 'C:\\Bilder\\foto.jpg', name: 'foto', kind: 'image', duration: 0, width: 800, height: 600, hasVideo: true, hasAudio: false }
const SONG: MediaItem = { id: 's', path: 'C:\\Musik\\lied.mp3', name: 'lied', kind: 'audio', duration: 120, hasVideo: false, hasAudio: true }

function setup(): { p: Project; video: string; image: string; song: string } {
  const p = addMedia(createEmptyProject(), [VID, IMG, SONG, TALL])
  const [, vt, at] = p.tracks.map((t) => t.id)
  const v: MediaClip = { ...createClip(VID, vt, 0), duration: 10, sourceIn: 100 }
  const i: MediaClip = { ...createClip(IMG, vt, 20), duration: 5 }
  const s: MediaClip = { ...createClip(SONG, at, 0), duration: 30 }
  return { p: { ...p, clips: [v, i, s] }, video: v.id, image: i.id, song: s.id }
}

describe('Bereiche', () => {
  it('zusammenfassen, Fehlendes finden, in Stücke teilen', () => {
    expect(mergeRanges([{ from: 5, to: 8 }, { from: 0, to: 2 }, { from: 1, to: 3 }, { from: 8.2, to: 9 }])).toEqual([
      { from: 0, to: 3 },
      { from: 5, to: 8 },
      { from: 8.2, to: 9 }
    ])
    expect(mergeRanges([{ from: 5, to: 8 }, { from: 8.2, to: 9 }], 0.5)).toEqual([{ from: 5, to: 9 }])
    const have = [{ from: 0, to: 10 }, { from: 20, to: 30 }]
    expect(missingRanges([{ from: 5, to: 25 }], have)).toEqual([{ from: 10, to: 20 }])
    expect(missingRanges([{ from: 2, to: 8 }], have)).toEqual([])
    expect(missingRanges([{ from: 25, to: 40 }], have)).toEqual([{ from: 30, to: 40 }])
    expect(missingRanges([{ from: 9.98, to: 20.01 }], have)).toEqual([{ from: 10, to: 20 }]) // winzige Reste zählen nicht
    expect(chunkRanges([{ from: 0, to: 150 }], 60).map((r) => [r.from, r.to])).toEqual([
      [0, 50],
      [50, 100],
      [100, 150]
    ])
    expect(chunkRanges([{ from: 3, to: 4 }], 60)).toEqual([{ from: 3, to: 4 }])
  })

  it('gebraucht wird, was Clips mit Freistellen zeigen – mit Rand, in der Datei, je Modell; Bilder einmal', () => {
    const s = setup()
    expect(neededRanges(s.p, VID, 'person')).toEqual([])
    let p = setClipCutout(s.p, s.video, 'person')
    expect(neededRanges(p, VID, 'person')).toEqual([{ from: 99.5, to: 110.5 }])
    expect(neededRanges(p, VID, 'all')).toEqual([])
    // Geschwindigkeit ändern behält den Inhalt (Clip wird kürzer) → gleicher Bereich
    const fast = setClipSpeed(p, s.video, 2)
    expect(fast.clips.find((c) => c.id === s.video)!.duration).toBeCloseTo(5, 9)
    expect(neededRanges(fast, VID, 'person')).toEqual([{ from: 99.5, to: 110.5 }])
    // gleiche Länge bei 2× → doppelt so viel Inhalt
    p = { ...p, clips: p.clips.map((c) => (c.id === s.video ? { ...c, speed: 2 } : c)) }
    expect(neededRanges(p, VID, 'person')).toEqual([{ from: 99.5, to: 120.5 }])
    // zweites Stück desselben Videos (geteilt) → ein Bereich
    const split = splitClip(setClipCutout(s.p, s.video, 'person'), s.video, 5)
    expect(split.clips.filter((c) => c.type === 'media' && c.cutout?.model === 'person')).toHaveLength(2) // Teilen behält das Freistellen
    expect(neededRanges(split, VID, 'person')).toEqual([{ from: 99.5, to: 110.5 }])
    // am Dateianfang/-ende abgeschnitten
    const edge = { ...p, clips: p.clips.map((c) => (c.id === s.video ? { ...c, sourceIn: 0.2, speed: undefined, duration: 10 } : c)) }
    expect(neededRanges(edge, VID, 'person')[0].from).toBe(0)
    // Bild: ein einziges Masken-Bild
    expect(neededRanges(setClipCutout(s.p, s.image, 'all'), IMG, 'all')).toEqual([{ from: 0, to: 0 }])
  })
})

describe('Modelle und Masken', () => {
  it('Hochkant-Videos bekommen das Hochkant-Netz; höchstens 30 Masken pro Sekunde', () => {
    expect(netFor('person', 1920, 1080).w).toBe(640)
    expect(netFor('person', 1080, 1920)).toMatchObject({ w: 400, h: 640 })
    expect(netFor('all', 1080, 1920)).toMatchObject({ w: 1024, h: 1024 }) // nur ein Netz
    expect([matteRate(60), matteRate(29.97), matteRate(25), matteRate(undefined), matteRate(0)]).toEqual([30, 30, 25, 30, 30])
    for (const m of MATTE_MODELS) for (const n of [m.landscape, m.portrait].filter(Boolean)) expect(n!.sha256).toMatch(/^[0-9a-f]{64}$/)
  })

  it('findet das Masken-Bild zu einer Datei-Zeit; Fehlendes je Verzeichnis', () => {
    const index: MatteIndex = {
      v: 1,
      model: 'person',
      net: 'x.onnx',
      rate: 30,
      w: 640,
      h: 400,
      segments: [
        { from: 99.5, to: 110.5, frames: 330, file: 'a.mp4' },
        { from: 200, to: 201, frames: 30, file: 'b.mp4' },
        { from: 590, to: 600, frames: 0, file: '' }
      ]
    }
    expect(maskFrameAt(index, 99.5)).toMatchObject({ frame: 0, segment: { file: 'a.mp4' } })
    expect(maskFrameAt(index, 100.51)?.frame).toBe(30)
    expect(maskFrameAt(index, 110.5)?.frame).toBe(329) // nie über das letzte Bild hinaus
    expect(maskFrameAt(index, 150)).toBeNull()
    expect(maskFrameAt(index, 200.5)).toMatchObject({ frame: 15, segment: { file: 'b.mp4' } })
    expect(maskFrameAt(index, 595)).toBeNull() // dort gibt es kein Bild
    expect(missingForIndex(index, [{ from: 105, to: 115 }], false)).toEqual([{ from: 110.5, to: 115 }])
    expect(missingForIndex(index, [{ from: 592, to: 600 }], false)).toEqual([]) // trotzdem erledigt
    expect(missingForIndex(null, [{ from: 0, to: 0 }], true)).toEqual([{ from: 0, to: 0 }])
    expect(missingForIndex(index, [{ from: 0, to: 0 }], true)).toEqual([])
  })
})

describe('Freistellen am Clip', () => {
  it('nur Video und Bild, ein/aus/wechseln, unverändert = dasselbe Projekt', () => {
    const s = setup()
    expect(canCutout(s.p, s.p.clips.find((c) => c.id === s.song)!)).toBe(false)
    expect(setClipCutout(s.p, s.song, 'person')).toBe(s.p)
    const on = setClipCutout(s.p, s.video, 'person')
    expect((on.clips.find((c) => c.id === s.video) as MediaClip).cutout).toEqual({ model: 'person' })
    expect(setClipCutout(on, s.video, 'person')).toBe(on)
    const all = setClipCutout(on, s.video, 'all')
    expect((all.clips.find((c) => c.id === s.video) as MediaClip).cutout).toEqual({ model: 'all' })
    const off = setClipCutout(all, s.video, null)
    expect('cutout' in off.clips.find((c) => c.id === s.video)!).toBe(false)
  })

  it('Speichern/Öffnen (Version 12) behält das Freistellen, ungültige Werte fallen weg', () => {
    const s = setup()
    const p = setClipCutout(setClipCutout(s.p, s.video, 'all'), s.image, 'person')
    const paths = createPathMapper('C:\\Projekte\\test.veyra', win32, () => true)
    const json = serializeProject(p, paths)
    expect(JSON.parse(json).project.version).toBe(12)
    const back = deserializeProject(json, paths).project
    expect((back.clips.find((c) => c.id === s.video) as MediaClip).cutout).toEqual({ model: 'all' })
    expect((back.clips.find((c) => c.id === s.image) as MediaClip).cutout).toEqual({ model: 'person' })
    const bad = JSON.parse(json)
    bad.project.clips[0].cutout = { model: 'zauberei' }
    const back2 = deserializeProject(JSON.stringify(bad), paths).project
    expect('cutout' in back2.clips[0]).toBe(false)
  })
})

describe('Hintergrund und weiche Kante', () => {
  it('Standard durchsichtig; ändern, prüfen, Modellwechsel behält den Hintergrund', () => {
    const s = setup()
    const on = setClipCutout(s.p, s.video, 'person')
    const cut = (p: Project): NonNullable<MediaClip['cutout']> => (p.clips.find((c) => c.id === s.video) as MediaClip).cutout!
    expect(cutoutLook(cut(on))).toEqual({ ...CUTOUT_DEFAULTS, imageId: null })
    const red = updateCutout(on, s.video, { bg: 'color', color: '#FF0000', edge: 30 })
    expect(cut(red)).toEqual({ model: 'person', bg: 'color', color: '#ff0000', edge: 30 })
    // ungültige Werte: falsche Farbe fällt weg, Zahlen werden begrenzt
    expect(cut(updateCutout(red, s.video, { color: 'rot', blur: 250, edge: -5 }))).toEqual({ model: 'person', bg: 'color', blur: 100, edge: 0 })
    expect(updateCutout(red, s.video, { edge: 30 })).toBe(red) // unverändert
    expect(updateCutout(s.p, s.video, { bg: 'blur' })).toBe(s.p) // Freistellen aus → nichts zu ändern
    const all = setClipCutout(red, s.video, 'all')
    expect(cut(all)).toEqual({ model: 'all', bg: 'color', color: '#ff0000', edge: 30 })
    const img = updateCutout(on, s.video, { bg: 'image', imageId: 'i' })
    expect(cutoutLook(cut(img))).toMatchObject({ bg: 'image', imageId: 'i' })
    // „durchsichtig“ wird nicht gespeichert (ist der Standard)
    expect('bg' in cut(updateCutout(img, s.video, { bg: 'none' }))).toBe(false)
  })

  it('Speichern/Öffnen behält Hintergrund und Kante', () => {
    const s = setup()
    const p = updateCutout(setClipCutout(s.p, s.video, 'person'), s.video, { bg: 'blur', blur: 70, edge: 15 })
    const paths = createPathMapper('C:\\Projekte\\test.veyra', win32, () => true)
    const back = deserializeProject(serializeProject(p, paths), paths).project
    expect((back.clips.find((c) => c.id === s.video) as MediaClip).cutout).toEqual({ model: 'person', bg: 'blur', blur: 70, edge: 15 })
  })
})
