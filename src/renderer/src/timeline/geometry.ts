import { clipEnd } from '@shared/project/timeline'
import { keyframeTimes } from '@shared/project/keyframes'
import { videoCuts } from '@shared/project/transitions'
import type { Clip, Project, Track } from '@shared/project/types'

/** Umrechnung Zeit ↔ Pixel und Treffer-Tests für die Timeline. Reine Mathematik, gut testbar. */

export interface View {
  pxPerSec: number
  /** Zeit am linken Rand */
  scrollTime: number
}

export const RULER_HEIGHT = 28
export const TRACK_HEIGHT = { caption: 36, text: 36, effect: 32, video: 64, audio: 48 } as const
export const TRACK_GAP = 5
/** Breite des Greifbereichs an Clip-Kanten zum Trimmen */
export const EDGE_PX = 7

export const timeToX = (t: number, v: View): number => (t - v.scrollTime) * v.pxPerSec
export const xToTime = (x: number, v: View): number => v.scrollTime + x / v.pxPerSec

export interface TrackRow {
  track: Track
  y: number
  height: number
}

export function layoutTracks(tracks: readonly Track[]): TrackRow[] {
  let y = 0
  return tracks.map((track) => {
    const row = { track, y, height: TRACK_HEIGHT[track.kind] }
    y += row.height + TRACK_GAP
    return row
  })
}

export function totalTracksHeight(rows: readonly TrackRow[]): number {
  const last = rows[rows.length - 1]
  return last ? last.y + last.height : 0
}

export function rowAtY(rows: readonly TrackRow[], y: number): TrackRow | null {
  return rows.find((r) => y >= r.y && y < r.y + r.height + TRACK_GAP) ?? null
}

export type Hit =
  | { type: 'clip'; clip: Clip; edge: 'start' | 'end' | null; row: TrackRow }
  | { type: 'empty'; row: TrackRow | null; time: number }

/** Was liegt unter der Maus? (y relativ zur ersten Spur) */
export function hitTest(p: Project, rows: readonly TrackRow[], v: View, x: number, y: number): Hit {
  const row = rowAtY(rows, y)
  const time = xToTime(x, v)
  if (!row || y >= row.y + row.height) return { type: 'empty', row, time }
  // Bei sehr kleinen Clips sind die Kanten-Bereiche kleiner, damit man sie noch verschieben kann
  for (const clip of p.clips) {
    if (clip.trackId !== row.track.id) continue
    const x0 = timeToX(clip.start, v)
    const x1 = timeToX(clipEnd(clip), v)
    const edge = Math.min(EDGE_PX, (x1 - x0) / 3)
    if (x < x0 - 1 || x > x1 + 1) continue
    if (x <= x0 + edge) return { type: 'clip', clip, edge: 'start', row }
    if (x >= x1 - edge) return { type: 'clip', clip, edge: 'end', row }
    return { type: 'clip', clip, edge: null, row }
  }
  return { type: 'empty', row, time }
}

/** Größe des Übergangs-Knopfs auf einem Schnitt */
export const BADGE_PX = 16
/** Höhe des Namensstreifens oben auf Video-Clips (der Knopf sitzt mittig darunter) */
const NAME_STRIP = 15

/** Ein Schnitt zwischen zwei Videos/Bildern auf einer Videospur – dort kann ein Übergang sitzen. */
export interface CutBadge {
  /** linker Clip (trägt den Übergang) */
  clipId: string
  trackId: string
  /** Zeitpunkt des Schnitts */
  time: number
  /** Mitte des Knopfs in Pixeln */
  x: number
  y: number
  /** hier liegt schon ein Übergang */
  has: boolean
  locked: boolean
}

/** Alle sichtbaren Schnitte auf Videospuren, an denen ein Übergang sitzen kann (oder sitzt), mit Knopf-Position. */
export function cutBadges(p: Project, rows: readonly TrackRow[], v: View, width: number): CutBadge[] {
  const out: CutBadge[] = []
  for (const cut of videoCuts(p)) {
    const x = timeToX(cut.time, v)
    if (x < -BADGE_PX || x > width + BADGE_PX) continue
    const row = rows.find((r) => r.track.id === cut.trackId)
    if (row) out.push({ ...cut, x, y: row.y + 2 + NAME_STRIP + (row.height - 4 - NAME_STRIP) / 2 })
  }
  return out
}

/** Knopf unter der Maus (etwas großzügiger als gezeichnet). */
export function badgeAt(badges: readonly CutBadge[], x: number, y: number): CutBadge | null {
  const r = BADGE_PX / 2 + 2
  return badges.find((b) => Math.abs(b.x - x) <= r && Math.abs(b.y - y) <= r) ?? null
}

