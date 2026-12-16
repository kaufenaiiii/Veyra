import { clipEnd } from './project/timeline'
import type { Project } from './project/types'

/**
 * Untertitel als SRT-Datei (SubRip) – das Format, das fast jeder Player und YouTube lesen.
 * Ein Eintrag: Nummer, „00:00:01,000 --> 00:00:03,500“, Text (eine oder mehrere Zeilen), Leerzeile.
 * Text kommt so, wie er getippt ist (ohne Stil wie Großbuchstaben – das macht der Player).
 */

export interface SrtCue {
  start: number
  end: number
  text: string
}

const pad = (n: number, w = 2): string => String(n).padStart(w, '0')

/** Sekunden → „HH:MM:SS,mmm“ */
export function srtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000))
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`
}

/** Leerzeilen würden einen SRT-Eintrag beenden → entfernen; Zeilen säubern. */
const cleanText = (t: string): string =>
  t
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n')

/**
 * Untertitel der sichtbaren Untertitel-Spuren, optional nur im Bereich [start, end) –
 * dann zählen die Zeiten ab Bereichsanfang (passend zum exportierten Video).
 */
export function srtCues(p: Project, range?: { start: number; end: number }): SrtCue[] {
  const visible = new Set(p.tracks.filter((t) => t.kind === 'caption' && !t.hidden).map((t) => t.id))
  const from = range?.start ?? 0
  const to = range?.end ?? Infinity
  const cues: SrtCue[] = []
  for (const c of p.clips) {
    if (c.type !== 'text' || !visible.has(c.trackId)) continue
    const a = Math.max(c.start, from)
    const b = Math.min(clipEnd(c), to)
    const text = cleanText(c.text)
    if (b - a < 0.001 || !text) continue
    cues.push({ start: a - from, end: b - from, text })
  }
  return cues.sort((x, y) => x.start - y.start || x.end - y.end)
}

/** SRT-Text (Windows-Zeilenenden). Leer, wenn es keine Untertitel gibt. */
export function toSrt(cues: readonly SrtCue[]): string {
  return cues.map((c, i) => `${i + 1}\r\n${srtTime(c.start)} --> ${srtTime(c.end)}\r\n${c.text.replace(/\n/g, '\r\n')}\r\n`).join('\r\n')
}

/** Dateiname der SRT-Datei neben einem Video: „Urlaub.mp4“ → „Urlaub.srt“. */
export function srtPathFor(videoPath: string): string {
  return videoPath.replace(/\.[^.\\/]*$/, '') + '.srt'
}
