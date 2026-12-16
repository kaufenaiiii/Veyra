import { copyClips, pasteClips } from './clipboard'
import { deserializeProject, serializeProject } from './serialize'
import { describe, expect, it } from 'vitest'
import { createClip, createEmptyProject } from './factory'
import {
  addClip,
  addMarker,
  addMedia,
  addTrack,
  clipsAt,
  clipsOnTrack,
  closeGaps,
  deleteClips,
  detachAudio,
  toggleClipMute,
  findFreeStart,
  jumpTarget,
  moveClip,
  projectDuration,
  removeTrack,
  setInPoint,
  setOutPoint,
  setTrackFlag,
  splitAt,
  splitClip,
  toggleMarker,
  trimClipEnd,
  trimClipStart,
  updateClipAudio
} from './timeline'
import { snapClipStart, snapCandidates, snapTime } from './snap'
import type { Clip, MediaClip, MediaItem, Project } from './types'

const video = (id: string, duration = 100): MediaItem => ({
  id,
  path: `C:\\v\\${id}.mp4`,
  name: id,
  kind: 'video',
  duration,
  width: 1920,
  height: 1080,
  fps: 60,
  hasVideo: true,
  hasAudio: true
})
const audio: MediaItem = { id: 'a', path: 'C:\\a.mp3', name: 'a', kind: 'audio', duration: 50, hasVideo: false, hasAudio: true }
const image: MediaItem = { id: 'img', path: 'C:\\b.png', name: 'b', kind: 'image', duration: 0, hasVideo: true, hasAudio: false }

/** Projekt mit drei Clips à 10 s auf "Video 1": [0–10] [10–20] [30–40] */
function setup(): { p: Project; v1: string; a1: string; ids: string[] } {
  let p = addMedia(createEmptyProject(), [video('m', 100), audio, image])
  const v1 = p.tracks.find((t) => t.name === 'Video 1')!.id
  const a1 = p.tracks.find((t) => t.name === 'Ton 1')!.id
  const m = p.media[0]
  const ids: string[] = []
  for (const [start, sourceIn] of [
    [0, 0],
    [10, 20],
    [30, 50]
  ]) {
    const c: Clip = { ...createClip(m, v1, start), duration: 10, sourceIn }
    ids.push(c.id)
    p = addClip(p, c)
  }
  return { p, v1, a1, ids }
}

const byId = (p: Project, id: string): Clip => p.clips.find((c) => c.id === id)!
const mediaClips = (cs: Clip[]): MediaClip[] => cs.filter((c): c is MediaClip => c.type === 'media')

describe('findFreeStart', () => {
  const clips = setup().p.clips
  it('nimmt die Wunschposition, wenn dort Platz ist', () => {
    expect(findFreeStart(clips, 22, 5)).toBe(22)
  })
  it('weicht in die nächste passende Lücke aus', () => {
    expect(findFreeStart(clips, 5, 5)).toBe(20) // Lücke 20–30
    expect(findFreeStart(clips, 25, 15)).toBe(40) // Lücke zu klein → hinter dem letzten Clip
  })
})

describe('Clips einfügen und verschieben', () => {
  it('verhindert Überlappung beim Einfügen', () => {
    const { p, v1 } = setup()
    const p2 = addClip(p, { ...createClip(p.media[0], v1, 5), duration: 5 })
    const added = p2.clips[p2.clips.length - 1]
    expect(added.start).toBe(20)
  })

  it('legt Ton nicht auf Videospuren und umgekehrt', () => {
    const { p, v1, a1 } = setup()
    expect(addClip(p, createClip(audio, v1, 0))).toBe(p)
    expect(addClip(p, createClip(p.media[0], a1, 0))).toBe(p)
    expect(addClip(p, createClip(audio, a1, 0)).clips).toHaveLength(4)
  })

  it('Bilder bekommen 5 Sekunden', () => {
    expect(createClip(image, 'x', 0).duration).toBe(5)
  })

  it('verschiebt einen Clip in eine Lücke', () => {
    const { p, ids } = setup()
    // Wunsch 15 würde Clip 2 (10–20) überlappen → weicht auf 20 aus
    expect(byId(moveClip(p, ids[2], 15), ids[2]).start).toBe(20)
    // Wunsch 21: frei, weil der Clip seinen alten Platz (30–40) selbst freigibt
    expect(byId(moveClip(p, ids[2], 21), ids[2]).start).toBe(21)
  })

  it('schiebt einen Clip auf eine andere Spur', () => {
    const { p, ids } = setup()
    const v2 = p.tracks.find((t) => t.name === 'Video 2')!.id
    const moved = byId(moveClip(p, ids[0], 3, v2), ids[0])
    expect(moved.trackId).toBe(v2)
    expect(moved.start).toBe(3)
  })

  it('rastet auf ganze Bilder ein und geht nie unter 0', () => {
    const { p, ids } = setup()
    expect(byId(moveClip(p, ids[2], 33.3333), ids[2]).start).toBeCloseTo(2000 / 60, 9)
    const p2 = deleteClips(p, [ids[0]], false)
    expect(byId(moveClip(p2, ids[1], -5), ids[1]).start).toBe(0)
  })

  it('ignoriert gesperrte Spuren', () => {
    const { p, v1, ids } = setup()
    const locked = setTrackFlag(p, v1, 'locked', true)
    expect(moveClip(locked, ids[2], 50)).toBe(locked)
    expect(deleteClips(locked, ids)).toBe(locked)
  })
})

