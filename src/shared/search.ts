/**
 * Suche „Was möchtest du tun?“ (Strg+K): findet Befehle über ihren Namen und Stichwörter.
 * Groß/klein, Umlaute (ä = a = ae) und kleine Tippfehler („untertitl“) sind egal.
 */

export interface SearchEntry {
  id: string
  label: string
  /** weitere Wörter, unter denen man den Befehl findet (z. B. „tiktok“ für Hochkant) */
  words?: string
  /** Rang in den Vorschlägen bei leerem Suchfeld (1 = ganz oben); fehlt = kein Vorschlag */
  suggest?: number
}

/** Kleinbuchstaben, ohne Akzente, ä/ae → a, ß → ss, Satzzeichen → Leerzeichen */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/ä|ae/g, 'a')
    .replace(/ö|oe/g, 'o')
    .replace(/ü|ue/g, 'u')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9:]+/g, ' ')
    .trim()
}

/** Höchstens ein Buchstabe anders/zu viel/zu wenig? (für Tippfehler) */
function nearly(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  const rest = (x: string, y: string): boolean => x === y
  return rest(a.slice(i + 1), b.slice(i + 1)) || rest(a.slice(i + 1), b.slice(i)) || rest(a.slice(i), b.slice(i + 1))
}

/** Wie gut passt ein Suchwort zu den Wörtern? 0 = gar nicht, TYPO = nur mit Tippfehler */
const TYPO = 1
function wordScore(q: string, label: string[], extra: string[]): number {
  let best = 0
  for (const w of label) {
    if (w === q) best = Math.max(best, 6)
    else if (w.startsWith(q)) best = Math.max(best, 4)
    else if (q.length >= 3 && w.includes(q)) best = Math.max(best, 2)
  }
  for (const w of extra) {
    if (w.startsWith(q)) best = Math.max(best, 3)
    else if (q.length >= 3 && w.includes(q)) best = Math.max(best, 1.5)
  }
  if (best === 0 && q.length >= 4) {
    // Tippfehler: Anfang eines Wortes in gleicher Länge vergleichen
    for (const w of [...label, ...extra]) if (nearly(q, w.slice(0, q.length)) || nearly(q, w)) return TYPO
  }
  return best
}

/**
 * Passende Einträge, die besten zuerst. Jedes Suchwort muss irgendwo passen.
 * Treffer nur dank Tippfehler-Toleranz zählen nur, wenn nichts genau passt („stille“ ≠ „Stile“).
 * Leeres Suchfeld → die Vorschläge (`suggest`).
 */
export function searchEntries<T extends SearchEntry>(entries: readonly T[], query: string, limit = 8): T[] {
  const words = normalize(query).split(' ').filter(Boolean)
  if (!words.length)
    return entries
      .filter((e) => e.suggest !== undefined)
      .sort((a, b) => a.suggest! - b.suggest!)
      .slice(0, limit)
  const whole = words.join(' ')
  const scored: { e: T; score: number; i: number; typo: boolean }[] = []
  entries.forEach((e, i) => {
    const labelN = normalize(e.label)
    const label = labelN.split(' ')
    const extra = normalize(e.words ?? '').split(' ').filter(Boolean)
    let score = 0
    let typo = false
    for (const q of words) {
      const s = wordScore(q, label, extra)
      if (!s) return
      if (s === TYPO) typo = true
      score += s
    }
    if (labelN.startsWith(whole)) score += 5
    scored.push({ e, score, i, typo })
  })
  const exact = scored.filter((x) => !x.typo)
  return (exact.length ? exact : scored)
    .sort((a, b) => b.score - a.score || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.e)
}
