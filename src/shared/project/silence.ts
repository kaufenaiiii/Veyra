import { clipGainAt } from './audio'
import { sourceAt } from './speed'
import { clipEnd, getMedia, getTrack } from './timeline'
import type { Project } from './types'

/**
 * Stille finden – aus den zwischengespeicherten Tonwellen (100 Spitzenwerte/s).
 * Dadurch ist die Suche sofort fertig, auch bei Stunden-langen Aufnahmen, und die
 * geplanten Schnitte können sich live ändern, während man die Regler bewegt.
 */

export interface SilenceSettings {
  /** leiser als das (dBFS) gilt als Stille */
  thresholdDb: number
  /** nur Pausen, die mindestens so lang sind (Sekunden) */
  minDuration: number
  /** so viel Pause bleibt vor und nach dem Gesprochenen stehen (Sekunden) */
  padding: number
}
export const DEFAULT_SILENCE: SilenceSettings = { thresholdDb: -40, minDuration: 0.7, padding: 0.15 }

export interface TimeRange {
  start: number
  end: number
}

/** Was die Hüllkurve von einer Tonwelle braucht (passt zu `WaveformLevels`). */
export interface PeakSource {
  max(from: number, to: number): number
}

export const dbToLinear = (db: number): number => 10 ** (db / 20)

/**
 * Lautstärke-Hüllkurve der Timeline von `start` bis `end` (pps Werte pro Sekunde):
 * pro Zeitpunkt der lauteste hörbare Clip (mit Lautstärke und Blenden).
 * `NaN` = hier spielt kein Ton → wird weder als Stille noch als Ton gewertet.
 * `missing` = Medien, deren Tonwelle noch fehlt (diese Stellen bleiben NaN).
 */
export function timelineEnvelope(
  p: Project,
  peaksFor: (mediaId: string) => PeakSource | null,
  start: number,
  end: number,
  pps = 100
): { env: Float32Array; missing: string[] } {
  const n = Math.max(0, Math.round((end - start) * pps))
  const env = new Float32Array(n).fill(NaN)
  const missing = new Set<string>()
  const step = 1 / pps
  for (const clip of p.clips) {
    if (clip.type !== 'media') continue
    const track = getTrack(p, clip.trackId)
    const media = getMedia(p, clip.mediaId)
    if (!track || !media || track.muted || !media.hasAudio) continue
    const i0 = Math.max(0, Math.ceil((clip.start - start) * pps - 1e-6))
    const i1 = Math.min(n, Math.ceil((clipEnd(clip) - start) * pps - 1e-6))
    if (i1 <= i0) continue
    const peaks = peaksFor(media.id)
    if (!peaks) {
      missing.add(media.name)
      continue
    }
    for (let i = i0; i < i1; i++) {
      const t = start + i * step
      const src = sourceAt(clip, t)
      const level = peaks.max(src, sourceAt(clip, t + step)) * clipGainAt(clip, t + step / 2)
      const cur = env[i]
      env[i] = Number.isNaN(cur) ? level : Math.max(cur, level)
    }
  }
  return { env, missing: [...missing] }
}

/**
 * Pausen in der Hüllkurve finden. Ergebnis: die Bereiche, die herausgeschnitten werden sollen
 * (Pause minus Puffer auf beiden Seiten). Grenzt eine Pause an eine Stelle ohne Ton (NaN) oder
 * an den Anfang/das Ende, braucht es dort keinen Puffer.
 */
export function findSilences(env: Float32Array, pps: number, origin: number, s: SilenceSettings): TimeRange[] {
  const thr = dbToLinear(s.thresholdDb)
  const out: TimeRange[] = []
  let runStart = -1
  const close = (endIdx: number): void => {
    if (runStart < 0) return
    const len = (endIdx - runStart) / pps
    if (len >= s.minDuration - 1e-9) {
      const atStart = runStart === 0 || Number.isNaN(env[runStart - 1])
      const atEnd = endIdx >= env.length || Number.isNaN(env[endIdx])
      const a = origin + runStart / pps + (atStart ? 0 : s.padding)
      const b = origin + endIdx / pps - (atEnd ? 0 : s.padding)
      if (b - a >= 1 / pps - 1e-9) out.push({ start: a, end: b })
    }
    runStart = -1
  }
  for (let i = 0; i < env.length; i++) {
    const v = env[i]
    const silent = !Number.isNaN(v) && v < thr
    if (silent) {
      if (runStart < 0) runStart = i
    } else close(i)
  }
  close(env.length)
  return out
}

/** Summe der Längen (für die Anzeige „… werden entfernt“). */
export const totalLength = (ranges: readonly TimeRange[]): number => ranges.reduce((s, r) => s + (r.end - r.start), 0)