describe('Trimmen', () => {
  it('kürzt den Anfang und verschiebt den Quell-Startpunkt mit', () => {
    const { p, ids } = setup()
    const c = byId(trimClipStart(p, ids[2], 33), ids[2])
    expect(c).toMatchObject({ start: 33, duration: 7, sourceIn: 53 })
  })

  it('kann den Anfang nicht vor den Quellanfang oder in den Nachbarn ziehen', () => {
    const { p, ids } = setup()
    expect(byId(trimClipStart(p, ids[0], -3), ids[0]).start).toBe(0)
    // Clip 3 hat sourceIn 50 → könnte bis 0 zurück, aber Nachbar endet bei 20
    expect(byId(trimClipStart(p, ids[2], 5), ids[2])).toMatchObject({ start: 20, sourceIn: 40, duration: 20 })
  })

  it('verlängert das Ende höchstens bis zum Nachbarn bzw. Quellende', () => {
    const { p, ids } = setup()
    expect(byId(trimClipEnd(p, ids[1], 28), ids[1]).duration).toBe(18)
    expect(byId(trimClipEnd(p, ids[1], 99), ids[1]).duration).toBe(20) // Nachbar bei 30
    expect(byId(trimClipEnd(p, ids[2], 500), ids[2]).duration).toBe(50) // Quelle 100 s, sourceIn 50
  })

  it('lässt mindestens ein Bild übrig', () => {
    const { p, ids } = setup()
    expect(byId(trimClipEnd(p, ids[0], -10), ids[0]).duration).toBeCloseTo(1 / 60, 9)
  })
})

describe('Teilen (S)', () => {
  it('teilt einen Clip in zwei passende Hälften', () => {
    const { p, ids } = setup()
    const p2 = splitClip(p, ids[1], 14)
    expect(p2.clips).toHaveLength(4)
    const [l, r] = clipsOnTrack(p2, byId(p, ids[1]).trackId).filter((c) => c.start >= 10 && c.start < 30)
    expect(l).toMatchObject({ id: ids[1], start: 10, duration: 4, sourceIn: 20 })
    expect(r).toMatchObject({ start: 14, duration: 6, sourceIn: 24 })
    expect(r.id).not.toBe(l.id)
  })

  it('teilt nicht an der Kante', () => {
    const { p, ids } = setup()
    expect(splitClip(p, ids[1], 10)).toBe(p)
    expect(splitClip(p, ids[1], 20)).toBe(p)
  })

  it('übernimmt Ein- und Ausblenden richtig', () => {
    const { p, ids } = setup()
    const withFades = updateClipAudio(p, ids[0], { fadeIn: 2, fadeOut: 3 })
    const p2 = splitClip(withFades, ids[0], 5)
    const [l, r] = mediaClips(p2.clips.filter((c) => c.start < 10))
    expect([l.fadeIn, l.fadeOut, r.fadeIn, r.fadeOut]).toEqual([2, 0, 0, 3])
  })

  it('splitAt teilt ohne Auswahl alle Clips unter dem Abspielkopf', () => {
    const { p, a1 } = setup()
    const p1 = addClip(p, createClip(audio, a1, 0))
    expect(splitAt(p1, 5).clips).toHaveLength(6)
  })

  it('splitAt teilt mit Auswahl nur die gewählten', () => {
    const { p, a1, ids } = setup()
    const p1 = addClip(p, createClip(audio, a1, 0))
    expect(splitAt(p1, 5, [ids[0]]).clips).toHaveLength(5)
    // gewählter Clip liegt nicht unter dem Abspielkopf → nichts passiert
    expect(splitAt(p1, 5, [ids[2]]).clips).toHaveLength(4)
  })
})

