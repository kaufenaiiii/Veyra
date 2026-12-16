import { snapToFrame } from '../time'
import type { Word } from '../transcript'
import { DEFAULT_CAPTION_PRESET, presetLook, withLook, type CaptionLook } from './caption-styles'
import { ensureWords, joinTokens, tokenize } from './caption-words'
import { newId } from './factory'
import { createTextClip } from './text'
import { addTrackWithId, clampEffects, clipEnd, clipsOnTrack, getClip, getTrack, trimClipEnd, trimClipStart } from './timeline'
import type { Project, TextClip } from './types'
import { tx } from '../i18n'

/**
 * Untertitel = Text-Clips auf einer Untertitel-Spur, mit Wörtern + Zeiten (`TextClip.words`).
 * Hier: aus erkannten Wörtern Untertitel bauen und sie bearbeiten (Teilen, Zusammenfügen, Zeiten).
 * Alles reine Funktionen → jede Änderung ist ein Befehl mit Rückgängig.
 */

export const CAPTION_LENGTHS = {
  short: { name: tx('Kurz (1–3 Wörter)'), maxChars: 16, maxDuration: 2.5 },
  medium: { name: tx('Mittel'), maxChars: 32, maxDuration: 4.5 },
  long: { name: tx('Lang (ganze Sätze)'), maxChars: 42, maxDuration: 6 }
} as const
export type CaptionLength = keyof typeof CAPTION_LENGTHS

/** Ab dieser Pause zwischen zwei Wörtern beginnt immer ein neuer Untertitel. */
const MAX_GAP = 0.6
/** So lange bleibt ein Untertitel nach dem letzten Wort noch stehen (wenn Platz ist). */
const HOLD = 0.15
/** Kürzeste Anzeigedauer (wenn Platz ist). */
const MIN_SHOW = 0.5

export interface CaptionGroup {
  start: number
  end: number
  words: Word[]
}

const charCount = (ws: readonly Word[]): number => ws.reduce((n, w) => n + w.text.length, 0) + Math.max(0, ws.length - 1)
const endsSentence = (w: Word): boolean => !!w.brk || /[.!?…]["»«“”')]*$/.test(w.text)
const endsClause = (w: Word): boolean => /[,;:–]["»«“”')]*$/.test(w.text)

/**
 * Zu langen Satz in k möglichst gleich lange Teile zerlegen (statt ein einzelnes Wort übrig zu lassen);
 * Teilen nach einem Komma wird bevorzugt. Jeder Teil höchstens maxChars Zeichen / maxDuration Sekunden.
 */
function balance(phrase: readonly Word[], maxChars: number, maxDuration: number): Word[][] {
  const n = phrase.length
  const fits = (i: number, j: number): boolean => j - i === 1 || (charCount(phrase.slice(i, j)) <= maxChars && phrase[j - 1].end - phrase[i].start <= maxDuration)
  if (fits(0, n)) return [[...phrase]]
  const total = charCount(phrase)
  const dur = phrase[n - 1].end - phrase[0].start
  for (let k = Math.max(2, Math.ceil(total / maxChars), Math.ceil(dur / maxDuration)); k <= n; k++) {
    const target = total / k
    const bonus = (target * 0.5) ** 2
    // dp[p][j] = kleinste Kosten für die ersten j Wörter in p Teilen
    const dp = Array.from({ length: k + 1 }, () => new Array<number>(n + 1).fill(Infinity))
    const from = Array.from({ length: k + 1 }, () => new Array<number>(n + 1).fill(-1))
    dp[0][0] = 0
    for (let p = 1; p <= k; p++)
      for (let j = p; j <= n; j++)
        for (let i = p - 1; i < j; i++) {
          if (dp[p - 1][i] === Infinity || !fits(i, j)) continue
          const c = charCount(phrase.slice(i, j))
          const cost = dp[p - 1][i] + (c - target) ** 2 - (j < n && endsClause(phrase[j - 1]) ? bonus : 0)
          if (cost < dp[p][j]) {
            dp[p][j] = cost
            from[p][j] = i
          }
        }
    if (dp[k][n] === Infinity) continue
    const parts: Word[][] = []
    for (let p = k, j = n; p > 0; p--) {
      const i = from[p][j]
      parts.unshift(phrase.slice(i, j))
      j = i
    }
    return parts
  }
  return phrase.map((w) => [w])
}

/** Wörter (Timeline-Zeit) zu Untertiteln gruppieren: an Satzenden und Pausen, zu Langes ausgewogen geteilt. */
export function groupWords(words: readonly Word[], length: CaptionLength = 'medium'): CaptionGroup[] {
  const { maxChars, maxDuration } = CAPTION_LENGTHS[length]
  // 1) feste Grenzen: Satzende, längere Pause
  const phrases: Word[][] = []
  let cur: Word[] = []
  for (const w of words) {
    const last = cur[cur.length - 1]
    if (last && (endsSentence(last) || w.start - last.end > MAX_GAP)) {
      phrases.push(cur)
      cur = []
    }
    cur.push(w)
  }
  if (cur.length) phrases.push(cur)
  // 2) zu lange Sätze ausgewogen teilen
  const groups = phrases.flatMap((ph) => balance(ph, maxChars, maxDuration))
  return groups.map((g, i) => {
    const next = groups[i + 1]?.[0]
    const limit = next ? next.start : Infinity
    const start = g[0].start
    let end = Math.min(g[g.length - 1].end + HOLD, limit)
    if (end - start < MIN_SHOW) end = Math.min(start + MIN_SHOW, limit)
    return { start, end, words: g }
  })
}

const r3 = (t: number): number => Math.round(t * 1000) / 1000

/** Untertitel-Clips aus Gruppen bauen (auf ganze Bilder gerundet, ohne Überlappung) – mit dem Aussehen `look`. */
export function captionClips(groups: readonly CaptionGroup[], trackId: string, fps: number, look: CaptionLook = presetLook(DEFAULT_CAPTION_PRESET)): TextClip[] {
  const out: TextClip[] = []
  let prevEnd = 0
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i]
    const start = Math.max(snapToFrame(g.start, fps), prevEnd)
    const nextStart = groups[i + 1] ? snapToFrame(groups[i + 1].start, fps) : Infinity
    const end = Math.min(Math.max(snapToFrame(g.end, fps), start + 1 / fps), Math.max(nextStart, start + 1 / fps))
    const text = g.words.map((w) => w.text).join(' ')
    const clip = withLook(createTextClip(trackId, start, text, {}, end - start), look)
    clip.words = g.words.map((w) => ({ text: w.text, start: r3(w.start - start), end: r3(w.end - start) }))
    out.push(clip)
    prevEnd = end
  }
  return out
}

