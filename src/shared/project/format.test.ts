import { describe, expect, it } from 'vitest'
import { createClip, createEmptyProject } from './factory'
import { clipsNotFilling, coverScale, fillAllClips, fillClip, formatOf, setFormat } from './format'
import { addClip, addMedia, setTrackFlag } from './timeline'
import type { MediaClip, MediaItem, Project } from './types'

const QUER: MediaItem = { id: 'q', path: 'C:\\v\\minecraft.mp4', name: 'minecraft', kind: 'video', duration: 60, width: 1920, height: 1080, hasVideo: true, hasAudio: true }
const HANDY: MediaItem = { id: 'h', path: 'C:\\v\\handy.mp4', name: 'handy', kind: 'video', duration: 60, width: 1080, height: 1920, hasVideo: true, hasAudio: true }
const TON: MediaItem = { id: 't', path: 'C:\\v\\lied.mp3', name: 'lied', kind: 'audio', duration: 60, hasVideo: false, hasAudio: true }

function project(): { p: Project; quer: string; handy: string; cam: string } {
  let p = addMedia(createEmptyProject(), [QUER, HANDY, TON])
  const [v2, v1] = p.tracks.filter((t) => t.kind === 'video').map((t) => t.id)
  const quer = createClip(QUER, v1, 0)
  const handy = createClip(HANDY, v1, 60)
  const cam: MediaClip = { ...createClip(QUER, v2, 0), transform: { x: 0.85, y: 0.8, scale: 0.3, rotation: 0, opacity: 1 } }
  p = [quer, handy, cam, createClip(TON, p.tracks.find((t) => t.kind === 'audio')!.id, 0)].reduce(addClip, p)
  return { p, quer: quer.id, handy: handy.id, cam: cam.id }
}
const clip = (p: Project, id: string): MediaClip => p.clips.find((c) => c.id === id) as MediaClip

describe('Bildformat', () => {
  it('erkennt und wechselt das Format', () => {
    const { p } = project()
    expect(formatOf(p)).toBe('16:9')
    const h = setFormat(p, '9:16')
    expect([h.settings.width, h.settings.height, formatOf(h)]).toEqual([1080, 1920, '9:16'])
    expect(formatOf(setFormat(p, '1:1'))).toBe('1:1')
    expect(setFormat(p, '16:9')).toBe(p)
  })

  it('Füllgröße: quer in hochkant ≈ 3,16; gleiche Form = 1', () => {
    expect(coverScale(1920, 1080, 1080, 1920)).toBeCloseTo(1920 / (1080 * (1080 / 1920)), 6)
    expect(coverScale(1920, 1080, 1920, 1080)).toBe(1)
    expect(coverScale(1080, 1920, 1080, 1080)).toBeCloseTo(1920 / 1080, 6)
  })

  it('findet nur Videos in Standardlage, die das Bild nicht füllen', () => {
    const { p, quer, handy } = project()
    expect(clipsNotFilling(p).map((c) => c.id)).toEqual([handy]) // im 16:9-Projekt: nur das Handy-Video
    const h = setFormat(p, '9:16')
    expect(clipsNotFilling(h).map((c) => c.id)).toEqual([quer]) // Facecam (platziert) und Ton bleiben weg
  })

  it('füllt alle auf einmal; Lage-Keyframes verschwinden; gesperrte Spur bleibt', () => {
    const { p, quer, cam } = project()
    const h = setFormat(p, '9:16')
    const f = fillAllClips(h)
    expect(clip(f, quer).transform.scale).toBeCloseTo(coverScale(1920, 1080, 1080, 1920), 6)
    expect(clip(f, cam).transform).toEqual(clip(h, cam).transform)
    expect(clipsNotFilling(f)).toEqual([])
    const withKf = { ...h, clips: h.clips.map((c) => (c.id === quer ? { ...c, keyframes: { scale: [{ time: 0, value: 2, easing: 'linear' as const }] } } : c)) } as Project
    expect(clip(fillClip(withKf, quer), quer).keyframes).toBeUndefined()
    const locked = setTrackFlag(h, clip(h, quer).trackId, 'locked', true)
    expect(fillClip(locked, quer)).toBe(locked)
  })
})
