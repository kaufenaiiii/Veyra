/**
 * Tonwellen: aus dem Ton werden Spitzenwerte gebildet (PEAKS_PER_SECOND pro Sekunde),
 * je ein Byte (0–255 = 0 bis volle Lautstärke). Das reicht für die Timeline und ist klein:
 * 3 Stunden ≈ 1 MB.
 */
export const PEAKS_PER_SECOND = 100
/** Abtastrate, mit der FFmpeg den Ton für die Wellenform liefert (Mono, 16 Bit). */
export const WAVEFORM_SAMPLE_RATE = 8000

/** Sammelt Spitzenwerte aus einem fortlaufenden Strom von 16-Bit-Samples. */
export class PeakBuilder {
  private readonly bucket: number
  private chunks: Uint8Array[] = []
  private out: Uint8Array
  private outLen = 0
  private inBucket = 0
  private peak = 0
  /** übrig gebliebenes Byte, falls ein Datenblock mitten in einem Sample endet */
  private carry: number | null = null

  constructor(sampleRate = WAVEFORM_SAMPLE_RATE, peaksPerSecond = PEAKS_PER_SECOND) {
    this.bucket = Math.max(1, Math.round(sampleRate / peaksPerSecond))
    this.out = new Uint8Array(65536)
  }

  /** Rohe Bytes (s16le) anhängen. */
  pushBytes(bytes: Uint8Array): void {
    let i = 0
    if (this.carry !== null && bytes.length > 0) {
      this.pushSample(toInt16(this.carry | (bytes[0] << 8)))
      this.carry = null
      i = 1
    }
    for (; i + 1 < bytes.length; i += 2) this.pushSample(toInt16(bytes[i] | (bytes[i + 1] << 8)))
    if (i < bytes.length) this.carry = bytes[i]
  }

  pushSample(s: number): void {
    const a = s < 0 ? -s : s
    if (a > this.peak) this.peak = a
    if (++this.inBucket >= this.bucket) this.flushBucket()
  }

  private flushBucket(): void {
    if (this.outLen === this.out.length) {
      this.chunks.push(this.out)
      this.out = new Uint8Array(this.out.length)
      this.outLen = 0
    }
    this.out[this.outLen++] = Math.min(255, Math.round((this.peak / 32768) * 255))
    this.peak = 0
    this.inBucket = 0
  }

  /** Alle Spitzenwerte (ein angefangener letzter Abschnitt zählt mit). */
  finish(): Uint8Array {
    if (this.inBucket > 0) this.flushBucket()
    const total = this.chunks.reduce((n, c) => n + c.length, 0) + this.outLen
    const result = new Uint8Array(total)
    let o = 0
    for (const c of this.chunks) {
      result.set(c, o)
      o += c.length
    }
    result.set(this.out.subarray(0, this.outLen), o)
    return result
  }
}

function toInt16(u: number): number {
  return u >= 0x8000 ? u - 0x10000 : u
}

/** Lineare Lautstärke (0–1) → Anzeigehöhe (0–1). Logarithmisch, damit auch leise Sprache sichtbar ist. */
export function peakToHeight(linear: number): number {
  if (linear <= 0) return 0
  const db = 20 * Math.log10(linear)
  return Math.max(0, Math.min(1, (db + 48) / 48))
}

/**
 * Spitzenwerte in mehreren Auflösungen (je Stufe 8× gröber). Beim Herauszoomen wird die
 * passende Stufe genommen, damit pro Bildschirm-Pixel nur wenige Werte verglichen werden.
 */
export class WaveformLevels {
  readonly levels: Uint8Array[]
  constructor(
    peaks: Uint8Array,
    readonly pps = PEAKS_PER_SECOND
  ) {
    this.levels = [peaks]
    let cur = peaks
    while (cur.length > 64) {
      const next = new Uint8Array(Math.ceil(cur.length / 8))
      for (let i = 0; i < next.length; i++) {
        let m = 0
        const end = Math.min(cur.length, i * 8 + 8)
        for (let j = i * 8; j < end; j++) if (cur[j] > m) m = cur[j]
        next[i] = m
      }
      this.levels.push(next)
      cur = next
    }
  }

  /** Lauteste Stelle (0–1) zwischen `from` und `to` Sekunden. */
  max(from: number, to: number): number {
    const span = (to - from) * this.pps
    let level = 0
    while (level + 1 < this.levels.length && span / 8 ** (level + 1) >= 4) level++
    return peakInRange(this.levels[level], from, to, this.pps / 8 ** level)
  }
}

/** Höchster Wert im Bereich [from, to) der Spitzenwerte (Sekunden). */
export function peakInRange(peaks: Uint8Array, from: number, to: number, pps = PEAKS_PER_SECOND): number {
  const a = Math.max(0, Math.floor(from * pps))
  const b = Math.min(peaks.length, Math.max(a + 1, Math.ceil(to * pps)))
  let m = 0
  for (let i = a; i < b; i++) if (peaks[i] > m) m = peaks[i]
  return m / 255
}
