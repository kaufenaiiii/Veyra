import { newId } from './factory'
import { timelineAt } from './speed'
import { clipEnd, getMedia, getTrack } from './timeline'
import type { Clip, EffectParamValue, MediaClip, Project, TransitionRef } from './types'
import { isParamValue } from './effects'

/**
 * Übergänge zwischen zwei Clips auf einer Videospur.
 *
 * Ein Übergang hängt am ENDE des linken Clips (`MediaClip.transition`) und wirkt, solange direkt
 * (ohne Lücke) ein Video/Bild folgt. Er liegt mittig auf dem Schnitt: von `cut − half` bis `cut + half`
 * läuft der linke Clip über sein Ende hinaus weiter und der rechte beginnt früher. Fehlt dafür Material
 * in der Datei, bleibt das erste bzw. letzte Bild stehen. Die Länge der Timeline ändert sich nie.
 */

export const DEFAULT_TRANSITION_DURATION = 0.5
export const MIN_TRANSITION_DURATION = 0.1
export const MAX_TRANSITION_DURATION = 5

const EPS = 1e-6

export interface ActiveTransition {
  /** linker Clip (trägt den Übergang) */
  from: MediaClip
  /** rechter Clip */
  to: MediaClip
  trackId: string
  /** Zeitpunkt des Schnitts */
  cut: number
  /** halbe wirksame Länge: der Übergang läuft von cut − half bis cut + half */
  half: number
  ref: TransitionRef
}

const isVisualMedia = (p: Project, c: Clip | undefined): c is MediaClip => {
  if (!c || c.type !== 'media') return false
  const media = getMedia(p, c.mediaId)
  return !!media && media.kind !== 'audio' && getTrack(p, c.trackId)?.kind === 'video'
}

/** Clip, der direkt (ohne Lücke) hinter `clip` auf derselben Spur beginnt. */
export function nextClip(p: Project, clip: Clip): Clip | undefined {
  // einfacher Durchlauf ohne Sortieren: wird beim Zeichnen und Abspielen sehr oft gebraucht (Tausende Clips)
  const end = clipEnd(clip)
  return p.clips.find((c) => c.trackId === clip.trackId && c.id !== clip.id && Math.abs(c.start - end) < EPS)
}

/** Kann am Ende dieses Clips ein Übergang sitzen? (Video/Bild auf Videospur, direkt dahinter noch eins) */
export function canHaveTransition(p: Project, clip: Clip | undefined): clip is MediaClip {
  return isVisualMedia(p, clip) && isVisualMedia(p, nextClip(p, clip))
}

/** Ein Schnitt zwischen zwei direkt aneinanderliegenden Videos/Bildern auf einer Videospur. */
export interface VideoCut {
  /** linker Clip (trägt den Übergang) */
  clipId: string
  trackId: string
  /** Zeitpunkt des Schnitts */
  time: number
  /** dort liegt schon ein Übergang */
  has: boolean
  locked: boolean
}

/**
 * Alle Schnitte, an denen ein Übergang sitzen kann (oder sitzt). Je Spur einmal sortieren statt für
 * jeden Clip den Nachbarn zu suchen – die Timeline fragt das beim Abspielen in jedem Bild ab.
 */
export function videoCuts(p: Project): VideoCut[] {
  const kinds = new Map(p.media.map((m) => [m.id, m.kind]))
  const visual = (c: Clip): boolean => c.type === 'media' && (kinds.get(c.mediaId) ?? 'audio') !== 'audio'
  const out: VideoCut[] = []
  for (const track of p.tracks) {
    if (track.kind !== 'video') continue
    const list = p.clips.filter((c) => c.trackId === track.id).sort((a, b) => a.start - b.start)
    for (let i = 0; i + 1 < list.length; i++) {
      const a = list[i]
      const b = list[i + 1]
      const time = clipEnd(a)
      if (Math.abs(b.start - time) > EPS || !visual(a) || !visual(b)) continue
      out.push({ clipId: a.id, trackId: track.id, time, has: a.type === 'media' && !!a.transition, locked: track.locked })
    }
  }
  return out
}

