import { describe, expect, it } from 'vitest'
import { createClip } from './factory'
import { formatOf, setFormat } from './format'
import { adoptFirstVideo, createNewProject, createProjectFromMedia, DEFAULT_NEW_PROJECT, nearestFps, resolutionFor, sizeFor } from './new-project'
import { win32 } from 'node:path'
import { createPathMapper } from './path-mapper'
import { deserializeProject, serializeProject } from './serialize'
import { addClip, addMedia } from './timeline'
import type { MediaItem, Project } from './types'

const vid = (id: string, width: number, height: number, fps: number): MediaItem => ({ id, path: `C:\\v\\${id}.mp4`, name: id, kind: 'video', duration: 30, width, height, fps, hasVideo: true, hasAudio: true })
const TON: MediaItem = { id: 'ton', path: 'C:\\v\\lied.mp3', name: 'lied', kind: 'audio', duration: 60, hasVideo: false, hasAudio: true }

function withClips(p: Project, items: { m: MediaItem; at: number }[]): Project {
  p = addMedia(p, items.map((i) => i.m))
  for (const { m, at } of items) {
    const track = p.tracks.find((t) => t.kind === (m.kind === 'audio' ? 'audio' : 'video'))!
    p = addClip(p, createClip(m, track.id, at))
  }
  return p
}

describe('Neues Projekt', () => {
  it('Größen: gerade Zahlen, kurze Seite = Auflösung', () => {
    expect(sizeFor('16:9', 1080)).toEqual({ width: 1920, height: 1080 })
    expect(sizeFor('9:16', 720)).toEqual({ width: 720, height: 1280 })
    expect(sizeFor('1:1', 2160)).toEqual({ width: 2160, height: 2160 })
    expect(sizeFor('16:9', 2160)).toEqual({ width: 3840, height: 2160 })
  })

  it('nimmt Name, Format, Auflösung und Bildrate von Hand', () => {
    const p = createNewProject({ name: '  Urlaub ', format: '9:16', matchFirstVideo: false, resolution: '1440p', fps: 25 })
    expect([p.name, p.settings.width, p.settings.height, p.settings.fps, p.settings.matchFirstVideo]).toEqual(['Urlaub', 1440, 2560, 25, undefined])
    expect(createNewProject({ ...DEFAULT_NEW_PROJECT, name: '' }).name).toBe('Unbenanntes Projekt')
  })

  it('nächstliegende Bildrate und Auflösung', () => {
    expect([nearestFps(29.97), nearestFps(23.976), nearestFps(59.94), nearestFps(undefined, 60), nearestFps(48)]).toEqual([30, 24, 60, 60, 50])
    expect([resolutionFor(1920, 1080), resolutionFor(1080, 1920), resolutionFor(3840, 2160), resolutionFor(640, 360), resolutionFor(2560, 1440)]).toEqual(['1080p', '1080p', '4K', '720p', '1440p'])
  })

  it('„Wie mein erstes Video“: übernimmt Auflösung und Bildrate, Form bleibt', () => {
    const p = createNewProject({ ...DEFAULT_NEW_PROJECT, format: '9:16' })
    expect(p.settings.matchFirstVideo).toBe('size')
    const onlyAudio = withClips(p, [{ m: TON, at: 0 }])
    expect(adoptFirstVideo(onlyAudio)).toBe(onlyAudio) // nur Ton: noch nichts
    const a = adoptFirstVideo(withClips(p, [{ m: vid('spaeter', 1280, 720, 24), at: 40 }, { m: vid('erstes', 3840, 2160, 59.94), at: 0 }]))
    expect([a.settings.width, a.settings.height, a.settings.fps, formatOf(a), a.settings.matchFirstVideo]).toEqual([2160, 3840, 60, '9:16', undefined])
    // danach ändert ein weiteres Video nichts mehr
    expect(adoptFirstVideo(withClips(a, [{ m: vid('neu', 1280, 720, 24), at: 40 }])).settings).toEqual(a.settings)
  })

  it('aus hineingezogenen Videos: auch die Form kommt vom ersten Video', () => {
    const p = adoptFirstVideo(withClips(createProjectFromMedia(), [{ m: vid('handy', 1080, 1920, 30), at: 0 }]))
    expect([p.settings.width, p.settings.height, p.settings.fps, formatOf(p)]).toEqual([1080, 1920, 30, '9:16'])
  })

  it('Formatwechsel behält die Auflösung', () => {
    const p = createNewProject({ ...DEFAULT_NEW_PROJECT, matchFirstVideo: false, resolution: '4K' })
    expect([setFormat(p, '9:16').settings.width, setFormat(p, '9:16').settings.height]).toEqual([2160, 3840])
    expect(setFormat(p, '1:1').settings.width).toBe(2160)
  })

  it('„Wie mein erstes Video“ bleibt beim Speichern erhalten', () => {
    const p = createNewProject(DEFAULT_NEW_PROJECT)
    const paths = createPathMapper('C:\\p\\a.veyra', win32, () => true)
    const roundTrip = (x: Project): Project => deserializeProject(serializeProject(x, paths), paths).project
    expect(roundTrip(p).settings.matchFirstVideo).toBe('size')
    expect(roundTrip(adoptFirstVideo(withClips(p, [{ m: vid('x', 1920, 1080, 30), at: 0 }]))).settings.matchFirstVideo).toBeUndefined()
  })
})
