/**
 * Beat-Erkennung – eigener Algorithmus, keine Fremdbibliothek.
 *
 * 1) Einsatz-Stärke (`OnsetBuilder`, läuft als Strom über den Ton, nie die ganze Datei im Speicher):
 *    Mono 11 025 Hz → Fenster 512 (46 ms), Schritt 128 (≈ 11,6 ms) → Spektrum → 24 Bänder (log. verteilt
 *    40 Hz – 5 kHz, Lautstärke gestaucht) → Anstieg je Band gegenüber 2 Schritten vorher, nur positive Teile
 *    („spectral flux“). Zusätzlich die Bässe allein (für Taktanfänge) und die Lautstärke (für Stille).
 * 2) Bereiche mit Ton (`trackBeats`): leise Stellen trennen die Musik in Abschnitte, jeder wird für sich verfolgt.
 * 3) Tempo: je Sekunde die Autokorrelation der Einsatz-Stärke über 8 s (60–200 BPM, Vorliebe um 120 BPM);
 *    ein Viterbi-Pfad über alle Fenster glättet das Tempo (kleine Änderungen leicht, Sprünge teuer).
 * 4) Beats: dynamische Programmierung (nach D. Ellis, 2007): jeder Beat sitzt auf einem Einsatz und
 *    hält möglichst den Abstand des lokalen Tempos. Danach Feinlage zwischen zwei Schritten (Parabel).
 * 5) Taktanfänge (4/4 angenommen): von je 4 Beats der mit dem stärksten Bass-Einsatz.
 * Stellen ohne regelmäßigen Puls (Sprache, Geräusche) bekommen keine Beats; ebenso kurze (< 2 Takte) oder
 * unruhige Läufe (Abstände schwanken – z. B. Schritte in Spielen).
 */

export const BEAT_SAMPLE_RATE = 11025
const FFT = 512
const HOP = 128
const LAG = 2
const BANDS = 24
const LOW_HZ = 40
const HIGH_HZ = 5000
/** Bänder bis zu dieser Frequenz zählen als „Bass“ (Kick) */
const BASS_HZ = 160
export const BEAT_FPS = BEAT_SAMPLE_RATE / HOP
/** Version des Ergebnisses im Zwischenspeicher – bei Änderungen am Algorithmus erhöhen */
export const BEATS_VERSION = 2
const MIN_BPM = 60
const MAX_BPM = 200

/** Einsatz-Stärke je Schritt (Schritt k = Zeit k / fps). */
export interface OnsetData {
  fps: number
  /** Anstieg über alle Bänder */
  onset: Float32Array
  /** Anstieg nur der Bässe */
  low: Float32Array
  /** Lautstärke in dB (0 = Vollaussteuerung) */
  level: Float32Array
}

export interface BeatResult {
  v: number
  /** typisches Tempo (Median aller Beat-Abstände) in BPM, null = keine Beats */
  tempo: number | null
  /** Beat-Zeiten in Sekunden (Zeit in der Datei), aufsteigend, auf 1 ms gerundet */
  beats: number[]
  /** Indizes in `beats`: Taktanfänge */
  downbeats: number[]
}

// ---------------------------------------------------------------- 1) Einsatz-Stärke

/** Wachsende Float32-Liste ohne große Kopien. */
class FloatList {
  private chunks: Float32Array[] = []
  private cur = new Float32Array(16384)
  private n = 0
  push(v: number): void {
    if (this.n === this.cur.length) {
      this.chunks.push(this.cur)
      this.cur = new Float32Array(this.cur.length)
      this.n = 0
    }
    this.cur[this.n++] = v
  }
  toArray(): Float32Array {
    const out = new Float32Array(this.chunks.length * this.cur.length + this.n)
    let o = 0
    for (const c of this.chunks) {
      out.set(c, o)
      o += c.length
    }
    out.set(this.cur.subarray(0, this.n), o)
    return out
  }
}

