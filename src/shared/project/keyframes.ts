import { ease, isEasing, type Easing } from '../anim/easing'
import { sourceAt, timelineAt } from './speed'
import { sanitizeTransform } from './text'
import { KEYFRAME_PROPS, type Clip, type ClipKeyframes, type KeyframeProp, type PlacedClip, type Project, type Transform, type TransformKeyframe } from './types'
import { tx } from '../i18n'

/**
 * Keyframes für die Lage von Clips (Position, Größe, Drehung, Deckkraft).
 *
 * Ein Keyframe legt fest: „an dieser Stelle im Clip hat der Wert genau diesen Wert“. Dazwischen
 * läuft der Wert mit der Verlaufsform (Easing) des linken Keyframes; vor dem ersten und nach dem
 * letzten Keyframe bleibt er stehen. Zeiten hängen am Inhalt des Clips (Quellzeit), siehe
 * `TransformKeyframe`. Vorschau, Wiedergabe und Export rechnen alle mit `transformAt`.
 */

/**
 * Werte, die in der Bedienung zusammengehören: eine Raute für „Position“ setzt x und y gemeinsam,
 * damit Ziehen im Vorschaubild immer beide Keyframes hat.
 */
export const KEYFRAME_GROUPS = {
  position: ['x', 'y'],
  scale: ['scale'],
  rotation: ['rotation'],
  opacity: ['opacity']
} as const satisfies Record<string, readonly KeyframeProp[]>
export type KeyframeGroup = keyof typeof KEYFRAME_GROUPS
export const KEYFRAME_GROUP_NAMES: Record<KeyframeGroup, string> = { position: tx('Position'), scale: tx('Größe'), rotation: tx('Drehung'), opacity: tx('Deckkraft') }

/** Höchstzahl Keyframes je Wert und Clip. */
export const MAX_KEYFRAMES = 200
/** Verlauf neuer Keyframes. */
export const DEFAULT_EASE: Easing = 'linear'
/** Keyframes näher beieinander gelten als derselbe Zeitpunkt (halbes Bild bei 60 fps). */
export const KEYFRAME_EPS = 1 / 120

const round = (v: number): number => Math.round(v * 1e6) / 1e6

/** Keyframe-Zeit (Quellzeit) zum Timeline-Zeitpunkt t – bei Geschwindigkeit ≠ 1 mit umgerechnet. */
export const keyTime = (clip: Clip, t: number): number => sourceAt(clip, t)
/** Timeline-Zeitpunkt einer Keyframe-Zeit. */
export const timelineTime = (clip: Clip, k: number): number => timelineAt(clip, k)

/** Wert einer Keyframe-Liste bei Keyframe-Zeit k. */
export function curveValue(kfs: readonly TransformKeyframe[], k: number): number {
  const first = kfs[0]
  if (k <= first.time) return first.value
  const last = kfs[kfs.length - 1]
  if (k >= last.time) return last.value
  // binäre Suche: letzter Keyframe mit time <= k
  let lo = 0
  let hi = kfs.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (kfs[mid].time <= k) lo = mid
    else hi = mid
  }
  const a = kfs[lo]
  const b = kfs[hi]
  const u = b.time > a.time ? (k - a.time) / (b.time - a.time) : 1
  return a.value + (b.value - a.value) * ease(a.ease, u)
}

/** Hat der Clip Keyframes (für einen bestimmten Wert oder überhaupt)? */
export function hasKeyframes(clip: Clip, prop?: KeyframeProp): boolean {
  if (clip.type === 'effect' || !clip.keyframes) return false
  return prop ? (clip.keyframes[prop]?.length ?? 0) > 0 : KEYFRAME_PROPS.some((q) => (clip.keyframes?.[q]?.length ?? 0) > 0)
}

/** Lage des Clips am Timeline-Zeitpunkt t (ohne Keyframes = feste Lage). */
export function transformAt(clip: PlacedClip, t: number): Transform {
  const kf = clip.keyframes
  if (!kf) return clip.transform
  const k = keyTime(clip, t)
  let out: Transform | null = null
  for (const prop of KEYFRAME_PROPS) {
    const list = kf[prop]
    if (!list?.length) continue
    out ??= { ...clip.transform }
    out[prop] = curveValue(list, k)
  }
  // Überschwingen (z. B. „Federn“) darf Deckkraft/Größe nicht in ungültige Bereiche treiben
  return out ? sanitizeTransform(out) : clip.transform
}

/** Erlaubter Wert für eine Eigenschaft (gleiche Grenzen wie die feste Lage). */
export function sanitizeValue(prop: KeyframeProp, v: number): number {
  return sanitizeTransform({ ...{ x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 }, [prop]: v })[prop]
}

