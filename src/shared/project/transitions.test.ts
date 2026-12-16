import { readdirSync, readFileSync } from 'node:fs'
import { join, win32 } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildTransitionRegistry, parseTransitionManifest, TRANSITION_CATEGORY_ORDER, transitionShaderSource } from '../effects/transition-plugin'
import { folderOf } from '../effects/effect-plugin'
import { createClip, createEmptyProject } from './factory'
import { createPathMapper } from './path-mapper'
import { deserializeProject, serializeProject } from './serialize'
import { addClip, addMedia, deleteClips, moveClip, projectDuration, setTrackFlag, splitAt } from './timeline'
import {
  activeTransitions,
  canHaveTransition,
  createTransitionRef,
  frozenSeconds,
  MAX_TRANSITION_DURATION,
  maxTransitionDuration,
  nearestCut,
  readTransitionRef,
  removeTransition,
  setTransition,
  transitionAt,
  transitionOf,
  updateTransition,
  videoCuts,
  videoSpan
} from './transitions'
import type { MediaClip, MediaItem, Project } from './types'

const VID: MediaItem = { id: 'v', path: 'C:\\Videos\\spiel.mp4', name: 'spiel', kind: 'video', duration: 60, width: 1920, height: 1080, hasVideo: true, hasAudio: true }
const IMG: MediaItem = { id: 'i', path: 'C:\\Bilder\\logo.png', name: 'logo', kind: 'image', duration: 5, width: 800, height: 600, hasVideo: true, hasAudio: false }
const SND: MediaItem = { id: 's', path: 'C:\\Videos\\musik.mp3', name: 'musik', kind: 'audio', duration: 60, hasVideo: false, hasAudio: true }

/** Video 0–10 s (Quelle 5–15) und direkt dahinter 10–20 s (Quelle 30–40), dazu ein Ton-Clip. */
function setup(): { p: Project; a: string; b: string; snd: string; video: string } {
  let p = addMedia(createEmptyProject(), [VID, IMG, SND])
  const video = p.tracks.find((t) => t.kind === 'video')!.id
  const a: MediaClip = { ...createClip(VID, video, 0), duration: 10, sourceIn: 5 }
  const b: MediaClip = { ...createClip(VID, video, 10), duration: 10, sourceIn: 30 }
  const s = createClip(SND, p.tracks.find((t) => t.kind === 'audio')!.id, 0)
  p = addClip(addClip(addClip(p, a), b), s)
  return { p, a: a.id, b: b.id, snd: s.id, video }
}
const clip = (p: Project, id: string): MediaClip => p.clips.find((c) => c.id === id) as MediaClip

