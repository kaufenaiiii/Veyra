/** Wörter auf n Zeilen verteilen, möglichst gleich lang (nach Zeichen). */
export function balanceLines(words: readonly string[], n: number): string {
  const total = words.reduce((a, w) => a + w.length + 1, -1)
  const lines: string[][] = [[]]
  let len = 0
  words.forEach((w, i) => {
    const line = lines[lines.length - 1]
    const left = words.length - i // noch zu verteilende Wörter (inkl. diesem)
    const linesLeft = n - lines.length
    if (line.length && linesLeft > 0 && (len + 1 + w.length / 2 > (total / n) * lines.length || left <= linesLeft)) {
      lines.push([w])
    } else line.push(w)
    len += w.length + 1
  })
  return lines.map((l) => l.join(' ')).join('\n')
}
