import { describe, expect, it } from 'vitest'
import { BEAT_SAMPLE_RATE, detectBeats, OnsetBuilder, trackBeats, type BeatResult } from './beats'

const SR = BEAT_SAMPLE_RATE

/** fester Zufall (gleiches Ergebnis bei jedem Lauf) */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Leere Spur (Sekunden) */
const track = (secs: number): Float32Array => new Float32Array(Math.round(secs * SR))

function add(out: Float32Array, t0: number, len: number, f: (t: number) => number): void {
  const s = Math.round(t0 * SR)
  for (let i = 0; i < len * SR && s + i < out.length; i++) if (s + i >= 0) out[s + i] += f(i / SR)
}

const noise = rng(7)
function kick(out: Float32Array, t0: number, amp: number): void {
  let ph = 0
  add(out, t0, 0.3, (t) => {
    ph += (2 * Math.PI * (50 + 80 * Math.exp(-t / 0.03))) / SR
    return amp * (Math.sin(ph) * Math.exp(-t / 0.09) + 0.3 * (noise() * 2 - 1) * Math.exp(-t / 0.004))
  })
}
const snare = (out: Float32Array, t0: number, amp: number): void =>
  add(out, t0, 0.25, (t) => amp * (0.6 * (noise() * 2 - 1) * Math.exp(-t / 0.06) + 0.4 * Math.sin(2 * Math.PI * 190 * t) * Math.exp(-t / 0.05)))
function hat(out: Float32Array, t0: number, amp: number): void {
  let prev = 0
  add(out, t0, 0.06, (t) => {
    const n = noise() * 2 - 1
    const v = (n - prev) * amp * 0.5 * Math.exp(-t / 0.015)
    prev = n
    return v
  })
}
const click = (out: Float32Array, t0: number): void => add(out, t0, 0.02, (t) => 0.8 * Math.sin(2 * Math.PI * 1000 * t) * Math.exp(-t / 0.004))
/** Ruhiger Klangteppich ohne Einsätze (wie Flächen in Musik) */
const pad = (out: Float32Array, from: number, to: number): void =>
  add(out, from, to - from, (t) => 0.04 * (Math.sin(2 * Math.PI * 220 * t) + Math.sin(2 * Math.PI * 277 * t) + Math.sin(2 * Math.PI * 330 * t)))

/** Schlagzeug: Kick auf 1 (stark) und 3, Snare auf 2 und 4, Hi-Hat in Achteln. Gibt die echten Beats zurück. */
function drums(out: Float32Array, bpm: number, from: number, to: number): { beats: number[]; downbeats: number[] } {
  const p = 60 / bpm
  const beats: number[] = []
  const downbeats: number[] = []
  for (let i = 0; from + i * p < to - 0.01; i++) {
    const t = from + i * p
    beats.push(t)
    const j = i % 4
    if (j === 0) {
      downbeats.push(t)
      kick(out, t, 0.9)
    }
    if (j === 2) kick(out, t, 0.55)
    if (j === 1 || j === 3) snare(out, t, 0.5)
    hat(out, t, 0.3)
    hat(out, t + p / 2, 0.2)
  }
  pad(out, from, to)
  return { beats, downbeats }
}

/** Abweichungen der erkannten von den echten Beats (je echter Beat der nächste erkannte). */
function match(found: number[], truth: number[]): { errors: number[]; missing: number; extra: number } {
  const errors: number[] = []
  let missing = 0
  const used = new Set<number>()
  for (const t of truth) {
    let best = -1
    for (let i = 0; i < found.length; i++) if (best < 0 || Math.abs(found[i] - t) < Math.abs(found[best] - t)) best = i
    if (best >= 0 && Math.abs(found[best] - t) < 0.07) {
      errors.push(found[best] - t)
      used.add(best)
    } else missing++
  }
  return { errors, missing, extra: found.length - used.size }
}
const maxAbs = (a: number[]): number => a.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
const describeRun = (r: BeatResult): string => `Tempo ${r.tempo}, ${r.beats.length} Beats`