describe('Löschen und Lücken', () => {
  it('schließt die Lücke automatisch (Ripple)', () => {
    const { p, ids } = setup()
    const p2 = deleteClips(p, [ids[0]], true)
    expect(byId(p2, ids[1]).start).toBe(0)
    expect(byId(p2, ids[2]).start).toBe(20)
  })

  it('lässt die Lücke, wenn Ripple aus ist', () => {
    const { p, ids } = setup()
    const p2 = deleteClips(p, [ids[0]], false)
    expect(byId(p2, ids[1]).start).toBe(10)
  })

  it('Ripple mit mehreren gelöschten Clips', () => {
    const { p, ids } = setup()
    const p2 = deleteClips(p, [ids[0], ids[1]], true)
    expect(byId(p2, ids[2]).start).toBe(10)
  })

  it('closeGaps schiebt alles zusammen', () => {
    const { p, v1, ids } = setup()
    const p2 = closeGaps(p, v1)
    expect(byId(p2, ids[2]).start).toBe(20)
    expect(projectDuration(p2)).toBe(30)
  })
})

describe('Ton', () => {
  it('begrenzt Lautstärke und Blenden', () => {
    const { p, ids } = setup()
    const [c] = mediaClips([byId(updateClipAudio(p, ids[0], { volume: 9, fadeIn: 7, fadeOut: 7 }), ids[0])])
    expect(c.volume).toBe(4)
    expect(c.fadeIn + c.fadeOut).toBeLessThanOrEqual(c.duration)
  })
})

describe('Spuren, Marker, In/Out', () => {
  it('fügt Spuren hinzu und entfernt nur leere', () => {
    const { p, v1 } = setup()
    const p2 = addTrack(p, 'video')
    expect(p2.tracks[0].name).toBe('Video 3')
    expect(removeTrack(p2, v1)).toBe(p2) // hat Clips
    expect(removeTrack(p2, p2.tracks[0].id).tracks).toHaveLength(4)
  })

  it('setzt Marker ohne Doppelte, sortiert', () => {
    const { p } = setup()
    const p2 = addMarker(addMarker(addMarker(p, 20), 5), 20)
    expect(p2.markers.map((m) => m.time)).toEqual([5, 20])
  })

  it('M auf vorhandenem Marker entfernt ihn wieder', () => {
    const { p } = setup()
    const p2 = toggleMarker(p, 12)
    expect(p2.markers.map((m) => m.time)).toEqual([12])
    expect(toggleMarker(p2, 12).markers).toHaveLength(0)
    expect(toggleMarker(p2, 13).markers).toHaveLength(2)
  })

  it('Pfeil hoch/runter springt zu Markern, Schnitten und In/Out', () => {
    const { p } = setup() // Clips [0–10] [10–20] [30–40]
    const p2 = setInPoint(addMarker(p, 25), 33)
    expect(jumpTarget(p2, 0, 1)).toBe(10)
    expect(jumpTarget(p2, 10, 1)).toBe(20)
    expect(jumpTarget(p2, 20, 1)).toBe(25)
    expect(jumpTarget(p2, 25, 1)).toBe(30)
    expect(jumpTarget(p2, 30, 1)).toBe(33)
    expect(jumpTarget(p2, 33, 1)).toBe(40)
    expect(jumpTarget(p2, 40, 1)).toBeNull()
    expect(jumpTarget(p2, 26.5, -1)).toBe(25)
    expect(jumpTarget(p2, 5, -1)).toBe(0)
    expect(jumpTarget(p2, 0, -1)).toBeNull()
  })

  it('In/Out bleiben in richtiger Reihenfolge', () => {
    const { p } = setup()
    const p2 = setOutPoint(setInPoint(p, 10), 20)
    expect([p2.inPoint, p2.outPoint]).toEqual([10, 20])
    const p3 = setInPoint(p2, 25)
    expect([p3.inPoint, p3.outPoint]).toEqual([25, null])
  })

  it('clipsAt findet Clips unter dem Abspielkopf', () => {
    const { p, ids } = setup()
    expect(clipsAt(p, 10).map((c) => c.id)).toEqual([ids[1]])
    expect(clipsAt(p, 25)).toHaveLength(0)
  })
})

