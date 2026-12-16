import { snapToFrame } from '../time'
import type { BeatMark } from './beats'
import { sourceAt, timelineAt } from './speed'
import { clampEffects, clipEnd, getTrack, sourceRemaining } from './timeline'
import type { Clip, Project } from './types'

/**
 * „Auf den Beat“ (Phase 4.3): Schnitte und Clips automatisch auf die gezeigten Beats legen.
 * Reine Funktionen – Projekt rein, neues Projekt + Zählung raus (für die Vorschau im Werkzeug und
 * als ein Rückgängig-Schritt). Die Beats kommen sortiert von `beatMarks`.
 * Die Musik selbst (Clips mit gezeigten Beats) und gesperrte Spuren bleiben immer unverändert.
 */

const EPS = 1e-6
/** Zwei Clips stoßen aneinander (= ein Schnitt), wenn weniger als 1 ms zwischen ihnen liegt. */
const TOUCH = 1e-3

const isBeatSource = (c: Clip): boolean => c.type === 'media' && !!c.beats
const locked = (p: Project, trackId: string): boolean => getTrack(p, trackId)?.locked ?? true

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

/** Beat-Zeiten bildgenau (Clips liegen immer auf ganzen Bildern); fallen zwei auf dasselbe Bild, zählt einer. */
function frameGrid(beats: readonly BeatMark[], fps: number): { t: number[]; down: boolean[] } {
  const t: number[] = []
  const down: boolean[] = []
  for (const b of beats) {
    const x = snapToFrame(b.time, fps)
    if (t.length && x - t[t.length - 1] < EPS) down[down.length - 1] ||= b.down
    else {
      t.push(x)
      down.push(b.down)
    }
  }
  return { t, down }
}

/** Typischer Abstand am Beat j: der kleinere zum Nachbarn (an Lücken zwischen Musikstücken zählt der normale Takt). */
function spacing(t: readonly number[], j: number): number {
  const s = Math.min(j > 0 ? t[j] - t[j - 1] : Infinity, j < t.length - 1 ? t[j + 1] - t[j] : Infinity)
  return Number.isFinite(s) ? s : 0.5
}

// ---------------------------------------------------------------- Schnitte auf den Beat

export interface CutsResult {
  project: Project
  /** auf einen Beat geschoben */
  moved: number
  /** lagen schon auf einem Beat */
  onBeat: number
  /** kein Beat in der Nähe (z. B. außerhalb der Musik) */
  noBeat: number
  /** Beat in der Nähe, aber zu wenig Material bzw. ein Clip würde zu kurz */
  blocked: number
}

/** Kann der Schnitt zwischen a und b nach x wandern? (gleiche Regeln wie beim Trimmen) */
function canRoll(p: Project, a: Clip, b: Clip, x: number): boolean {
  const min = 1 / p.settings.fps - EPS
  if (x - a.start < min || clipEnd(b) - x < min) return false
  // a wird länger: braucht Material hinter seinem Ende
  if (x > clipEnd(a) && x - a.start > sourceRemaining(p, a) + EPS) return false
  // b beginnt früher: braucht Material vor seinem Anfang (Text: nicht vor 0)
  if (x < b.start && x < (b.type === 'media' ? timelineAt(b, 0) : 0) - EPS) return false
  return true
}

/**
 * Jeder Schnitt (zwei Clips stoßen aneinander) rutscht auf den nächsten Beat: der Clip davor wird so viel
 * länger/kürzer, wie der danach kürzer/länger wird – alles andere bleibt, wo es ist. Reicht das Material
 * zum nächsten Beat nicht, wird der Beat auf der anderen Seite versucht.
 * - `clipIds` null: alle Schnitte auf Videospuren; sonst nur Schnitte an diesen Clips (jede Spurart).
 * - Ein Schnitt weiter als ein halber Beat vom nächsten Beat entfernt (z. B. vor oder nach der Musik) bleibt.
 */
export function cutsToBeats(p: Project, beats: readonly BeatMark[], clipIds: readonly string[] | null = null): CutsResult {
  const r = { moved: 0, onBeat: 0, noBeat: 0, blocked: 0 }
  const fps = p.settings.fps
  const { t } = frameGrid(beats, fps)
  if (!t.length) return { project: p, ...r }
  const chosen = clipIds ? new Set(clipIds) : null
  const updated = new Map<string, Clip>()
  for (const track of p.tracks) {
    if (track.locked || (!chosen && track.kind !== 'video')) continue
    const list = p.clips.filter((c) => c.trackId === track.id).sort((a, b) => a.start - b.start)
    for (let i = 0; i + 1 < list.length; i++) {
      const a = updated.get(list[i].id) ?? list[i]
      const b = list[i + 1]
      if (Math.abs(clipEnd(a) - b.start) > TOUCH || isBeatSource(a) || isBeatSource(b)) continue
      if (chosen && !chosen.has(a.id) && !chosen.has(b.id)) continue
      const cut = b.start
      const j = lowerBound(t, cut)
      // der nähere Beat zuerst; der auf der anderen Seite nur, wenn der nähere nicht geht
      const cands = [j - 1, j].filter((k) => k >= 0 && k < t.length).sort((x, y) => Math.abs(t[x] - cut) - Math.abs(t[y] - cut))
      let near = false
      let done = false
      for (const [rank, k] of cands.entries()) {
        const dist = Math.abs(t[k] - cut)
        if (dist < 1e-4) {
          r.onBeat++
          done = true
          break
        }
        if (dist > (rank === 0 ? 0.5 : 1) * spacing(t, k) + 0.5 / fps) continue
        near = true
        if (!canRoll(p, a, b, t[k])) continue
        const x = t[k]
        updated.set(a.id, clampEffects({ ...a, duration: x - a.start }))
        updated.set(b.id, clampEffects({ ...b, start: x, duration: clipEnd(b) - x, sourceIn: sourceAt(b, x) }))
        r.moved++
        done = true
        break
      }
      if (!done) {
        if (near) r.blocked++
        else r.noBeat++
      }
    }
  }
  if (!updated.size) return { project: p, ...r }
  return { project: { ...p, clips: p.clips.map((c) => updated.get(c.id) ?? c) }, ...r }
}

