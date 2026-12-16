import { describe, expect, it } from 'vitest'
import { copyClips, duplicateClips, pasteClips } from './clipboard'
import { createClip, createEmptyProject } from './factory'
import { setTrackFlag } from './timeline'
import type { MediaClip, MediaItem, Project } from './types'

const video: MediaItem = { id: 'v', path: 'C:\\v\\film.mp4', name: 'film', kind: 'video', duration: 100, width: 1920, height: 1080, fps: 60, hasVideo: true, hasAudio: true }
const audio: MediaItem = { id: 'a', path: 'C:\\a.mp3', name: 'a', kind: 'audio', duration: 50, hasVideo: false, hasAudio: true }

/** Video 1: [0–10 mit Übergang] [10–20]; Ton 1: [0–5] */
function setup(): { p: Project; v1: string; v2: string; a1: string; ids: string[] } {
  const p0 = createEmptyProject()
  const [v2, v1, a1] = p0.tracks.map((t) => t.id)
  const c1: MediaClip = {
    ...createClip(video, v1, 0),
    duration: 10,
    effects: [{ id: 'fx1', pluginId: 'blur', enabled: true, params: {} }],
    transition: { id: 'tr1', pluginId: 'fade', duration: 1, params: {} }
  }
  const c2: MediaClip = { ...createClip(video, v1, 10), duration: 10, sourceIn: 10 }
  const c3: MediaClip = { ...createClip(audio, a1, 0), duration: 5 }
  const p: Project = { ...p0, media: [video, audio], clips: [c1, c2, c3] }
  return { p, v1, v2, a1, ids: [c1.id, c2.id, c3.id] }
}

const clip = (p: Project, id: string): MediaClip => p.clips.find((c) => c.id === id) as MediaClip

describe('Kopieren und Einfügen', () => {
  it('am Abspielkopf auf derselben Spur, Abstände und Übergang bleiben, neue IDs', () => {
    const { p, v1, a1, ids } = setup()
    const data = copyClips(p, ids)!
    expect(data.start).toBe(0)
    expect(data.end).toBe(20)
    const r = pasteClips(p, data, 30)
    expect(r.ids).toHaveLength(3)
    const pasted = r.ids.map((id) => clip(r.project, id)).sort((a, b) => a.start - b.start || a.trackId.localeCompare(b.trackId))
    const vids = pasted.filter((c) => c.trackId === v1)
    expect(vids.map((c) => [c.start, c.duration, c.sourceIn])).toEqual([
      [30, 10, 0],
      [40, 10, 10]
    ])
    expect(pasted.find((c) => c.trackId === a1)?.start).toBe(30)
    expect(vids[0].transition?.pluginId).toBe('fade')
    expect(vids[0].transition?.id).not.toBe('tr1')
    expect(vids[0].effects[0].id).not.toBe('fx1')
    expect(new Set([...p.clips.map((c) => c.id), ...r.ids]).size).toBe(6)
    expect(r.project.media).toHaveLength(2)
  })

  it('Übergang fällt weg, wenn der Clip danach nicht mitkopiert wird', () => {
    const { p, ids } = setup()
    const data = copyClips(p, [ids[0]])!
    expect(data.clips[0].type === 'media' && data.clips[0].transition).toBeFalsy()
    expect(clip(p, ids[0]).transition).toBeTruthy() // Original unverändert
  })

  it('kein Platz → andere Spur derselben Art, dann eine neue Spur', () => {
    const { p, v1, v2, ids } = setup()
    const data = copyClips(p, [ids[1]])!
    const r1 = pasteClips(p, data, 5) // überlappt [0–10]/[10–20] auf Video 1
    expect(clip(r1.project, r1.ids[0]).trackId).toBe(v2)
    expect(clip(r1.project, r1.ids[0]).start).toBe(5)
    const r2 = pasteClips(r1.project, data, 5) // jetzt auch Video 2 belegt
    const t = clip(r2.project, r2.ids[0]).trackId
    expect([v1, v2]).not.toContain(t)
    expect(r2.project.tracks.find((x) => x.id === t)?.kind).toBe('video')
    expect(r2.project.tracks).toHaveLength(p.tracks.length + 1)
  })

  it('gesperrte Spur wird ausgelassen, Ton bleibt auf Tonspuren', () => {
    const { p, v1, v2, a1, ids } = setup()
    const locked = setTrackFlag(p, v1, 'locked', true)
    const r = pasteClips(locked, copyClips(locked, [ids[1], ids[2]])!, 50)
    const byKind = r.ids.map((id) => clip(r.project, id))
    expect(byKind.find((c) => c.mediaId === 'v')?.trackId).toBe(v2)
    expect(byKind.find((c) => c.mediaId === 'a')?.trackId).toBe(a1)
  })

  it('in ein anderes Projekt: fehlende Dateien kommen mit, vorhandene (gleicher Pfad) werden benutzt', () => {
    const { p, ids } = setup()
    const data = copyClips(p, [ids[0], ids[2]])!
    const other = createEmptyProject()
    const r = pasteClips(other, data, 0)
    expect(r.project.media.map((m) => m.path).sort()).toEqual([audio.path, video.path].sort())
    const known: Project = { ...createEmptyProject(), media: [{ ...video, id: 'schon-da', path: 'c:\\V\\FILM.mp4' }] }
    const r2 = pasteClips(known, data, 0)
    expect(r2.project.media).toHaveLength(2)
    expect(r2.ids.map((id) => clip(r2.project, id).mediaId)).toContain('schon-da')
  })

  it('Verdoppeln legt die Kopie direkt hinter die Auswahl; leere Auswahl ändert nichts', () => {
    const { p, v1, ids } = setup()
    const r = duplicateClips(p, [ids[0], ids[1]])
    const copies = r.ids.map((id) => clip(r.project, id)).sort((a, b) => a.start - b.start)
    expect(copies.map((c) => [c.trackId === v1, c.start])).toEqual([
      [true, 20],
      [true, 30]
    ])
    expect(duplicateClips(p, []).project).toBe(p)
    expect(copyClips(p, ['gibts-nicht'])).toBeNull()
  })
})

it('Rechtsklick bevorzugt die angeklickte freie Spur und schützt gesperrte Spuren', () => {
  const { p, ids, v1, v2 } = setup()
  const data = copyClips(p, [ids[0]])!
  const result = pasteClips(p, data, 35, v2)
  expect(clip(result.project, result.ids[0])).toMatchObject({ trackId: v2, start: 35 })
  const locked = pasteClips(setTrackFlag(p, v2, 'locked', true), data, 35, v2)
  expect(clip(locked.project, locked.ids[0]).trackId).toBe(v1)
})