/** Einfache Radix-2-FFT (komplex, an Ort und Stelle). */
class Fft {
  private readonly cos: Float64Array
  private readonly sin: Float64Array
  private readonly rev: Uint32Array
  constructor(readonly n: number) {
    this.cos = new Float64Array(n / 2)
    this.sin = new Float64Array(n / 2)
    for (let i = 0; i < n / 2; i++) {
      this.cos[i] = Math.cos((2 * Math.PI * i) / n)
      this.sin[i] = -Math.sin((2 * Math.PI * i) / n)
    }
    this.rev = new Uint32Array(n)
    const bits = Math.log2(n)
    for (let i = 0; i < n; i++) {
      let r = 0
      for (let b = 0; b < bits; b++) r |= ((i >> b) & 1) << (bits - 1 - b)
      this.rev[i] = r
    }
  }
  run(re: Float64Array, im: Float64Array): void {
    const n = this.n
    for (let i = 0; i < n; i++) {
      const j = this.rev[i]
      if (j > i) {
        let t = re[i]
        re[i] = re[j]
        re[j] = t
        t = im[i]
        im[i] = im[j]
        im[j] = t
      }
    }
    for (let size = 2; size <= n; size <<= 1) {
      const half = size >> 1
      const step = n / size
      for (let start = 0; start < n; start += size) {
        for (let k = 0; k < half; k++) {
          const c = this.cos[k * step]
          const s = this.sin[k * step]
          const a = start + k
          const b = a + half
          const tr = re[b] * c - im[b] * s
          const ti = re[b] * s + im[b] * c
          re[b] = re[a] - tr
          im[b] = im[a] - ti
          re[a] += tr
          im[a] += ti
        }
      }
    }
  }
}

/** Bänder als Spektral-Bins [von, bis) – logarithmisch verteilt, jedes mindestens ein Bin breit. */
function bandEdges(sampleRate: number): { from: number[]; to: number[]; bass: number } {
  const binHz = sampleRate / FFT
  const from: number[] = []
  const to: number[] = []
  let prev = Math.max(1, Math.round(LOW_HZ / binHz))
  for (let b = 1; b <= BANDS; b++) {
    const hz = LOW_HZ * (HIGH_HZ / LOW_HZ) ** (b / BANDS)
    const edge = Math.max(prev + 1, Math.round(hz / binHz))
    from.push(prev)
    to.push(Math.min(edge, FFT / 2))
    prev = edge
  }
  const bass = to.filter((t) => t * binHz <= BASS_HZ + binHz / 2).length
  return { from, to, bass: Math.max(1, bass) }
}

/**
 * Sammelt die Einsatz-Stärke aus einem fortlaufenden Ton-Strom (Mono).
 * Schritt k ist um die Zeit k·HOP/sr zentriert (vorne werden FFT/2 Nullen ergänzt).
 */
export class OnsetBuilder {
  private readonly fft = new Fft(FFT)
  private readonly win = new Float64Array(FFT)
  private readonly re = new Float64Array(FFT)
  private readonly im = new Float64Array(FFT)
  private readonly edges: ReturnType<typeof bandEdges>
  private buf = new Float32Array(FFT * 16)
  private len = FFT / 2 // vorne Nullen: der erste Schritt ist um Zeit 0 zentriert
  private history: Float64Array[] = [] // die letzten LAG+1 Band-Werte
  private readonly onset = new FloatList()
  private readonly low = new FloatList()
  private readonly level = new FloatList()
  private carry: number | null = null
  private readonly norm: number