/** Schnitt (nicht gesperrt) am nächsten bei t, höchstens `maxDist` Sekunden entfernt. */
export function nearestCut(p: Project, t: number, maxDist: number): VideoCut | null {
  let best: VideoCut | null = null
  for (const c of videoCuts(p)) {
    if (c.locked || Math.abs(c.time - t) > maxDist) continue
    if (!best || Math.abs(c.time - t) < Math.abs(best.time - t)) best = c
  }
  return best
}

/** Längste mögliche Länge: jeder Clip gibt höchstens seine halbe Länge her (Übergänge überlappen nie). */
export function maxTransitionDuration(p: Project, clip: MediaClip): number {
  const next = nextClip(p, clip)
  if (!next) return 0
  return Math.min(MAX_TRANSITION_DURATION, clip.duration, next.duration)
}

function active(p: Project, clip: Clip): ActiveTransition | null {
  if (clip.type !== 'media' || !clip.transition || !isVisualMedia(p, clip)) return null
  const to = nextClip(p, clip)
  if (!isVisualMedia(p, to)) return null
  const half = Math.min(clip.transition.duration, clip.duration, to.duration) / 2
  if (half <= EPS) return null
  return { from: clip, to, trackId: clip.trackId, cut: clipEnd(clip), half, ref: clip.transition }
}

/** Alle wirksamen Übergänge. */
export function activeTransitions(p: Project): ActiveTransition[] {
  const out: ActiveTransition[] = []
  for (const c of p.clips) {
    const a = active(p, c)
    if (a) out.push(a)
  }
  return out.sort((a, b) => a.cut - b.cut)
}

/** Wirksamer Übergang am Ende dieses Clips (oder null). */
export function transitionOf(p: Project, clipId: string): ActiveTransition | null {
  const c = p.clips.find((x) => x.id === clipId)
  return c ? active(p, c) : null
}

/** Übergang, der auf dieser Spur zum Zeitpunkt t läuft (oder null). */
export function transitionAt(p: Project, trackId: string, t: number): ActiveTransition | null {
  for (const c of p.clips) {
    if (c.trackId !== trackId || c.type !== 'media' || !c.transition) continue
    const end = clipEnd(c)
    if (t < end - c.duration / 2 - EPS || t >= end + c.transition.duration / 2) continue
    const a = active(p, c)
    if (a && t >= a.cut - a.half - EPS && t < a.cut + a.half) return a
  }
  return null
}

/**
 * Zeitraum, in dem ein Clip Bilder liefert: seine eigene Dauer plus die halben Übergänge davor
 * (rechter Clip beginnt früher) und dahinter (linker Clip läuft weiter).
 */
export function videoSpan(p: Project, clip: Clip): { from: number; to: number } {
  let from = clip.start
  let to = clipEnd(clip)
  const out = active(p, clip)
  if (out) to += out.half
  for (const c of p.clips) {
    if (c.trackId !== clip.trackId || c.id === clip.id || Math.abs(clipEnd(c) - clip.start) > EPS) continue
    const inc = active(p, c)
    if (inc && inc.to.id === clip.id) from -= inc.half
  }
  return { from, to }
}

/**
 * Wie viele Sekunden des Übergangs ein Standbild zeigen, weil die Datei nicht genug Material
 * hinter dem Schnitt hat (links: nach dem Ende, rechts: vor dem Anfang). Bilder: immer 0.
 */
export function frozenSeconds(p: Project, tr: ActiveTransition): { from: number; to: number } {
  const ma = getMedia(p, tr.from.mediaId)
  const mb = getMedia(p, tr.to.mediaId)
  // Material in Timeline-Sekunden (bei Geschwindigkeit ≠ 1 umgerechnet)
  const after = ma && ma.kind === 'video' ? timelineAt(tr.from, ma.duration) - clipEnd(tr.from) : Infinity
  const before = mb && mb.kind === 'video' ? tr.to.start - timelineAt(tr.to, 0) : Infinity
  return { from: Math.max(0, tr.half - after), to: Math.max(0, tr.half - before) }
}