/** Erste nicht gesperrte Untertitel-Spur (oder null). */
export function captionTrackId(p: Project): string | null {
  return p.tracks.find((t) => t.kind === 'caption' && !t.locked)?.id ?? null
}

/** Alle Untertitel (Text-Clips auf Untertitel-Spuren), nach Zeit sortiert. */
export function allCaptions(p: Project): TextClip[] {
  const ids = new Set(p.tracks.filter((t) => t.kind === 'caption').map((t) => t.id))
  return p.clips.filter((c): c is TextClip => c.type === 'text' && ids.has(c.trackId)).sort((a, b) => a.start - b.start)
}

/**
 * Untertitel auf die Timeline legen. Was auf der Ziel-Spur schon liegt, wird ersetzt.
 * Gibt es keine (freie) Untertitel-Spur, entsteht eine.
 */
export function placeCaptions(p: Project, groups: readonly CaptionGroup[], look?: CaptionLook): { project: Project; trackId: string; count: number } {
  let project = p
  let trackId = captionTrackId(p)
  if (!trackId) {
    const added = addTrackWithId(p, 'caption')
    project = added.project
    trackId = added.trackId
  }
  const clips = captionClips(groups, trackId, p.settings.fps, look)
  project = { ...project, clips: [...project.clips.filter((c) => c.trackId !== trackId), ...clips] }
  return { project, trackId, count: clips.length }
}

function editable(p: Project, id: string): TextClip | null {
  const c = getClip(p, id)
  if (!c || c.type !== 'text' || (getTrack(p, c.trackId)?.locked ?? true)) return null
  return c
}

/** Untertitel vor dem Wort `index` teilen; die Zeit ergibt sich aus dem Wort (sonst nach Textlänge). */
export function splitCaption(p: Project, id: string, index: number): Project {
  const c = editable(p, id)
  if (!c) return p
  const toks = tokenize(c.text)
  if (index <= 0 || index >= toks.length) return p
  const words = ensureWords(c)
  const fr = 1 / p.settings.fps
  const end = clipEnd(c)
  if (end - c.start < 2 * fr - 1e-9) return p
  const at = Math.min(Math.max(snapToFrame(c.start + (words[index].start - c.sourceIn), p.settings.fps), c.start + fr), end - fr)
  const left: TextClip = clampEffects({ ...c, duration: at - c.start, text: joinTokens(toks.slice(0, index)), words: words.slice(0, index), animOut: null })
  const right: TextClip = clampEffects({
    ...c,
    id: newId(),
    start: at,
    duration: end - at,
    sourceIn: c.sourceIn + (at - c.start),
    text: joinTokens(toks.slice(index)),
    words: words.slice(index),
    animIn: null
  })
  return { ...p, clips: p.clips.flatMap((x) => (x.id === id ? [left, right] : [x])) }
}

/** Den nächsten Untertitel derselben Spur anhängen (Lücke dazwischen wird mit gefüllt). */
export function mergeCaptionWithNext(p: Project, id: string): Project {
  const c = editable(p, id)
  if (!c) return p
  const n = clipsOnTrack(p, c.trackId, [id]).find((x) => x.start >= clipEnd(c) - 1e-6)
  if (!n || n.type !== 'text') return p
  const withWords = !!(c.words || n.words)
  // Wörter des zweiten in die Inhaltszeit des ersten umrechnen
  const shift = n.start - n.sourceIn - (c.start - c.sourceIn)
  const merged: TextClip = clampEffects({
    ...c,
    duration: clipEnd(n) - c.start,
    text: `${c.text.trimEnd()} ${n.text.trimStart()}`.trim(),
    animOut: n.animOut,
    ...(withWords ? { words: [...ensureWords(c), ...ensureWords(n).map((w) => ({ ...w, start: w.start + shift, end: w.end + shift }))] } : {})
  })
  return { ...p, clips: p.clips.filter((x) => x.id !== n.id).map((x) => (x.id === id ? merged : x)) }
}

/** Anfang und Ende setzen (stößt an die Nachbarn an; Wörter bleiben beim Ton). */
export function setCaptionTimes(p: Project, id: string, start: number, end: number): Project {
  if (!editable(p, id)) return p
  // erst die Kante, die sich vom Nachbarn wegbewegt – so blockiert die alte Länge nicht
  const c = getClip(p, id)!
  return start < c.start ? trimClipEnd(trimClipStart(p, id, start), id, end) : trimClipStart(trimClipEnd(p, id, end), id, start)
}
