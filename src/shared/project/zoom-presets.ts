import type { Easing } from '../anim/easing'
import { KEYFRAME_EPS, removeKeyframesBetween, setKeyframe, transformAt } from './keyframes'
import type { KeyframeProp, MediaClip, Project, Transform } from './types'
import { tx } from '../i18n'

/**
 * Zoom-Vorlagen: ein Klick erzeugt passende Keyframes auf einem Video-/Bild-Clip.
 * Alles ist relativ zur Lage, die der Clip in diesem Moment hat (auch bei einer verkleinerten Facecam).
 * Vorlagen „am Abspielkopf“ enden wieder genau in der Lage von vorher – danach sieht alles aus wie bisher.
 * Vorhandene Keyframes der betroffenen Werte im Bereich der Vorlage werden ersetzt, alle anderen bleiben.
 */

export type ZoomStrength = 'leicht' | 'mittel' | 'stark'
export const ZOOM_STRENGTHS: readonly ZoomStrength[] = ['leicht', 'mittel', 'stark']
/** Faktor auf den Zoom-/Bewegungsumfang */
export const STRENGTH_FACTOR: Record<ZoomStrength, number> = { leicht: 0.6, mittel: 1, stark: 1.6 }

/** Ein Keyframe des Rezepts: Zeit in Sekunden ab Beginn der Vorlage, Werte für alle betroffenen Eigenschaften. */
export interface RecipeKey {
  t: number
  v: Partial<Transform>
  ease: Easing
}

export interface ZoomPreset {
  id: string
  name: string
  description: string
  /** am Abspielkopf mit fester Länge oder über den ganzen Clip */
  scope: 'playhead' | 'clip'
  /** Länge in Sekunden (nur „playhead“) */
  duration: number
  /** betroffene Werte – jeder Rezept-Keyframe setzt genau diese */
  props: readonly KeyframeProp[]
  /** Rezept: `from` = Lage am Anfang, `to` = Lage am Ende (vorher), `len` = Länge in Sekunden, `k` = Stärke-Faktor */
  build(from: Transform, to: Transform, len: number, k: number): RecipeKey[]
}

const pick = (t: Transform, props: readonly KeyframeProp[], patch: Partial<Transform> = {}): Partial<Transform> => {
  const out: Partial<Transform> = {}
  for (const q of props) out[q] = patch[q] ?? t[q]
  return out
}

const SHAKE: readonly KeyframeProp[] = ['scale', 'x', 'y', 'rotation']

