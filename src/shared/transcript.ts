import type { MediaClip, Project } from './project/types'
import { sourceLength, timelineAt } from './project/speed'

/**
 * Transkript = erkannte Wörter mit Zeiten (in Sekunden der Quelldatei).
 *
 * Erkannt wird in festen 5-Minuten-Abschnitten der Datei (mit 3 s Überlappung, damit kein Wort
 * an der Grenze zerschnitten wird). Jeder Abschnitt wird einzeln zwischengespeichert:
 * abgebrochene Erkennung macht später dort weiter, und nur benutzte Teile der Datei werden erkannt.
 */

export interface Word {
  text: string
  /** Sekunden in der Quelldatei (bzw. auf der Timeline nach `wordsOnTimeline`) */
  start: number
  end: number
  /** Sicherheit der Erkennung 0…1 (kleinster Wert der Wortteile) */
  p: number
  /** letztes Wort eines von whisper erkannten Satzes/Abschnitts */
  brk?: boolean
}

export const CHUNK_SECONDS = 300
export const CHUNK_OVERLAP = 3

export interface Chunk {
  index: number
  /** Bereich, dessen Wörter dieser Abschnitt liefert */
  start: number
  end: number
  /** tatsächlich ausgeschnittener Ton (mit Überlappung) */
  from: number
  to: number
}

export function chunkAt(index: number, duration: number): Chunk {
  const start = index * CHUNK_SECONDS
  const end = Math.min(duration, start + CHUNK_SECONDS)
  return { index, start, end, from: Math.max(0, start - CHUNK_OVERLAP), to: Math.min(duration, end + CHUNK_OVERLAP) }
}

/** Überlappende/angrenzende Bereiche zusammenfassen und sortieren. */
export function mergeRanges(ranges: readonly (readonly [number, number])[]): [number, number][] {
  const sorted = ranges.filter(([a, b]) => b > a).map(([a, b]): [number, number] => [a, b]).sort((x, y) => x[0] - y[0])
  const out: [number, number][] = []
  for (const r of sorted) {
    const last = out[out.length - 1]
    if (last && r[0] <= last[1] + 1e-6) last[1] = Math.max(last[1], r[1])
    else out.push(r)
  }
  return out
}

/** Abschnitte, die für diese Bereiche der Datei erkannt werden müssen. */
export function chunksFor(duration: number, ranges: readonly (readonly [number, number])[]): Chunk[] {
  const idx = new Set<number>()
  for (const [a, b] of mergeRanges(ranges)) {
    const first = Math.max(0, Math.floor(a / CHUNK_SECONDS))
    const last = Math.floor(Math.max(a, Math.min(b, duration) - 1e-6) / CHUNK_SECONDS)
    for (let i = first; i <= last; i++) if (i * CHUNK_SECONDS < duration) idx.add(i)
  }
  return [...idx].sort((x, y) => x - y).map((i) => chunkAt(i, duration))
}

// ---------------------------------------------------------------- whisper.cpp-Ausgabe lesen

/**
 * Bei eingeschalteter Pausen-Erkennung schneidet whisper.cpp Pausen heraus. Satz-Zeiten rechnet es
 * zurück, Wort-Zeiten aber nicht. Die Zuordnung steht im Log: „vad_segment_info: orig_start … vad_start …“.
 */
export interface VadSegment {
  origStart: number
  origEnd: number
  vadStart: number
  vadEnd: number
}

export function parseVadSegments(log: string): VadSegment[] {
  const re = /vad_segment_info: orig_start: ([\d.]+), orig_end: ([\d.]+), vad_start: ([\d.]+), vad_end: ([\d.]+)/g
  const out: VadSegment[] = []
  let m: RegExpExecArray | null
  while ((m = re.exec(log))) out.push({ origStart: +m[1], origEnd: +m[2], vadStart: +m[3], vadEnd: +m[4] })
  return out
}

/** Zeit im gekürzten Ton → Zeit im Original. */
export function mapVadTime(t: number, segs: readonly VadSegment[]): number {
  if (!segs.length) return t
  let i = -1
  while (i + 1 < segs.length && segs[i + 1].vadStart <= t + 1e-6) i++
  if (i < 0) return segs[0].origStart - (segs[0].vadStart - t)
  const r = segs[i].origStart + (t - segs[i].vadStart)
  // in der eingefügten Mini-Pause zwischen zwei Abschnitten: nicht in den nächsten hineinrechnen
  return i + 1 < segs.length ? Math.min(r, segs[i + 1].origStart) : r
}

