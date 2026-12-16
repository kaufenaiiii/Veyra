import { createEmptyProject } from './factory'
import { formatOf, type FormatId } from './format'
import { FORMAT_PRESETS, type MediaItem, type Project } from './types'
import { tx } from '../i18n'

/**
 * Voreinstellungen für ein neues Projekt (Fenster „Neues Projekt“) und „Wie mein erstes Video“:
 * Auflösung und Bildrate werden vom ersten Video übernommen, das auf die Timeline kommt.
 */

/** Auflösungen nach der kurzen Bildseite (720p = 1280×720 quer, 720×1280 hochkant, 720×720 quadratisch) */
export const RESOLUTIONS = [
  { id: '720p', short: 720 },
  { id: '1080p', short: 1080 },
  { id: '1440p', short: 1440 },
  { id: '4K', short: 2160 }
] as const
export type ResolutionId = (typeof RESOLUTIONS)[number]['id']

/** Bildraten zur Auswahl (Bilder pro Sekunde) */
export const FRAME_RATES = [24, 25, 30, 50, 60] as const

export interface NewProjectOptions {
  name: string
  format: FormatId
  /** true = Auflösung und Bildrate vom ersten Video (resolution/fps gelten bis dahin) */
  matchFirstVideo: boolean
  resolution: ResolutionId
  fps: number
}

export const DEFAULT_NEW_PROJECT: NewProjectOptions = {
  name: tx('Unbenanntes Projekt'),
  format: '16:9',
  matchFirstVideo: true,
  resolution: '1080p',
  fps: 30
}

/** Bildgröße für ein Format bei gegebener kurzer Seite (immer gerade Zahlen – Encoder mögen das) */
export function sizeFor(format: FormatId, short: number): { width: number; height: number } {
  const p = FORMAT_PRESETS[format]
  const ratio = Math.max(p.width, p.height) / Math.min(p.width, p.height)
  const long = Math.round((short * ratio) / 2) * 2
  return p.width >= p.height ? { width: long, height: short } : { width: short, height: long }
}

export const shortSideOf = (id: ResolutionId): number => RESOLUTIONS.find((r) => r.id === id)?.short ?? 1080

/** Nächstliegende Bildrate aus der Liste (29,97 → 30, 23,976 → 24, 59,94 → 60) */
export function nearestFps(fps: number | undefined, fallback = 30): number {
  if (!fps || !Number.isFinite(fps) || fps <= 0) return fallback
  return FRAME_RATES.reduce((best, f) => (Math.abs(f - fps) < Math.abs(best - fps) ? f : best), FRAME_RATES[0])
}

/** Nächstliegende Auflösung zur kurzen Seite eines Videos (1080×1920 → 1080p, 3840×2160 → 4K) */
export function resolutionFor(width: number, height: number): ResolutionId {
  const short = Math.min(width, height)
  return RESOLUTIONS.reduce((best, r) => (Math.abs(r.short - short) < Math.abs(best.short - short) ? r : best), RESOLUTIONS[1] as (typeof RESOLUTIONS)[number]).id
}

/** Format, das zur Form eines Videos passt */
export function formatForVideo(width: number, height: number): FormatId {
  if (Math.abs(width - height) <= Math.min(width, height) * 0.05) return '1:1'
  return width > height ? '16:9' : '9:16'
}

export function createNewProject(o: NewProjectOptions): Project {
  const p = createEmptyProject(o.name.trim() || DEFAULT_NEW_PROJECT.name)
  return {
    ...p,
    settings: {
      ...p.settings,
      ...sizeFor(o.format, shortSideOf(o.resolution)),
      fps: nearestFps(o.fps),
      ...(o.matchFirstVideo ? { matchFirstVideo: 'size' as const } : {})
    }
  }
}

/** Neues Projekt aus hineingezogenen Videos: auch das Format (quer/hochkant) kommt vom ersten Video */
export function createProjectFromMedia(): Project {
  const p = createNewProject(DEFAULT_NEW_PROJECT)
  return { ...p, settings: { ...p.settings, matchFirstVideo: 'all' } }
}

/**
 * Ist „Wie mein erstes Video“ an und liegt jetzt ein Video auf der Timeline, übernimmt das Projekt
 * dessen Auflösung und Bildrate (bei „all“ auch die Form). Danach ist die Einstellung erledigt.
 */
export function adoptFirstVideo(p: Project): Project {
  const mode = p.settings.matchFirstVideo
  if (!mode) return p
  const media = new Map(p.media.map((m) => [m.id, m]))
  let first: MediaItem | undefined
  let firstStart = Infinity
  for (const c of p.clips) {
    if (c.type !== 'media') continue
    const m = media.get(c.mediaId)
    if (m?.kind === 'video' && m.hasVideo && m.width && m.height && c.start < firstStart) {
      first = m
      firstStart = c.start
    }
  }
  if (!first?.width || !first.height) return p
  const format = mode === 'all' ? formatForVideo(first.width, first.height) : (formatOf(p) ?? '16:9')
  const size = sizeFor(format, shortSideOf(resolutionFor(first.width, first.height)))
  const { matchFirstVideo: _done, ...rest } = p.settings
  return { ...p, settings: { ...rest, ...size, fps: nearestFps(first.fps, p.settings.fps) } }
}