export const ZOOM_PRESETS: readonly ZoomPreset[] = [
  {
    id: 'punch-in',
    name: tx('Punch-in'),
    description: tx('Schneller Zoom auf einen Moment und zurück (1,2 s ab dem Abspielkopf).'),
    scope: 'playhead',
    duration: 1.2,
    props: ['scale'],
    build: (from, to, len, k) => {
      const peak = from.scale * (1 + 0.25 * k)
      const f = len / 1.2
      return [
        { t: 0, v: { scale: from.scale }, ease: 'out' },
        { t: 0.12 * f, v: { scale: peak }, ease: 'linear' },
        { t: 1.08 * f, v: { scale: peak }, ease: 'inOut' },
        { t: len, v: { scale: to.scale }, ease: 'linear' }
      ]
    }
  },
  {
    id: 'slow-in',
    name: tx('Langsam rein'),
    description: tx('Zoomt über den ganzen Clip sanft heran.'),
    scope: 'clip',
    duration: 0,
    props: ['scale'],
    build: (from, _to, len, k) => [
      { t: 0, v: { scale: from.scale }, ease: 'inOut' },
      { t: len, v: { scale: from.scale * (1 + 0.2 * k) }, ease: 'linear' }
    ]
  },
  {
    id: 'slow-out',
    name: tx('Langsam raus'),
    description: tx('Startet herangezoomt und fährt über den ganzen Clip sanft zurück.'),
    scope: 'clip',
    duration: 0,
    props: ['scale'],
    build: (from, _to, len, k) => [
      { t: 0, v: { scale: from.scale * (1 + 0.2 * k) }, ease: 'inOut' },
      { t: len, v: { scale: from.scale }, ease: 'linear' }
    ]
  },
  {
    id: 'ken-burns',
    name: tx('Ken Burns'),
    description: tx('Langsamer Zoom mit leichter Schwenkbewegung über den ganzen Clip – gut für Fotos.'),
    scope: 'clip',
    duration: 0,
    props: ['scale', 'x', 'y'],
    build: (from, _to, len, k) => {
      const s = from.scale
      // Schwenk passend zur Größe: das Bild deckt den Rand immer ab
      const dx = 0.03 * k * s
      const dy = 0.02 * k * s
      return [
        { t: 0, v: { scale: s * (1 + 0.08 * k), x: from.x - dx, y: from.y + dy }, ease: 'linear' },
        { t: len, v: { scale: s * (1 + 0.22 * k), x: from.x + dx, y: from.y - dy }, ease: 'linear' }
      ]
    }
  },
  {
    id: 'zoom-shake',
    name: tx('Zoom-Shake'),
    description: tx('Kurzer Zoom mit Wackeln, der schnell abklingt – für Treffer, Explosionen, Pointen (0,6 s ab dem Abspielkopf).'),
    scope: 'playhead',
    duration: 0.6,
    props: SHAKE,
    build: (from, to, len, k) => {
      const f = len / 0.6
      const s = from.scale
      const a = 0.012 * k * s // Verschiebung
      const r = 1.5 * k // Drehung in Grad
      // abklingende Schwingung; Zoom springt hoch und fällt zurück
      const steps: Array<[number, number, number, number, number]> = [
        // t, Zoom-Anteil, x, y, Drehung (Anteile)
        [0.06, 1, 1, -0.6, 1],
        [0.14, 0.8, -0.8, 0.7, -0.8],
        [0.23, 0.6, 0.6, -0.5, 0.6],
        [0.32, 0.4, -0.4, 0.35, -0.4],
        [0.42, 0.2, 0.2, -0.15, 0.2]
      ]
      return [
        { t: 0, v: pick(from, SHAKE), ease: 'out' },
        ...steps.map(([t, z, x, y, rot]): RecipeKey => ({
          t: t * f,
          v: { scale: s * (1 + 0.15 * k * z), x: from.x + a * x, y: from.y + a * y, rotation: from.rotation + r * rot },
          ease: 'inOut'
        })),
        { t: len, v: pick(to, SHAKE), ease: 'linear' }
      ]
    }
  }
]

export const zoomPreset = (id: string): ZoomPreset | undefined => ZOOM_PRESETS.find((z) => z.id === id)

/** Kann der Clip eine Zoom-Vorlage bekommen? (Video/Bild auf einer nicht gesperrten Videospur) */
export function canZoom(p: Project, clipId: string): boolean {
  const c = p.clips.find((x) => x.id === clipId)
  if (!c || c.type !== 'media') return false
  const track = p.tracks.find((t) => t.id === c.trackId)
  const media = p.media.find((m) => m.id === c.mediaId)
  return !!track && track.kind === 'video' && !track.locked && !!media && media.kind !== 'audio'
}

/** Zeitbereich, den die Vorlage auf dem Clip belegt (am Clip-Ende rückt sie nach vorn, bei kurzen Clips wird sie gestaucht). */
export function zoomRange(clip: MediaClip, preset: ZoomPreset, playhead: number): { t0: number; t1: number } {
  const end = clip.start + clip.duration
  if (preset.scope === 'clip') return { t0: clip.start, t1: end }
  const len = Math.min(preset.duration, clip.duration)
  const t0 = Math.max(clip.start, Math.min(playhead, end - len))
  return { t0, t1: t0 + len }
}

/** Vorlage anwenden (ein Rückgängig-Schritt beim Aufrufer). */
export function applyZoomPreset(p: Project, clipId: string, presetId: string, playhead: number, strength: ZoomStrength = 'mittel'): Project {
  const preset = zoomPreset(presetId)
  if (!preset || !canZoom(p, clipId)) return p
  const clip = p.clips.find((c) => c.id === clipId) as MediaClip
  const { t0, t1 } = zoomRange(clip, preset, playhead)
  if (t1 - t0 < KEYFRAME_EPS * 4) return p
  const from = transformAt(clip, t0)
  const to = transformAt(clip, t1)
  const keys = preset.build(from, to, t1 - t0, STRENGTH_FACTOR[strength])
  let next = removeKeyframesBetween(p, clipId, t0, t1, preset.props)
  for (const key of keys) {
    const t = Math.min(t1, t0 + key.t)
    for (const prop of preset.props) next = setKeyframe(next, clipId, prop, t, key.v[prop] ?? from[prop], key.ease)
  }
  return next
}