interface WhisperToken {
  text?: unknown
  p?: unknown
  t_dtw?: unknown
  offsets?: { from?: unknown }
}
interface WhisperSegment {
  text?: unknown
  offsets?: { from?: unknown; to?: unknown }
  tokens?: unknown
}

const isSpecial = (text: string): boolean => /^\[_[A-Z]+_?\d*\]$/.test(text.trim()) || text.startsWith('[_')

/** Geschätzte Sprechdauer eines Worts (für das Ende, wenn keine Folge-Zeit da ist). */
const spokenLength = (text: string): number => Math.min(1.2, Math.max(0.3, 0.25 + 0.06 * text.length))

/**
 * Liest die JSON-Ausgabe von whisper-cli (-ojf, mit -dtw für genaue Wort-Zeiten).
 * `offset` = Startzeit des ausgeschnittenen Tons in der Quelldatei.
 */
export function parseWhisperJson(json: unknown, vad: readonly VadSegment[], offset: number): Word[] {
  const segs = (json as { transcription?: unknown })?.transcription
  if (!Array.isArray(segs)) throw new Error('Unerwartete Ausgabe von whisper.cpp (keine "transcription")')
  const words: Word[] = []
  for (const seg of segs as WhisperSegment[]) {
    const tokens = Array.isArray(seg.tokens) ? (seg.tokens as WhisperToken[]) : []
    const segWords: Word[] = []
    for (const tok of tokens) {
      const text = typeof tok.text === 'string' ? tok.text : ''
      if (!text || isSpecial(text)) continue
      const dtw = typeof tok.t_dtw === 'number' && tok.t_dtw >= 0 ? tok.t_dtw / 100 : null
      const off = typeof tok.offsets?.from === 'number' ? tok.offsets.from / 1000 : 0
      const time = mapVadTime(dtw ?? off, vad) + offset
      const p = typeof tok.p === 'number' ? tok.p : 1
      const cur = segWords[segWords.length - 1]
      if (!cur || /^\s/.test(text)) segWords.push({ text: text.trim(), start: time, end: time, p })
      else {
        cur.text += text
        cur.p = Math.min(cur.p, p)
      }
    }
    // Falls Wortteile kaputte Zeichen ergeben: Wörter aus dem (immer sauberen) Satztext nehmen
    const segText = typeof seg.text === 'string' ? seg.text.trim().split(/\s+/).filter(Boolean) : []
    if (segWords.some((w) => w.text.includes('�')) && segText.length === segWords.length) segWords.forEach((w, i) => (w.text = segText[i]))
    const real = segWords.filter((w) => w.text)
    if (real.length) real[real.length - 1].brk = true
    words.push(...real)
  }
  return finishWords(cleanWords(words))
}

/** Geräusch-Hinweise wie „[Musik]“, „(lacht)“ oder „*Applaus*“ entfernen. */
export function cleanWords(words: readonly Word[]): Word[] {
  const out: Word[] = []
  let skipUntil: string | null = null
  // entferntes Wort war Satzende → das Satzende wandert zum Wort davor
  const drop = (w: Word): void => {
    if (w.brk && out.length) out[out.length - 1].brk = true
  }
  for (const w of words) {
    const t = w.text
    if (skipUntil) {
      if (t.includes(skipUntil)) skipUntil = null
      drop(w)
      continue
    }
    if (/^\[.*\]\W*$/.test(t) || /^\(.*\)\W*$/.test(t) || /^\*.+\*\W*$/.test(t) || /^[♪♫]+$/.test(t)) {
      drop(w)
      continue
    }
    if ((t.startsWith('[') || t.startsWith('(') || t.startsWith('*')) && t.length > 1) {
      skipUntil = t[0] === '[' ? ']' : t[0] === '(' ? ')' : '*'
      drop(w)
      continue
    }
    out.push({ ...w })
  }
  return out
}