  constructor(readonly sampleRate = BEAT_SAMPLE_RATE) {
    for (let i = 0; i < FFT; i++) this.win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT)
    this.edges = bandEdges(sampleRate)
    this.norm = FFT / 4 // Hann-Fenster: Sinus mit Amplitude 1 → Betrag ≈ FFT/4
  }

  /** Rohe Bytes (s16le, Mono) anhängen. */
  pushBytes(bytes: Uint8Array): void {
    const n = Math.floor((bytes.length + (this.carry !== null ? 1 : 0)) / 2)
    const f = new Float32Array(n)
    let i = 0
    let o = 0
    if (this.carry !== null && bytes.length > 0) {
      f[o++] = toInt16(this.carry | (bytes[0] << 8)) / 32768
      this.carry = null
      i = 1
    }
    for (; i + 1 < bytes.length; i += 2) f[o++] = toInt16(bytes[i] | (bytes[i + 1] << 8)) / 32768
    if (i < bytes.length) this.carry = bytes[i]
    this.pushSamples(f.subarray(0, o))
  }

  /** Samples (−1…1) anhängen. */
  pushSamples(samples: Float32Array): void {
    let at = 0
    while (at < samples.length) {
      const take = Math.min(samples.length - at, this.buf.length - this.len)
      this.buf.set(samples.subarray(at, at + take), this.len)
      this.len += take
      at += take
      this.drain()
    }
  }

  private drain(): void {
    let pos = 0
    while (pos + FFT <= this.len) {
      this.frame(pos)
      pos += HOP
    }
    if (pos > 0) {
      this.buf.copyWithin(0, pos, this.len)
      this.len -= pos
    }
  }

  private frame(pos: number): void {
    const { re, im, win, buf } = this
    let energy = 0
    for (let i = 0; i < FFT; i++) {
      const x = buf[pos + i]
      energy += x * x
      re[i] = x * win[i]
      im[i] = 0
    }
    this.fft.run(re, im)
    const bands = new Float64Array(BANDS)
    const { from, to } = this.edges
    for (let b = 0; b < BANDS; b++) {
      let p = 0
      for (let k = from[b]; k < to[b]; k++) p += re[k] * re[k] + im[k] * im[k]
      // Betrag je Band, gestaucht (laute und leise Stellen ähnlich gewichtet)
      bands[b] = Math.log1p(1000 * Math.sqrt(p / (to[b] - from[b])) / this.norm)
    }
    this.history.push(bands)
    if (this.history.length > LAG + 1) this.history.shift()
    let flux = 0
    let bass = 0
    if (this.history.length === LAG + 1) {
      const old = this.history[0]
      for (let b = 0; b < BANDS; b++) {
        const d = bands[b] - old[b]
        if (d > 0) {
          flux += d
          if (b < this.edges.bass) bass += d
        }
      }
    }
    this.onset.push(flux)
    this.low.push(bass)
    this.level.push(10 * Math.log10(energy / FFT + 1e-12))
  }

  /** Rest verarbeiten (hinten Nullen) und alles zurückgeben. */
  finish(): OnsetData {
    this.pushSamples(new Float32Array(FFT / 2 + HOP))
    return { fps: this.sampleRate / HOP, onset: this.onset.toArray(), low: this.low.toArray(), level: this.level.toArray() }
  }
}

const toInt16 = (v: number): number => (v & 0x8000 ? v - 0x10000 : v)

// ---------------------------------------------------------------- 2) Abschnitte mit Ton

/** Bereiche [von, bis) in Schritten, in denen Ton ist; kurze Pausen (< 1 s) werden überbrückt. */
function activeSegments(level: Float32Array, fps: number): Array<[number, number]> {
  const n = level.length
  if (!n) return []
  const sorted = Float32Array.from(level).sort()
  const loud = sorted[Math.floor(n * 0.95)]
  const thr = Math.max(-60, loud - 40)
  // geglättet über 0,3 s (Höchstwert), damit Lücken zwischen Schlägen nicht als Stille zählen
  const w = Math.round(fps * 0.15)
  const on = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    let m = -Infinity
    for (let j = Math.max(0, i - w); j <= Math.min(n - 1, i + w); j++) if (level[j] > m) m = level[j]
    on[i] = m > thr ? 1 : 0
  }
  const segs: Array<[number, number]> = []
  let i = 0
  while (i < n) {
    if (!on[i]) {
      i++
      continue
    }
    let j = i
    while (j < n && on[j]) j++
    const last = segs[segs.length - 1]
    if (last && i - last[1] < fps * 1) last[1] = j
    else segs.push([i, j])
    i = j
  }
  return segs.filter(([a, b]) => b - a >= fps * 3)
}

// ---------------------------------------------------------------- 3) Tempo

