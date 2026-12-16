import { tx } from './i18n'
/**
 * Aufteilung des Editors: Breite der Bibliothek (links), der Eigenschaften (rechts) und Höhe der
 * Timeline. Bereiche lassen sich an unsichtbaren Griffen ziehen; zieht man einen Seitenbereich
 * weit genug zu, verschwindet er (0) und lässt sich am Rand wieder aufziehen.
 */
export interface PanelSizes {
  left: number
  right: number
  tl: number
}

export type LayoutPresetId = 'standard' | 'preview' | 'timeline' | 'focus'

export const LAYOUT_PRESETS: readonly { id: LayoutPresetId; name: string; hint: string; sizes: PanelSizes }[] = [
  { id: 'standard', name: tx('Standard'), hint: tx('Alles gut sichtbar'), sizes: { left: 300, right: 300, tl: 330 } },
  { id: 'preview', name: tx('Große Vorschau'), hint: tx('Mehr Platz fürs Bild'), sizes: { left: 280, right: 270, tl: 220 } },
  { id: 'timeline', name: tx('Große Timeline'), hint: tx('Zum genauen Schneiden'), sizes: { left: 280, right: 280, tl: 460 } },
  { id: 'focus', name: tx('Fokus'), hint: tx('Nur Vorschau und Timeline'), sizes: { left: 0, right: 0, tl: 300 } }
]

export const PANEL_LIMITS = {
  left: { min: 220, max: 560 },
  right: { min: 240, max: 520 },
  tl: { min: 160, max: 900 }
} as const

/** Platz, der für die Vorschau mindestens bleibt (Breite und Höhe) */
export const MIN_PREVIEW = { width: 320, height: 180 }

/**
 * Größe beim Ziehen begrenzen. Seitenbereiche: unter der halben Mindestbreite → zu (0),
 * sonst zwischen Mindest- und Höchstbreite. available = Platz, den der Bereich höchstens haben darf.
 */
export function clampPanel(which: keyof PanelSizes, v: number, available = Infinity): number {
  const lim = PANEL_LIMITS[which]
  const max = Math.max(lim.min, Math.min(lim.max, available))
  if (which !== 'tl' && v < lim.min / 2) return 0
  return Math.round(Math.min(max, Math.max(lim.min, v)))
}

/** Gespeicherte Werte prüfen (kaputt oder fehlend → Standard) */
export function sanitizeSizes(raw: unknown): PanelSizes {
  const d = LAYOUT_PRESETS[0].sizes
  const v = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const num = (x: unknown, k: keyof PanelSizes): number => (typeof x === 'number' && Number.isFinite(x) ? clampPanel(k, x) : d[k])
  return { left: num(v['left'], 'left'), right: num(v['right'], 'right'), tl: num(v['tl'], 'tl') }
}

/** Welche Vorlage passt genau zu diesen Größen? (für die Markierung im Layout-Menü) */
export function presetOf(s: PanelSizes): LayoutPresetId | null {
  return LAYOUT_PRESETS.find((p) => p.sizes.left === s.left && p.sizes.right === s.right && p.sizes.tl === s.tl)?.id ?? null
}
