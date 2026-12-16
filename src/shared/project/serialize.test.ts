import { win32 } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createClip, createEmptyProject } from './factory'
import { createPathMapper } from './path-mapper'
import { deserializeProject, ProjectFileError, serializeProject } from './serialize'
import { createTextClip, insertTextClip, updateTextClip } from './text'
import { addClip, addMarker, addMedia, setInPoint } from './timeline'
import { PROJECT_VERSION, type MediaItem, type Project, type TextClip } from './types'

const VIDEO = 'C:\\Users\\demo\\Videos\\Stream 1.mp4'
const OTHER_DRIVE = 'D:\\Aufnahmen\\clip.mkv'

function sample(): Project {
  const media: MediaItem[] = [
    { id: 'm1', path: VIDEO, name: 'Stream 1', kind: 'video', duration: 3600, width: 1920, height: 1080, fps: 60, hasVideo: true, hasAudio: true },
    { id: 'm2', path: OTHER_DRIVE, name: 'clip', kind: 'video', duration: 30, hasVideo: true, hasAudio: true }
  ]
  let p = addMedia(createEmptyProject('Mein Let’s Play'), media)
  const v1 = p.tracks[1].id
  p = addClip(p, { ...createClip(media[0], v1, 0), duration: 10, sourceIn: 5, volume: 0.5, fadeIn: 1 })
  p = addClip(p, createClip(media[1], v1, 20))
  p = setInPoint(addMarker(p, 3, 'Highlight'), 2)
  return p
}

const allExist = (): boolean => true

describe('Projektdatei', () => {
  it('speichert und lädt verlustfrei (Rundreise)', () => {
    const p = sample()
    const file = 'C:\\Users\\demo\\Documents\\Projekte\\lp.veyra'
    const json = serializeProject(p, createPathMapper(file, win32, allExist))
    const { project, missing } = deserializeProject(json, createPathMapper(file, win32, allExist))
    expect(project).toEqual(p)
    expect(missing).toHaveLength(0)
  })

  it('speichert Medienpfade relativ, andere Laufwerke absolut', () => {
    const file = 'C:\\Users\\demo\\Documents\\Projekte\\lp.veyra'
    const data = JSON.parse(serializeProject(sample(), createPathMapper(file, win32, allExist)))
    expect(data.format).toBe('veyra-project')
    expect(data.version).toBe(PROJECT_VERSION)
    expect(data.project.media[0].path).toBe('..\\..\\Videos\\Stream 1.mp4')
    expect(data.project.media[1].path).toBe(OTHER_DRIVE)
  })

  it('findet Medien wieder, wenn der ganze Ordner verschoben wurde', () => {
    const oldFile = 'C:\\Users\\demo\\Videos\\projekt.veyra'
    const json = serializeProject(sample(), createPathMapper(oldFile, win32, allExist))
    const newVideo = 'E:\\Backup\\Videos\\Stream 1.mp4'
    const exists = (p: string): boolean => p === newVideo || p === OTHER_DRIVE
    const { project, missing } = deserializeProject(json, createPathMapper('E:\\Backup\\Videos\\projekt.veyra', win32, exists))
    expect(project.media[0].path).toBe(newVideo)
    expect(missing).toHaveLength(0)
  })

  it('nimmt den absoluten Pfad, wenn nur die Projektdatei verschoben wurde', () => {
    const json = serializeProject(sample(), createPathMapper('C:\\Users\\demo\\Videos\\p.veyra', win32, allExist))
    const exists = (p: string): boolean => p === VIDEO || p === OTHER_DRIVE
    const { project } = deserializeProject(json, createPathMapper('C:\\Temp\\woanders\\p.veyra', win32, exists))
    expect(project.media[0].path).toBe(VIDEO)
  })

  it('meldet fehlende Medien, statt abzustürzen', () => {
    const json = serializeProject(sample(), createPathMapper('C:\\p.veyra', win32, allExist))
    const { project, missing } = deserializeProject(json, createPathMapper('C:\\p.veyra', win32, () => false))
    expect(missing.map((m) => m.id)).toEqual(['m1', 'm2'])
    expect(project.clips).toHaveLength(2) // Clips bleiben erhalten
  })

  it('gibt verständliche Fehler bei kaputten Dateien', () => {
    const m = createPathMapper('C:\\p.veyra', win32, allExist)
    expect(() => deserializeProject('{kaputt', m)).toThrow(ProjectFileError)
    expect(() => deserializeProject('{"hallo":1}', m)).toThrow('keine Veyra-Projektdatei')
    expect(() => deserializeProject('{"format":"veyra-project","version":99,"project":{}}', m)).toThrow('neueren Veyra-Version')
  })

  it('füllt fehlende Felder auf und verwirft Clips ohne Spur', () => {
    const m = createPathMapper('C:\\p.veyra', win32, allExist)
    const json = JSON.stringify({
      format: 'veyra-project',
      version: 1,
      project: { clips: [{ id: 'c', trackId: 'gibt-es-nicht', mediaId: 'x' }] }
    })
    const { project } = deserializeProject(json, m)
    expect(project.tracks).toHaveLength(4)
    expect(project.clips).toHaveLength(0)
    expect(project.settings.fps).toBe(60)
  })
})