/** Alle Keyframe-Zeitpunkte des Clips als Timeline-Zeiten (sortiert, je Zeitpunkt einmal), nur innerhalb des Clips. */
export function keyframeTimes(clip: Clip): number[] {
  if (clip.type === 'effect' || !clip.keyframes) return []
  const ks: number[] = []
  for (const prop of KEYFRAME_PROPS) for (const kf of clip.keyframes[prop] ?? []) ks.push(kf.time)
  ks.sort((a, b) => a - b)
  const out: number[] = []
  const end = clip.start + clip.duration
  for (const k of ks) {
    const t = round(timelineTime(clip, k))
    if (t < clip.start - KEYFRAME_EPS || t > end + KEYFRAME_EPS) continue
    if (out.length && t - out[out.length - 1] < KEYFRAME_EPS) continue
    out.push(t)
  }
  return out
}

/** Nächster Keyframe-Zeitpunkt nach (dir 1) bzw. vor (dir −1) t, sonst null. */
export function adjacentKeyframe(clip: Clip, t: number, dir: 1 | -1): number | null {
  const times = keyframeTimes(clip)
  if (dir > 0) return times.find((x) => x > t + KEYFRAME_EPS) ?? null
  for (let i = times.length - 1; i >= 0; i--) if (times[i] < t - KEYFRAME_EPS) return times[i]
  return null
}

/** Liegt bei t (für diesen Wert / irgendeinen Wert) ein Keyframe? */
export function keyframeAt(clip: Clip, t: number, prop?: KeyframeProp): TransformKeyframe | null {
  if (clip.type === 'effect' || !clip.keyframes) return null
  const k = keyTime(clip, t)
  for (const q of prop ? [prop] : KEYFRAME_PROPS) {
    const hit = clip.keyframes[q]?.find((kf) => Math.abs(kf.time - k) < KEYFRAME_EPS)
    if (hit) return hit
  }
  return null
}

// ---------------------------------------------------------------- Ändern (immer neues Projekt)

/** Clip zum Bearbeiten: nur Clips mit Lage auf nicht gesperrten Spuren. */
function editable(p: Project, clipId: string): PlacedClip | null {
  const c = p.clips.find((x) => x.id === clipId)
  if (!c || c.type === 'effect') return null
  const track = p.tracks.find((x) => x.id === c.trackId)
  return track && !track.locked ? c : null
}

function replaceClip(p: Project, clip: PlacedClip): Project {
  return { ...p, clips: p.clips.map((x) => (x.id === clip.id ? clip : x)) }
}

/** Keyframes setzen; leere Listen fallen weg, ganz ohne Keyframes verschwindet das Feld. */
function withKeyframes<C extends PlacedClip>(clip: C, kf: ClipKeyframes): C {
  const clean: ClipKeyframes = {}
  for (const prop of KEYFRAME_PROPS) if (kf[prop]?.length) clean[prop] = kf[prop]
  if (Object.keys(clean).length) return { ...clip, keyframes: clean }
  const rest: C = { ...clip }
  delete rest.keyframes
  return rest
}

/**
 * Keyframe für einen Wert am Timeline-Zeitpunkt t setzen. Liegt dort schon einer, bekommt er den neuen
 * Wert (und – falls angegeben – den neuen Verlauf). Neue Keyframes übernehmen den Verlauf ihres Vorgängers.
 */
export function setKeyframe(p: Project, clipId: string, prop: KeyframeProp, t: number, value: number, easing?: Easing): Project {
  const clip = editable(p, clipId)
  if (!clip || !Number.isFinite(t) || !Number.isFinite(value)) return p
  const k = round(keyTime(clip, t))
  const v = sanitizeValue(prop, value)
  const list = [...(clip.keyframes?.[prop] ?? [])]
  const i = list.findIndex((kf) => Math.abs(kf.time - k) < KEYFRAME_EPS)
  if (i >= 0) list[i] = { ...list[i], value: v, ease: easing ?? list[i].ease }
  else {
    if (list.length >= MAX_KEYFRAMES) return p
    let at = list.findIndex((kf) => kf.time > k)
    if (at < 0) at = list.length
    list.splice(at, 0, { time: k, value: v, ease: easing ?? list[at - 1]?.ease ?? DEFAULT_EASE })
  }
  return replaceClip(p, withKeyframes(clip, { ...clip.keyframes, [prop]: list }))
}

/**
 * Keyframes am Zeitpunkt t entfernen (für die genannten Werte, sonst alle). War es der letzte Keyframe
 * eines Werts, bleibt dessen Wert als feste Lage stehen – das Bild springt dadurch nicht.
 */
