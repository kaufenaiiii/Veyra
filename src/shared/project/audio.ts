import { clipEnd } from './timeline'
import type { MediaClip } from './types'

/**
 * Lautstärke-Faktor eines Clips zum Timeline-Zeitpunkt t (inkl. Ein-/Ausblenden, linear).
 * Wird von Wiedergabe UND Export benutzt, damit beides gleich klingt.
 */
export function clipGainAt(clip: MediaClip, t: number): number {
  if (t < clip.start || t > clipEnd(clip)) return 0
  let g = clip.volume
  if (clip.fadeIn > 0) g *= Math.min(1, (t - clip.start) / clip.fadeIn)
  if (clip.fadeOut > 0) g *= Math.min(1, (clipEnd(clip) - t) / clip.fadeOut)
  return Math.max(0, g)
}

/**
 * Stützpunkte der Lautstärke-Kurve ab Zeitpunkt `from` (für Web-Audio-Automation):
 * zwischen den Punkten wird linear übergeblendet.
 */
export function gainKeyframes(clip: MediaClip, from: number): Array<{ t: number; gain: number }> {
  const end = clipEnd(clip)
  const points = [clip.start, clip.start + clip.fadeIn, end - clip.fadeOut, end]
  const times = [Math.max(from, clip.start), ...points.filter((p) => p > from && p <= end)]
  const unique = [...new Set(times.map((x) => Math.round(x * 1e6) / 1e6))].sort((a, b) => a - b)
  // Die Rundung (nur gegen doppelte Punkte) kann Anfang/Ende eines Schnitts auf krummen Bild-Zeiten
  // (z. B. 31/30 s) minimal aus dem Clip schieben – dort wäre die Lautstärke 0: Der Ton würde über den
  // ganzen Clip leiser oder bliebe ganz stumm. Deshalb in den Clip zurückholen.
  return unique.map((x) => {
    const t = Math.min(end, Math.max(clip.start, x))
    return { t, gain: clipGainAt(clip, t) }
  })
}
