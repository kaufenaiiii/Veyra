import type { AnimationRef } from '../project/types'
import { EASINGS, ease, type Easing } from './easing'

export { EASINGS, ease, type Easing } from './easing'

/**
 * Text-Animationen als Plugins.
 *
 * Jede Animation ist ein Ordner `src/plugins/text-animations/<id>/` mit einer `manifest.json`.
 * Das Manifest beschreibt nur Kurven (Keyframes) für einfache Werte – kein Programmcode.
 * Daraus rechnet dieser Kern für jeden Zeitpunkt Verschiebung, Größe, Drehung, Deckkraft,
 * sichtbare Buchstaben und Farbversatz aus. Vorschau und Export benutzen dieselbe Rechnung.
 *
 * Einheiten: x, y, jitter, rgbSplit in Pixeln bei 1080 px kürzerer Bildseite (wie Textgrößen),
 * rotation in Grad, alles andere als Faktor (1 = unverändert).
 */

export const ANIM_CHANNELS = ['opacity', 'scale', 'scaleX', 'scaleY', 'x', 'y', 'rotation', 'reveal', 'rgbSplit', 'jitter'] as const
export type AnimChannel = (typeof ANIM_CHANNELS)[number]

/** Werte, bei denen der Text unverändert aussieht. */
const NEUTRAL: Record<AnimChannel, number> = { opacity: 1, scale: 1, scaleX: 1, scaleY: 1, x: 0, y: 0, rotation: 0, reveal: 1, rgbSplit: 0, jitter: 0 }
/** Diese Werte werden multipliziert (Ein × Dauer), die übrigen addiert. */
const MULTIPLY = new Set<AnimChannel>(['opacity', 'scale', 'scaleX', 'scaleY', 'reveal'])

export interface Keyframe {
  /** 0…1 innerhalb der Animation */
  t: number
  v: number
  /** Verlauf bis zum nächsten Keyframe */
  ease: Easing
}
export type AnimCurves = Partial<Record<AnimChannel, Keyframe[]>>
export type AnimKind = 'in' | 'out' | 'loop'
export const ANIM_KINDS: readonly AnimKind[] = ['in', 'out', 'loop']

export interface AnimManifest {
  id: string
  name: string
  description: string
  /** Standarddauer in Sekunden je Art (bei „loop“: ein Durchlauf) */
  duration: Record<AnimKind, number>
  in: AnimCurves | null
  /** fehlt „out“, läuft „in“ rückwärts */
  out: AnimCurves | null
  loop: AnimCurves | null
}

export type AnimRegistry = ReadonlyMap<string, AnimManifest>

/** Ergebnis für einen Zeitpunkt. */
export interface AnimState {
  opacity: number
  scaleX: number
  scaleY: number
  /** Verschiebung in Pixeln bei 1080 px (inkl. Zittern) */
  x: number
  y: number
  rotation: number
  /** Anteil sichtbarer Buchstaben 0…1 */
  reveal: number
  /** Farbkanal-Versatz in Pixeln bei 1080 px */
  rgbSplit: number
}

export const NO_ANIM: Readonly<AnimState> = Object.freeze({ opacity: 1, scaleX: 1, scaleY: 1, x: 0, y: 0, rotation: 0, reveal: 1, rgbSplit: 0 })

// ---------------------------------------------------------------- Kurven

/** Wert einer Kurve bei p (0…1); vor dem ersten/nach dem letzten Keyframe bleibt der Wert stehen. */
export function curveAt(kfs: readonly Keyframe[], p: number): number {
  if (p <= kfs[0].t) return kfs[0].v
  const last = kfs[kfs.length - 1]
  if (p >= last.t) return last.v
  let i = 0
  while (i < kfs.length - 2 && kfs[i + 1].t <= p) i++
  const a = kfs[i]
  const b = kfs[i + 1]
  const u = b.t > a.t ? (p - a.t) / (b.t - a.t) : 1
  return a.v + (b.v - a.v) * ease(a.ease, u)
}

// ---------------------------------------------------------------- Manifest prüfen

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