const clampDuration = (d: number): number => Math.min(MAX_TRANSITION_DURATION, Math.max(MIN_TRANSITION_DURATION, d))

export function createTransitionRef(pluginId: string, params: Record<string, EffectParamValue> = {}, duration = DEFAULT_TRANSITION_DURATION): TransitionRef {
  return { id: newId(), pluginId, duration: clampDuration(duration), params: { ...params } }
}

const locked = (p: Project, c: Clip): boolean => getTrack(p, c.trackId)?.locked ?? true

function mapMedia(p: Project, id: string, f: (c: MediaClip) => MediaClip): Project {
  return { ...p, clips: p.clips.map((c) => (c.id === id && c.type === 'media' ? f(c) : c)) }
}

/**
 * Übergang ans Ende eines Clips setzen (ersetzt einen vorhandenen). Nur wenn direkt ein Video/Bild folgt
 * und die Spur nicht gesperrt ist; die Länge wird auf das Mögliche begrenzt.
 */
export function setTransition(p: Project, clipId: string, ref: TransitionRef): Project {
  const clip = p.clips.find((c) => c.id === clipId)
  if (!canHaveTransition(p, clip) || locked(p, clip)) return p
  const duration = Math.min(clampDuration(ref.duration), Math.max(MIN_TRANSITION_DURATION, maxTransitionDuration(p, clip)))
  return mapMedia(p, clipId, (c) => ({ ...c, transition: { ...ref, duration } }))
}

export function removeTransition(p: Project, clipId: string): Project {
  const clip = p.clips.find((c) => c.id === clipId)
  if (!clip || clip.type !== 'media' || !clip.transition || locked(p, clip)) return p
  return mapMedia(p, clipId, (c) => {
    const { transition: _drop, ...rest } = c
    return rest
  })
}

export interface TransitionPatch {
  duration?: number
  pluginId?: string
  /** werden mit den vorhandenen zusammengeführt (pluginId-Wechsel: ersetzt) */
  params?: Record<string, EffectParamValue>
}

export function updateTransition(p: Project, clipId: string, patch: TransitionPatch): Project {
  const clip = p.clips.find((c) => c.id === clipId)
  if (!clip || clip.type !== 'media' || !clip.transition || locked(p, clip)) return p
  const cur = clip.transition
  let duration = cur.duration
  if (patch.duration !== undefined && Number.isFinite(patch.duration)) {
    const max = canHaveTransition(p, clip) ? maxTransitionDuration(p, clip) : MAX_TRANSITION_DURATION
    duration = Math.min(clampDuration(patch.duration), Math.max(MIN_TRANSITION_DURATION, max))
  }
  const next: TransitionRef = {
    ...cur,
    duration,
    pluginId: patch.pluginId ?? cur.pluginId,
    params: patch.pluginId && patch.pluginId !== cur.pluginId ? { ...(patch.params ?? {}) } : { ...cur.params, ...(patch.params ?? {}) }
  }
  return mapMedia(p, clipId, (c) => ({ ...c, transition: next }))
}

/** Übergang aus einer Projektdatei lesen; kaputte Einträge → undefined. */
export function readTransitionRef(raw: unknown): TransitionRef | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined
  const r = raw as Record<string, unknown>
  if (typeof r['pluginId'] !== 'string' || !/^[a-z0-9-]+$/.test(r['pluginId'])) return undefined
  const d = Number(r['duration'])
  const params: Record<string, EffectParamValue> = {}
  const rawParams = r['params']
  if (typeof rawParams === 'object' && rawParams !== null) {
    for (const [k, v] of Object.entries(rawParams)) if (/^[a-z][a-zA-Z0-9]{0,30}$/.test(k) && isParamValue(v)) params[k] = v
  }
  return {
    id: typeof r['id'] === 'string' && r['id'] ? r['id'] : newId(),
    pluginId: r['pluginId'],
    duration: Number.isFinite(d) ? clampDuration(d) : DEFAULT_TRANSITION_DURATION,
    params
  }
}
