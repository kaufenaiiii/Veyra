import { win32 } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { BeatResult } from '../audio/beats'
import { beatPoints, clipBeats, setClipBeats } from './beats'
import { createClip, createEmptyProject } from './factory'
import { createPathMapper } from './path-mapper'
import { deserializeProject, serializeProject } from './serialize'
import { snapCandidates, snapTime } from './snap'
import { setClipRamp, setClipSpeed } from './speed-change'
import { timelineAt } from './speed'
import { addClip, addMedia, jumpTarget, splitClip } from './timeline'
import type { MediaClip, MediaItem, Project } from './types'

const SONG: MediaItem = { id: 'm', path: 'C:\\Musik\\lied.mp3', name: 'lied', kind: 'audio', duration: 120, hasVideo: false, hasAudio: true }
const VID: MediaItem = { id: 'v', path: 'C:\\Videos\\spiel.mp4', name: 'spiel', kind: 'video', duration: 600, width: 1920, height: 1080, hasVideo: true, hasAudio: true }

/** Lied mit 120 BPM: Beats alle 0,5 s ab 0,25 s, Taktanfang auf jedem 4. Beat ab Beat 1 */
const BEATS: BeatResult = (() => {
  const beats: number[] = []
  for (let t = 0.25; t < 120; t += 0.5) beats.push(Math.round(t * 1000) / 1000)
  const downbeats: number[] = []
  for (let i = 1; i < beats.length; i += 4) downbeats.push(i)
  return { v: 2, tempo: 120, beats, downbeats }
})()
const beatsOf = (path: string): BeatResult | null => (path === SONG.path ? BEATS : null)

/** Musik-Clip 10–30 s (Lied ab 4 s) auf der Tonspur, Video 0–60 s darüber */
function setup(): { p: Project; song: string; video: string } {
  let p = addMedia(createEmptyProject(), [SONG, VID])
  const audio = p.tracks.find((t) => t.kind === 'audio')!.id
  const videoTrack = p.tracks.find((t) => t.kind === 'video')!.id
  const song: MediaClip = { ...createClip(SONG, audio, 10), duration: 20, sourceIn: 4 }
  const video: MediaClip = { ...createClip(VID, videoTrack, 0), duration: 60, sourceIn: 0 }
  p = addClip(addClip(p, song), video)
  return { p, song: song.id, video: video.id }
}
const clip = (p: Project, id: string): MediaClip => p.clips.find((c) => c.id === id) as MediaClip

describe('Beats auf der Timeline', () => {
  it('nur der gezeigte Ausschnitt, an die richtige Stelle verschoben, Taktanfänge markiert', () => {
    const { p, song } = setup()
    const marks = clipBeats(clip(p, song), BEATS)
    expect(marks).toHaveLength(40) // 20 s × 2 Beats
    expect(marks[0]).toEqual({ time: 10.25, down: false }) // Datei 4,25 s → Timeline 10,25 s
    expect(marks.filter((m) => m.down).map((m) => m.time).slice(0, 3)).toEqual([10.75, 12.75, 14.75])
    expect(marks[marks.length - 1].time).toBeCloseTo(29.75, 9)
    // nur ein Bereich (zum Zeichnen)
    expect(clipBeats(clip(p, song), BEATS, 20, 22).map((m) => m.time)).toEqual([20.25, 20.75, 21.25, 21.75])
    expect(clipBeats(clip(p, song), BEATS, 40, 50)).toEqual([])
  })

  it('folgt Geschwindigkeit und Kurve', () => {
    const { p, song } = setup()
    const fast = clip(setClipSpeed(p, song, 2), song)
    const m2 = clipBeats(fast, BEATS)
    expect(m2).toHaveLength(40)
    expect(m2[1].time - m2[0].time).toBeCloseTo(0.25, 9)
    const ramp = setClipRamp(p, song, [
      { src: 4, speed: 1 },
      { src: 24, speed: 3 }
    ])
    const c = clip(ramp, song)
    const mr = clipBeats(c, BEATS)
    mr.forEach((m, i) => expect(m.time).toBeCloseTo(timelineAt(c, 4.25 + i * 0.5), 9))
    expect(mr[mr.length - 1].time - mr[mr.length - 2].time).toBeLessThan(mr[1].time - mr[0].time)
  })

  it('zeigen/ausblenden; nur gezeigte Beats zählen zum Einrasten und Springen', () => {
    const { p, song, video } = setup()
    expect(beatPoints(p, beatsOf)).toEqual([])
    const on = setClipBeats(p, song, true)
    expect(clip(on, song).beats).toBe(true)
    expect(setClipBeats(on, song, true)).toBe(on)
    expect(setClipBeats(on, video, false)).toBe(on)
    const pts = beatPoints(on, beatsOf)
    expect(pts).toHaveLength(40)
    expect(beatPoints(on, beatsOf, [song])).toEqual([]) // beim Ziehen des Musik-Clips selbst nicht
    // Einrasten: 12,3 s rastet am Beat 12,25 s ein
    expect(snapTime(12.3, snapCandidates(on, 0, [video], pts), 0.1).time).toBe(12.25)
    // Springen: von 12,25 s zum nächsten Beat, nicht zum nächsten Schnitt
    expect(jumpTarget(on, 12.25, 1, pts)).toBe(12.75)
    expect(jumpTarget(on, 12.25, -1, pts)).toBe(11.75)
    const off = setClipBeats(on, song, false)
    expect('beats' in clip(off, song)).toBe(false)
  })

  it('Teilen: beide Stücke zeigen ihre Beats weiter an derselben Stelle', () => {
    const { p, song } = setup()
    const on = setClipBeats(p, song, true)
    const s = splitClip(on, song, 20)
    const pieces = s.clips.filter((c) => c.type === 'media' && c.mediaId === SONG.id) as MediaClip[]
    expect(pieces).toHaveLength(2)
    expect(pieces.every((c) => c.beats)).toBe(true)
    expect(beatPoints(s, beatsOf)).toEqual(beatPoints(on, beatsOf))
  })

  it('Speichern + Öffnen (Version 11); alte Dateien ohne Beats', () => {
    const { p, song } = setup()
    const on = setClipBeats(p, song, true)
    const paths = createPathMapper('C:\\Projekte\\a.veyra', win32, () => true)
    expect(deserializeProject(serializeProject(on, paths), paths).project).toEqual(on)
    const raw = JSON.parse(serializeProject(on, paths))
    raw.project.clips.forEach((c: Record<string, unknown>) => (c['beats'] = 'ja'))
    expect(deserializeProject(JSON.stringify(raw), paths).project.clips.some((c) => 'beats' in c)).toBe(false)
  })
})