function readCurves(raw: unknown, where: string, errors: string[]): AnimCurves | null {
  if (raw === undefined || raw === null) return null
  if (!isObj(raw)) {
    errors.push(`${where}: muss ein Objekt sein`)
    return null
  }
  const out: AnimCurves = {}
  for (const [ch, list] of Object.entries(raw)) {
    if (!(ANIM_CHANNELS as readonly string[]).includes(ch)) {
      errors.push(`${where}.${ch}: unbekannter Wert (erlaubt: ${ANIM_CHANNELS.join(', ')})`)
      continue
    }
    if (!Array.isArray(list) || list.length === 0) {
      errors.push(`${where}.${ch}: braucht mindestens einen Keyframe`)
      continue
    }
    const kfs: Keyframe[] = []
    let lastT = -Infinity
    for (const [i, k] of list.entries()) {
      const t = isObj(k) ? k['t'] : undefined
      const v = isObj(k) ? k['v'] : undefined
      const e = isObj(k) ? (k['ease'] ?? 'linear') : undefined
      if (typeof t !== 'number' || !(t >= 0 && t <= 1) || typeof v !== 'number' || !Number.isFinite(v)) {
        errors.push(`${where}.${ch}[${i}]: braucht {"t": 0…1, "v": Zahl}`)
        continue
      }
      if (typeof e !== 'string' || !(EASINGS as readonly string[]).includes(e)) {
        errors.push(`${where}.${ch}[${i}]: unbekannter Verlauf "${String(e)}" (erlaubt: ${EASINGS.join(', ')})`)
        continue
      }
      if (t < lastT) errors.push(`${where}.${ch}[${i}]: Zeiten müssen aufsteigend sein`)
      lastT = t
      kfs.push({ t, v, ease: e as Easing })
    }
    if (kfs.length) out[ch as AnimChannel] = kfs
  }
  return Object.keys(out).length ? out : null
}

/**
 * Liest eine manifest.json. Fehlerhafte Manifeste werden abgelehnt (manifest = null) –
 * die Fehler stehen in `errors` und landen im Log.
 */
export function parseAnimManifest(raw: unknown, folder?: string): { manifest: AnimManifest | null; errors: string[] } {
  const errors: string[] = []
  if (!isObj(raw)) return { manifest: null, errors: ['manifest.json ist kein Objekt'] }
  const id = raw['id']
  const name = raw['name']
  if (typeof id !== 'string' || !/^[a-z0-9-]+$/.test(id)) errors.push('"id" fehlt oder enthält mehr als a–z, 0–9 und -')
  else if (folder !== undefined && folder !== id) errors.push(`"id" (${id}) muss wie der Ordner heißen (${folder})`)
  if (typeof name !== 'string' || !name.trim()) errors.push('"name" fehlt')
  if (raw['category'] !== 'text-animation') errors.push('"category" muss "text-animation" sein')

  const curves = { in: readCurves(raw['in'], 'in', errors), out: readCurves(raw['out'], 'out', errors), loop: readCurves(raw['loop'], 'loop', errors) }
  if (!curves.in && !curves.out && !curves.loop) errors.push('mindestens eine von "in", "out", "loop" nötig')
  // Ein-Animation muss unverändert enden, Aus-Animation unverändert beginnen – sonst springt der Text
  for (const [ch, kfs] of Object.entries(curves.in ?? {}) as [AnimChannel, Keyframe[]][]) {
    if (Math.abs(curveAt(kfs, 1) - NEUTRAL[ch]) > 1e-9) errors.push(`in.${ch}: muss bei ${NEUTRAL[ch]} enden`)
  }
  for (const [ch, kfs] of Object.entries(curves.out ?? {}) as [AnimChannel, Keyframe[]][]) {
    if (Math.abs(curveAt(kfs, 0) - NEUTRAL[ch]) > 1e-9) errors.push(`out.${ch}: muss bei ${NEUTRAL[ch]} beginnen`)
  }

  const d = isObj(raw['duration']) ? raw['duration'] : {}
  const dur = (k: AnimKind, fallback: number): number => {
    const v = d[k]
    return typeof v === 'number' && v >= 0.05 && v <= 30 ? v : fallback
  }
  if (errors.length) return { manifest: null, errors }
  return {
    manifest: {
      id: id as string,
      name: (name as string).trim(),
      description: typeof raw['description'] === 'string' ? raw['description'] : '',
      duration: { in: dur('in', 0.5), out: dur('out', 0.5), loop: dur('loop', 1) },
      ...curves
    },
    errors
  }
}

/** Baut das Verzeichnis aller Animationen aus [Pfad, Inhalt]-Paaren (Pfad …/<ordner>/manifest.json). */
export function buildAnimRegistry(entries: readonly [string, unknown][]): { registry: Map<string, AnimManifest>; errors: string[] } {
  const registry = new Map<string, AnimManifest>()
  const errors: string[] = []
  for (const [path, raw] of [...entries].sort(([a], [b]) => a.localeCompare(b))) {
    const folder = path.replace(/\\/g, '/').split('/').slice(-2)[0]
    const { manifest, errors: errs } = parseAnimManifest(raw, folder)
    for (const e of errs) errors.push(`Text-Animation "${folder}": ${e}`)
    if (!manifest) continue
    if (registry.has(manifest.id)) errors.push(`Text-Animation "${manifest.id}" doppelt`)
    else registry.set(manifest.id, manifest)
  }
  return { registry, errors }
}

