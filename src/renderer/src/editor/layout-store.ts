import { create } from 'zustand'
import { allSectionsOpenForTests } from '../ui/Section'
import { LAYOUT_PRESETS, sanitizeSizes, type LayoutPresetId, type PanelSizes } from '@shared/layout'

/**
 * Aufteilung des Editors (gemerkt im Fenster-Speicher, gilt für alle Projekte) und der Hinweis
 * „Alles lässt sich verschieben“, der nur beim ersten Mal kommt.
 */
const KEY = 'veyra.layout'
const TIP_KEY = 'veyra.layout-tip-seen'

function load(): PanelSizes {
  try {
    return sanitizeSizes(JSON.parse(localStorage.getItem(KEY) ?? 'null'))
  } catch {
    return sanitizeSizes(null)
  }
}

export type InspectorTab = 'bild' | 'effekte' | 'ton' | 'tempo'

export const useLayout = create<{
  sizes: PanelSizes
  dragging: keyof PanelSizes | null
  tip: boolean
  /** gewählter Reiter der Eigenschaften (Bild / Ton / Tempo) */
  inspectorTab: InspectorTab
  /** automatische Tests: alle Eigenschaften untereinander statt in Reitern (die Prüfungen finden so jeden Regler) */
  allInspectorTabs: boolean
  /** Timeline-Animationen (automatische Tests: aus, damit Pixel-Prüfungen sofort den Endstand sehen) */
  animations: boolean
  /** Zeitpunkt, an dem „Lücken schließen“ zuletzt nachgerückt hat (Knopf blitzt auf) */
  gapFlash: number
}>(() => ({
  sizes: load(),
  dragging: null,
  tip: localStorage.getItem(TIP_KEY) !== '1',
  inspectorTab: 'bild',
  allInspectorTabs: false,
  animations: true,
  gapFlash: 0
}))

/** Automatische Tests teilen sich den Fenster-Speicher mit dem echten Programm → dort nichts merken */
let persist = true
const save = (s: PanelSizes): void => {
  if (persist) localStorage.setItem(KEY, JSON.stringify(s))
}

export function setPanel(which: keyof PanelSizes, v: number, dragging = true): void {
  const sizes = { ...useLayout.getState().sizes, [which]: v }
  useLayout.setState({ sizes, dragging: dragging ? which : null })
  if (!dragging) save(sizes)
}

export function endDrag(): void {
  useLayout.setState({ dragging: null })
  save(useLayout.getState().sizes)
}

export function applyPreset(id: LayoutPresetId): void {
  const p = LAYOUT_PRESETS.find((x) => x.id === id)
  if (!p) return
  useLayout.setState({ sizes: { ...p.sizes }, dragging: null })
  save(p.sizes)
  closeTip()
}

export function closeTip(): void {
  if (!useLayout.getState().tip) return
  useLayout.setState({ tip: false })
  if (persist) localStorage.setItem(TIP_KEY, '1')
}

/** Automatische Tests: Hinweis nicht zeigen, mit der Standard-Aufteilung arbeiten (gespeichert wird nichts) */
export function layoutForTests(): void {
  persist = false
  useLayout.setState({ tip: false, sizes: { ...LAYOUT_PRESETS[0].sizes }, dragging: null, allInspectorTabs: true, animations: false })
  allSectionsOpenForTests()
}
