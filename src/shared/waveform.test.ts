import { describe, expect, it } from 'vitest'
import { PeakBuilder, peakInRange, peakToHeight, WaveformLevels } from './waveform'

function s16le(samples: number[]): Uint8Array {
  const b = new Uint8Array(samples.length * 2)
  const v = new DataView(b.buffer)
  samples.forEach((s, i) => v.setInt16(i * 2, s, true))
  return b
}

describe('PeakBuilder', () => {
  it('bildet je Abschnitt den größten Betrag', () => {
    const pb = new PeakBuilder(4, 1) // 4 Samples je Spitzenwert
    pb.pushBytes(s16le([0, 100, -32768, 5, 1, 2, 3, 16384]))
    const peaks = pb.finish()
    expect(peaks.length).toBe(2)
    expect(peaks[0]).toBe(255)
    expect(peaks[1]).toBe(128)
  })

  it('kommt mit Blöcken klar, die mitten in einem Sample enden', () => {
    const bytes = s16le([1000, -20000, 300, 400])
    const pb = new PeakBuilder(2, 1)
    pb.pushBytes(bytes.subarray(0, 3))
    pb.pushBytes(bytes.subarray(3))
    const peaks = pb.finish()
    expect(Array.from(peaks)).toEqual([Math.round((20000 / 32768) * 255), Math.round((400 / 32768) * 255)])
  })

  it('zählt einen angefangenen letzten Abschnitt mit', () => {
    const pb = new PeakBuilder(4, 1)
    pb.pushBytes(s16le([1, 2, 3, 4, 32767]))
    expect(pb.finish().length).toBe(2)
  })

  it('wächst über die Startgröße hinaus', () => {
    const pb = new PeakBuilder(1, 1)
    for (let i = 0; i < 70000; i++) pb.pushSample(i % 2 ? 32767 : 0)
    const peaks = pb.finish()
    expect(peaks.length).toBe(70000)
    expect(peaks[69999]).toBe(255)
  })
})

describe('WaveformLevels', () => {
  it('liefert in jeder Zoomstufe dasselbe Maximum', () => {
    const peaks = new Uint8Array(100 * 3600) // 1 Stunde, leise
    peaks.fill(10)
    peaks[100 * 1800 + 37] = 200 // ein lauter Knall bei 30:00,37
    const w = new WaveformLevels(peaks)
    expect(w.levels.length).toBeGreaterThan(3)
    expect(w.max(0, 3600)).toBeCloseTo(200 / 255)
    expect(w.max(1790, 1810)).toBeCloseTo(200 / 255)
    expect(w.max(1800.37, 1800.38)).toBeCloseTo(200 / 255)
    expect(w.max(0, 1000)).toBeCloseTo(10 / 255)
  })
})

describe('Anzeige', () => {
  it('peakToHeight: Stille 0, voll 1, -24 dB halb', () => {
    expect(peakToHeight(0)).toBe(0)
    expect(peakToHeight(1)).toBe(1)
    expect(peakToHeight(10 ** (-24 / 20))).toBeCloseTo(0.5)
    expect(peakToHeight(0.0001)).toBe(0)
  })

  it('peakInRange nimmt das Maximum im Zeitbereich', () => {
    const peaks = new Uint8Array([0, 10, 255, 20, 0])
    expect(peakInRange(peaks, 0, 0.02, 100)).toBe(10 / 255)
    expect(peakInRange(peaks, 0.015, 0.025, 100)).toBe(1)
    expect(peakInRange(peaks, 10, 11, 100)).toBe(0)
  })
})
