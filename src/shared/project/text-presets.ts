import { createTextClip, sanitizeStyle, sanitizeTransform } from './text'
import type { TextClip, TextStyle, Transform } from './types'
import { t, tx } from '../i18n'

/**
 * Text-Vorlagen für die Bibliothek. Eigene Gestaltung (nichts aus anderen Programmen übernommen);
 * Schriften: nur mitgelieferte OFL-Schriften (siehe docs/LIZENZEN.md).
 */
export interface TextPreset {
  id: string
  name: string
  text: string
  style: Partial<TextStyle>
  transform?: Partial<Transform>
}

const softShadow = { color: '#000000', opacity: 0.5, blur: 10, x: 0, y: 4 }

export const TEXT_PRESETS: readonly TextPreset[] = [
  { id: 'standard', name: tx('Standard'), text: tx('Dein Text'), style: {} },
  {
    id: 'titel',
    name: tx('Großer Titel'),
    text: tx('Titel'),
    style: { font: 'Anton', weight: 400, size: 190, uppercase: true, shadow: { color: '#000000', opacity: 0.6, blur: 18, x: 0, y: 6 } }
  },
  { id: 'gelb', name: tx('Gelb mit Kontur'), text: tx('Wow!'), style: { weight: 900, size: 150, color: '#ffd60a', stroke: { color: '#000000', width: 9 }, shadow: softShadow } },
  {
    id: 'untertitel',
    name: tx('Untertitel'),
    text: tx('So sieht ein Untertitel aus'),
    style: { size: 56, weight: 600, shadow: null, box: { color: '#000000', opacity: 0.65, padding: 16, radius: 10 } },
    transform: { y: 0.86 }
  },
  {
    id: 'neon',
    name: tx('Neon'),
    text: tx('Neon'),
    style: { font: 'Bebas Neue', weight: 400, size: 220, color: '#ff4fd8', gradient: { color: '#4fd1ff', angle: 0 }, shadow: { color: '#ff4fd8', opacity: 0.9, blur: 34, x: 0, y: 0 } }
  },
  {
    id: 'comic',
    name: tx('Comic'),
    text: tx('Boom!'),
    style: { font: 'Bangers', weight: 400, size: 180, uppercase: true, letterSpacing: 4, stroke: { color: '#e63946', width: 10 }, shadow: { color: '#000000', opacity: 0.85, blur: 0, x: 9, y: 9 } }
  },
  {
    id: 'schlagzeile',
    name: tx('Schlagzeile'),
    text: tx('Eilmeldung'),
    style: { font: 'Oswald', weight: 700, size: 88, uppercase: true, letterSpacing: 6, shadow: null, box: { color: '#e63946', opacity: 1, padding: 18, radius: 0 } }
  },
  {
    id: 'bauchbinde',
    name: tx('Bauchbinde'),
    text: tx('Dein Name\nKanal oder Thema'),
    style: { size: 52, weight: 700, align: 'left', shadow: null, box: { color: '#15151c', opacity: 0.85, padding: 22, radius: 6 } },
    transform: { x: 0.2, y: 0.82 }
  },
  { id: 'handschrift', name: tx('Handschrift'), text: tx('Danke fürs Zuschauen'), style: { font: 'Caveat', weight: 700, size: 130, shadow: softShadow } },
  {
    id: 'verspielt',
    name: tx('Verspielt'),
    text: tx('Hallo!'),
    style: { font: 'Pacifico', weight: 400, size: 140, color: '#ffffff', gradient: { color: '#ffb703', angle: 90 }, stroke: { color: '#3a0ca3', width: 6 }, shadow: null }
  },
  {
    id: 'elegant',
    name: tx('Elegant'),
    text: tx('Kapitel 1'),
    style: { font: 'Playfair Display', weight: 700, italic: true, size: 130, shadow: { color: '#000000', opacity: 0.5, blur: 12, x: 0, y: 3 } }
  },
  {
    id: 'minimal',
    name: tx('Minimal'),
    text: tx('klein und dezent'),
    style: { size: 46, weight: 500, letterSpacing: 2, shadow: { color: '#000000', opacity: 0.45, blur: 6, x: 0, y: 2 } },
    transform: { y: 0.9 }
  }
]

export function getPreset(id: string): TextPreset {
  return TEXT_PRESETS.find((p) => p.id === id) ?? TEXT_PRESETS[0]
}

/** Neuer Text-Clip aus einer Vorlage (Werte werden wie beim Bearbeiten geprüft und begrenzt). */
export function textFromPreset(preset: TextPreset, trackId: string, start: number): TextClip {
  const clip = createTextClip(trackId, start, t(preset.text))
  return {
    ...clip,
    style: sanitizeStyle({ ...clip.style, ...preset.style }),
    transform: sanitizeTransform({ ...clip.transform, ...preset.transform })
  }
}
