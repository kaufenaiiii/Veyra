import { describe, expect, it } from 'vitest'
import {
  applyExportPreset,
  autoBitrate,
  BASIC_CAPS,
  blockedReason,
  defaultExportSettings,
  estimateBytes,
  estimateExportSeconds,
  exportRange,
  exportSize,
  fixSettings,
  fpsChoices,
  learnSpeed,
  presetHint,
  sanitizeExportSettings,
  videoBitrate,
  type ExportCaps
} from './export'
import { createClip, createEmptyProject } from './project/factory'
import { addClip, addMedia, setInPoint, setOutPoint } from './project/timeline'
import type { MediaItem, Project } from './project/types'

const media: MediaItem = { id: 'm', path: 'C:\\v.mp4', name: 'v', kind: 'video', duration: 100, width: 1920, height: 1080, fps: 60, hasVideo: true, hasAudio: true }

function project(): Project {
  let p = addMedia(createEmptyProject(), [media])
  const v1 = p.tracks.find((t) => t.name === 'Video 1')!.id
  p = addClip(p, { ...createClip(p.media[0], v1, 0), duration: 60 })
  return p
}

/** wie auf dem PC des Nutzers gemessen (7.8) */
const PC: ExportCaps = {
  video: { h264: { gpu: true, cpu: true }, h265: { gpu: true, cpu: false }, av1: { gpu: false, cpu: true }, vp9: { gpu: false, cpu: true } },
  aac: true,
  aacMaxKbps: 192,
  opus: true
}

