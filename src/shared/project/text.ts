import { alignWords } from './caption-words'
import { newId } from './factory'
import { addClip, addTrackWithId, clampEffects, clipEnd, clipsOnTrack, getClip, getTrack, isTextTrack } from './timeline'
import { DEFAULT_TRANSFORM, type AnimationRef, type CaptionHighlight, type HighlightMode, type Project, type TextClip, type TextStyle, type Transform } from './types'

/**
 * Text-Clips: Standardwerte, Anlegen und Bearbeiten (reine Funktionen, wie timeline.ts).
 */

/** Schrift, die immer da ist (wird mitgeliefert). */
export const DEFAULT_FONT = 'Montserrat'

export const DEFAULT_TEXT_STYLE: TextStyle = {
  font: DEFAULT_FONT,
  weight: 700,
  italic: false,
  size: 96,
  color: '#ffffff',
  gradient: null,
  align: 'center',
  lineHeight: 1.15,
  letterSpacing: 0,
  uppercase: false,
  stroke: null,
  shadow: { color: '#000000', opacity: 0.5, blur: 8, x: 0, y: 4 },
  box: null
}

export { DEFAULT_TRANSFORM }

/** Standardlänge eines neuen Textes in Sekunden. */
export const DEFAULT_TEXT_DURATION = 3

/** Grenzen für Eingaben (alles andere wird darauf begrenzt). */
export const TEXT_LIMITS = {
  size: [8, 600],
  weight: [100, 900],
  lineHeight: [0.6, 3],
  letterSpacing: [-50, 200],
  strokeWidth: [0, 60],
  shadowBlur: [0, 100],
  shadowOffset: [-200, 200],
  boxPadding: [0, 200],
  boxRadius: [0, 200],
  scale: [0.05, 20],
  position: [-1, 2]
} as const

export function createTextClip(
  trackId: string,
  start: number,
  text = 'Text',
  style: Partial<TextStyle> = {},
  duration = DEFAULT_TEXT_DURATION
): TextClip {
  return {
    type: 'text',
    id: newId(),
    trackId,
    start,
    duration,
    sourceIn: 0,
    text,
    style: { ...DEFAULT_TEXT_STYLE, ...style },
    transform: { ...DEFAULT_TRANSFORM },
    animIn: null,
    animOut: null,
    animLoop: null
  }
}

/**
 * Fügt einen Text-Clip ein. Auf der angegebenen Textspur landet er an der nächsten freien Stelle.
 * Ist keine (gültige, nicht gesperrte) Textspur angegeben, wird die oberste Spur der Art `kind`
 * genommen, auf der zu dieser Zeit Platz ist – gibt es keine, entsteht eine neue.
 * Der Clip behält seine ID (zum Auswählen danach).
 */
export function insertTextClip(p: Project, clip: TextClip, kind: 'text' | 'caption' = 'text'): Project {
  const wanted = getTrack(p, clip.trackId)
  let trackId: string | null = null
  if (wanted && isTextTrack(wanted.kind) && !wanted.locked) trackId = wanted.id
  else trackId = freeTextTrack(p, clip.start, clip.duration, kind)
  let project = p
  if (!trackId) {
    const added = addTrackWithId(p, kind)
    project = added.project
    trackId = added.trackId
  }
  return addClip(project, { ...clip, trackId })
}

/** Oberste nicht gesperrte Spur der Art `kind`, auf der [start, start+duration) frei ist – sonst null. */
export function freeTextTrack(p: Project, start: number, duration: number, kind: 'text' | 'caption' = 'text'): string | null {
  const end = start + duration
  const free = p.tracks.find(
    (t) => t.kind === kind && !t.locked && clipsOnTrack(p, t.id).every((c) => clipEnd(c) <= start + 1e-6 || c.start >= end - 1e-6)
  )
  return free?.id ?? null
}

/**
 * Einrasten beim Verschieben im Vorschaubild: liegt der Mittelpunkt nahe der Bildmitte
 * (Abstand < threshold, relativ zur Bildgröße), springt er genau dorthin.
 */
export function snapTextPosition(x: number, y: number, threshold = 0.012): { x: number; y: number; snapX: boolean; snapY: boolean } {
  const snapX = Math.abs(x - 0.5) < threshold
  const snapY = Math.abs(y - 0.5) < threshold
  return { x: snapX ? 0.5 : x, y: snapY ? 0.5 : y, snapX, snapY }
}

const clamp = (v: number, [lo, hi]: readonly [number, number]): number => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo))
const isColor = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c)

