import { create } from 'zustand'
import type { BeatsPer } from '@shared/project/beat-sync'
import { closeSilenceTool } from './silence-tool'

/** Zustand des Werkzeugs „Auf den Beat“ (rechts statt der Eigenschaften): offen?, wie viele Beats je Clip. */
export const useBeatTool = create<{ open: boolean; per: BeatsPer }>(() => ({ open: false, per: 2 }))

export function openBeatTool(): void {
  closeSilenceTool()
  useBeatTool.setState({ open: true })
}
export const closeBeatTool = (): void => useBeatTool.setState({ open: false })