describe('Export-Einstellungen', () => {
  it('Größe nach Auflösung, Seitenverhältnis bleibt', () => {
    const p = project()
    expect(exportSize(p, '720p')).toEqual({ width: 1280, height: 720 })
    expect(exportSize(p, '1080p')).toEqual({ width: 1920, height: 1080 })
    expect(exportSize(p, '2160p')).toEqual({ width: 3840, height: 2160 })
    const tall = { ...p, settings: { ...p.settings, width: 1080, height: 1920 } }
    expect(exportSize(tall, '1080p')).toEqual({ width: 1080, height: 1920 })
  })

  it('automatische Bitrate nach Bildrate und Codec', () => {
    expect(autoBitrate({ res: '1080p', fps: 60, codec: 'h264' })).toBe(12_000_000)
    expect(autoBitrate({ res: '1080p', fps: 30, codec: 'h264' })).toBe(8_000_000)
    expect(autoBitrate({ res: '1080p', fps: 60, codec: 'h265' })).toBe(7_000_000)
    const s = { ...defaultExportSettings(60), bitrateMode: 'custom' as const, mbps: 20 }
    expect(videoBitrate(s)).toBe(20_000_000)
  })

  it('Vorlagen: H.265 nur, wenn die Grafikkarte es kann', () => {
    const d = defaultExportSettings(60)
    expect(applyExportPreset(d, 'best', 60, PC)).toMatchObject({ res: '2160p', codec: 'h265', encoder: 'gpu', fps: 60, bitrateMode: 'custom', mbps: 60 })
    expect(applyExportPreset(d, 'best', 60, BASIC_CAPS)).toMatchObject({ codec: 'h264' })
    expect(applyExportPreset(d, 'shorts', 60, PC)).toMatchObject({ res: '1080p', fps: 30, codec: 'h264' })
    expect(applyExportPreset(d, 'youtube', 60, PC)).toMatchObject({ fps: 60, container: 'mp4', audioKbps: 192 })
    expect(applyExportPreset({ ...d, res: '720p' }, 'custom', 60, PC)).toMatchObject({ preset: 'custom', res: '720p' })
    expect(presetHint('youtube', 60, PC)).toBe('1080p · 60 fps')
    expect(presetHint('best', 60, PC)).toBe('4K · H.265')
    expect(presetHint('instagram', 60, PC)).toBe('1080p · 8 Mbit/s')
  })

  it('was nicht geht, wird erklärt', () => {
    const s = defaultExportSettings(60)
    expect(blockedReason('codec', 'vp9', s, PC)).toMatch(/MP4 kann VP9 nicht/)
    expect(blockedReason('codec', 'h265', s, BASIC_CAPS)).toMatch(/kann dieser PC nicht/)
    expect(blockedReason('encoder', 'cpu', { ...s, codec: 'h265' }, PC)).toMatch(/nur mit der Grafikkarte/)
    expect(blockedReason('encoder', 'gpu', { ...s, codec: 'av1' }, PC)).toMatch(/nur der Prozessor/)
    expect(blockedReason('audioKbps', 256, s, PC)).toMatch(/192/)
    expect(blockedReason('audioKbps', 256, { ...s, container: 'webm' }, PC)).toBeNull()
    expect(blockedReason('container', 'webm', s, BASIC_CAPS)).toMatch(/geht auf diesem PC nicht/)
  })

  it('unmögliche Kombinationen werden geradegezogen', () => {
    const s = { ...defaultExportSettings(60), audioKbps: 320 }
    const webm = fixSettings({ ...s, container: 'webm' }, PC)
    expect(webm).toMatchObject({ container: 'webm', codec: 'vp9', encoder: 'cpu', audioKbps: 320 })
    expect(fixSettings({ ...s, container: 'mp4' }, PC).audioKbps).toBe(192)
    expect(fixSettings({ ...s, codec: 'h265', encoder: 'cpu' }, PC).encoder).toBe('gpu')
    expect(fixSettings({ ...s, container: 'mov', codec: 'av1' }, PC).codec).toBe('h264')
  })

  it('Bildraten zur Auswahl enthalten die des Projekts', () => {
    expect(fpsChoices(60)).toEqual([24, 25, 30, 50, 60])
    expect(fpsChoices(48)).toEqual([24, 25, 30, 48, 50, 60])
  })

  it('Bereich: ganzes Projekt oder nur In/Out', () => {
    const p = project()
    expect(exportRange(p, false)).toEqual({ start: 0, end: 60 })
    expect(exportRange(p, true)).toEqual({ start: 0, end: 60 })
    const r = setOutPoint(setInPoint(p, 10), 25)
    expect(exportRange(r, true)).toEqual({ start: 10, end: 25 })
    expect(exportRange(r, false)).toEqual({ start: 0, end: 60 })
    expect(exportRange(setInPoint(p, 50), true)).toEqual({ start: 50, end: 60 })
    expect(exportRange(createEmptyProject(), false)).toBeNull()
  })

  it('schätzt Dateigröße und Exportzeit, lernt dazu', () => {
    // 1 Minute 1080p60 ≈ 93 MB
    expect(estimateBytes(60, 12_000_000, 192_000) / 1e6).toBeCloseTo(93.3, 0)
    const s = defaultExportSettings(30)
    expect(estimateExportSeconds(60, 1920, 1080, s)).toBeCloseTo(30, 5)
    expect(estimateExportSeconds(60, 1920, 1080, { ...s, encoder: 'cpu' })).toBeCloseTo(90, 5)
    const learned = learnSpeed({ gpu: 0.5, cpu: 1.5 }, 'gpu', 60, 60, 1920, 1080, 60, 'h264')
    expect(learned.gpu).toBeCloseTo(0.5, 5) // 60 s für 60 s 1080p60 = 0,5 je 1080p30-Sekunde
    expect(learnSpeed({ gpu: 0.5, cpu: 1.5 }, 'gpu', 60, 120, 1920, 1080, 30, 'h264').gpu).toBeCloseTo(1.25, 5)
    expect(learnSpeed({ gpu: 0.5, cpu: 1.5 }, 'gpu', 1, 100, 1920, 1080, 30, 'h264').gpu).toBe(0.5) // zu kurz → nichts lernen
  })

  it('gespeicherte Einstellungen werden geprüft', () => {
    expect(sanitizeExportSettings(null, 60)).toEqual(defaultExportSettings(60))
    const s = sanitizeExportSettings({ preset: 'youtube', res: '9999p', fps: 24, codec: 'h265', mbps: -3, channels: 1, normalize: true }, 60)
    expect(s).toMatchObject({ res: '1080p', fps: 60, codec: 'h265', mbps: 12, channels: 1, normalize: true })
    expect(sanitizeExportSettings({ preset: 'custom', fps: 24 }, 60).fps).toBe(24)
  })
})