export function removeKeyframe(p: Project, clipId: string, t: number, props: readonly KeyframeProp[] = KEYFRAME_PROPS): Project {
  const clip = editable(p, clipId)
  if (!clip?.keyframes) return p
  const k = keyTime(clip, t)
  const kf: ClipKeyframes = { ...clip.keyframes }
  const transform = { ...clip.transform }
  let changed = false
  for (const prop of props) {
    const list = kf[prop]
    if (!list) continue
    const rest = list.filter((x) => Math.abs(x.time - k) >= KEYFRAME_EPS)
    if (rest.length === list.length) continue
    changed = true
    if (!rest.length) transform[prop] = list[0].value
    kf[prop] = rest
  }
  return changed ? replaceClip(p, withKeyframes({ ...clip, transform }, kf)) : p
}

/** Keyframes der genannten Werte zwischen t0 und t1 (Timeline-Zeiten, beide eingeschlossen) entfernen. */
export function removeKeyframesBetween(p: Project, clipId: string, t0: number, t1: number, props: readonly KeyframeProp[] = KEYFRAME_PROPS): Project {
  const clip = editable(p, clipId)
  if (!clip?.keyframes) return p
  const k0 = keyTime(clip, t0) - KEYFRAME_EPS / 2
  const k1 = keyTime(clip, t1) + KEYFRAME_EPS / 2
  const kf: ClipKeyframes = { ...clip.keyframes }
  let changed = false
  for (const prop of props) {
    const list = kf[prop]
    if (!list) continue
    const rest = list.filter((x) => x.time < k0 || x.time > k1)
    if (rest.length === list.length) continue
    kf[prop] = rest
    changed = true
  }
  return changed ? replaceClip(p, withKeyframes(clip, kf)) : p
}

/** Alle Keyframes der genannten Werte (sonst aller) löschen; die Lage bleibt so, wie sie bei t aussah. */
export function clearKeyframes(p: Project, clipId: string, t: number, props: readonly KeyframeProp[] = KEYFRAME_PROPS): Project {
  const clip = editable(p, clipId)
  if (!clip?.keyframes) return p
  const now = transformAt(clip, t)
  const kf: ClipKeyframes = { ...clip.keyframes }
  const transform = { ...clip.transform }
  let changed = false
  for (const prop of props) {
    if (!kf[prop]) continue
    transform[prop] = now[prop]
    delete kf[prop]
    changed = true
  }
  return changed ? replaceClip(p, withKeyframes({ ...clip, transform }, kf)) : p
}

/** Verlauf der Keyframes am Zeitpunkt t ändern (für die genannten Werte, sonst alle dort). */
export function setKeyframeEase(p: Project, clipId: string, t: number, easing: Easing, props: readonly KeyframeProp[] = KEYFRAME_PROPS): Project {
  const clip = editable(p, clipId)
  if (!clip?.keyframes) return p
  const k = keyTime(clip, t)
  const kf: ClipKeyframes = { ...clip.keyframes }
  let changed = false
  for (const prop of props) {
    const list = kf[prop]
    if (!list?.some((x) => Math.abs(x.time - k) < KEYFRAME_EPS && x.ease !== easing)) continue
    kf[prop] = list.map((x) => (Math.abs(x.time - k) < KEYFRAME_EPS ? { ...x, ease: easing } : x))
    changed = true
  }
  return changed ? replaceClip(p, withKeyframes(clip, kf)) : p
}

/**
 * Alle Keyframes am Zeitpunkt `from` nach `to` verschieben (bleibt innerhalb des Clips).
 * Liegt am Ziel schon ein Keyframe desselben Werts, wird er ersetzt.
 */
export function moveKeyframes(p: Project, clipId: string, from: number, to: number): Project {
  const clip = editable(p, clipId)
  if (!clip?.keyframes || !Number.isFinite(to)) return p
  const kFrom = keyTime(clip, from)
  const kTo = round(keyTime(clip, Math.min(clip.start + clip.duration, Math.max(clip.start, to))))
  if (Math.abs(kTo - kFrom) < 1e-9) return p
  const kf: ClipKeyframes = { ...clip.keyframes }
  let changed = false
  for (const prop of KEYFRAME_PROPS) {
    const list = kf[prop]
    const moving = list?.find((x) => Math.abs(x.time - kFrom) < KEYFRAME_EPS)
    if (!list || !moving) continue
    const rest = list.filter((x) => x !== moving && Math.abs(x.time - kTo) >= KEYFRAME_EPS)
    rest.push({ ...moving, time: kTo })
    rest.sort((a, b) => a.time - b.time)
    kf[prop] = rest
    changed = true
  }
  return changed ? replaceClip(p, withKeyframes(clip, kf)) : p
}