/** Begrenzt alle Werte eines Stils auf gültige Bereiche (ungültige Farben → alter Wert). */
export function sanitizeStyle(s: TextStyle, fallback: TextStyle = DEFAULT_TEXT_STYLE): TextStyle {
  const L = TEXT_LIMITS
  return {
    font: s.font || fallback.font,
    weight: Math.round(clamp(s.weight, L.weight) / 100) * 100,
    italic: !!s.italic,
    size: clamp(s.size, L.size),
    color: isColor(s.color) ? s.color : fallback.color,
    gradient: s.gradient ? { color: isColor(s.gradient.color) ? s.gradient.color : '#000000', angle: ((s.gradient.angle % 360) + 360) % 360 } : null,
    align: s.align === 'left' || s.align === 'right' ? s.align : 'center',
    lineHeight: clamp(s.lineHeight, L.lineHeight),
    letterSpacing: clamp(s.letterSpacing, L.letterSpacing),
    uppercase: !!s.uppercase,
    stroke: s.stroke ? { color: isColor(s.stroke.color) ? s.stroke.color : '#000000', width: clamp(s.stroke.width, L.strokeWidth) } : null,
    shadow: s.shadow
      ? {
          color: isColor(s.shadow.color) ? s.shadow.color : '#000000',
          opacity: clamp(s.shadow.opacity, [0, 1]),
          blur: clamp(s.shadow.blur, L.shadowBlur),
          x: clamp(s.shadow.x, L.shadowOffset),
          y: clamp(s.shadow.y, L.shadowOffset)
        }
      : null,
    box: s.box
      ? {
          color: isColor(s.box.color) ? s.box.color : '#000000',
          opacity: clamp(s.box.opacity, [0, 1]),
          padding: clamp(s.box.padding, L.boxPadding),
          radius: clamp(s.box.radius, L.boxRadius)
        }
      : null
  }
}

export function sanitizeTransform(t: Transform): Transform {
  return {
    x: clamp(t.x, TEXT_LIMITS.position),
    y: clamp(t.y, TEXT_LIMITS.position),
    scale: clamp(t.scale, TEXT_LIMITS.scale),
    rotation: Number.isFinite(t.rotation) ? Math.max(-3600, Math.min(3600, t.rotation)) : 0,
    opacity: clamp(t.opacity, [0, 1])
  }
}

export const HIGHLIGHT_MODES: readonly HighlightMode[] = ['color', 'karaoke', 'box', 'reveal']

/** Hervorhebung prüfen: unbekannte Art → aus, ungültige Farbe → Gelb. */
export function sanitizeHighlight(h: CaptionHighlight | null | undefined): CaptionHighlight | null {
  if (!h || !HIGHLIGHT_MODES.includes(h.mode)) return null
  return { mode: h.mode, color: isColor(h.color) ? h.color.toLowerCase() : '#ffd60a' }
}

export interface TextPatch {
  /** nur Untertitel */
  highlight?: CaptionHighlight | null
  text?: string
  style?: Partial<TextStyle>
  transform?: Partial<Transform>
  animIn?: AnimationRef | null
  animOut?: AnimationRef | null
  animLoop?: AnimationRef | null
}

/** Ändert Text, Stil, Lage oder Animationen eines Text-Clips (ein Befehl, Werte werden begrenzt). */
export function updateTextClip(p: Project, clipId: string, patch: TextPatch): Project {
  const clip = getClip(p, clipId)
  if (!clip || clip.type !== 'text' || (getTrack(p, clip.trackId)?.locked ?? true)) return p
  const anim = (a: AnimationRef | null | undefined, old: AnimationRef | null): AnimationRef | null =>
    a === undefined ? old : a && a.id ? { id: a.id, duration: Math.max(0.05, Number.isFinite(a.duration) ? a.duration : 0.5) } : null
  const text = patch.text ?? clip.text
  const next: TextClip = clampEffects({
    ...clip,
    text,
    // Untertitel: Wort-Zeiten dem neuen Text zuordnen (gleiche Wörter behalten ihre Zeit)
    ...(clip.words && patch.text !== undefined && patch.text !== clip.text
      ? { words: alignWords(clip.words, text, { start: clip.sourceIn, end: clip.sourceIn + clip.duration }) }
      : {}),
    style: patch.style ? sanitizeStyle({ ...clip.style, ...patch.style }, clip.style) : clip.style,
    transform: patch.transform ? sanitizeTransform({ ...clip.transform, ...patch.transform }) : clip.transform,
    animIn: anim(patch.animIn, clip.animIn),
    animOut: anim(patch.animOut, clip.animOut),
    animLoop: anim(patch.animLoop, clip.animLoop),
    ...(patch.highlight !== undefined ? { highlight: sanitizeHighlight(patch.highlight) } : {})
  })
  // Hervorhebung braucht Wort-Zeiten: von Hand getippte Untertitel bekommen gleichmäßig verteilte
  if (next.highlight && !next.words) next.words = alignWords([], next.text, { start: next.sourceIn, end: next.sourceIn + next.duration })
  return { ...p, clips: p.clips.map((c) => (c.id === clipId ? next : c)) }
}

/** Text für die Anzeige (Großbuchstaben-Option angewendet). */
export function displayText(clip: TextClip): string {
  return clip.style.uppercase ? clip.text.toLocaleUpperCase('de-DE') : clip.text
}