/** Reihenfolge erzwingen und Wort-Enden setzen (bis zum nächsten Wort, höchstens geschätzte Sprechdauer nach einer Pause). */
export function finishWords(words: Word[]): Word[] {
  for (let i = 1; i < words.length; i++) words[i].start = Math.max(words[i].start, words[i - 1].start)
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    const next = words[i + 1]
    const est = w.start + spokenLength(w.text)
    const end = !next ? est : w.brk ? Math.min(next.start, est) : Math.min(next.start, w.start + 1.5)
    w.end = Math.max(w.start + 0.05, end)
  }
  return words
}

/** Nur die Wörter, die zum Abschnitt gehören (Überlappung wird an den Nachbarn abgegeben). */
export function wordsInChunk(words: readonly Word[], chunk: Chunk): Word[] {
  return words.filter((w) => w.start >= chunk.start && w.start < chunk.end)
}

/** Wörter zu Zeilen (Sätze von whisper) – für die Ergebnisliste. */
export interface Line {
  start: number
  end: number
  text: string
}
export function wordsToLines(words: readonly Word[]): Line[] {
  const out: Line[] = []
  let cur: Word[] = []
  const flush = (): void => {
    if (cur.length) out.push({ start: cur[0].start, end: cur[cur.length - 1].end, text: cur.map((w) => w.text).join(' ') })
    cur = []
  }
  for (const w of words) {
    // große Pause = neue Zeile, auch ohne Satzende
    if (cur.length && w.start - cur[cur.length - 1].end > 1.5) flush()
    cur.push(w)
    if (w.brk) flush()
  }
  flush()
  return out
}

// ---------------------------------------------------------------- Timeline

/** Hörbare Medien-Clips (Datei mit Ton, Spur nicht stumm, Lautstärke > 0). */
function audibleClips(p: Project): MediaClip[] {
  const media = new Map(p.media.map((m) => [m.id, m]))
  const tracks = new Map(p.tracks.map((t) => [t.id, t]))
  return p.clips.filter((c): c is MediaClip => {
    if (c.type !== 'media' || c.volume <= 0) return false
    const t = tracks.get(c.trackId)
    const m = media.get(c.mediaId)
    return !!t && !t.muted && (t.kind === 'video' || t.kind === 'audio') && !!m && m.kind !== 'image' && m.hasAudio
  })
}

export interface AudioSource {
  mediaId: string
  path: string
  duration: number
  /** benutzte Bereiche der Datei (Sekunden), zusammengefasst */
  ranges: [number, number][]
}

/** Welche Dateien (und welche Teile davon) erkannt werden müssen. */
export function audioSources(p: Project): AudioSource[] {
  const byMedia = new Map<string, [number, number][]>()
  for (const c of audibleClips(p)) {
    const list = byMedia.get(c.mediaId) ?? []
    list.push([c.sourceIn, c.sourceIn + sourceLength(c)])
    byMedia.set(c.mediaId, list)
  }
  return [...byMedia].map(([mediaId, ranges]) => {
    const m = p.media.find((x) => x.id === mediaId)!
    return { mediaId, path: m.path, duration: m.duration, ranges: mergeRanges(ranges) }
  })
}

/**
 * Wörter aus den Dateien auf die Timeline legen (über Anfang/Ausschnitt jedes Clips).
 * Liegt derselbe Ton doppelt übereinander (z. B. zwei Spuren mit derselben Datei), bleibt er einmal.
 */
export function wordsOnTimeline(p: Project, byMedia: Readonly<Record<string, readonly Word[]>>): Word[] {
  const out: Word[] = []
  for (const c of audibleClips(p)) {
    const words = byMedia[c.mediaId]
    if (!words) continue
    const a = c.sourceIn
    const b = c.sourceIn + sourceLength(c)
    // Wörter sind nach Zeit sortiert → erstes passendes Wort per Binärsuche (wichtig bei vielen Schnitten)
    let lo = 0
    let hi = words.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (words[mid].start < a) lo = mid + 1
      else hi = mid
    }
    for (let i = lo; i < words.length && words[i].start < b; i++) {
      const w = words[i]
      out.push({ ...w, start: timelineAt(c, w.start), end: timelineAt(c, Math.min(w.end, b)) })
    }
  }
  out.sort((x, y) => x.start - y.start)
  return out.filter((w, i) => !out.slice(Math.max(0, i - 3), i).some((o) => o.text === w.text && Math.abs(o.start - w.start) < 0.05))
}