/** Größe der Keyframe-Raute auf einem Clip (Pixel, Diagonale) */
export const KEYFRAME_PX = 10

/** Eine Keyframe-Stelle auf einem Clip (alle Werte an diesem Zeitpunkt zusammen). */
export interface KeyframeMark {
  clipId: string
  /** Timeline-Zeitpunkt */
  time: number
  /** Mitte der Raute in Pixeln */
  x: number
  y: number
  locked: boolean
}

/** Alle sichtbaren Keyframe-Rauten (unten im Clip). */
export function keyframeMarks(p: Project, rows: readonly TrackRow[], v: View, width: number): KeyframeMark[] {
  const out: KeyframeMark[] = []
  for (const clip of p.clips) {
    if (clip.type === 'effect' || !clip.keyframes) continue
    const row = rows.find((r) => r.track.id === clip.trackId)
    if (!row) continue
    const y = row.y + row.height - 4 - KEYFRAME_PX / 2
    for (const time of keyframeTimes(clip)) {
      const x = timeToX(time, v)
      if (x < -KEYFRAME_PX || x > width + KEYFRAME_PX) continue
      out.push({ clipId: clip.id, time, x, y, locked: row.track.locked })
    }
  }
  return out
}

/** Raute unter der Maus (etwas großzügiger als gezeichnet; bei mehreren die nächste). */
export function keyframeMarkAt(marks: readonly KeyframeMark[], x: number, y: number): KeyframeMark | null {
  const r = KEYFRAME_PX / 2 + 3
  let best: KeyframeMark | null = null
  for (const m of marks) {
    if (Math.abs(m.x - x) > r || Math.abs(m.y - y) > r) continue
    if (!best || Math.abs(m.x - x) < Math.abs(best.x - x)) best = m
  }
  return best
}

/** Schnitt in der Nähe (z. B. beim Überfahren: dann erscheint dort der „+“-Knopf). */
export function cutNear(badges: readonly CutBadge[], rows: readonly TrackRow[], x: number, y: number, px: number): CutBadge | null {
  const row = rowAtY(rows, y)
  if (!row) return null
  let best: CutBadge | null = null
  for (const b of badges) {
    if (b.trackId !== row.track.id || Math.abs(b.x - x) > px) continue
    if (!best || Math.abs(b.x - x) < Math.abs(best.x - x)) best = b
  }
  return best
}

/** Abstand der Zeitleisten-Beschriftung: groß genug, dass Beschriftungen nicht überlappen. */
const STEPS = [1 / 60, 1 / 30, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200]
export function tickStep(pxPerSec: number, minLabelPx = 90): { major: number; minor: number } {
  const major = STEPS.find((s) => s * pxPerSec >= minLabelPx) ?? STEPS[STEPS.length - 1]
  const idx = STEPS.indexOf(major)
  // Unterteilung: der größte kleinere Schritt, der mindestens 8 px breit ist und major glatt teilt
  let minor = major
  for (let i = idx - 1; i >= 0; i--) {
    const s = STEPS[i]
    if (s * pxPerSec < 8) break
    if (Math.abs(major / s - Math.round(major / s)) < 1e-6) minor = s
  }
  return { major, minor }
}

/** Beschriftung der Zeitleiste: "1:23:45", "12:05", "0:07.5" oder Frames bei starkem Zoom */
export function rulerLabel(t: number, step: number, fps: number): string {
  // Rechenungenauigkeit (0,9999999 s) darf nicht „0:00“ statt „0:01“ ergeben
  t = Math.round(t * 1000) / 1000
  const h = Math.floor(t / 3600)
  const m = Math.floor((t % 3600) / 60)
  const s = Math.floor(t % 60)
  const p2 = (n: number): string => n.toString().padStart(2, '0')
  const base = h > 0 ? `${h}:${p2(m)}:${p2(s)}` : `${m}:${p2(s)}`
  if (step >= 1) return base
  if (step < 0.1) return `${base}:${p2(Math.round((t % 1) * fps) % Math.round(fps))}`
  return `${base}.${Math.round((t % 1) * 10) % 10}`
}

/** Zoom um einen festen Punkt (z. B. Mausposition): die Zeit unter der Maus bleibt stehen. */
export function zoomAround(v: View, anchorX: number, factor: number, minPx: number, maxPx: number): View {
  const anchorTime = xToTime(anchorX, v)
  const pxPerSec = Math.min(maxPx, Math.max(minPx, v.pxPerSec * factor))
  return { pxPerSec, scrollTime: Math.max(0, anchorTime - anchorX / pxPerSec) }
}
