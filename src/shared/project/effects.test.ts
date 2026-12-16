import { win32 } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  addClipEffect,
  canHaveEffects,
  clearClipEffects,
  createEffectClip,
  createEffectRef,
  insertEffectClip,
  MAX_CLIP_EFFECTS,
  moveClipEffect,
  readEffectRef,
  removeClipEffect,
  updateEffect
} from './effects'
import { createClip, createEmptyProject } from './factory'
import { createPathMapper } from './path-mapper'
import { deserializeProject, serializeProject } from './serialize'
import { addClip, addMedia, moveClip, removeTimeRanges, removeTrack, setTrackFlag, splitAt, trimClipEnd } from './timeline'
import type { EffectClip, MediaClip, MediaItem, Project } from './types'

const VID: MediaItem = { id: 'v', path: 'C:\\Videos\\spiel.mp4', name: 'spiel', kind: 'video', duration: 60, width: 1920, height: 1080, hasVideo: true, hasAudio: true }
const SND: MediaItem = { id: 's', path: 'C:\\Videos\\musik.mp3', name: 'musik', kind: 'audio', duration: 60, hasVideo: false, hasAudio: true }

function setup(): { p: Project; vid: string; snd: string } {
  let p = addMedia(createEmptyProject(), [VID, SND])
  const v = createClip(VID, p.tracks.find((t) => t.kind === 'video')!.id, 0)
  const a = createClip(SND, p.tracks.find((t) => t.kind === 'audio')!.id, 0)
  p = addClip(addClip(p, v), a)
  return { p, vid: v.id, snd: a.id }
}
const media = (p: Project, id: string): MediaClip => p.clips.find((c) => c.id === id) as MediaClip
const fxClips = (p: Project): EffectClip[] => p.clips.filter((c): c is EffectClip => c.type === 'effect')

describe('Effekte am Clip', () => {
  it('hinzufügen, ändern, an/aus, umsortieren, entfernen', () => {
    const { p, vid } = setup()
    const blur = createEffectRef('blur', { radius: 10 })
    const gray = createEffectRef('grayscale')
    let q = addClipEffect(addClipEffect(p, vid, blur), vid, gray)
    expect(media(q, vid).effects.map((e) => e.pluginId)).toEqual(['blur', 'grayscale'])
    q = updateEffect(q, vid, blur.id, { params: { radius: 40 }, enabled: false })
    expect(media(q, vid).effects[0]).toMatchObject({ enabled: false, params: { radius: 40 } })
    q = moveClipEffect(q, vid, gray.id, -1)
    expect(media(q, vid).effects.map((e) => e.pluginId)).toEqual(['grayscale', 'blur'])
    expect(moveClipEffect(q, vid, gray.id, -1)).toBe(q) // schon ganz oben
    q = removeClipEffect(q, vid, gray.id)
    expect(media(q, vid).effects.map((e) => e.pluginId)).toEqual(['blur'])
    expect(media(clearClipEffects(q, vid), vid).effects).toEqual([])
  })

  it('nur Videos/Bilder auf Videospuren; gesperrte Spur und volle Liste bleiben', () => {
    const { p, vid, snd } = setup()
    expect(canHaveEffects(p, media(p, vid))).toBe(true)
    expect(canHaveEffects(p, media(p, snd))).toBe(false)
    expect(addClipEffect(p, snd, createEffectRef('blur'))).toBe(p)
    const locked = setTrackFlag(p, media(p, vid).trackId, 'locked', true)
    expect(addClipEffect(locked, vid, createEffectRef('blur'))).toBe(locked)
    let full = p
    for (let i = 0; i < MAX_CLIP_EFFECTS; i++) full = addClipEffect(full, vid, createEffectRef('blur'))
    expect(addClipEffect(full, vid, createEffectRef('blur'))).toBe(full)
  })

  it('Teilen und Stille-Entfernen behalten die Effekte auf allen Stücken', () => {
    const { p, vid } = setup()
    const q = addClipEffect(p, vid, createEffectRef('vignette', { amount: 80 }))
    const split = splitAt(q, 20, [vid])
    expect(split.clips.filter((c): c is MediaClip => c.type === 'media' && c.mediaId === 'v').every((c) => c.effects[0]?.params['amount'] === 80)).toBe(true)
    const cut = removeTimeRanges(q, [{ start: 10, end: 12 }])
    expect(cut.clips.filter((c): c is MediaClip => c.type === 'media' && c.mediaId === 'v').every((c) => c.effects.length === 1)).toBe(true)
  })
})