// ---------------------------------------------------------------- Clips im Takt aneinanderreihen

export type BeatsPer = 1 | 2 | 4

export interface ArrangeResult {
  project: Project
  /** Clips, die genau `per` Beats lang wurden */
  full: number
  /** zu wenig Material (oder die Musik endet) – weniger Beats */
  fewer: number
  /** kein Beat mehr bzw. kürzer als ein Beat – behalten ihre Länge */
  own: number
  /** Beginn und Ende der neuen Reihe (über alle Spuren) */
  from: number
  to: number
}

/**
 * Die gewählten Clips (je Spur in ihrer Reihenfolge) lückenlos hintereinander, jeder `per` Beats lang:
 * - Die Reihe beginnt am Beat beim ersten Clip – bei 2 und 4 Beats an einem Taktanfang –, nie vor dem Clip davor.
 * - Jeder Clip zeigt weiter seinen Anfang; er wird hinten gekürzt oder (wenn Material da ist) verlängert.
 *   Reicht das Material nicht für alle Beats, bekommt er weniger; nach dem letzten Beat behalten Clips ihre Länge.
 * - Andere Clips dahinter auf derselben Spur rücken mit (wie beim Ändern der Geschwindigkeit):
 *   bei „Lücken schließen“ genau um die Längenänderung, sonst nur so weit wie nötig.
 */
export function arrangeOnBeats(p: Project, beats: readonly BeatMark[], clipIds: readonly string[], per: BeatsPer): ArrangeResult {
  const r = { full: 0, fewer: 0, own: 0, from: Infinity, to: -Infinity }
  const fps = p.settings.fps
  const min = 1 / fps
  const { t, down } = frameGrid(beats, fps)
  const ids = new Set(clipIds)
  const sel = p.clips.filter((c) => ids.has(c.id) && !isBeatSource(c) && !locked(p, c.trackId))
  if (!t.length || !sel.length) return { project: p, ...r }
  const updated = new Map<string, Clip>()

  for (const trackId of new Set(sel.map((c) => c.trackId))) {
    const list = sel.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start)
    const first = list[0]
    const inList = new Set(list.map((c) => c.id))
    const others = p.clips.filter((c) => c.trackId === trackId && !inList.has(c.id))
    const following = others.filter((c) => c.start >= first.start - EPS)
    if (following.some(isBeatSource)) continue // die Musik selbst liegt dahinter – nicht verschieben
    const floor = Math.max(0, ...others.filter((c) => c.start < first.start - EPS).map(clipEnd))

    // Startbeat: der nächste zum ersten Clip (bei 2/4 Beats ein Taktanfang), nicht vor dem Clip davor
    let k = -1
    const wantDown = per >= 2 && down.some((d, i) => d && t[i] >= floor - EPS)
    for (let i = lowerBound(t, floor - EPS); i < t.length; i++) {
      if (wantDown && !down[i]) continue
      if (k < 0 || Math.abs(t[i] - first.start) < Math.abs(t[k] - first.start)) k = i
      else if (t[i] > first.start) break
    }
    if (k < 0) continue

    let at = t[k]
    r.from = Math.min(r.from, at)
    for (const c of list) {
      // der Beat, auf dem der Clip beginnt (bzw. der letzte davor; liegt der nächste weniger als ein Bild entfernt, dieser)
      let cur = lowerBound(t, at + EPS) - 1
      if (cur + 1 < t.length && t[cur + 1] - at < min - EPS) cur++
      const room = sourceRemaining(p, c)
      let duration = 0
      let n = Math.min(per, t.length - 1 - cur)
      for (; n >= 1; n--) {
        const d = t[cur + n] - at
        if (d >= min - EPS && d <= room + EPS) {
          duration = d
          break
        }
      }
      if (n === per) r.full++
      else if (n >= 1) r.fewer++
      else {
        duration = Math.max(min, snapToFrame(Math.min(c.duration, room), fps))
        r.own++
      }
      updated.set(c.id, clampEffects({ ...c, start: at, duration }))
      at = snapToFrame(at + duration, fps)
    }
    r.to = Math.max(r.to, at)

    // Clips dahinter auf derselben Spur
    if (following.length) {
      const oldEnd = Math.max(...list.map(clipEnd))
      const need = at - Math.min(...following.map((c) => c.start))
      const shift = p.settings.autoCloseGaps ? Math.max(at - oldEnd, need) : Math.max(0, need)
      if (Math.abs(shift) > EPS) for (const c of following) updated.set(c.id, { ...c, start: snapToFrame(c.start + shift, fps) })
    }
  }
  if (!updated.size) return { project: p, ...r }
  return { project: { ...p, clips: p.clips.map((c) => updated.get(c.id) ?? c) }, ...r }
}
