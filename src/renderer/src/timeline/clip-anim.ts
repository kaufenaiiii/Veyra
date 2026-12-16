import type { Clip } from '@shared/project/types'

/**
 * Was hat sich zwischen zwei Ständen der Timeline geändert? Grundlage für die Animationen:
 * verschobene Clips gleiten an ihren neuen Platz, neue/geteilte Clips blitzen kurz auf,
 * gelöschte blenden aus. `ripple` = es wurde gelöscht und dahinter ist etwas nachgerückt.
 */
export interface ClipDiff {
  /** Clip-Id → alter Start (Sekunden); nur Clips, die auf derselben Spur geblieben sind */
  moved: Map<string, number>
  /** neu oder in der Länge geändert bei gleichem Start (z. B. beide Hälften nach dem Teilen) */
  flash: string[]
  removed: Clip[]
  ripple: boolean
}

/** Mehr Änderungen animieren wir nicht (z. B. Projekt geladen, Stille in einer 3-h-Aufnahme entfernt) */
export const MAX_ANIMATED = 200

export function diffClips(prev: readonly Clip[], next: readonly Clip[]): ClipDiff | null {
  if (prev === next) return null
  const old = new Map(prev.map((c) => [c.id, c]))
  const now = new Set(next.map((c) => c.id))
  const moved = new Map<string, number>()
  const flash: string[] = []
  for (const c of next) {
    const o = old.get(c.id)
    if (!o) {
      flash.push(c.id)
      continue
    }
    if (o === c) continue
    if (o.trackId === c.trackId && Math.abs(o.start - c.start) > 1e-6) moved.set(c.id, o.start)
    else if (Math.abs(o.start - c.start) <= 1e-6 && Math.abs(o.duration - c.duration) > 1e-6) flash.push(c.id)
  }
  const removed = prev.filter((c) => !now.has(c.id))
  if (moved.size + flash.length + removed.length === 0) return null
  // anderes Projekt geöffnet: nichts gemeinsam → nicht animieren
  if (prev.length && next.length && !next.some((c) => old.has(c.id))) return null
  if (moved.size + flash.length + removed.length > MAX_ANIMATED) return null
  const ripple = removed.length > 0 && [...moved].some(([id, from]) => {
    const c = next.find((x) => x.id === id)!
    return c.start < from
  })
  return { moved, flash, removed, ripple }
}

/** weiche Kurve wie im Entwurf (schnell los, sanft auslaufen) */
export const easeOut = (t: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3)