const TEMPO_STEP = 1.0175
const TEMPO_BINS: number[] = []
for (let b = MIN_BPM; b <= MAX_BPM * 1.0001; b *= TEMPO_STEP) TEMPO_BINS.push(b)
/** Vorliebe für Tempi um 120 BPM (log-normal, 1 Oktave breit) */
const PRIOR = TEMPO_BINS.map((bpm) => Math.exp(-0.5 * Math.log2(bpm / 120) ** 2))

/** Lineare Interpolation in einer Liste (fraktionaler Index). */
const lerpAt = (a: Float64Array, x: number): number => {
  const i = Math.floor(x)
  if (i < 0 || i + 1 >= a.length) return 0
  return a[i] + (a[i + 1] - a[i]) * (x - i)
}

/**
 * Lokale Beat-Periode (in Schritten) für jeden Schritt eines Abschnitts + Regelmäßigkeit (0–1) je Schritt.
 */
function localTempo(x: Float32Array, a: number, b: number, fps: number): { period: Float64Array; clarity: Float64Array } {
  const half = Math.round(fps * 4)
  const hop = Math.round(fps)
  const maxLag = Math.ceil((2 * 60 * fps) / MIN_BPM) + 2
  const centers: number[] = []
  for (let c = a + Math.min(half, Math.floor((b - a) / 2)); ; c += hop) {
    centers.push(Math.min(c, b - 1))
    if (c >= b - 1 - Math.min(half, Math.floor((b - a) / 2))) break
  }
  const lags = TEMPO_BINS.map((bpm) => (60 * fps) / bpm)
  const emis: Float64Array[] = []
  const clar: Float64Array[] = []
  const ac = new Float64Array(maxLag + 1)
  for (const c of centers) {
    const s = Math.max(a, c - half)
    const e = Math.min(b, c + half)
    let mean = 0
    for (let i = s; i < e; i++) mean += x[i]
    mean /= Math.max(1, e - s)
    for (let L = 0; L <= maxLag; L++) {
      let sum = 0
      for (let i = s; i + L < e; i++) sum += (x[i] - mean) * (x[i + L] - mean)
      ac[L] = sum
    }
    const zero = ac[0] > 1e-9 ? ac[0] : 1
    const em = new Float64Array(TEMPO_BINS.length)
    const cl = new Float64Array(TEMPO_BINS.length)
    for (let k = 0; k < TEMPO_BINS.length; k++) {
      const r1 = lerpAt(ac, lags[k]) / zero
      const r2 = lerpAt(ac, 2 * lags[k]) / zero
      const score = Math.max(1e-3, r1 + 0.5 * r2)
      cl[k] = Math.max(0, r1)
      em[k] = Math.log(score * PRIOR[k])
    }
    emis.push(em)
    clar.push(cl)
  }
  // Viterbi über die Fenster: Tempo darf sich langsam ändern, Sprünge kosten
  const K = TEMPO_BINS.length
  const W = centers.length
  const back: Int16Array[] = []
  let score = Float64Array.from(emis[0])
  for (let w = 1; w < W; w++) {
    const next = new Float64Array(K)
    const bk = new Int16Array(K)
    for (let k = 0; k < K; k++) {
      let best = -Infinity
      let arg = k
      for (let j = Math.max(0, k - 25); j <= Math.min(K - 1, k + 25); j++) {
        const v = score[j] - 0.02 * (k - j) * (k - j)
        if (v > best) {
          best = v
          arg = j
        }
      }
      next[k] = best + emis[w][k]
      bk[k] = arg
    }
    back.push(bk)
    score = next
  }
  const path = new Int16Array(W)
  let kBest = 0
  for (let k = 1; k < K; k++) if (score[k] > score[kBest]) kBest = k
  path[W - 1] = kBest
  for (let w = W - 1; w > 0; w--) path[w - 1] = back[w - 1][path[w]]
  // je Schritt: Periode und Regelmäßigkeit zwischen den Fenstermitten interpoliert
  const period = new Float64Array(b - a)
  const clarity = new Float64Array(b - a)
  let w = 0
  for (let i = a; i < b; i++) {
    while (w + 1 < W && centers[w + 1] <= i) w++
    const w2 = Math.min(W - 1, w + 1)
    const f = w2 === w || i <= centers[w] ? 0 : Math.min(1, (i - centers[w]) / (centers[w2] - centers[w]))
    const l1 = Math.log(lags[path[w]])
    const l2 = Math.log(lags[path[w2]])
    period[i - a] = Math.exp(l1 + (l2 - l1) * f)
    clarity[i - a] = clar[w][path[w]] * (1 - f) + clar[w2][path[w2]] * f
  }
  return { period, clarity }
}

