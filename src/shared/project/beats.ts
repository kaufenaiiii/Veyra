import type { BeatResult } from '../audio/beats'
import { sourceAt, sourceLength, timelineAt } from './speed'
import { clipEnd } from './timeline'
import type { MediaClip, Project } from './types'

/**
 * Beats auf der Timeline: Die Erkennung liefert Zeiten in der Datei (`BeatResult`, pro Datei
 * zwischengespeichert). Ein Clip mit `beats: true` zeigt die Beats seines Ausschnitts – umgerechnet über
 * die zentrale Zeit-Umrechnung (Trimmen, Geschwindigkeit und Kurven passen automatisch).
 */
export interface BeatMark {
  /** Zeit auf der Timeline */
  time: number
  /** Taktanfang */
  down: boolean
}

/** erster Index mit a[i] >= x */
function lowerBound(a: readonly number[], x: number): number {
  let lo = 0
  let hi = a.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (a[mid] < x) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Beats eines Clips auf der Timeline, optional nur im Bereich [from, to]. */
export function clipBeats(clip: MediaClip, r: BeatResult, from = -Infinity, to = Infinity): BeatMark[] {
  const end = clipEnd(clip)
  const t0 = Math.max(clip.start, from)
  const t1 = Math.min(end, to)
  if (t1 < t0) return []
  const s0 = clip.sourceIn
  const s1 = clip.sourceIn + sourceLength(clip)
  const out: BeatMark[] = []
  let i = lowerBound(r.beats, Math.max(s0, sourceAt(clip, t0)) - 1e-6)
  let d = lowerBound(r.downbeats, i)
  for (; i < r.beats.length && r.beats[i] < s1 - 1e-6; i++) {
    const t = timelineAt(clip, r.beats[i])
    if (t > t1 + 1e-6) break
    while (d < r.downbeats.length && r.downbeats[d] < i) d++
    if (t >= t0 - 1e-6) out.push({ time: t, down: r.downbeats[d] === i })
  }
  return out
}

/** Beats zeigen/ausblenden (nur Video- und Ton-Clips). */
export function setClipBeats(p: Project, clipId: string, on: boolean): Project {
  let changed = false
  const clips = p.clips.map((c) => {
    if (c.id !== clipId || c.type !== 'media' || !!c.beats === on) return c
    changed = true
    if (on) return { ...c, beats: true as const }
    const { beats: _off, ...rest } = c
    return rest
  })
  return changed ? { ...p, clips } : p
}

/** Alle gezeigten Beats als Zeitpunkte (zum Einrasten und Springen), ohne die ausgenommenen Clips. */
export function beatPoints(p: Project, beatsOf: (path: string) => BeatResult | null, excludeClipIds: readonly string[] = []): number[] {
  const out: number[] = []
  for (const c of p.clips) {
    if (c.type !== 'media' || !c.beats || excludeClipIds.includes(c.id)) continue
    const m = p.media.find((x) => x.id === c.mediaId)
    const r = m ? beatsOf(m.path) : null
    if (r) for (const b of clipBeats(c, r)) out.push(b.time)
  }
  return out
}

/** Beats mehrerer Musik-Clips, die näher als das beieinanderliegen, zählen als einer. */
const SAME_BEAT = 0.03

/** Alle gezeigten Beats, nach Zeit sortiert (für „Auf den Beat“); doppelte Beats mehrerer Musik-Clips zählen einmal. */
export function beatMarks(p: Project, beatsOf: (path: string) => BeatResult | null, excludeClipIds: readonly string[] = []): BeatMark[] {
  const all: BeatMark[] = []
  for (const c of p.clips) {
    if (c.type !== 'media' || !c.beats || excludeClipIds.includes(c.id)) continue
    const m = p.media.find((x) => x.id === c.mediaId)
    const r = m ? beatsOf(m.path) : null
    if (r) all.push(...clipBeats(c, r))
  }
  all.sort((a, b) => a.time - b.time)
  const out: BeatMark[] = []
  for (const b of all) {
    const last = out[out.length - 1]
    if (last && b.time - last.time < SAME_BEAT) {
      if (b.down && !last.down) out[out.length - 1] = { ...last, down: true }
    } else out.push(b)
  }
  return out
}