/** Zustand der Raute einer Gruppe bei t: keine Keyframes / welche, aber nicht hier / Keyframe genau hier. */
export type GroupKeyframeState = 'none' | 'off' | 'on'
export function groupKeyframeState(clip: Clip, group: KeyframeGroup, t: number): GroupKeyframeState {
  const props = KEYFRAME_GROUPS[group]
  if (!props.some((q) => hasKeyframes(clip, q))) return 'none'
  return props.some((q) => keyframeAt(clip, t, q)) ? 'on' : 'off'
}

/**
 * Raute einer Gruppe anklicken: liegt bei t ein Keyframe → entfernen; sonst einen setzen mit dem Wert,
 * den der Clip in diesem Moment hat (das Bild ändert sich dadurch nicht).
 */
export function toggleGroupKeyframe(p: Project, clipId: string, group: KeyframeGroup, t: number): Project {
  const clip = editable(p, clipId)
  if (!clip) return p
  const props = KEYFRAME_GROUPS[group]
  if (groupKeyframeState(clip, group, t) === 'on') return removeKeyframe(p, clipId, t, props)
  const now = transformAt(clip, t)
  let next = p
  for (const prop of props) next = setKeyframe(next, clipId, prop, t, now[prop])
  return next
}

/**
 * Lage am Zeitpunkt t ändern, wie es Regler und Ziehen im Vorschaubild tun:
 * Gruppen mit Keyframes bekommen bei t einen Keyframe für alle ihre Werte (neu oder geändert;
 * nicht genannte behalten ihren momentanen Wert), alle anderen ändern die feste Lage.
 */
export function applyTransformAt(p: Project, clipId: string, t: number, patch: Partial<Transform>): Project {
  const clip = editable(p, clipId)
  if (!clip) return p
  const now = transformAt(clip, t)
  let next = p
  const fixed: Partial<Transform> = {}
  for (const props of Object.values(KEYFRAME_GROUPS) as Array<readonly KeyframeProp[]>) {
    if (!props.some((q) => patch[q] !== undefined)) continue
    if (props.some((q) => hasKeyframes(clip, q))) {
      for (const q of props) next = setKeyframe(next, clipId, q, t, patch[q] ?? now[q])
    } else for (const q of props) if (patch[q] !== undefined) fixed[q] = patch[q]
  }
  if (!Object.keys(fixed).length) return next
  const c = next.clips.find((x) => x.id === clipId) as PlacedClip
  return replaceClip(next, { ...c, transform: sanitizeTransform({ ...c.transform, ...fixed }) })
}

/**
 * Keyframes für ein Stück eines Clips (Teilen/Trimmen): Keyframe-Zeiten bleiben, es bleiben nur die im
 * Bereich [kFrom, kTo] plus je ein Nachbar davor/dahinter – damit sieht das Stück genau aus wie vorher.
 */
export function keyframesPiece(kf: ClipKeyframes, kFrom: number, kTo: number): ClipKeyframes | undefined {
  const out: ClipKeyframes = {}
  for (const prop of KEYFRAME_PROPS) {
    const list = kf[prop]
    if (!list?.length) continue
    let a = 0
    while (a < list.length - 1 && list[a + 1].time <= kFrom + 1e-9) a++
    let b = list.length - 1
    while (b > 0 && list[b - 1].time >= kTo - 1e-9) b--
    out[prop] = list.slice(a, Math.max(a, b) + 1)
  }
  return Object.keys(out).length ? out : undefined
}

/** Keyframes aus der Projektdatei prüfen: gültige Zahlen, sortiert, ohne Doppelte, Grenzen eingehalten. */
export function readKeyframes(raw: unknown): ClipKeyframes | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const src = raw as Record<string, unknown>
  const out: ClipKeyframes = {}
  for (const prop of KEYFRAME_PROPS) {
    const list = src[prop]
    if (!Array.isArray(list)) continue
    const kfs: TransformKeyframe[] = []
    for (const item of list) {
      if (typeof item !== 'object' || item === null) continue
      const r = item as Record<string, unknown>
      const time = Number(r['time'])
      const value = Number(r['value'])
      if (!Number.isFinite(time) || !Number.isFinite(value)) continue
      kfs.push({ time: round(time), value: sanitizeValue(prop, value), ease: isEasing(r['ease']) ? r['ease'] : DEFAULT_EASE })
    }
    kfs.sort((a, b) => a.time - b.time)
    const unique = kfs.filter((x, i) => i === 0 || x.time - kfs[i - 1].time >= KEYFRAME_EPS).slice(0, MAX_KEYFRAMES)
    if (unique.length) out[prop] = unique
  }
  return Object.keys(out).length ? out : undefined
}