// ---------------------------------------------------------------- 4) Beats

const TIGHTNESS = 100
/** Mindest-Regelmäßigkeit, ab der eine Stelle als Musik mit Beat gilt */
const MIN_CLARITY = 0.25

/** Beats (Schritt-Indizes, fraktional) eines Abschnitts. */
function trackSegment(x: Float32Array, a: number, b: number, fps: number): number[] {
  const { period, clarity } = localTempo(x, a, b, fps)
  const n = b - a
  // lokale Stärke: leicht geglättet (symmetrisch → keine Verschiebung)
  const ls = new Float64Array(n)
  const k5 = [1, 4, 6, 4, 1]
  for (let i = 0; i < n; i++) {
    let s = 0
    let wsum = 0
    for (let d = -2; d <= 2; d++) {
      const j = i + d
      if (j < 0 || j >= n) continue
      s += x[a + j] * k5[d + 2]
      wsum += k5[d + 2]
    }
    ls[i] = s / wsum
  }
  const cum = new Float64Array(n)
  const link = new Int32Array(n).fill(-1)
  for (let i = 0; i < n; i++) {
    const P = period[i]
    const lo = Math.max(0, i - Math.round(2 * P))
    const hi = i - Math.round(P / 2)
    let best = -Infinity
    let arg = -1
    for (let j = lo; j <= hi; j++) {
      const r = Math.log((i - j) / P)
      const v = cum[j] - TIGHTNESS * r * r
      if (v > best) {
        best = v
        arg = j
      }
    }
    cum[i] = ls[i] + (arg >= 0 && best > 0 ? best : 0)
    link[i] = arg >= 0 && best > 0 ? arg : -1
  }
  // letzter Beat: bester Wert im letzten Beat-Abstand
  const lastP = Math.round(period[n - 1])
  let end = n - 1
  for (let i = Math.max(0, n - lastP); i < n; i++) if (cum[i] > cum[end]) end = i
  const frames: number[] = []
  for (let i = end; i >= 0; i = link[i]) frames.push(i)
  frames.reverse()
  // schwache Beats am Anfang/Ende abschneiden (Ein-/Ausklingen)
  const strength = frames.map((i) => ls[i])
  const rms = Math.sqrt(strength.reduce((s, v) => s + v * v, 0) / Math.max(1, strength.length))
  let s = 0
  let e = frames.length
  while (s < e && strength[s] < 0.5 * rms) s++
  while (e > s && strength[e - 1] < 0.5 * rms) e--
  const out: number[] = []
  for (const i of frames.slice(s, e)) {
    if (clarity[i] < MIN_CLARITY) continue
    // Feinlage: Parabel durch den stärksten Einsatz in der Nähe
    let m = a + i
    for (const j of [a + i - 1, a + i + 1]) if (j >= a && j < b && x[j] > x[m]) m = j
    let delta = 0
    if (m > a && m < b - 1) {
      const y0 = x[m - 1]
      const y1 = x[m]
      const y2 = x[m + 1]
      const den = y0 - 2 * y1 + y2
      if (den < 0) delta = Math.max(-0.5, Math.min(0.5, (0.5 * (y0 - y2)) / den))
    }
    out.push(m + delta)
  }
  return out
}

/** Einsatz-Stärke je Abschnitt auf gleiche Größenordnung bringen (laute/leise Musik gleich behandelt). */
function normalize(onset: Float32Array, fps: number): Float32Array {
  const n = onset.length
  const out = new Float32Array(n)
  const half = Math.round(fps * 4)
  // gleitender Mittelwert der Quadrate über 8 s (Präfixsummen)
  const pre = new Float64Array(n + 1)
  for (let i = 0; i < n; i++) pre[i + 1] = pre[i] + onset[i] * onset[i]
  for (let i = 0; i < n; i++) {
    const s = Math.max(0, i - half)
    const e = Math.min(n, i + half)
    const rms = Math.sqrt((pre[e] - pre[s]) / Math.max(1, e - s))
    out[i] = rms > 1e-6 ? onset[i] / rms : 0
  }
  return out
}

