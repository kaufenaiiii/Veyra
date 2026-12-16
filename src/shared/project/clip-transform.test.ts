import { win32 } from 'node:path'
import { describe, expect, it } from 'vitest'
import { boundsCorners, fitSize, hitBounds, isPlaced, mediaBounds, resetClipTransform, scaleFromDrag, updateClipTransform } from './clip-transform'
import { createClip, createEmptyProject } from './factory'
import { createPathMapper } from './path-mapper'
import { deserializeProject, serializeProject } from './serialize'
import { addClip, addMedia, setTrackFlag, splitAt } from './timeline'
import { DEFAULT_TRANSFORM, type MediaClip, type MediaItem, type Project } from './types'

const CAM: MediaItem = { id: 'cam', path: 'C:\\Videos\\cam.mp4', name: 'cam', kind: 'video', duration: 60, width: 1280, height: 720, hasVideo: true, hasAudio: true }

function withClip(): { p: Project; id: string } {
  let p = addMedia(createEmptyProject(), [CAM])
  const clip = createClip(CAM, p.tracks.find((t) => t.kind === 'video')!.id, 0)
  p = addClip(p, clip)
  return { p, id: clip.id }
}
const media = (p: Project, id: string): MediaClip => p.clips.find((c) => c.id === id) as MediaClip

describe('Lage von Video-/Bild-Clips', () => {
  it('neue Clips sind bildfüllend (Standardlage)', () => {
    const { p, id } = withClip()
    expect(media(p, id).transform).toEqual(DEFAULT_TRANSFORM)
    expect(isPlaced(DEFAULT_TRANSFORM)).toBe(false)
  })

  it('ändern, begrenzen, zurücksetzen; gesperrte Spur bleibt', () => {
    const { p, id } = withClip()
    const q = updateClipTransform(p, id, { x: 0.85, y: 0.2, scale: 0.3 })
    expect(media(q, id).transform).toEqual({ ...DEFAULT_TRANSFORM, x: 0.85, y: 0.2, scale: 0.3 })
    expect(isPlaced(media(q, id).transform)).toBe(true)
    expect(media(updateClipTransform(p, id, { scale: 999, opacity: -1 }), id).transform).toMatchObject({ scale: 20, opacity: 0 })
    expect(media(resetClipTransform(q, id), id).transform).toEqual(DEFAULT_TRANSFORM)
    const locked = setTrackFlag(p, media(p, id).trackId, 'locked', true)
    expect(updateClipTransform(locked, id, { x: 0.1 })).toBe(locked)
  })

  it('Teilen behält die Lage auf beiden Seiten', () => {
    const { p, id } = withClip()
    const q = splitAt(updateClipTransform(p, id, { scale: 0.4, rotation: 10 }), 30, [id])
    const parts = q.clips.filter((c): c is MediaClip => c.type === 'media')
    expect(parts).toHaveLength(2)
    expect(parts.every((c) => c.transform.scale === 0.4 && c.transform.rotation === 10)).toBe(true)
  })

  it('Einpassen: Seitenverhältnis bleibt, passt ins Bild', () => {
    expect(fitSize(1920, 1080, 1920, 1080)).toEqual({ w: 1920, h: 1080 })
    expect(fitSize(1280, 720, 1920, 1080)).toEqual({ w: 1920, h: 1080 })
    expect(fitSize(1440, 1080, 1920, 1080)).toEqual({ w: 1440, h: 1080 })
    expect(fitSize(1080, 1920, 1920, 1080)).toEqual({ w: 607.5, h: 1080 })
    expect(fitSize(0, 0, 1920, 1080)).toEqual({ w: 1920, h: 1080 })
  })

  it('Fläche, Treffer, Ecken und Ziehen an der Ecke', () => {
    const b = mediaBounds({ ...DEFAULT_TRANSFORM, x: 0.85, y: 0.2, scale: 0.3 }, 1280, 720, 1920, 1080)
    expect(b).toEqual({ cx: 1632, cy: 216, w: 576, h: 324, rotation: 0 })
    expect(hitBounds(b, 1632, 216)).toBe(true)
    expect(hitBounds(b, 1000, 216)).toBe(false)
    const c = boundsCorners(b)
    expect(c[0]).toEqual({ x: 1344, y: 54 })
    expect(c[2]).toEqual({ x: 1920, y: 378 })
    // Ecke doppelt so weit von der Mitte weg ziehen → doppelte Größe
    expect(scaleFromDrag(0.3, b, c[2], { x: b.cx + 2 * (c[2].x - b.cx), y: b.cy + 2 * (c[2].y - b.cy) })).toBeCloseTo(0.6)
    // gedreht: Punkt auf der langen Achse liegt drin
    const r = { ...b, rotation: 90 }
    expect(hitBounds(r, b.cx, b.cy + 250, 0)).toBe(true)
    expect(hitBounds(r, b.cx + 250, b.cy, 0)).toBe(false)
  })

  it('Projektdatei: Lage wird gespeichert; alte Dateien (Version 4) bekommen die Standardlage', () => {
    const { p, id } = withClip()
    const q = updateClipTransform(p, id, { x: 0.8, scale: 0.35, opacity: 0.9 })
    const paths = createPathMapper('C:\\Projekte\\a.veyra', win32, () => true)
    const json = serializeProject(q, paths)
    expect(deserializeProject(json, paths).project).toEqual(q)
    const old = JSON.parse(json) as { version: number; project: { version: number; clips: Array<Record<string, unknown>> } }
    old.version = 4
    old.project.version = 4
    for (const c of old.project.clips) delete c['transform']
    expect(media(deserializeProject(JSON.stringify(old), paths).project, id).transform).toEqual(DEFAULT_TRANSFORM)
  })
})
