import { describe, expect, it } from 'vitest'
import { createClip, createEmptyProject } from './factory'
import { DEFAULT_SILENCE, dbToLinear, findSilences, timelineEnvelope, totalLength, type PeakSource } from './silence'
import { addClip, addMarker, addMedia, clipEnd, clipsOnTrack, removeTimeRanges, setInPoint, setOutPoint, setTrackFlag } from './timeline'
import type { MediaItem, Project } from './types'

const PPS = 100
const loud = 0.5
const quiet = dbToLinear(-60)

/** Hüllkurve aus Abschnitten [Sekunden, Pegel] bauen. */
function env(parts: Array<[number, number]>): Float32Array {
  const vals: number[] = []
  for (const [secs, level] of parts) for (let i = 0; i < Math.round(secs * PPS); i++) vals.push(level)
  return Float32Array.from(vals)
}

describe('findSilences', () => {
  const s = { thresholdDb: -40, minDuration: 0.5, padding: 0.1 }

  it('findet Pausen und lässt den Puffer stehen', () => {
    const r = findSilences(env([[2, loud], [1, quiet], [2, loud]]), PPS, 0, s)
    expect(r).toHaveLength(1)
    expect(r[0].start).toBeCloseTo(2.1)
    expect(r[0].end).toBeCloseTo(2.9)
  })

  it('ignoriert zu kurze Pausen', () => {
    expect(findSilences(env([[2, loud], [0.4, quiet], [2, loud]]), PPS, 0, s)).toHaveLength(0)
  })

  it('am Anfang und Ende kein Puffer nötig', () => {
    const r = findSilences(env([[1, quiet], [2, loud], [1.5, quiet]]), PPS, 10, s)
    expect(r.map((x) => [+x.start.toFixed(2), +x.end.toFixed(2)])).toEqual([
      [10, 10.9],
      [13.1, 14.5]
    ])
  })

  it('Stellen ohne Ton (NaN) sind weder Stille noch Ton', () => {
    const r = findSilences(env([[1, loud], [1, NaN], [1, quiet], [1, loud]]), PPS, 0, s)
    // Pause grenzt links an "kein Ton" → dort kein Puffer
    expect(r).toHaveLength(1)
    expect(r[0].start).toBeCloseTo(2)
    expect(r[0].end).toBeCloseTo(2.9)
  })

  it('höherer Schwellwert findet mehr', () => {
    const mid = dbToLinear(-30)
    const e = env([[1, loud], [1, mid], [1, loud]])
    expect(findSilences(e, PPS, 0, { ...s, thresholdDb: -40 })).toHaveLength(0)
    expect(findSilences(e, PPS, 0, { ...s, thresholdDb: -25 })).toHaveLength(1)
  })
})

// ---------------------------------------------------------------- mit Projekt

const media = (id: string, kind: MediaItem['kind'] = 'video'): MediaItem => ({
  id,
  path: `C:\\${id}.mp4`,
  name: id,
  kind,
  duration: 100,
  hasVideo: kind !== 'audio',
  hasAudio: kind !== 'image'
})

/** Video 1: Clip 0–20 s (Quelle 0–20); Video 2: Facecam 0–20 s. */
function setup(): { p: Project; v1: string; v2: string } {
  let p = addMedia(createEmptyProject(), [media('game'), media('cam')])
  const v1 = p.tracks.find((t) => t.name === 'Video 1')!.id
  const v2 = p.tracks.find((t) => t.name === 'Video 2')!.id
  p = addClip(p, { ...createClip(p.media[0], v1, 0), duration: 20 })
  p = addClip(p, { ...createClip(p.media[1], v2, 0), duration: 20 })
  return { p, v1, v2 }
}

/** Tonwelle: laut, außer 5–8 s (Quelle) leise. */
const peaks: PeakSource = { max: (from) => (from >= 5 && from < 8 ? quiet : loud) }

