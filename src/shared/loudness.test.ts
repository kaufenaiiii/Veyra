import { describe, expect, it } from 'vitest'
import { LoudnessMeter, normalizeGain } from './loudness'

/** Sinus (997 Hz, wie in der Norm) in Stücken füttern */
function measure(fs: number, seconds: number, ampL: number, ampR: number, chunk = 4096): LoudnessMeter {
  const m = new LoudnessMeter(fs, 2)
  const n = Math.round(fs * seconds)
  for (let i0 = 0; i0 < n; i0 += chunk) {
    const len = Math.min(chunk, n - i0)
    const l = new Float32Array(len)
    const r = new Float32Array(len)
    for (let i = 0; i < len; i++) {
      const s = Math.sin((2 * Math.PI * 997 * (i0 + i)) / fs)
      l[i] = s * ampL
      r[i] = s * ampR
    }
    m.push([l, r])
  }
  return m
}

describe('Lautheit (BS.1770)', () => {
  it('Sinus 0 dBFS auf einem Kanal = −3,01 LUFS (Referenz der Norm)', () => {
    expect(measure(48000, 5, 1, 0).integrated()).toBeCloseTo(-3.01, 1)
    expect(measure(44100, 5, 1, 0).integrated()).toBeCloseTo(-3.01, 1)
  })
  it('beide Kanäle doppelt so laut (+3 dB), −20 dB leiser = −20 LU', () => {
    expect(measure(48000, 5, 1, 1).integrated()).toBeCloseTo(0, 1)
    expect(measure(48000, 5, 0.1, 0.1).integrated()).toBeCloseTo(-20, 1)
  })
  it('Stille und zu kurz → −Infinity; Pegel wird gemerkt', () => {
    expect(measure(48000, 3, 0, 0).integrated()).toBe(-Infinity)
    expect(measure(48000, 0.2, 1, 1).integrated()).toBe(-Infinity)
    expect(measure(48000, 1, 0.5, 0.25).peak()).toBeCloseTo(0.5, 3)
  })
  it('Angleichen: auf −14 LUFS, aber nie über −1 dBFS und höchstens +20 dB', () => {
    expect(20 * Math.log10(normalizeGain(-20, 0.1, -14, -1))).toBeCloseTo(6, 5)
    // lauter Spitzenpegel: −0,5 dBFS → darf nur auf −1 dBFS
    expect(20 * Math.log10(normalizeGain(-20, Math.pow(10, -0.5 / 20), -14, -1))).toBeCloseTo(-0.5, 5)
    expect(20 * Math.log10(normalizeGain(-60, 0.001, -14, -1))).toBeCloseTo(20, 5)
    expect(normalizeGain(-Infinity, 0, -14, -1)).toBe(1)
    // zu laut → leiser
    expect(20 * Math.log10(normalizeGain(-8, 0.9, -14, -1))).toBeCloseTo(-6, 5)
  })
})
