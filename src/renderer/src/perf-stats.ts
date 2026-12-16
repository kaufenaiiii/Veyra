/**
 * Zähler für die Leistungs-Messung (kosten fast nichts; werden nur von Tests gelesen).
 */

/** Oberfläche: wann die App-Komponente zum ersten Mal da war (performance.now() der Seite) */
export const uiStats = { appMountedAt: 0 }

/** Standbild der Vorschau (Scrubben/Springen/Pause) */
export const previewStats = {
  stills: 0,
  /** Abspielkopf-Zeit des zuletzt gezeichneten Standbilds */
  lastStillTime: -1,
  /** wann es gezeichnet wurde (performance.now()) */
  lastStillAt: 0
}

/** Zeichnen der Timeline (Lineal + Spuren) */
export const timelineStats = { draws: 0, drawMs: 0, maxDrawMs: 0 }

export function resetStats<T extends Record<string, number>>(o: T): void {
  for (const k of Object.keys(o)) (o as Record<string, number>)[k] = 0
}
