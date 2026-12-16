/**
 * Ton schneller/langsamer machen, OHNE dass sich die Tonhöhe ändert (kein Mickey-Mouse-Effekt).
 *
 * Verfahren: WSOLA („Waveform Similarity Overlap-Add“), selbst geschrieben.
 * - Der Ausgang wird aus kurzen, weich ein- und ausgeblendeten Stücken (40 ms) der Quelle
 *   zusammengesetzt, die sich zur Hälfte überlappen.
 * - Welches Stück der Quelle genommen wird, bestimmt die Geschwindigkeit (`map`: Timeline-Zeit → Quellzeit).
 * - Damit es nicht knackt oder hallt, wird das Stück in einem kleinen Suchfenster (±12 ms) so verschoben,
 *   dass es am besten an das vorige anschließt (größte Ähnlichkeit der Wellenform).
 *
 * Läuft stückweise („streaming“): Quelle hineingeben (`push`), fertige Ausgabe abholen (`pull`).
 * Das Ergebnis hängt nicht davon ab, in welchen Stückgrößen die Quelle kommt (Vorschau = Export).
 * Reines TypeScript ohne Web Audio → mit Vitest testbar.
 */

/** Länge eines Stücks (s) – Hälfte davon ist der Abstand zwischen zwei Stücken */
export const STRETCH_FRAME = 0.04
/** Suchfenster (s) in beide Richtungen */
export const STRETCH_SEEK = 0.012

export interface StretchOptions {
  sampleRate: number
  channels: number
  /** Timeline-Zeit (s) → Quellzeit (s); muss steigend sein */
  map: (t: number) => number
  /** Timeline-Zeit (s) des ersten Ausgabe-Samples */
  outStart: number
}

export interface StretchBlock {
  /** Timeline-Zeit (s) des ersten Samples */
  time: number
  /** ein Array je Kanal */
  data: Float32Array<ArrayBuffer>[]
}

/** Abstand zwischen zwei Stücken in Samples (für die Ausrichtung des Rasters). */
export const stretchHop = (sampleRate: number): number => Math.max(16, Math.round((STRETCH_FRAME * sampleRate) / 2))

/**
 * Anfang der Ausgabe für eine Wiedergabe ab `from`: Raster am Clip-Anfang ausgerichtet (Vorschau und
 * Export rechnen dieselben Stücke) und ein Stück früher, damit bei `from` schon voller Ton anliegt.
 */
export function stretchStart(clipStart: number, from: number, sampleRate: number): number {
  const hop = stretchHop(sampleRate) / sampleRate
  const k = Math.floor((from - clipStart) / hop + 1e-9) - 1
  return clipStart + k * hop
}

export class TimeStretcher {
  readonly hop: number
  readonly frame: number
  private readonly seek: number
  private readonly win: Float32Array
  private readonly sr: number
  private readonly nch: number
  // Eingang: ab absolutem Quell-Sample `base`, `len` Samples
  private input: Float32Array[]
  private mono: Float32Array
  private base = 0
  private len = 0
  private started = false
  private ended = false
  private done = false
  // Ausgang
  private k = 0
  private prev = Number.NaN
  private acc: Float32Array[]
  private out: Float32Array[]
  private outLen = 0
  private emitted = 0

  constructor(private readonly o: StretchOptions) {
    this.sr = o.sampleRate
    this.nch = Math.max(1, o.channels)
    this.hop = stretchHop(this.sr)
    this.frame = this.hop * 2
    this.seek = Math.max(4, 4 * Math.round((STRETCH_SEEK * this.sr) / 4))
    this.win = new Float32Array(this.frame)
    for (let i = 0; i < this.frame; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.frame)
    const cap = this.sr
    this.input = Array.from({ length: this.nch }, () => new Float32Array(cap))
    this.mono = new Float32Array(cap)
    this.acc = Array.from({ length: this.nch }, () => new Float32Array(this.frame))
    this.out = Array.from({ length: this.nch }, () => new Float32Array(this.sr))
  }

  /** Quellstück hineingeben (`timestamp` = Quellzeit des ersten Samples). Fehlende Kanäle = Stille. */
  push(data: readonly Float32Array[], timestamp: number): void {
    if (this.ended || !data.length) return
    let chunk = data[0].length
    let skip = 0
    const at = Math.round(timestamp * this.sr)
    if (!this.started) {
      this.started = true
      this.base = at
    } else {
      const expected = this.base + this.len
      if (at > expected) this.append(null, Math.min(at - expected, this.sr * 10), 0) // Lücke → Stille
      else if (at < expected) skip = Math.min(chunk, expected - at) // Überlappung überspringen
    }
    chunk -= skip
    if (chunk > 0) this.append(data, chunk, skip)
    this.process()
  }

  /** Fertige Ausgabe abholen (nur wenn mindestens `minSamples` da sind). */
  pull(minSamples = 4096): StretchBlock[] {
    if (this.outLen < Math.max(1, minSamples)) return []
    return [this.takeOut()]
  }

  /** Quelle ist zu Ende: Rest berechnen (hinter dem Ende = Stille) und alles abholen. */
  finish(): StretchBlock[] {
    this.ended = true
    if (this.started) this.process()
    if (!this.done && this.started) {
      // Ausklang des letzten Stücks
      this.emit(this.frame - this.hop)
      this.done = true
    }
    return this.outLen ? [this.takeOut()] : []
  }

