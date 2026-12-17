import { t } from '../i18n'
/**
 * LUT-Dateien im .cube-Format (Adobe/Resolve) lesen – reine Funktion, gut testbar.
 *
 * Aufbau: Kopfzeilen (`TITLE "…"`, `LUT_3D_SIZE n`, optional `DOMAIN_MIN`/`DOMAIN_MAX`),
 * Kommentare mit `#`, dann n³ Zeilen „r g b“ (0…1). Rot ändert sich am schnellsten,
 * dann Grün, dann Blau – genau die Reihenfolge einer 3D-Textur (x = Rot, y = Grün, z = Blau).
 */

export interface CubeLut {
  title: string
  /** Kantenlänge n (2…128) */
  size: number
  /** n³ × 3 Werte (r, g, b), Rot läuft am schnellsten */
  data: Float32Array
}

export class CubeLutError extends Error {}

const MAX_SIZE = 128

export function parseCube(text: string): CubeLut {
  let title = ''
  let size = 0
  let values: Float32Array | null = null
  let n = 0
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line || line.startsWith('#')) continue
    const word = line.split(/\s+/, 1)[0]
    if (/^[A-Za-z_]/.test(word)) {
      const rest = line.slice(word.length).trim()
      switch (word.toUpperCase()) {
        case 'TITLE':
          title = rest.replace(/^"(.*)"$/, '$1')
          break
        case 'LUT_3D_SIZE': {
          const v = Number(rest)
          if (!Number.isInteger(v) || v < 2 || v > MAX_SIZE) throw new CubeLutError(`LUT_3D_SIZE muss zwischen 2 und ${MAX_SIZE} liegen (Zeile ${i + 1})`)
          size = v
          values = new Float32Array(v * v * v * 3)
          break
        }
        case 'LUT_1D_SIZE':
          throw new CubeLutError(t('1D-LUTs werden nicht unterstützt – bitte eine 3D-LUT (LUT_3D_SIZE) verwenden'))
        case 'DOMAIN_MIN':
        case 'DOMAIN_MAX': {
          const want = word.toUpperCase() === 'DOMAIN_MIN' ? 0 : 1
          const nums = rest.split(/\s+/).map(Number)
          if (nums.length !== 3 || nums.some((x) => Math.abs(x - want) > 1e-6)) {
            throw new CubeLutError(t('Nur LUTs mit Bereich 0…1 werden unterstützt ({detail})', { detail: `${word} ${rest}` }))
          }
          break
        }
        default:
          // unbekannte Kopfzeilen (z. B. LUT_3D_INPUT_RANGE von manchen Programmen) überspringen
          break
      }
      continue
    }
    if (!values) throw new CubeLutError(t('Werte vor LUT_3D_SIZE (Zeile {line})', { line: i + 1 }))
    const nums = line.split(/\s+/).map(Number)
    if (nums.length < 3 || nums.slice(0, 3).some((x) => !Number.isFinite(x))) throw new CubeLutError(t('Zeile {line} ist kein „r g b“: {text}', { line: i + 1, text: line.slice(0, 40) }))
    if (n >= values.length) throw new CubeLutError(t('Zu viele Werte – erwartet {size}³ = {rows} Zeilen', { size, rows: size ** 3 }))
    values[n++] = nums[0]
    values[n++] = nums[1]
    values[n++] = nums[2]
  }
  if (!values) throw new CubeLutError(t('Keine 3D-LUT gefunden (LUT_3D_SIZE fehlt)'))
  if (n !== values.length) throw new CubeLutError(t('Zu wenige Werte – erwartet {size}³ = {rows} Zeilen, gefunden {found}', { size, rows: size ** 3, found: n / 3 }))
  return { title, size, data: values }
}

/** Neutrale LUT (verändert nichts) der Kantenlänge n. */
export function identityCube(n: number): CubeLut {
  const data = new Float32Array(n * n * n * 3)
  let i = 0
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    data[i++] = r / (n - 1)
    data[i++] = g / (n - 1)
    data[i++] = b / (n - 1)
  }
  return { title: 'Neutral', size: n, data }
}

/** Farbe nachschlagen (trilinear) – wie die Grafikkarte; für Tests. */
export function sampleCube(lut: CubeLut, r: number, g: number, b: number): [number, number, number] {
  const n = lut.size
  const f = (v: number): [number, number, number] => {
    const x = Math.min(1, Math.max(0, v)) * (n - 1)
    const i = Math.min(n - 2, Math.floor(x))
    return [i, i + 1, x - i]
  }
  const [r0, r1, fr] = f(r)
  const [g0, g1, fg] = f(g)
  const [b0, b1, fb] = f(b)
  const at = (ri: number, gi: number, bi: number, c: number): number => lut.data[((bi * n + gi) * n + ri) * 3 + c]
  const out: [number, number, number] = [0, 0, 0]
  for (let c = 0; c < 3; c++) {
    const lerp = (a: number, z: number, t: number): number => a + (z - a) * t
    const c00 = lerp(at(r0, g0, b0, c), at(r1, g0, b0, c), fr)
    const c10 = lerp(at(r0, g1, b0, c), at(r1, g1, b0, c), fr)
    const c01 = lerp(at(r0, g0, b1, c), at(r1, g0, b1, c), fr)
    const c11 = lerp(at(r0, g1, b1, c), at(r1, g1, b1, c), fr)
    out[c] = lerp(lerp(c00, c10, fg), lerp(c01, c11, fg), fb)
  }
  return out
}