describe('Beat-Erkennung', () => {
  it('Klick-Spur 120 BPM: jeder Klick ist ein Beat, auf ±10 ms genau', () => {
    const out = track(30)
    const truth: number[] = []
    for (let t = 1; t < 29.9; t += 0.5) {
      click(out, t)
      truth.push(t)
    }
    const r = detectBeats(out)
    const m = match(r.beats, truth)
    expect(r.tempo, describeRun(r)).toBeCloseTo(120, 0)
    expect(m.missing).toBeLessThanOrEqual(1)
    expect(m.extra).toBe(0)
    expect(maxAbs(m.errors)).toBeLessThan(0.01)
  })

  for (const bpm of [90, 105, 128, 140]) {
    it(`Schlagzeug ${bpm} BPM: Viertel als Beats (keine Achtel), Taktanfänge auf der 1`, () => {
      const out = track(40)
      const t = drums(out, bpm, 2.37, 38)
      const r = detectBeats(out)
      const m = match(r.beats, t.beats)
      expect(Math.abs((r.tempo ?? 0) - bpm), describeRun(r)).toBeLessThan(1)
      expect(m.missing).toBeLessThanOrEqual(2)
      expect(m.extra).toBeLessThanOrEqual(1)
      expect(maxAbs(m.errors)).toBeLessThan(0.012)
      const down = r.downbeats.map((i) => r.beats[i])
      const dm = match(down, t.downbeats)
      expect(dm.missing).toBeLessThanOrEqual(1)
      expect(dm.extra).toBe(0)
    })
  }

  it('sehr schnell oder sehr langsam: höchstens halbes/doppeltes Tempo, Beats liegen trotzdem auf Schlägen', () => {
    for (const bpm of [70, 174, 190]) {
      const out = track(40)
      const t = drums(out, bpm, 2.37, 38)
      const r = detectBeats(out)
      const ratio = (r.tempo ?? 0) / bpm
      expect([0.5, 1, 2].some((k) => Math.abs(ratio - k) < 0.01), `${bpm} BPM → ${describeRun(r)}`).toBe(true)
      // jeder erkannte Beat liegt auf einem echten Schlag (bei doppeltem Tempo auch auf den Achteln dazwischen)
      const grid = ratio > 1.5 ? t.beats.flatMap((x) => [x, x + 30 / bpm]) : t.beats
      const m = match(r.beats, grid)
      expect(m.extra).toBe(0)
      expect(maxAbs(m.errors)).toBeLessThan(0.012)
    }
  })

  it('„von Hand gespielt“: Lautstärke schwankt, Schläge fehlen, leicht ungenau', () => {
    const rnd = rng(9)
    const out = track(60)
    const p = 60 / 112
    const truth: number[] = []
    for (let i = 0; 1.1 + i * p < 58; i++) {
      const t = 1.1 + i * p + (rnd() - 0.5) * 0.012
      truth.push(t)
      const j = i % 4
      if (j === 0) kick(out, t, 0.6 + rnd() * 0.4)
      if (j === 2 && rnd() > 0.2) kick(out, t, 0.4 + rnd() * 0.3)
      if (j === 1 || j === 3) snare(out, t, 0.3 + rnd() * 0.3)
      if (rnd() > 0.3) hat(out, t, 0.2 + rnd() * 0.2)
      if (rnd() > 0.3) hat(out, t + p / 2, 0.15 + rnd() * 0.2)
      if (rnd() > 0.85) snare(out, t + p * 0.75, 0.2) // Verzierung neben dem Beat
    }
    pad(out, 1, 58)
    const r = detectBeats(out)
    const m = match(r.beats, truth)
    expect(Math.abs((r.tempo ?? 0) - 112), describeRun(r)).toBeLessThan(1)
    expect(m.missing).toBeLessThanOrEqual(3)
    expect(m.extra).toBeLessThanOrEqual(1)
    expect(maxAbs(m.errors)).toBeLessThan(0.02)
  })

  it('Tempo-Wechsel 100 → 130 BPM: die Beats folgen', () => {
    const out = track(45)
    const a = drums(out, 100, 1, 22.6)
    const b = drums(out, 130, 22.6, 44)
    const r = detectBeats(out)
    // um den Wechsel herum (±3 s) darf es kurz ungenau sein
    const truth = [...a.beats, ...b.beats].filter((t) => Math.abs(t - 22.6) > 3)
    const m = match(r.beats.filter((t) => Math.abs(t - 22.6) > 3), truth)
    expect(m.missing, describeRun(r)).toBeLessThanOrEqual(2)
    expect(m.extra).toBeLessThanOrEqual(1)
    expect(maxAbs(m.errors)).toBeLessThan(0.015)
  })

  it('Stille in der Mitte: dort keine Beats, danach geht es wieder los', () => {
    const out = track(36)
    const a = drums(out, 120, 1, 14)
    const b = drums(out, 120, 21.23, 35) // neuer Einsatz, nicht im alten Raster
    const r = detectBeats(out)
    expect(r.beats.filter((t) => t > 14.3 && t < 21.1)).toEqual([])
    const m = match(r.beats, [...a.beats, ...b.beats])
    expect(m.missing).toBeLessThanOrEqual(2)
    expect(maxAbs(m.errors)).toBeLessThan(0.012)
  })

  it('Unregelmäßige Geräusche (wie Sprache): keine Beats', () => {
    const out = track(30)
    const rnd = rng(42)
    for (let t = 0.5; t < 29; t += 0.08 + rnd() * 0.5) snare(out, t, 0.2 + rnd() * 0.5)
    const r = detectBeats(out)
    expect(r.beats.length, describeRun(r)).toBeLessThan(6)
  })

  it('Schritte (ungefähr regelmäßig) und kurze Klopf-Folgen wie in Spielen: keine Beats', () => {
    const rnd = rng(5)
    const out = track(60)
    // Laufen: Schritt alle ~0,33 s, jeder Abstand ±10 % unterschiedlich, mit Pausen
    for (const [from, to] of [
      [1, 9],
      [12, 20],
      [24, 31]
    ]) {
      for (let t = from; t < to; t += 0.33 * (0.9 + rnd() * 0.2)) snare(out, t, 0.25 + rnd() * 0.15)
    }
    // kurze, genau regelmäßige Folgen (5 Schläge), dazwischen Ruhe
    for (let k = 0; k < 6; k++) for (let i = 0; i < 5; i++) kick(out, 34 + k * 4 + i * 0.4, 0.7)
    const r = detectBeats(out)
    expect(r.beats.length, describeRun(r)).toBe(0)
  })

  it('reine Stille und sehr kurze Dateien: keine Beats, kein Fehler', () => {
    expect(detectBeats(track(20)).beats).toEqual([])
    expect(detectBeats(track(0)).beats).toEqual([])
    expect(detectBeats(track(0.01)).beats).toEqual([])
  })

  it('gleiches Ergebnis, egal in welchen Stücken der Ton kommt (auch Bytes, mitten im Sample geteilt)', () => {
    const out = track(20)
    drums(out, 118, 0.7, 19.5)
    const whole = detectBeats(out)
    const bytes = new Uint8Array(out.length * 2)
    const dv = new DataView(bytes.buffer)
    out.forEach((v, i) => dv.setInt16(i * 2, Math.max(-32768, Math.min(32767, Math.round(v * 32768))), true))
    const b = new OnsetBuilder()
    for (let i = 0; i < bytes.length; i += 4097) b.pushBytes(bytes.subarray(i, i + 4097))
    const streamed = trackBeats(b.finish())
    expect(streamed.beats.length).toBe(whole.beats.length)
    streamed.beats.forEach((t, i) => expect(Math.abs(t - whole.beats[i])).toBeLessThan(0.002)) // nur 16-Bit-Rundung
    // reine Samples in beliebigen Stücken: exakt gleich
    const c = new OnsetBuilder()
    for (let i = 0; i < out.length; i += 1000) c.pushSamples(out.subarray(i, i + 1000))
    expect(trackBeats(c.finish())).toEqual(whole)
  })
})
