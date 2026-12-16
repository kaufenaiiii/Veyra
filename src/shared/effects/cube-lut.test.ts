import { describe, expect, it } from 'vitest'
import { CubeLutError, identityCube, parseCube, sampleCube } from './cube-lut'

/** Kleine Test-LUT: vertauscht Rot und Blau. */
function swapCube(n = 3): string {
  const lines = ['# Test', 'TITLE "Rot-Blau"', `LUT_3D_SIZE ${n}`, 'DOMAIN_MIN 0 0 0', 'DOMAIN_MAX 1 1 1', '']
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) lines.push(`${b / (n - 1)} ${g / (n - 1)} ${r / (n - 1)}`)
  return lines.join('\r\n')
}

describe('LUT-Dateien (.cube)', () => {
  it('liest Kopf, Kommentare und Werte (Rot läuft am schnellsten)', () => {
    const lut = parseCube(swapCube())
    expect(lut.title).toBe('Rot-Blau')
    expect(lut.size).toBe(3)
    expect(lut.data).toHaveLength(27 * 3)
    expect([...lut.data.slice(3, 6)]).toEqual([0, 0, 0.5]) // r = 0,5 → Blau 0,5
    const [r, g, b] = sampleCube(lut, 0.9, 0.2, 0.1)
    expect(r).toBeCloseTo(0.1)
    expect(g).toBeCloseTo(0.2)
    expect(b).toBeCloseTo(0.9)
  })

  it('neutrale LUT verändert nichts', () => {
    const id = identityCube(2)
    const [r, g, b] = sampleCube(id, 0.3, 0.6, 0.9)
    expect(r).toBeCloseTo(0.3)
    expect(g).toBeCloseTo(0.6)
    expect(b).toBeCloseTo(0.9)
  })

  it('verständliche Fehler bei kaputten Dateien', () => {
    expect(() => parseCube('')).toThrow(CubeLutError)
    expect(() => parseCube('')).toThrow(/LUT_3D_SIZE fehlt/)
    expect(() => parseCube('LUT_1D_SIZE 1024')).toThrow(/1D-LUTs/)
    expect(() => parseCube('LUT_3D_SIZE 500')).toThrow(/zwischen 2 und 128/)
    expect(() => parseCube('0 0 0\nLUT_3D_SIZE 2')).toThrow(/vor LUT_3D_SIZE/)
    expect(() => parseCube('LUT_3D_SIZE 2\n0 0 0')).toThrow(/Zu wenige Werte/)
    expect(() => parseCube('LUT_3D_SIZE 2\nDOMAIN_MAX 2 2 2')).toThrow(/0…1/)
    expect(() => parseCube('LUT_3D_SIZE 2\n0 0 x')).toThrow(/Zeile 2/)
    const tooMany = swapCube(2) + '\n0 0 0'
    expect(() => parseCube(tooMany)).toThrow(/Zu viele Werte/)
  })
})
