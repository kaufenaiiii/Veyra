import { ensureWords } from './caption-words'
import { DEFAULT_TEXT_STYLE, DEFAULT_TRANSFORM, sanitizeHighlight, sanitizeStyle, sanitizeTransform } from './text'
import { clampEffects, getTrack } from './timeline'
import type { AnimationRef, CaptionHighlight, Project, TextClip, TextStyle, Transform } from './types'
import { tx } from '../i18n'

/**
 * Aussehen von Untertiteln: Stil-Vorlagen und „auf alle Untertitel anwenden“.
 * Eigene Gestaltung (nichts aus anderen Programmen übernommen); nur mitgelieferte OFL-Schriften.
 */

/** Alles, was das Aussehen eines Untertitels ausmacht (ohne Text und Zeiten). */
export interface CaptionLook {
  style: TextStyle
  transform: Transform
  highlight: CaptionHighlight | null
  animIn: AnimationRef | null
  animOut: AnimationRef | null
  animLoop: AnimationRef | null
}

/** Grundaussehen neuer Untertitel: weiß, fett, schwarze Kontur, unten im Bild. */
export const CAPTION_STYLE: Partial<TextStyle> = {
  size: 64,
  weight: 700,
  color: '#ffffff',
  stroke: { color: '#000000', width: 6 },
  shadow: { color: '#000000', opacity: 0.6, blur: 10, x: 0, y: 3 }
}
export const CAPTION_TRANSFORM: Partial<Transform> = { y: 0.85 }

export interface CaptionPreset {
  id: string
  name: string
  style: Partial<TextStyle>
  transform?: Partial<Transform>
  highlight: CaptionHighlight | null
}

const black = (width: number): TextStyle['stroke'] => ({ color: '#000000', width })
const soft: TextStyle['shadow'] = { color: '#000000', opacity: 0.55, blur: 12, x: 0, y: 4 }

export const CAPTION_PRESETS: readonly CaptionPreset[] = [
  { id: 'klassisch', name: tx('Klassisch'), style: {}, highlight: null },
  {
    id: 'box',
    name: tx('Mit Kasten'),
    style: { size: 56, weight: 600, stroke: null, shadow: null, box: { color: '#000000', opacity: 0.65, padding: 14, radius: 10 } },
    highlight: null
  },
  { id: 'karaoke', name: tx('Karaoke'), style: { weight: 800 }, highlight: { mode: 'karaoke', color: '#ffd60a' } },
  { id: 'gelb', name: tx('Wort in Gelb'), style: { weight: 800, size: 70, uppercase: true }, highlight: { mode: 'color', color: '#ffd60a' } },
  { id: 'wortkasten', name: tx('Wort-Kasten'), style: { weight: 800, size: 68, uppercase: true, stroke: null, shadow: soft }, highlight: { mode: 'box', color: '#8b5cf6' } },
  { id: 'neon', name: tx('Neon-Grün'), style: { font: 'Anton', weight: 400, size: 84, uppercase: true, stroke: black(7) }, highlight: { mode: 'color', color: '#39ff14' } },
  {
    id: 'wortfuerwort',
    name: tx('Wort für Wort'),
    style: { font: 'Bangers', weight: 400, size: 104, uppercase: true, letterSpacing: 2, stroke: black(8) },
    transform: { y: 0.72 },
    highlight: { mode: 'reveal', color: '#ffffff' }
  },
  { id: 'schlicht', name: tx('Schlicht'), style: { weight: 500, size: 50, stroke: null, shadow: { color: '#000000', opacity: 0.85, blur: 14, x: 0, y: 2 } }, highlight: null }
]

export const DEFAULT_CAPTION_PRESET = 'klassisch'

/** Aussehen einer Vorlage (vollständig, geprüft). */
export function presetLook(id: string): CaptionLook {
  const p = CAPTION_PRESETS.find((x) => x.id === id) ?? CAPTION_PRESETS[0]
  return {
    style: sanitizeStyle({ ...DEFAULT_TEXT_STYLE, ...CAPTION_STYLE, ...p.style }),
    transform: sanitizeTransform({ ...DEFAULT_TRANSFORM, ...CAPTION_TRANSFORM, ...p.transform }),
    highlight: sanitizeHighlight(p.highlight),
    animIn: null,
    animOut: null,
    animLoop: null
  }
}

export function lookOf(c: TextClip): CaptionLook {
  return { style: c.style, transform: c.transform, highlight: c.highlight ?? null, animIn: c.animIn, animOut: c.animOut, animLoop: c.animLoop }
}

/** Gehört dieses Aussehen zu einer Vorlage? (für die Markierung in der Auswahl) */
export function presetOf(look: CaptionLook): string | null {
  const key = (l: CaptionLook): string => JSON.stringify([l.style, l.transform, l.highlight])
  const k = key(look)
  return CAPTION_PRESETS.find((p) => key(presetLook(p.id)) === k)?.id ?? null
}

/** Aussehen auf einen Untertitel übertragen (Text, Zeiten und Wörter bleiben). */
export function withLook(c: TextClip, look: CaptionLook): TextClip {
  return clampEffects({
    ...c,
    style: look.style,
    transform: look.transform,
    highlight: look.highlight,
    animIn: look.animIn,
    animOut: look.animOut,
    animLoop: look.animLoop,
    // Hervorhebung braucht Wort-Zeiten (von Hand getippte Untertitel: gleichmäßig verteilt)
    ...(look.highlight && !c.words ? { words: ensureWords(c) } : {})
  })
}

/** Aussehen auf ALLE Untertitel übertragen (nicht gesperrte Untertitel-Spuren). Ein Befehl. */
export function applyCaptionLook(p: Project, look: CaptionLook): Project {
  const ok = new Set(p.tracks.filter((t) => t.kind === 'caption' && !t.locked).map((t) => t.id))
  let changed = false
  const clips = p.clips.map((c) => {
    if (c.type !== 'text' || !ok.has(c.trackId) || !getTrack(p, c.trackId)) return c
    changed = true
    return withLook(c, look)
  })
  return changed ? { ...p, clips } : p
}