describe('Übergänge', () => {
  it('liegen mittig auf dem Schnitt, Länge der Timeline bleibt gleich', () => {
    const { p, a, b, video } = setup()
    expect(canHaveTransition(p, clip(p, a))).toBe(true)
    expect(canHaveTransition(p, clip(p, b))).toBe(false) // nichts dahinter
    const q = setTransition(p, a, createTransitionRef('fade', {}, 1))
    expect(projectDuration(q)).toBe(projectDuration(p))
    const tr = transitionOf(q, a)!
    expect(tr).toMatchObject({ cut: 10, half: 0.5, trackId: video })
    expect(tr.to.id).toBe(b)
    expect(transitionAt(q, video, 9.49)).toBeNull()
    expect(transitionAt(q, video, 9.5)?.from.id).toBe(a)
    expect(transitionAt(q, video, 10.49)?.to.id).toBe(b)
    expect(transitionAt(q, video, 10.5)).toBeNull()
    // Bilder: linker Clip liefert bis 10,5 s, rechter ab 9,5 s
    expect(videoSpan(q, clip(q, a))).toEqual({ from: 0, to: 10.5 })
    expect(videoSpan(q, clip(q, b))).toEqual({ from: 9.5, to: 20 })
    expect(activeTransitions(q)).toHaveLength(1)
  })

  it('Länge wird begrenzt: höchstens 5 s und höchstens so lang wie der kürzere Clip', () => {
    const { p, a } = setup()
    const short = { ...clip(p, a), duration: 1.2, start: 8.8, sourceIn: 13.8 }
    const q = { ...p, clips: p.clips.map((c) => (c.id === a ? short : c)) }
    expect(maxTransitionDuration(q, short)).toBe(1.2)
    const r = setTransition(q, a, createTransitionRef('fade', {}, 3))
    expect(clip(r, a).transition!.duration).toBe(1.2)
    expect(updateTransition(r, a, { duration: 99 }).clips.find((c) => c.id === a)).toMatchObject({ transition: { duration: 1.2 } })
    // Clips je 10 s → Obergrenze 5 s
    expect(clip(setTransition(p, a, createTransitionRef('fade', {}, 99)), a).transition!.duration).toBe(MAX_TRANSITION_DURATION)
  })

  it('nur zwischen Videos/Bildern auf Videospuren, nicht auf gesperrten Spuren', () => {
    const { p, a, b, snd, video } = setup()
    expect(setTransition(p, snd, createTransitionRef('fade'))).toBe(p)
    expect(setTransition(setTrackFlag(p, video, 'locked', true), a, createTransitionRef('fade'))).toEqual(setTrackFlag(p, video, 'locked', true))
    // Lücke zwischen den Clips → kein Übergang möglich
    const gap = moveClip(p, b, 12)
    expect(canHaveTransition(gap, clip(gap, a))).toBe(false)
  })

  it('ruht, wenn der Nachbar fehlt, und wirkt wieder, wenn er zurückkommt', () => {
    const { p, a, b } = setup()
    const q = setTransition(p, a, createTransitionRef('dip'))
    const moved = moveClip(q, b, 15)
    expect(transitionOf(moved, a)).toBeNull()
    expect(clip(moved, a).transition?.pluginId).toBe('dip')
    expect(transitionOf(moveClip(moved, b, 10), a)).not.toBeNull()
    expect(transitionOf(deleteClips(q, [b], false), a)).toBeNull()
  })

  it('Teilen: der Übergang bleibt am Ende des hinteren Stücks', () => {
    const { p, a } = setup()
    const q = setTransition(p, a, createTransitionRef('wipe', { angle: 90 }))
    const split = splitAt(q, 4, [a])
    const pieces = split.clips.filter((c): c is MediaClip => c.type === 'media' && c.mediaId === 'v' && c.start < 10)
    expect(pieces).toHaveLength(2)
    const [front, back] = pieces.sort((x, y) => x.start - y.start)
    expect(front.transition).toBeUndefined()
    expect(back.transition?.params['angle']).toBe(90)
    expect(activeTransitions(split)).toHaveLength(1)
  })

  it('Standbild, wenn die Datei hinter dem Schnitt kein Material hat', () => {
    const { p, a, b } = setup()
    // rechter Clip beginnt am Dateianfang, linker endet 0,2 s vor Dateiende
    const q0 = { ...p, clips: p.clips.map((c) => (c.id === b ? { ...c, sourceIn: 0 } : c.id === a ? { ...c, sourceIn: 49.8 } : c)) }
    const q = setTransition(q0, a, createTransitionRef('fade', {}, 1))
    const f = frozenSeconds(q, transitionOf(q, a)!)
    expect(f.from).toBeCloseTo(0.3)
    expect(f.to).toBeCloseTo(0.5)
    const normal = setTransition(p, a, createTransitionRef('fade', {}, 1))
    expect(frozenSeconds(normal, transitionOf(normal, a)!)).toEqual({ from: 0, to: 0 })
  })

  it('Video → Bild geht auch; entfernen, Plugin wechseln', () => {
    const { p, a, b, video } = setup()
    const img = createClip(IMG, video, 20)
    let q = addClip(p, img)
    q = setTransition(q, b, createTransitionRef('fade'))
    expect(activeTransitions(q).some((t) => t.to.id === img.id)).toBe(true)
    q = setTransition(q, a, createTransitionRef('wipe', { angle: 45 }))
    q = updateTransition(q, a, { pluginId: 'dip', params: { color: '#ffffff' } })
    expect(clip(q, a).transition).toMatchObject({ pluginId: 'dip', params: { color: '#ffffff' } })
    q = updateTransition(q, a, { params: { color: '#ff0000' } })
    expect(clip(q, a).transition!.params).toEqual({ color: '#ff0000' })
    expect(clip(removeTransition(q, a), a).transition).toBeUndefined()
  })
})

