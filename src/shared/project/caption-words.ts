import type { CaptionWord, HighlightMode, TextClip } from './types'

/**
 * Wörter eines Untertitels ↔ sein Text. Regel: Wort i gehört zum i-ten durch Leerraum
 * getrennten Stück des Texts. Wird der Text geändert, ordnen wir die Zeiten neu zu
 * (unveränderte Wörter behalten ihre Zeit, neue bekommen Zeiten dazwischen).
 * Reine Funktionen, ohne Abhängigkeit zu timeline.ts (die nutzt `wordsPiece`).
 */

export interface Token {
  text: string
  /** Leerraum danach (Leerzeichen oder Zeilenumbruch) */
  sep: string
  /** Position im Text */
  at: number
}

export function tokenize(text: string): Token[] {
  const out: Token[] = []
  const re = /(\S+)(\s*)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) out.push({ text: m[1], sep: m[2], at: m.index })
  return out
}

/** Stücke wieder zu Text zusammensetzen (Zeilenumbrüche bleiben, Leerraum am Ende fällt weg). */
export function joinTokens(tokens: readonly Token[]): string {
  return tokens.map((t, i) => t.text + (i < tokens.length - 1 ? t.sep || ' ' : '')).join('')
}

/** Vergleichsform: klein, ohne Satzzeichen („Hallo,“ = „hallo“). */
const norm = (s: string): string => s.toLocaleLowerCase('de-DE').replace(/[^\p{L}\p{N}]+/gu, '')

/** Wörter gleichmäßig (nach Buchstabenzahl) auf [from, to] verteilen. */
function spread(texts: readonly string[], from: number, to: number): CaptionWord[] {
  const weights = texts.map((t) => Math.max(1, t.length))
  const total = weights.reduce((a, b) => a + b, 0)
  let t = from
  return texts.map((text, i) => {
    const len = ((to - from) * weights[i]) / total
    const w = { text, start: t, end: t + len }
    t += len
    return w
  })
}

/**
 * Zeiten für einen neuen Text: gleiche Wörter (in gleicher Reihenfolge, per LCS) behalten ihre Zeit,
 * neue/geänderte Wörter werden zwischen die Nachbarn verteilt. `span` = Inhaltsbereich des Clips
 * (für Wörter ganz vorne/hinten und wenn es noch keine Zeiten gibt).
 */
export function alignWords(old: readonly CaptionWord[], text: string, span: { start: number; end: number }): CaptionWord[] {
  const toks = tokenize(text).map((t) => t.text)
  if (!toks.length) return []
  const a = old.map((w) => norm(w.text))
  const b = toks.map(norm)
  // LCS-Tabelle (Untertitel sind kurz → klein)
  const n = a.length
  const m = b.length
  const L: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = a[i] && a[i] === b[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const match = new Array<number>(m).fill(-1)
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[i] && a[i] === b[j]) {
      match[j] = i
      i++
      j++
    } else if (L[i + 1][j] >= L[i][j + 1]) i++
    else j++
  }
  // Ersetzte Wörter (z. B. Tippfehler korrigiert): stehen zwischen zwei bekannten Wörtern gleich viele
  // neue wie alte, übernimmt jedes neue die Zeit des alten an seiner Stelle
  for (let j = 0; j < m; ) {
    if (match[j] >= 0) {
      j++
      continue
    }
    let k = j
    while (k < m && match[k] < 0) k++
    const p = j > 0 ? match[j - 1] : -1
    const q = k < m ? match[k] : n
    if (k - j === q - p - 1) for (let i = 0; i < k - j; i++) match[j + i] = p + 1 + i
    j = k
  }

  const out: CaptionWord[] = []
  for (let j = 0; j < m; ) {
    if (match[j] >= 0) {
      const o = old[match[j]]
      out.push({ text: toks[j], start: o.start, end: o.end })
      j++
      continue
    }
    // Lauf neuer Wörter j..k-1 zwischen dem vorigen und dem nächsten bekannten Wort
    let k = j
    while (k < m && match[k] < 0) k++
    const prev = j > 0 ? out[j - 1] : null
    const next = k < m ? old[match[k]] : null
    const need = 0.25 * (k - j)
    let from = prev ? prev.end : next ? Math.min(span.start, next.start - need) : span.start
    const to = next ? next.start : Math.max(span.end, from + need)
    if (prev && to - from < 0.05 * (k - j)) {
      // kein Platz (Wörter direkt aneinander) → hintere Hälfte des vorigen Worts abgeben
      from = prev.start + (prev.end - prev.start) / 2
      out[j - 1] = { ...prev, end: from }
    }
    out.push(...spread(toks.slice(j, k), from, Math.max(from, to)))
    j = k
  }
  return out
}

/** Sorgt dafür, dass ein Untertitel zu jedem Wort im Text eine Zeit hat. */
export function ensureWords(c: TextClip): CaptionWord[] {
  const n = tokenize(c.text).length
  if (c.words && c.words.length === n) return c.words
  return alignWords(c.words ?? [], c.text, { start: c.sourceIn, end: c.sourceIn + c.duration })
}

/**
 * Teilstück eines Untertitels (Inhaltszeit [s0, s1)): ein Wort gehört dorthin, wo seine Mitte liegt.
 * An einer nicht geschnittenen Kante bleiben auch Wörter außerhalb (z. B. nach Trimmen) erhalten.
 */
export function wordsPiece(c: TextClip, s0: number, s1: number, cutFront: boolean, cutBack: boolean): Pick<TextClip, 'text' | 'words'> {
  if (!c.words) return { text: c.text, words: undefined }
  const toks = tokenize(c.text)
  const words = toks.length === c.words.length ? c.words : ensureWords(c)
  const keep: number[] = []
  words.forEach((w, i) => {
    const mid = (w.start + w.end) / 2
    if ((!cutFront || mid >= s0) && (!cutBack || mid < s1)) keep.push(i)
  })
  return { text: joinTokens(keep.map((i) => toks[i])), words: keep.map((i) => words[i]) }
}

/** Letztes Wort, das zur Inhaltszeit `ct` schon begonnen hat (−1 = noch keins). Wörter sind nach Zeit sortiert. */
export function activeWordIndex(words: readonly CaptionWord[], ct: number): number {
  let lo = 0
  let hi = words.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (words[mid].start <= ct + 1e-6) {
      found = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return found
}

export interface HighlightState {
  mode: HighlightMode
  color: string
  /** gerade gesprochenes Wort (−1 = noch keins); bleibt bis zum nächsten Wort hervorgehoben */
  index: number
}

/** Hervorhebung eines Untertitels zum Timeline-Zeitpunkt t (null = keine). */
export function highlightAt(clip: TextClip, t: number): HighlightState | null {
  const h = clip.highlight
  const words = clip.words
  if (!h || !words?.length) return null
  return { mode: h.mode, color: h.color, index: activeWordIndex(words, clip.sourceIn + (t - clip.start)) }
}

/** Index des Worts, vor dem bei Cursor-Position `caret` im Text geteilt wird (0 / Anzahl = nicht möglich). */
export function wordIndexAtCaret(text: string, caret: number): number {
  return tokenize(text).filter((t) => t.at + t.text.length <= caret).length
}