/** Mindestlänge eines Laufs von Beats (2 Takte) – kürzere sind meist zufällig regelmäßige Geräusche */
const MIN_RUN = 8
/** Höchste Unruhe der Abstände (Median, relativ) – Musik bleibt weit darunter, Schritte/Sprache nicht */
const MAX_WOBBLE = 0.04

/** Wie unruhig sind die Abstände? Je Beat: Abweichung vom Mittel der Nachbar-Abstände (relativ), davon der Median. */
function wobble(run: number[]): number {
  const g = run.slice(1).map((t, i) => t - run[i])
  const v: number[] = []
  for (let i = 1; i + 1 < g.length; i++) v.push(Math.abs(g[i] - (g[i - 1] + g[i + 1]) / 2) / g[i])
  v.sort((p, q) => p - q)
  return v.length ? v[Math.floor(v.length / 2)] : 1
}

/** Verzögerung der Einsatz-Stärke gegenüber dem tatsächlichen Anschlag (aus Tests mit Klicks ermittelt) */
const LATENCY = -0.003

/** Aus der Einsatz-Stärke die Beats, Taktanfänge und das Tempo bestimmen. */
export function trackBeats(data: OnsetData): BeatResult {
  const { fps } = data
  const x = normalize(data.onset, fps)
  const beats: number[] = []
  const downbeats: number[] = []
  for (const [a, b] of activeSegments(data.level, fps)) {
    const frames = trackSegment(x, a, b, fps)
    // in zusammenhängende Läufe teilen (Lücke = ausgelassene Beats an unregelmäßigen Stellen)
    let run: number[] = []
    const flush = (): void => {
      if (run.length < MIN_RUN || wobble(run) > MAX_WOBBLE) {
        run = []
        return
      }
      const base = beats.length
      for (const f of run) beats.push(Math.max(0, Math.round((f / fps - LATENCY) * 1000) / 1000))
      {
        // Taktanfang: Phase mit dem stärksten Bass-Einsatz
        const score = [0, 0, 0, 0]
        const count = [0, 0, 0, 0]
        run.forEach((f, i) => {
          const c = Math.round(f)
          let v = 0
          for (let d = -1; d <= 1; d++) v = Math.max(v, data.low[c + d] ?? 0)
          score[i % 4] += v
          count[i % 4]++
        })
        let phase = 0
        for (let k = 1; k < 4; k++) if (score[k] / Math.max(1, count[k]) > score[phase] / Math.max(1, count[phase])) phase = k
        for (let i = phase; i < run.length; i += 4) downbeats.push(base + i)
      }
      run = []
    }
    for (const f of frames) {
      const prev = run[run.length - 1]
      if (prev !== undefined && f - prev > (1.6 * 60 * fps) / MIN_BPM) flush()
      else if (prev !== undefined && run.length >= 2 && f - prev > 1.6 * (prev - run[run.length - 2])) flush()
      run.push(f)
    }
    flush()
  }
  const gaps: number[] = []
  for (let i = 1; i < beats.length; i++) {
    const d = beats[i] - beats[i - 1]
    if (d > 0 && d < 60 / MIN_BPM + 0.05) gaps.push(d)
  }
  gaps.sort((p, q) => p - q)
  const tempo = gaps.length ? Math.round((60 / gaps[Math.floor(gaps.length / 2)]) * 10) / 10 : null
  return { v: BEATS_VERSION, tempo, beats, downbeats }
}

/** Ganze Analyse für Samples im Speicher (Tests, kurze Stücke). */
export function detectBeats(samples: Float32Array, sampleRate = BEAT_SAMPLE_RATE): BeatResult {
  const b = new OnsetBuilder(sampleRate)
  b.pushSamples(samples)
  return trackBeats(b.finish())
}