  // ---------------------------------------------------------------- intern

  private append(data: readonly Float32Array[] | null, n: number, offset: number): void {
    this.ensure(this.len + n)
    for (let c = 0; c < this.nch; c++) {
      const dst = this.input[c]
      const src = data ? (data[c] ?? null) : null
      if (src) dst.set(src.subarray(offset, offset + n), this.len)
      else dst.fill(0, this.len, this.len + n)
    }
    const m = this.mono
    for (let i = 0; i < n; i++) {
      let s = 0
      for (let c = 0; c < this.nch; c++) s += this.input[c][this.len + i]
      m[this.len + i] = s / this.nch
    }
    this.len += n
  }

  private ensure(n: number): void {
    if (n <= this.mono.length) return
    let cap = this.mono.length
    while (cap < n) cap *= 2
    const grow = (a: Float32Array): Float32Array => {
      const b = new Float32Array(cap)
      b.set(a.subarray(0, this.len))
      return b
    }
    this.input = this.input.map(grow)
    this.mono = grow(this.mono)
  }

  /** Alles vor `from` (absolut) wird nicht mehr gebraucht. */
  private compact(from: number): void {
    const drop = Math.min(this.len, from - this.base)
    if (drop < this.sr) return
    for (const a of this.input) a.copyWithin(0, drop, this.len)
    this.mono.copyWithin(0, drop, this.len)
    this.len -= drop
    this.base += drop
  }

  /** Quellanfang (absolut) des Stücks k ohne Suche. */
  private nominal(k: number): number {
    const center = this.o.outStart + (k * this.hop + this.hop) / this.sr
    return Math.round(this.o.map(center) * this.sr) - this.hop
  }

  private process(): void {
    while (!this.done) {
      const nominal = this.nominal(this.k)
      const end = this.base + this.len
      if (this.ended) {
        if (nominal + this.hop >= end) return // Mitte des Stücks hinter dem Quellende → fertig
      } else if (nominal + this.seek + this.frame > end) return
      const start = Number.isNaN(this.prev) ? nominal : nominal + this.bestOffset(this.prev + this.hop, nominal)
      // Stück weich gewichtet aufaddieren
      for (let c = 0; c < this.nch; c++) {
        const acc = this.acc[c]
        const src = this.input[c]
        for (let i = 0; i < this.frame; i++) {
          const j = start + i - this.base
          if (j >= 0 && j < this.len) acc[i] += src[j] * this.win[i]
        }
      }
      this.prev = start
      this.k++
      this.emit(this.hop)
      this.compact(Math.min(this.prev + this.hop, this.nominal(this.k) - this.seek) - this.frame)
    }
  }

  /** Verschiebung im Suchfenster, bei der das Stück am besten an `template` (Fortsetzung des vorigen) anschließt. */
  private bestOffset(template: number, nominal: number): number {
    const L = this.hop // Länge des Überlappungsbereichs
    const m = this.mono
    const b = this.base
    const n = this.len
    const at = (i: number): number => {
      const j = i - b
      return j >= 0 && j < n ? m[j] : 0
    }
    const score = (cand: number, stride: number): number => {
      let xy = 0
      let yy = 0
      for (let i = 0; i < L; i += stride) {
        const y = at(cand + i)
        xy += at(template + i) * y
        yy += y * y
      }
      return yy > 1e-12 ? xy / Math.sqrt(yy) : 0
    }
    let best = 0
    let bestScore = score(nominal, 4)
    for (let d = -this.seek; d <= this.seek; d += 4) {
      if (d === 0) continue
      const s = score(nominal + d, 4)
      if (s > bestScore + 1e-9) {
        bestScore = s
        best = d
      }
    }
    // fein nachjustieren
    const coarse = best
    bestScore = score(nominal + coarse, 1)
    for (let d = coarse - 3; d <= coarse + 3; d++) {
      if (d === coarse || d < -this.seek || d > this.seek) continue
      const s = score(nominal + d, 1)
      if (s > bestScore + 1e-9) {
        bestScore = s
        best = d
      }
    }
    return best
  }

  /** Die ersten `n` Samples des Überlappungs-Puffers sind fertig → in den Ausgang, Puffer weiterschieben. */
  private emit(n: number): void {
    if (this.outLen + n > this.out[0].length) {
      let cap = this.out[0].length
      while (cap < this.outLen + n) cap *= 2
      this.out = this.out.map((a) => {
        const b = new Float32Array(cap)
        b.set(a.subarray(0, this.outLen))
        return b
      })
    }
    for (let c = 0; c < this.nch; c++) {
      const acc = this.acc[c]
      this.out[c].set(acc.subarray(0, n), this.outLen)
      acc.copyWithin(0, n)
      acc.fill(0, this.frame - n)
    }
    this.outLen += n
  }

  private takeOut(): StretchBlock {
    const block: StretchBlock = { time: this.o.outStart + this.emitted / this.sr, data: this.out.map((a) => a.slice(0, this.outLen)) }
    this.emitted += this.outLen
    this.outLen = 0
    return block
  }
}