describe('Einrasten (Magnet)', () => {
  it('rastet innerhalb der Schwelle ein', () => {
    expect(snapTime(9.9, [0, 10, 20], 0.2)).toEqual({ time: 10, snappedTo: 10 })
    expect(snapTime(9.5, [0, 10, 20], 0.2)).toEqual({ time: 9.5, snappedTo: null })
  })

  it('beim Verschieben rastet die nähere Kante ein', () => {
    // Clip 5 s lang bei 14.9 → Ende 19.9 rastet an 20 ein
    expect(snapClipStart(14.9, 5, [0, 10, 20], 0.2).time).toBeCloseTo(15, 9)
    expect(snapClipStart(10.1, 5, [0, 10, 20], 0.2).time).toBe(10)
  })

  it('Kandidaten enthalten Clip-Kanten, Abspielkopf, Marker, In/Out', () => {
    const { p, ids } = setup()
    const p2 = setInPoint(addMarker(p, 45), 50)
    const c = snapCandidates(p2, 12.5, [ids[2]])
    expect(c).toEqual([0, 10, 12.5, 20, 45, 50])
  })
})

describe('Clip-Kontextmenü', () => {
  it('trennt Ton synchron mit Versatz, Blenden und Tempo, ohne das Video zu ändern', () => {
    const { p, ids, a1 } = setup()
    const src = { ...byId(p, ids[1]) as MediaClip, speed: 1.25, fadeIn: 1, fadeOut: 2, volume: 0.63 }
    const before = { ...p, clips: p.clips.map((c) => c.id === src.id ? src : c) }
    const result = detachAudio(before, src.id)
    const tone = result.clips.at(-1) as MediaClip
    expect(tone).toMatchObject({ start: 10, sourceIn: 20, duration: 10, speed: 1.25, trackId: a1, fadeIn: 1, fadeOut: 2, volume: 0.63 })
    expect(tone.id).not.toBe(src.id)
    expect(result.media.find((m) => m.id === tone.mediaId)).toMatchObject({ kind: 'audio', path: p.media[0].path })
    expect(src.volume).toBe(0.63)
    expect(byId(result, src.id)).toMatchObject({ volume: 0 })
    expect(detachAudio(result, src.id)).toBe(result)
    const pasted = pasteClips(result, copyClips(result, [tone.id])!, 50)
    expect(byId(pasted.project, pasted.ids[0])).toMatchObject({ mediaId: tone.mediaId, trackId: a1 })
    expect(pasted.project.media.length).toBe(result.media.length)
  })
  it('schützt gesperrte Spuren und legt bei Platzmangel eine weitere Tonspur an', () => {
    const { p, v1, ids } = setup()
    const locked = setTrackFlag(p, v1, 'locked', true)
    expect(toggleClipMute(locked, ids[0])).toBe(locked)
    expect(detachAudio(locked, ids[0])).toBe(locked)
    const full = { ...p, tracks: p.tracks.map((t) => t.kind === 'audio' ? { ...t, locked: true } : t) }
    const result = detachAudio(full, ids[0])
    expect(result.tracks.length).toBe(full.tracks.length + 1)
    expect(result.clips.at(-1)?.trackId).toBe(result.tracks.at(-1)?.id)
  })
  it('behält den Pegel beim Stummschalten über Speichern und Öffnen hinweg', () => {
    const { p, ids } = setup()
    const paths = { toRelative: (v: string) => v, toAbsolute: (v: string) => v, exists: () => true }
    const muted = toggleClipMute(updateClipAudio(p, ids[0], { volume: 0.64 }), ids[0])
    const loaded = deserializeProject(serializeProject(muted, paths), paths).project
    expect(byId(toggleClipMute(loaded, ids[0]), ids[0])).toMatchObject({ volume: 0.64 })
  })
})
