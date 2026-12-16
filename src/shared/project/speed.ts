import type { Clip, SpeedPoint } from './types'

/**
 * Geschwindigkeit von Clips: Umrechnung zwischen Timeline-Zeit und Inhalt (Quellzeit).
 * - Gleichmäßig (`speed`): ein Clip mit 2× zeigt pro Timeline-Sekunde 2 Sekunden seiner Datei.
 * - Kurve (`ramp`, Speed-Ramp): Punkte {Quellzeit, Geschwindigkeit}, dazwischen weich (S-Kurve im
 *   Log-Maßstab, 0,5× → 2× ist also symmetrisch). Die Punkte hängen am INHALT wie Keyframes →
 *   Teilen/Trimmen/Verschieben brauchen nichts umzurechnen. Vor dem ersten/nach dem letzten Punkt
 *   gilt dessen Geschwindigkeit.
 * ALLE Stellen, die Quellzeit ↔ Timeline umrechnen, benutzen diese Funktionen.
 */

export const MIN_SPEED = 0.1
export const MAX_SPEED = 10
/** höchstens so viele Punkte je Kurve */
export const MAX_RAMP_POINTS = 32
/** Mindestabstand zweier Punkte (Sekunden Inhalt) */
export const RAMP_MIN_GAP = 1 / 30

/** Kurve des Clips (oder null: gleichmäßig). */
export const rampOf = (c: Clip): readonly SpeedPoint[] | null => (c.type === 'media' && c.ramp && c.ramp.length >= 2 ? c.ramp : null)

/** Gleichmäßige Geschwindigkeit (Clips mit Kurve: 1, die Kurve gilt). */
export const clipSpeed = (c: Clip): number => (c.type === 'media' && !rampOf(c) ? (c.speed ?? 1) : 1)

/** Läuft der Clip nicht in normaler Geschwindigkeit? */
export const isRetimed = (c: Clip): boolean => !!rampOf(c) || clipSpeed(c) !== 1

/** Geschwindigkeit der Kurve an Quellzeit s. */
export function rampSpeedAt(points: readonly SpeedPoint[], s: number): number {
  const n = points.length
  if (s <= points[0].src) return points[0].speed
  if (s >= points[n - 1].src) return points[n - 1].speed
  let lo = 0
  let hi = n - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (points[mid].src <= s) lo = mid
    else hi = mid
  }
  const a = points[lo]
  const b = points[hi]
  const x = (s - a.src) / (b.src - a.src)
  const e = x * x * (3 - 2 * x)
  return Math.exp(Math.log(a.speed) + (Math.log(b.speed) - Math.log(a.speed)) * e)
}

// ---- Tabelle Quellzeit ↔ Timeline-Sekunden für eine Kurve (einmal je Kurve berechnet)
interface RampTable {
  s: Float64Array
  t: Float64Array
  first: number
  last: number
}
const STEPS = 96 // Stützstellen je Abschnitt zwischen zwei Punkten
const tables = new WeakMap<readonly SpeedPoint[], RampTable>()

function tableOf(points: readonly SpeedPoint[]): RampTable {
  let tb = tables.get(points)
  if (tb) return tb
  const n = (points.length - 1) * STEPS + 1
  const s = new Float64Array(n)
  const t = new Float64Array(n)
  s[0] = points[0].src
  let k = 0
  for (let i = 0; i + 1 < points.length; i++) {
    const a = points[i].src
    const h = (points[i + 1].src - a) / STEPS
    for (let j = 1; j <= STEPS; j++) {
      const s0 = a + (j - 1) * h
      const s1 = j === STEPS ? points[i + 1].src : a + j * h
      // Dauer auf der Timeline = ∫ 1/Geschwindigkeit (Simpson)
      const dt = ((s1 - s0) / 6) * (1 / rampSpeedAt(points, s0) + 4 / rampSpeedAt(points, (s0 + s1) / 2) + 1 / rampSpeedAt(points, s1))
      k++
      s[k] = s1
      t[k] = t[k - 1] + dt
    }
  }
  tb = { s, t, first: points[0].speed, last: points[points.length - 1].speed }
  tables.set(points, tb)
  return tb
}

function search(a: Float64Array, x: number): number {
  let lo = 0
  let hi = a.length - 1
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (a[mid] <= x) lo = mid
    else hi = mid
  }
  return lo
}

