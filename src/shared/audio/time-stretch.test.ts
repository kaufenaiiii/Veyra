import { describe, expect, it } from 'vitest'
import { stretchHop, stretchStart, TimeStretcher, type StretchBlock } from './time-stretch'

const SR = 48000

function sine(freq: number, seconds: number, amp = 0.5): Float32Array {
  const a = new Float32Array(Math.round(seconds * SR))
  for (let i = 0; i < a.length; i++) a[i] = amp * Math.sin((2 * Math.PI * freq * i) / SR)
  return a
}

/** Quelle in Stücken von `chunk` Samples hineingeben, alles zu einem Ergebnis zusammensetzen. */
function run(channels: Float32Array[], speed: number, chunk = 1024, outStart = 0): { time: number; data: Float32Array[] } {
  const st = new TimeStretcher({ sampleRate: SR, channels: channels.length, map: (t) => t * speed, outStart })
  const blocks: StretchBlock[] = []
  for (let i = 0; i < channels[0].length; i += chunk) {
    st.push(
      channels.map((c) => c.subarray(i, i + chunk)),
      i / SR
    )
    blocks.push(...st.pull(2048))
  }
  blocks.push(...st.finish())
  const total = blocks.reduce((n, b) => n + b.data[0].length, 0)
  const data = channels.map((_, c) => {
    const out = new Float32Array(total)
    let at = 0
    for (const b of blocks) {
      out.set(b.data[c], at)
      at += b.data[c].length
    }
    return out
  })
  return { time: blocks[0]?.time ?? 0, data }
}

/** Grundfrequenz über Nulldurchgänge (nur der Bereich [a, b) in Sekunden). */
function freq(x: Float32Array, a: number, b: number): number {
  let n = 0
  const i0 = Math.round(a * SR)
  const i1 = Math.round(b * SR)
  for (let i = i0 + 1; i < i1; i++) if (x[i - 1] < 0 !== x[i] < 0) n++
  return n / 2 / (b - a)
}
function rms(x: Float32Array, a: number, b: number): number {
  let s = 0
  const i0 = Math.round(a * SR)
  const i1 = Math.round(b * SR)
  for (let i = i0; i < i1; i++) s += x[i] * x[i]
  return Math.sqrt(s / (i1 - i0))
}

describe('Zeitdehnung ohne Tonhöhenänderung (WSOLA)', () => {
  it.each([0.1, 0.5, 0.75, 1.5, 2, 4, 10])('Tempo %s×: Länge passt, Tonhöhe und Lautstärke bleiben', (speed) => {
    const src = sine(440, Math.max(3, speed * 1.5))
    const { data } = run([src], speed)
    const expected = src.length / SR / speed
    const outSec = data[0].length / SR
    expect(Math.abs(outSec - expected)).toBeLessThan(0.08)
    // in der Mitte messen (Ränder blenden ein/aus)
    const a = expected * 0.2
    const b = expected * 0.8
    expect(freq(data[0], a, b)).toBeGreaterThan(440 * 0.98)
    expect(freq(data[0], a, b)).toBeLessThan(440 * 1.02)
    expect(rms(data[0], a, b)).toBeGreaterThan(0.5 / Math.SQRT2 * 0.9)
    expect(rms(data[0], a, b)).toBeLessThan(0.5 / Math.SQRT2 * 1.1)
  })

  it('wechselndes Tempo (Speed-Ramp 1× → 3×): Tonhöhe bleibt, Länge passt', () => {
    // Quelle(t) = t + t²/2 → Geschwindigkeit 1 + t, nach 2 s Timeline sind 4 s Quelle verbraucht
    const src = sine(440, 4.5)
    const st = new TimeStretcher({ sampleRate: SR, channels: 1, map: (t) => t + (t * t) / 2, outStart: 0 })
    const out: StretchBlock[] = []
    for (let i = 0; i < src.length; i += 1024) {
      st.push([src.subarray(i, i + 1024)], i / SR)
      out.push(...st.pull(2048))
    }
    out.push(...st.finish())
    const data = new Float32Array(out.reduce((n, b) => n + b.data[0].length, 0))
    let at = 0
    for (const b of out) {
      data.set(b.data[0], at)
      at += b.data[0].length
    }
    for (const [a, b] of [
      [0.2, 0.6],
      [0.8, 1.2],
      [1.5, 1.9]
    ]) {
      expect(freq(data, a, b)).toBeGreaterThan(440 * 0.97)
      expect(freq(data, a, b)).toBeLessThan(440 * 1.03)
    }
    // Ende der Quelle (4,5 s) bei t = √10 − 1 ≈ 2,16 s
    expect(Math.abs(data.length / SR - (Math.sqrt(10) - 1))).toBeLessThan(0.06)
  })

  it('bleibt synchron: ein Klick bei Quelle 2,0 s kommt bei 2× nach 1,0 s', () => {
    const src = new Float32Array(4 * SR)
    for (let i = 0; i < 48; i++) src[2 * SR + i] = 1 - i / 48
    for (const speed of [2, 0.5]) {
      const { data } = run([src], speed)
      let peak = 0
      for (let i = 1; i < data[0].length; i++) if (Math.abs(data[0][i]) > Math.abs(data[0][peak])) peak = i
      expect(Math.abs(peak / SR - 2 / speed)).toBeLessThan(0.03)
    }
  })

  it('Ergebnis hängt nicht von der Stückgröße der Quelle ab (Vorschau = Export)', () => {
    const src = sine(220, 2)
    for (let i = 0; i < src.length; i++) src[i] += 0.2 * Math.sin(i * 0.37) * Math.sin(i / 900)
    const a = run([src], 1.7, 1024).data[0]
    const b = run([src], 1.7, 4096).data[0]
    const c = run([src], 1.7, 333).data[0]
    expect(b).toEqual(a)
    expect(c).toEqual(a)
  })

  it('Stereo: Kanäle bleiben getrennt', () => {
    const left = sine(300, 2)
    const right = new Float32Array(left.length)
    const { data } = run([left, right], 2)
    expect(rms(data[1], 0.2, 0.8)).toBe(0)
    expect(rms(data[0], 0.2, 0.8)).toBeGreaterThan(0.3)
  })

  it('Lücke im Quellmaterial = Stille, Überlappung wird übersprungen', () => {
    const st = new TimeStretcher({ sampleRate: SR, channels: 1, map: (t) => t * 2, outStart: 0 })
    st.push([sine(440, 0.5)], 0)
    st.push([sine(440, 0.5)], 0.25) // überlappt 0,25 s
    st.push([sine(440, 0.5)], 2) // Lücke 0,75–2 s
    const out = [...st.pull(1), ...st.finish()]
    const total = out.reduce((n, b) => n + b.data[0].length, 0)
    expect(Math.abs(total / SR - 2.5 / 2)).toBeLessThan(0.05)
  })

  it('Raster am Clip-Anfang ausgerichtet, ein Stück vor dem Startpunkt', () => {
    const hop = stretchHop(SR) / SR
    expect(hop).toBeCloseTo(0.02)
    const s = stretchStart(10, 10.5, SR)
    expect(s).toBeLessThanOrEqual(10.5 - hop + 1e-9)
    expect(Math.abs((s - 10) / hop - Math.round((s - 10) / hop))).toBeLessThan(1e-6)
    expect(stretchStart(10, 10, SR)).toBeCloseTo(10 - hop)
  })
})
