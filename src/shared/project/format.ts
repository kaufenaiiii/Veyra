import { fitSize } from './clip-transform'
import { getMedia, getTrack } from './timeline'
import { FORMAT_PRESETS, type MediaClip, type Project } from './types'
import { tx } from '../i18n'

/**
 * Bildformat des Projekts (16:9 quer, 9:16 hochkant, 1:1 quadratisch). Lage, Texte und Untertitel
 * sind relativ zum Bild gespeichert und passen sich an; Videos bleiben ganz sichtbar (eingepasst),
 * bis man sie „bildfüllend“ macht.
 */
export type FormatId = keyof typeof FORMAT_PRESETS

export const FORMATS: readonly { id: FormatId; name: string; hint: string }[] = [
  { id: '16:9', name: tx('Quer'), hint: tx('YouTube, Fernseher') },
  { id: '9:16', name: tx('Hochkant'), hint: tx('Shorts, TikTok, Reels') },
  { id: '1:1', name: tx('Quadrat'), hint: tx('Instagram-Beitrag') }
]

/** Welches Format hat das Projekt? null = eigene Größe (gibt es bisher nicht). */
export function formatOf(p: Project): FormatId | null {
  const { width, height } = p.settings
  return FORMATS.find((f) => FORMAT_PRESETS[f.id].width * height === FORMAT_PRESETS[f.id].height * width)?.id ?? null
}

export function setFormat(p: Project, id: FormatId): Project {
  // Auflösung bleibt (kurze Seite): 4K quer → 4K hochkant
  const short = Math.min(p.settings.width, p.settings.height)
  const preset = FORMAT_PRESETS[id]
  const ratio = Math.max(preset.width, preset.height) / Math.min(preset.width, preset.height)
  const long = Math.round((short * ratio) / 2) * 2
  const { width, height } = preset.width >= preset.height ? { width: long, height: short } : { width: short, height: long }
  if (p.settings.width === width && p.settings.height === height) return p
  return { ...p, settings: { ...p.settings, width, height } }
}

/** Größe (scale), bei der ein Bild fw × fh das Ausgabebild W × H ganz ausfüllt (Ränder werden abgeschnitten). */
export function coverScale(fw: number, fh: number, W: number, H: number): number {
  if (!(fw > 0 && fh > 0 && W > 0 && H > 0)) return 1
  const fit = fitSize(fw, fh, W, H)
  return Math.max(W / fit.w, H / fit.h)
}

/** Füllscale eines Clips im aktuellen Format (null = kein Video/Bild oder Größe unbekannt). */
function clipCover(p: Project, c: MediaClip): number | null {
  const m = getMedia(p, c.mediaId)
  if (!m || m.kind === 'audio' || !m.width || !m.height) return null
  return coverScale(m.width, m.height, p.settings.width, p.settings.height)
}

/** Bild füllt das Ausgabebild (Mitte, Ränder abgeschnitten) – Keyframes der Lage verschwinden mit. */
export function fillClip(p: Project, clipId: string): Project {
  const c = p.clips.find((x) => x.id === clipId)
  if (!c || c.type !== 'media' || (getTrack(p, c.trackId)?.locked ?? true)) return p
  const scale = clipCover(p, c)
  if (scale === null) return p
  const next: MediaClip = { ...c, transform: { ...c.transform, x: 0.5, y: 0.5, rotation: 0, scale } }
  delete next.keyframes
  return { ...p, clips: p.clips.map((x) => (x.id === clipId ? next : x)) }
}

/**
 * Videos/Bilder, die noch in Standardlage liegen (Mitte, 100 %, ungedreht, ohne Keyframes) und das
 * Bild dabei nicht ausfüllen – z. B. ein Quer-Video in einem Hochkant-Projekt. Bewusst platzierte
 * Clips (Facecam usw.) gehören nicht dazu.
 */
export function clipsNotFilling(p: Project): MediaClip[] {
  return p.clips.filter((c): c is MediaClip => {
    if (c.type !== 'media' || c.keyframes || (getTrack(p, c.trackId)?.locked ?? true)) return false
    const t = c.transform
    if (t.scale !== 1 || t.x !== 0.5 || t.y !== 0.5 || t.rotation !== 0) return false
    const cover = clipCover(p, c)
    return cover !== null && cover > 1.001
  })
}

export function fillAllClips(p: Project): Project {
  return clipsNotFilling(p).reduce((q, c) => fillClip(q, c.id), p)
}
