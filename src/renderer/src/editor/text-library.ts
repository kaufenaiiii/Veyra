import { create } from 'zustand'
import { insertTextClip } from '@shared/project/text'
import { textFromPreset, type TextPreset } from '@shared/project/text-presets'
import { useEditor } from './store'
import { t } from '../i18n'

/**
 * Zustand der linken Bibliothek: welcher Reiter, über welcher Text-Vorlage bzw. welchem Effekt
 * die Maus gerade ist (→ Probeansicht im Vorschaubild, nicht im Projekt).
 */
export const useLibrary = create<{ tab: 'media' | 'text' | 'captions' | 'effects' | 'transitions'; hoverPreset: TextPreset | null; hoverEffect: string | null }>(() => ({
  tab: 'media',
  hoverPreset: null,
  hoverEffect: null
}))

export const TEXT_DRAG_TYPE = 'application/x-veyra-text'

/** Welche Vorlage gerade gezogen wird (dataTransfer ist während dragover nicht lesbar). */
export let draggedTextPreset: TextPreset | null = null
export function setDraggedTextPreset(p: TextPreset | null): void {
  draggedTextPreset = p
}

/**
 * Text aus einer Vorlage einfügen (ein Rückgängig-Schritt) und auswählen.
 * Ohne Angaben: am Abspielkopf auf der obersten freien Textspur (wird bei Bedarf angelegt).
 */
export function addTextFromPreset(preset: TextPreset, trackId = '', time?: number): string {
  const s = useEditor.getState()
  const clip = textFromPreset(preset, trackId, time ?? s.playhead)
  s.exec({ label: t('Text einfügen ({name})', { name: t(preset.name) }), run: (p) => insertTextClip(p, clip) })
  s.select([clip.id])
  useLibrary.setState({ hoverPreset: null })
  return clip.id
}
