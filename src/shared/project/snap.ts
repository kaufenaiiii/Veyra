import { clipEnd } from './timeline'
import type { Project } from './types'

/**
 * Einrasten (Magnet): Zeitpunkte, an denen Clips "kleben" bleiben –
 * Anfang/Ende aller Clips, Abspielkopf, Marker, In/Out, der Projektanfang und zusätzliche Punkte (`extra`, z. B. Beats).
 */
export function snapCandidates(p: Project, playhead: number, excludeClipIds: readonly string[] = [], extra: readonly number[] = []): number[] {
  const set = new Set<number>([0, playhead, ...extra])
  for (const c of p.clips) {
    if (excludeClipIds.includes(c.id)) continue
    set.add(c.start)
    set.add(clipEnd(c))
  }
  for (const m of p.markers) set.add(m.time)
  if (p.inPoint !== null) set.add(p.inPoint)
  if (p.outPoint !== null) set.add(p.outPoint)
  return [...set].sort((a, b) => a - b)
}

export interface SnapResult {
  time: number
  /** Der Punkt, an dem eingerastet wurde (für die gelbe Hilfslinie), sonst null. */
  snappedTo: number | null
}

/** Rastet t am nächsten Kandidaten ein, wenn er näher als `threshold` Sekunden liegt. */
export function snapTime(t: number, candidates: readonly number[], threshold: number): SnapResult {
  let best: number | null = null
  let bestDist = threshold
  for (const c of candidates) {
    const d = Math.abs(c - t)
    if (d <= bestDist) {
      best = c
      bestDist = d
    }
  }
  return best === null ? { time: t, snappedTo: null } : { time: best, snappedTo: best }
}

/** Beim Verschieben eines Clips dürfen Anfang ODER Ende einrasten – je nachdem, was näher ist. */
export function snapClipStart(start: number, duration: number, candidates: readonly number[], threshold: number): SnapResult {
  const a = snapTime(start, candidates, threshold)
  const b = snapTime(start + duration, candidates, threshold)
  const da = a.snappedTo === null ? Infinity : Math.abs(a.time - start)
  const db = b.snappedTo === null ? Infinity : Math.abs(b.time - (start + duration))
  if (da === Infinity && db === Infinity) return { time: start, snappedTo: null }
  return da <= db ? a : { time: b.time - duration, snappedTo: b.snappedTo }
}