describe('Effekt-Clips auf Effekt-Spuren', () => {
  it('erster Effekt-Clip legt eine Effekt-Spur zwischen Text und Video an', () => {
    const { p } = setup()
    const q = insertEffectClip(p, createEffectClip(createEffectRef('vignette'), '', 5, 3))
    const kinds = q.tracks.map((t) => t.kind)
    expect(kinds.filter((k) => k === 'effect')).toHaveLength(1)
    expect(kinds.indexOf('effect')).toBeLessThan(kinds.indexOf('video'))
    expect(q.tracks.find((t) => t.kind === 'effect')!.name).toBe('Effekt 1')
    expect(fxClips(q)).toHaveLength(1)
    expect(fxClips(q)[0]).toMatchObject({ start: 5, duration: 3 })
  })

  it('überlappende Effekte landen auf einer weiteren Effekt-Spur, freie Stellen auf derselben', () => {
    const { p } = setup()
    let q = insertEffectClip(p, createEffectClip(createEffectRef('vignette'), '', 5, 3))
    q = insertEffectClip(q, createEffectClip(createEffectRef('blur'), '', 6, 3))
    expect(q.tracks.filter((t) => t.kind === 'effect')).toHaveLength(2)
    q = insertEffectClip(q, createEffectClip(createEffectRef('grayscale'), '', 20, 3))
    expect(q.tracks.filter((t) => t.kind === 'effect')).toHaveLength(2)
    expect(new Set(fxClips(q).map((c) => c.trackId)).size).toBe(2)
  })

  it('Effekt-Clips bleiben auf Effekt-Spuren, Medien kommen nicht darauf; frei verlängerbar', () => {
    const { p, vid } = setup()
    const q = insertEffectClip(p, createEffectClip(createEffectRef('vignette'), '', 5, 3))
    const fx = fxClips(q)[0]
    const videoTrack = media(q, vid).trackId
    expect(moveClip(q, fx.id, 5, videoTrack)).toBe(q)
    expect(moveClip(q, vid, 0, fx.trackId)).toBe(q)
    // länger ziehen als jede Quelle – Effekte haben kein Ende
    expect(fxClips(trimClipEnd(q, fx.id, 500))[0].duration).toBe(495)
  })

  it('Effekt eines Effekt-Clips ändern und austauschen', () => {
    const { p } = setup()
    let q = insertEffectClip(p, createEffectClip(createEffectRef('vignette', { amount: 30 }), '', 0, 3))
    const fx = fxClips(q)[0]
    q = updateEffect(q, fx.id, fx.effect.id, { params: { amount: 90 } })
    expect(fxClips(q)[0].effect.params).toEqual({ amount: 90 })
    q = updateEffect(q, fx.id, fx.effect.id, { pluginId: 'blur', params: { radius: 5 } })
    expect(fxClips(q)[0].effect).toMatchObject({ pluginId: 'blur', params: { radius: 5 } })
    expect(updateEffect(q, fx.id, 'falsche-id', { enabled: false })).toBe(q)
  })

  it('leere Effekt-Spuren lassen sich entfernen (auch die letzte)', () => {
    const { p } = setup()
    const q = insertEffectClip(p, createEffectClip(createEffectRef('vignette'), '', 0, 3))
    const track = q.tracks.find((t) => t.kind === 'effect')!.id
    const empty = { ...q, clips: q.clips.filter((c) => c.type !== 'effect') }
    expect(removeTrack(empty, track).tracks.some((t) => t.kind === 'effect')).toBe(false)
  })
})

describe('Effekte in der Projektdatei', () => {
  const paths = createPathMapper('C:\\Projekte\\a.veyra', win32, () => true)

  it('speichert und lädt Effekte verlustfrei', () => {
    const { p, vid } = setup()
    let q = addClipEffect(p, vid, createEffectRef('vignette', { amount: 80, color: '#112233' }))
    q = insertEffectClip(q, createEffectClip({ ...createEffectRef('blur', { radius: 12, an: true }), enabled: false }, '', 4, 2))
    expect(deserializeProject(serializeProject(q, paths), paths).project).toEqual(q)
  })

  it('alte Dateien (Version 5) bekommen leere Effektlisten; kaputte Effekte fallen weg', () => {
    const { p, vid } = setup()
    const q = insertEffectClip(p, createEffectClip(createEffectRef('vignette'), '', 4, 2))
    const file = JSON.parse(serializeProject(q, paths)) as { version: number; project: { version: number; clips: Array<Record<string, unknown>> } }
    file.version = 5
    file.project.version = 5
    for (const c of file.project.clips) delete c['effects']
    // kaputter Effekt-Clip (ohne Plugin) und kaputter Parameter
    const fx = file.project.clips.find((c) => c['type'] === 'effect')!
    fx['effect'] = { id: 'x', params: {} }
    const loaded = deserializeProject(JSON.stringify(file), paths).project
    expect(media(loaded, vid).effects).toEqual([])
    expect(loaded.clips.some((c) => c.type === 'effect')).toBe(false)
    expect(readEffectRef({ pluginId: 'blur', params: { radius: 5, 'böse name': 1, liste: [1] } })).toMatchObject({ pluginId: 'blur', enabled: true, params: { radius: 5 } })
    expect(readEffectRef({ pluginId: '../hack' })).toBeNull()
  })
})
