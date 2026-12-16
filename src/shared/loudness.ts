/**
 * Lautheit messen nach ITU-R BS.1770 / EBU R128 (wie YouTube & Co.): K-Filter, 400-ms-Blöcke
 * mit 75 % Überlappung, absolutes Tor −70 LUFS, relatives Tor −10 LU. Dazu der höchste Pegel,
 * damit beim Angleichen nichts übersteuert. Stückweise fütterbar – ganze Videos nie im Speicher.
 */

interface Biquad {
  b0: number
  b1: number
  b2: number
  a1: number
  a2: number
}

/** K-Filter (Kopfhöhen-Anhebung + Hochpass) für beliebige Abtastraten (Formeln wie in libebur128) */
function kFilter(fs: number): [Biquad, Biquad] {
  let f0 = 1681.974450955533
  const G = 3.999843853973347
  let Q = 0.7071752369554196
  let K = Math.tan((Math.PI * f0) / fs)
  const Vh = Math.pow(10, G / 20)
  const Vb = Math.pow(Vh, 0.4996667741545416)
  let a0 = 1 + K / Q + K * K
  const shelf: Biquad = {
    b0: (Vh + (Vb * K) / Q + K * K) / a0,
    b1: (2 * (K * K - Vh)) / a0,
    b2: (Vh - (Vb * K) / Q + K * K) / a0,
    a1: (2 * (K * K - 1)) / a0,
    a2: (1 - K / Q + K * K) / a0
  }
  f0 = 38.13547087602444
  Q = 0.5003270373238773
  K = Math.tan((Math.PI * f0) / fs)
  a0 = 1 + K / Q + K * K
  const hp: Biquad = { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 }
  return [shelf, hp]
}

export class LoudnessMeter {
  private readonly filters: [Biquad, Biquad]
  /** Filter-Zustand je Kanal und Stufe: x1, x2, y1, y2 */
  private readonly state: Float64Array[]
  private readonly step: number
  /** Summe der gefilterten Quadrate im laufenden 100-ms-Stück, je Kanal */
  private acc: Float64Array
  private inStep = 0
  /** letzte vier 100-ms-Stücke (Summe über die Kanäle, schon gemittelt) */
  private recent: number[] = []
  private blocks: number[] = []
  private peakAbs = 0

  constructor(
    sampleRate: number,
    private readonly channels: number
  ) {
    this.filters = kFilter(sampleRate)
    this.state = Array.from({ length: channels * 2 }, () => new Float64Array(4))
    this.step = Math.round(sampleRate / 10)
    this.acc = new Float64Array(channels)
  }

  /** Nächstes Stück Ton (ein Float32Array je Kanal, alle gleich lang) */
  push(data: readonly Float32Array[]): void {
    const n = data[0]?.length ?? 0
    for (let i = 0; i < n; i++) {
      for (let c = 0; c < this.channels; c++) {
        const x = data[c][i]
        const ax = Math.abs(x)
        if (ax > this.peakAbs) this.peakAbs = ax
        let v = x
        for (let st = 0; st < 2; st++) {
          const f = this.filters[st]
          const s = this.state[c * 2 + st]
          const y = f.b0 * v + f.b1 * s[0] + f.b2 * s[1] - f.a1 * s[2] - f.a2 * s[3]
          s[1] = s[0]
          s[0] = v
          s[3] = s[2]
          s[2] = y
          v = y
        }
        this.acc[c] += v * v
      }
      if (++this.inStep === this.step) this.closeStep()
    }
  }

  private closeStep(): void {
    let sum = 0
    for (let c = 0; c < this.channels; c++) sum += this.acc[c] / this.step
    this.acc = new Float64Array(this.channels)
    this.inStep = 0
    this.recent.push(sum)
    if (this.recent.length > 4) this.recent.shift()
    if (this.recent.length === 4) this.blocks.push((this.recent[0] + this.recent[1] + this.recent[2] + this.recent[3]) / 4)
  }

  /** Integrierte Lautheit in LUFS (−Infinity bei Stille oder zu kurz) */
  integrated(): number {
    const lufs = (z: number): number => -0.691 + 10 * Math.log10(z)
    const abs = this.blocks.filter((z) => z > 0 && lufs(z) > -70)
    if (!abs.length) return -Infinity
    const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / xs.length
    const rel = lufs(mean(abs)) - 10
    const gated = abs.filter((z) => lufs(z) > rel)
    return gated.length ? lufs(mean(gated)) : -Infinity
  }

  /** höchster Pegel (0…1, 1 = 0 dBFS) */
  peak(): number {
    return this.peakAbs
  }
}

/**
 * Verstärkung fürs Angleichen (Faktor): auf `target` LUFS, aber der höchste Pegel bleibt unter
 * `ceilingDb` (nichts übersteuert) und höchstens +20 dB (sehr leise Aufnahmen rauschen sonst).
 * Stille/zu kurz → 1 (nichts ändern).
 */
export function normalizeGain(lufs: number, peak: number, target: number, ceilingDb: number): number {
  if (!Number.isFinite(lufs) || peak <= 0) return 1
  let db = Math.min(20, target - lufs)
  db = Math.min(db, ceilingDb - 20 * Math.log10(peak))
  return Math.pow(10, db / 20)
}