describe('Projektdatei Version 2: Text-Clips', () => {
  const file = 'C:\\Users\\demo\\Documents\\Projekte\\lp.veyra'
  const mapper = createPathMapper(file, win32, allExist)

  it('speichert und lädt Text-Clips mit Stil, Lage und Animationen verlustfrei', () => {
    const t = createTextClip('', 4, 'Hallo\nWelt', { color: '#ffcc00', stroke: { color: '#000000', width: 6 }, box: { color: '#101010', opacity: 0.7, padding: 20, radius: 12 } })
    let p = insertTextClip(sample(), t)
    p = insertTextClip(p, createTextClip('', 0, 'Untertitel'), 'caption')
    p = updateTextClip(p, t.id, {
      transform: { x: 0.3, y: 0.8, rotation: -5 },
      style: { gradient: { color: '#ff0066', angle: 90 } },
      animIn: { id: 'pop', duration: 0.4 },
      animLoop: { id: 'bounce', duration: 1 }
    })
    const { project } = deserializeProject(serializeProject(p, mapper), mapper)
    expect(project).toEqual(p)
    expect(project.tracks.map((x) => x.kind)).toEqual(['caption', 'text', 'video', 'video', 'audio', 'audio'])
  })

  it('wandelt alte Dateien (Version 1) um: Clips werden Medien-Clips', () => {
    const p = sample()
    const v1json = JSON.parse(serializeProject(p, mapper))
    v1json.version = 1
    v1json.project.version = 1
    for (const c of v1json.project.clips) delete c.type // so sahen Version-1-Dateien aus
    const { project } = deserializeProject(JSON.stringify(v1json), mapper)
    expect(project.version).toBe(PROJECT_VERSION)
    expect(project.clips.map((c) => c.type)).toEqual(['media', 'media'])
    expect(project).toEqual(p)
  })

  it('repariert kaputte Text-Werte und verwirft Text auf Videospuren', () => {
    const p = sample()
    const data = JSON.parse(serializeProject(p, mapper))
    const videoTrack = data.project.tracks[1].id
    data.project.tracks.unshift({ id: 'tt', kind: 'text', name: 'Text 1' })
    data.project.clips.push(
      { type: 'text', id: 't1', trackId: 'tt', start: 0, duration: 2, text: 'ok', style: { size: 99999, color: 'rot', align: 'quer' }, transform: { x: 'a' }, animIn: { id: '' } },
      { type: 'text', id: 't2', trackId: videoTrack, start: 0, duration: 2, text: 'falsche Spur' }
    )
    const { project } = deserializeProject(JSON.stringify(data), mapper)
    const t = project.clips.find((c) => c.id === 't1') as TextClip
    expect(project.clips.some((c) => c.id === 't2')).toBe(false)
    expect(t.style.size).toBe(600)
    expect(t.style.color).toBe('#ffffff')
    expect(t.style.align).toBe('center')
    expect(t.transform.x).toBe(0.5)
    expect(t.animIn).toBeNull()
  })
})