describe('Schnitte finden', () => {
  it('alle Schnitte zwischen Videos/Bildern, der nächste am Abspielkopf (ohne gesperrte Spuren)', () => {
    const { p, a, video } = setup()
    expect(videoCuts(p)).toEqual([{ clipId: a, trackId: video, time: 10, has: false, locked: false }])
    expect(videoCuts(setTransition(p, a, createTransitionRef('fade')))[0].has).toBe(true)
    expect(nearestCut(p, 11.5, 2)?.clipId).toBe(a)
    expect(nearestCut(p, 13, 2)).toBeNull()
    expect(nearestCut(setTrackFlag(p, video, 'locked', true), 10, 2)).toBeNull()
  })
})

describe('Übergänge in der Projektdatei', () => {
  const paths = createPathMapper('C:\\Projekte\\a.veyra', win32, () => true)
  it('speichern/laden verlustfrei; Version 6 ohne Übergänge; kaputte Einträge fallen weg', () => {
    const { p, a } = setup()
    const q = setTransition(p, a, createTransitionRef('wipe', { angle: 180, softness: 30 }, 0.8))
    expect(deserializeProject(serializeProject(q, paths), paths).project).toEqual(q)
    const file = JSON.parse(serializeProject(q, paths)) as { version: number; project: { version: number; clips: Array<Record<string, unknown>> } }
    file.version = 6
    file.project.version = 6
    for (const c of file.project.clips) delete c['transition']
    expect(deserializeProject(JSON.stringify(file), paths).project.clips.every((c) => c.type !== 'media' || !c.transition)).toBe(true)
    expect(readTransitionRef({ pluginId: '../x', duration: 1 })).toBeUndefined()
    expect(readTransitionRef({ pluginId: 'fade', duration: 'lang', params: { 'böse': 1, angle: 5 } })).toMatchObject({ pluginId: 'fade', duration: 0.5, params: { angle: 5 } })
    expect(readTransitionRef({ pluginId: 'fade', duration: 60 })?.duration).toBe(MAX_TRANSITION_DURATION)
  })
})

describe('Übergangs-Plugins', () => {
  const dir = join(__dirname, '../../plugins/transitions')
  const folders = readdirSync(dir)
  const manifests = folders.map((f): [string, unknown] => [`${dir}/${f}/manifest.json`, JSON.parse(readFileSync(join(dir, f, 'manifest.json'), 'utf8'))])
  const shaders = new Map(folders.map((f) => [f, readFileSync(join(dir, f, 'transition.glsl'), 'utf8')]))

  it('alle mitgelieferten Übergänge sind gültig', () => {
    const { registry, errors } = buildTransitionRegistry(manifests, shaders, folderOf)
    expect(errors).toEqual([])
    expect(registry.size).toBe(folders.length)
    expect([...registry.keys()]).toEqual(expect.arrayContaining(['fade', 'dip', 'wipe']))
    expect(registry.size).toBeGreaterThanOrEqual(15)
    // jede Kategorie hat mindestens einen Übergang
    expect(new Set([...registry.values()].map((m) => m.category))).toEqual(new Set(TRANSITION_CATEGORY_ORDER))
    const src = transitionShaderSource(registry.get('wipe')!)
    expect(src).toMatch(/uniform float angle;/)
    expect(src).toMatch(/vec4 getFromColor\(vec2 uv\)/)
    expect(src).toMatch(/#line 1\n/)
  })

  it('kaputte Manifeste werden mit Begründung abgelehnt', () => {
    const bad = parseTransitionManifest({ id: 'x', name: 'X', category: 'nix', params: [{ id: 'progress', name: 'P', type: 'number', min: 0, max: 1, default: 0 }, { id: 'lut', name: 'L', type: 'lut' }] }, 'vec4 effect(vec2 uv) { return vec4(1.0); }', 'x')
    expect(bad.manifest).toBeNull()
    expect(bad.errors.join('\n')).toMatch(/category/)
    expect(bad.errors.join('\n')).toMatch(/Kern-Name/)
    expect(bad.errors.join('\n')).toMatch(/"lut" gibt es hier nicht/)
    expect(bad.errors.join('\n')).toMatch(/vec4 transition/)
  })
})