describe('timelineEnvelope', () => {
  it('nimmt den lautesten hörbaren Clip, stumme Spuren zählen nicht', () => {
    const { p, v2 } = setup()
    const silentCam: PeakSource = { max: () => quiet }
    const { env: e } = timelineEnvelope(p, (id) => (id === 'game' ? peaks : silentCam), 0, 20)
    expect(e.length).toBe(2000)
    expect(e[100]).toBeCloseTo(loud)
    expect(e[600]).toBeCloseTo(quiet)
    // Spiel stumm schalten → nur noch die leise Facecam
    const v1 = p.tracks.find((t) => t.name === 'Video 1')!.id
    const muted = setTrackFlag(p, v1, 'muted', true)
    expect(timelineEnvelope(muted, (id) => (id === 'game' ? peaks : silentCam), 0, 20).env[100]).toBeCloseTo(quiet)
    expect(v2).toBeTruthy()
  })

  it('meldet fehlende Tonwellen und lässt die Stellen offen (NaN)', () => {
    const { p } = setup()
    const { env: e, missing } = timelineEnvelope(p, (id) => (id === 'game' ? peaks : null), 0, 20)
    expect(missing).toEqual(['cam'])
    expect(e[100]).toBeCloseTo(loud)
  })

  it('Lautstärke 0 macht einen Clip still', () => {
    const { p } = setup()
    const p2 = { ...p, clips: p.clips.map((c) => ({ ...c, volume: 0 })) }
    const { env: e } = timelineEnvelope(p2, () => peaks, 0, 20)
    expect(e[100]).toBe(0)
  })
})

describe('removeTimeRanges', () => {
  it('schneidet auf allen Spuren heraus und rückt nach (bleibt synchron)', () => {
    const { p, v1, v2 } = setup()
    const r = removeTimeRanges(p, [{ start: 5, end: 8 }])
    for (const t of [v1, v2]) {
      const cs = clipsOnTrack(r, t)
      expect(cs.map((c) => [c.start, c.duration, c.sourceIn])).toEqual([
        [0, 5, 0],
        [5, 12, 8]
      ])
    }
  })

  it('mehrere Bereiche, Marker und In/Out rücken mit', () => {
    let { p } = setup()
    p = addMarker(addMarker(p, 6), 15)
    p = setOutPoint(setInPoint(p, 1), 18)
    const r = removeTimeRanges(p, [
      { start: 10, end: 12 },
      { start: 2, end: 4 }
    ])
    expect(r.markers.map((m) => m.time)).toEqual([4, 11])
    expect([r.inPoint, r.outPoint]).toEqual([1, 14])
    const v1 = r.tracks.find((t) => t.name === 'Video 1')!.id
    const cs = clipsOnTrack(r, v1)
    expect(cs.map((c) => [c.start, clipEnd(c), c.sourceIn])).toEqual([
      [0, 2, 0],
      [2, 8, 4],
      [8, 16, 12]
    ])
  })

  it('Marker in einem entfernten Bereich landet am Schnitt', () => {
    let { p } = setup()
    p = addMarker(p, 6)
    expect(removeTimeRanges(p, [{ start: 5, end: 8 }]).markers[0].time).toBe(5)
  })

  it('gesperrte Spuren bleiben unverändert', () => {
    const { p, v2 } = setup()
    const locked = setTrackFlag(p, v2, 'locked', true)
    const r = removeTimeRanges(locked, [{ start: 5, end: 8 }])
    expect(clipsOnTrack(r, v2).map((c) => [c.start, c.duration])).toEqual([[0, 20]])
  })

  it('überlappende Bereiche werden zusammengefasst, Bereich am Clip-Ende kürzt nur', () => {
    const { p, v1 } = setup()
    const r = removeTimeRanges(p, [
      { start: 15, end: 18 },
      { start: 17, end: 25 }
    ])
    expect(clipsOnTrack(r, v1).map((c) => [c.start, c.duration])).toEqual([[0, 15]])
  })

  it('Gesamtlänge der Schnitte', () => {
    expect(totalLength([{ start: 1, end: 2.5 }, { start: 4, end: 5 }])).toBe(2.5)
    expect(DEFAULT_SILENCE.thresholdDb).toBeLessThan(0)
  })
})
