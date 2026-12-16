import { create } from 'zustand'
import { DEFAULT_SILENCE, type SilenceSettings, type TimeRange } from '@shared/project/silence'

/**
 * Zustand des Werkzeugs „Stille entfernen“: offen?, Einstellungen, geplante Schnitte.
 * Die geplanten Schnitte zeichnet die Timeline rot ein, solange das Werkzeug offen ist.
 */
interface SilenceTool {
  open: boolean
  settings: SilenceSettings
  onlyRange: boolean
  ranges: TimeRange[]
  /** Medien, deren Tonwelle noch fehlt */
  missing: string[]
}

export const useSilenceTool = create<SilenceTool>(() => ({
  open: false,
  settings: DEFAULT_SILENCE,
  onlyRange: false,
  ranges: [],
  missing: []
}))

export const openSilenceTool = (): void => useSilenceTool.setState({ open: true })
export const closeSilenceTool = (): void => useSilenceTool.setState({ open: false, ranges: [] })