/** Timeline-Sekunden vom ersten Punkt bis Quellzeit s. */
function tOf(tb: RampTable, s: number): number {
  const n = tb.s.length - 1
  if (s <= tb.s[0]) return (s - tb.s[0]) / tb.first
  if (s >= tb.s[n]) return tb.t[n] + (s - tb.s[n]) / tb.last
  const i = search(tb.s, s)
  return tb.t[i] + ((s - tb.s[i]) / (tb.s[i + 1] - tb.s[i])) * (tb.t[i + 1] - tb.t[i])
}

/** Umkehrung von tOf. */
function sOf(tb: RampTable, t: number): number {
  const n = tb.t.length - 1
  if (t <= 0) return tb.s[0] + t * tb.first
  if (t >= tb.t[n]) return tb.s[n] + (t - tb.t[n]) * tb.last
  const i = search(tb.t, t)
  const dt = tb.t[i + 1] - tb.t[i]
  return tb.s[i] + (dt > 0 ? (t - tb.t[i]) / dt : 0) * (tb.s[i + 1] - tb.s[i])
}

/** Inhalt (Quellzeit) zum Timeline-Zeitpunkt t (auch außerhalb des Clips sinnvoll fortgesetzt). */
export function sourceAt(c: Clip, t: number): number {
  const r = rampOf(c)
  if (!r) return c.sourceIn + (t - c.start) * clipSpeed(c)
  const tb = tableOf(r)
  return sOf(tb, tOf(tb, c.sourceIn) + (t - c.start))
}

/** Timeline-Zeitpunkt einer Quellzeit. */
export function timelineAt(c: Clip, src: number): number {
  const r = rampOf(c)
  if (!r) return c.start + (src - c.sourceIn) / clipSpeed(c)
  const tb = tableOf(r)
  return c.start + tOf(tb, src) - tOf(tb, c.sourceIn)
}

/** Wie viele Sekunden Inhalt der Clip zeigt. */
export const sourceLength = (c: Clip): number => (rampOf(c) ? sourceAt(c, c.start + c.duration) - c.sourceIn : c.duration * clipSpeed(c))

/** Geschwindigkeit zum Timeline-Zeitpunkt t. */
export const speedAt = (c: Clip, t: number): number => {
  const r = rampOf(c)
  return r ? rampSpeedAt(r, sourceAt(c, t)) : clipSpeed(c)
}

/** Höchste Geschwindigkeit des Clips (für Vorlauf beim Dekodieren). */
export const maxSpeedOf = (c: Clip): number => {
  const r = rampOf(c)
  return r ? Math.max(...r.map((p) => p.speed)) : clipSpeed(c)
}

/** Geschwindigkeit begrenzen und auf 0,01 runden. */
export const sanitizeSpeed = (v: number): number => (Number.isFinite(v) ? Math.min(MAX_SPEED, Math.max(MIN_SPEED, Math.round(v * 100) / 100)) : 1)

/** Für den Regler: auf „runde“ Werte einrasten (0,01 unter 1×, 0,05 bis 2×, 0,1 bis 5×, darüber 0,5). */
export function niceSpeed(v: number): number {
  const grid = v < 1 ? 0.01 : v < 2 ? 0.05 : v < 5 ? 0.1 : 0.5
  return sanitizeSpeed(Math.round(v / grid) * grid)
}

/**
 * Kurve aufräumen: gültige Zahlen, nach Zeit sortiert, Mindestabstand, Geschwindigkeit begrenzt,
 * höchstens MAX_RAMP_POINTS. Weniger als 2 Punkte → null (keine Kurve).
 */
export function sanitizeRamp(points: readonly { src: unknown; speed: unknown }[] | null | undefined): SpeedPoint[] | null {
  if (!Array.isArray(points)) return null
  const ok = points
    .map((p) => ({ src: Number(p?.src), speed: Number(p?.speed) }))
    .filter((p) => Number.isFinite(p.src) && Number.isFinite(p.speed) && p.src >= 0)
    .map((p) => ({ src: Math.round(p.src * 1e6) / 1e6, speed: sanitizeSpeed(p.speed) }))
    .sort((a, b) => a.src - b.src)
  const out: SpeedPoint[] = []
  for (const p of ok) if (!out.length || p.src - out[out.length - 1].src >= RAMP_MIN_GAP - 1e-9) out.push(p)
  if (out.length > MAX_RAMP_POINTS) out.length = MAX_RAMP_POINTS
  return out.length >= 2 ? out : null
}

/** Anzeige wie „2×“ oder „0,5×“. */
export const formatSpeed = (v: number): string => `${(Math.round(v * 100) / 100).toString().replace('.', ',')}×`
