import { describe, expect, it } from 'vitest'
import { createClip, createEmptyProject } from '@shared/project/factory'
import { addClip, addMedia, trimClipEnd } from '@shared/project/timeline'
import { setKeyframe } from '@shared/project/keyframes'
import type { MediaItem } from '@shared/project/types'
import { badgeAt, cutBadges, cutNear, hitTest, KEYFRAME_PX, keyframeMarkAt, keyframeMarks, layoutTracks, rulerLabel, tickStep, timeToX, xToTime, zoomAround } from './geometry'

const media: MediaItem = { id: 'm', path: 'C:\\a.mp4', name: 'a', kind: 'video', duration: 100, hasVideo: true, hasAudio: true }

describe('Timeline-Geometrie', () => {
  const v = { pxPerSec: 10, scrollTime: 5 }

  it('rechnet Zeit und Pixel hin und zurück', () => {
    expect(timeToX(15, v)).toBe(100)
    expect(xToTime(100, v)).toBe(15)
  })

  it('stapelt die Spuren untereinander', () => {
    const rows = layoutTracks(createEmptyProject().tracks)
    expect(rows.map((r) => r.y)).toEqual([0, 69, 138, 191])
  })

  it('erkennt Clip, Kanten und leere Fläche', () => {
    let p = addMedia(createEmptyProject(), [media])
    const track = p.tracks[1]
    p = addClip(p, { ...createClip(media, track.id, 10), duration: 10 }) // 10–20 s → x 50–150
    const rows = layoutTracks(p.tracks)
    const y = rows[1].y + 10
    expect(hitTest(p, rows, v, 100, y)).toMatchObject({ type: 'clip', edge: null })
    expect(hitTest(p, rows, v, 52, y)).toMatchObject({ type: 'clip', edge: 'start' })
    expect(hitTest(p, rows, v, 148, y)).toMatchObject({ type: 'clip', edge: 'end' })
    expect(hitTest(p, rows, v, 300, y)).toMatchObject({ type: 'empty', time: 35 })
    expect(hitTest(p, rows, v, 100, rows[0].y + 5)).toMatchObject({ type: 'empty' })
  })

  it('wählt passende Abstände für die Zeitleiste', () => {
    expect(tickStep(100).major).toBe(1) // 100 px pro Sekunde
    expect(tickStep(0.1).major).toBe(900) // 3-Stunden-Video auf dem Bildschirm
    expect(tickStep(6000).major).toBe(1 / 60)
    const { major, minor } = tickStep(20)
    expect(major).toBe(5)
    expect(major % minor).toBe(0)
  })

  it('beschriftet die Zeitleiste lesbar', () => {
    expect(rulerLabel(3725, 60, 60)).toBe('1:02:05')
    expect(rulerLabel(65, 5, 60)).toBe('1:05')
    expect(rulerLabel(7.5, 0.5, 60)).toBe('0:07.5')
  })

  it('zoomt um die Mausposition', () => {
    const z = zoomAround({ pxPerSec: 10, scrollTime: 0 }, 200, 2, 0.01, 600)
    expect(z.pxPerSec).toBe(20)
    expect(xToTime(200, z)).toBeCloseTo(20, 9) // vorher auch 20 s unter der Maus
  })
})

describe('Übergangs-Knöpfe', () => {
  it('nur an Schnitten zwischen direkt aneinanderliegenden Videos/Bildern', () => {
    const vid: MediaItem = { id: 'v', path: 'C:\\v.mp4', name: 'v', kind: 'video', duration: 60, width: 1920, height: 1080, hasVideo: true, hasAudio: true }
    let p = addMedia(createEmptyProject(), [vid])
    const track = p.tracks.find((t) => t.kind === 'video')!.id
    const a = { ...createClip(vid, track, 0), duration: 5 }
    const b = { ...createClip(vid, track, 5), duration: 5, sourceIn: 20 }
    const c = { ...createClip(vid, track, 12), duration: 5 } // Lücke davor → kein Schnitt
    p = addClip(addClip(addClip(p, a), b), c)
    const rows = layoutTracks(p.tracks)
    const badges = cutBadges(p, rows, { pxPerSec: 10, scrollTime: 0 }, 1000)
    expect(badges).toHaveLength(1)
    expect(badges[0]).toMatchObject({ clipId: a.id, time: 5, x: 50, has: false })
    expect(badgeAt(badges, 52, badges[0].y + 3)?.clipId).toBe(a.id)
    expect(badgeAt(badges, 70, badges[0].y)).toBeNull()
    expect(cutNear(badges, rows, 60, badges[0].y, 12)?.clipId).toBe(a.id)
    expect(cutNear(badges, rows, 70, badges[0].y, 12)).toBeNull()
    // außerhalb des sichtbaren Bereichs wird nichts berechnet
    expect(cutBadges(p, rows, { pxPerSec: 10, scrollTime: 30 }, 1000)).toHaveLength(0)
  })
})

describe('Keyframe-Rauten', () => {
  it('eine Raute je Keyframe-Stelle, unten im Clip; nur innerhalb des Clips und des sichtbaren Bereichs', () => {
    const vid: MediaItem = { id: 'v', path: 'C:\\v.mp4', name: 'v', kind: 'video', duration: 60, width: 1920, height: 1080, hasVideo: true, hasAudio: true }
    let p = addMedia(createEmptyProject(), [vid])
    const track = p.tracks.find((t) => t.kind === 'video')!.id
    const a = { ...createClip(vid, track, 10), duration: 10, sourceIn: 5 }
    p = addClip(p, a)
    p = setKeyframe(p, a.id, 'scale', 12, 1)
    p = setKeyframe(p, a.id, 'x', 12, 0.3) // gleiche Stelle → eine Raute
    p = setKeyframe(p, a.id, 'scale', 16, 2)
    p = trimClipEnd(p, a.id, 15) // 16 s liegt jetzt hinter dem Clip-Ende → keine Raute
    const rows = layoutTracks(p.tracks)
    const row = rows.find((r) => r.track.id === track)!
    const marks = keyframeMarks(p, rows, { pxPerSec: 10, scrollTime: 0 }, 1000)
    expect(marks).toHaveLength(1)
    expect(marks[0]).toMatchObject({ clipId: a.id, time: 12, x: 120, locked: false })
    expect(marks[0].y).toBeGreaterThan(row.y + row.height / 2)
    expect(marks[0].y).toBeLessThan(row.y + row.height)
    expect(keyframeMarkAt(marks, 124, marks[0].y + 2)?.time).toBe(12)
    expect(keyframeMarkAt(marks, 130, marks[0].y)).toBeNull()
    expect(keyframeMarks(p, rows, { pxPerSec: 10, scrollTime: 40 }, 1000)).toHaveLength(0)
    expect(KEYFRAME_PX).toBeGreaterThan(6)
  })
})

describe('Zeitleisten-Beschriftung', () => {
  it('rundet Rechenungenauigkeiten (kein doppeltes „0:00“)', () => {
    let t = 0
    const labels: string[] = []
    for (let i = 0; i < 6; i++, t += 0.1 * 10) labels.push(rulerLabel(t - 1e-9, 1, 30))
    expect(labels).toEqual(['0:00', '0:01', '0:02', '0:03', '0:04', '0:05'])
    expect(rulerLabel(4.9999999, 1, 30)).toBe('0:05')
  })
})