/** Kann die Animation als „in“, „out“ bzw. „loop“ benutzt werden? (out geht auch mit nur „in“: rückwärts) */
export function supportsKind(m: AnimManifest, kind: AnimKind): boolean {
  return kind === 'out' ? !!(m.out ?? m.in) : !!m[kind]
}

// ---------------------------------------------------------------- Auswerten

interface AnimClip {
  duration: number
  sourceIn: number
  animIn: AnimationRef | null
  animOut: AnimationRef | null
  animLoop: AnimationRef | null
}

/**
 * Tatsächliche Länge von Ein- und Aus-Animation. Sind beide zusammen länger als der Clip,
 * werden sie anteilig gekürzt (sonst würde der Text nie ganz erscheinen).
 */
export function animWindows(clip: AnimClip, reg: AnimRegistry): { inD: number; outD: number } {
  let inD = clip.animIn && reg.get(clip.animIn.id)?.in ? clip.animIn.duration : 0
  const om = clip.animOut ? reg.get(clip.animOut.id) : undefined
  let outD = om && supportsKind(om, 'out') ? clip.animOut!.duration : 0
  const total = inD + outD
  if (total > clip.duration && total > 0) {
    const f = clip.duration / total
    inD *= f
    outD *= f
  }
  return { inD, outD }
}

/** Gleichmäßiges „Zufalls“-Rauschen −1…1, für jeden Schritt immer gleich (Vorschau = Export). */
export function noise(step: number, salt: number): number {
  let h = (Math.imul(step | 0, 0x27d4eb2d) ^ Math.imul(salt + 1, 0x165667b1)) >>> 0
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b) >>> 0
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0
  return ((h ^ (h >>> 16)) >>> 0) / 0xffffffff * 2 - 1
}

/** Zittern wechselt 20× pro Sekunde. */
const JITTER_RATE = 20

/** Animationszustand eines Text-Clips; `local` = Sekunden seit Clip-Anfang. Unbekannte Animationen werden ignoriert. */
export function textAnimState(clip: AnimClip, local: number, reg: AnimRegistry): AnimState {
  if (!clip.animIn && !clip.animOut && !clip.animLoop) return NO_ANIM
  const v: Record<AnimChannel, number> = { ...NEUTRAL }
  const apply = (curves: AnimCurves, p: number): void => {
    for (const [ch, kfs] of Object.entries(curves) as [AnimChannel, Keyframe[]][]) {
      const x = curveAt(kfs, p)
      if (MULTIPLY.has(ch)) v[ch] *= x
      else v[ch] += x
    }
  }

  const { inD, outD } = animWindows(clip, reg)
  if (inD > 0 && local < inD) apply(reg.get(clip.animIn!.id)!.in!, Math.max(0, local / inD))
  const outStart = clip.duration - outD
  if (outD > 0 && local > outStart) {
    const m = reg.get(clip.animOut!.id)!
    const q = Math.min(1, (local - outStart) / outD)
    if (m.out) apply(m.out, q)
    else apply(m.in!, 1 - q)
  }
  const lm = clip.animLoop ? reg.get(clip.animLoop.id) : undefined
  if (lm?.loop) {
    // Phase läuft über Teilen/Trimmen hinweg weiter (sourceIn)
    const period = Math.max(0.05, clip.animLoop!.duration)
    const t = local + clip.sourceIn
    apply(lm.loop, (((t % period) + period) % period) / period)
  }

  const step = Math.floor((local + clip.sourceIn) * JITTER_RATE)
  const jitter = v.jitter
  return {
    opacity: Math.min(1, Math.max(0, v.opacity)),
    scaleX: Math.max(0, v.scale * v.scaleX),
    scaleY: Math.max(0, v.scale * v.scaleY),
    x: v.x + (jitter ? jitter * noise(step, 1) : 0),
    y: v.y + (jitter ? jitter * 0.35 * noise(step, 2) : 0),
    rotation: v.rotation,
    reveal: Math.min(1, Math.max(0, v.reveal)),
    rgbSplit: v.rgbSplit ? v.rgbSplit * (0.6 + 0.4 * Math.abs(noise(step, 3))) : 0
  }
}

/** Wie viele Zeichen (ohne Zeilenumbrüche) bei `reveal` sichtbar sind. */
export function visibleChars(total: number, reveal: number): number {
  return reveal >= 1 ? total : Math.max(0, Math.min(total, Math.floor(reveal * total + 1e-9)))
}

const segmenter = new Intl.Segmenter('de', { granularity: 'grapheme' })

/** Auch Flaggen, Hauttöne und verbundene Emojis erscheinen in einem Schritt. */
export function graphemes(line: string): string[] {
  return Array.from(segmenter.segment(line), (part) => part.segment)
}

export function charCount(text: string): number {
  return text.split('\n').reduce((n, line) => n + graphemes(line).length, 0)
}
