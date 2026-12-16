import { expect, it } from 'vitest'
import { meterLevel, peakDb } from './meter'

it('misst Stille, negative Spitzen, Vollaussteuerung und Übersteuerung', () => {
  expect(peakDb(new Float32Array(2048))).toBe(-60)
  expect(peakDb(new Float32Array([0.1, -0.5]))).toBeCloseTo(-6.02)
  expect(peakDb(new Float32Array([1]))).toBe(0)
  expect(peakDb(new Float32Array([2]))).toBeCloseTo(6.02)
})

it('steigt sofort, fällt zeitabhängig und bleibt im Anzeigebereich', () => {
  expect(meterLevel(-60, -6, 16)).toBe(-6)
  expect(meterLevel(-6, -60, 100)).toBe(-9)
  expect(meterLevel(-6, -60, 3000)).toBe(-60)
  expect(meterLevel(-6, 3, 10)).toBe(0)
})
