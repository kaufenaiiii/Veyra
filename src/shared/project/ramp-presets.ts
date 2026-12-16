import { sourceLength } from './speed'
import { setClipRamp } from './speed-change'
import type { MediaClip, Project, SpeedPoint } from './types'

/**
 * Vorlagen für Speed-Ramps (eigene Kurven). Punkte als [Anteil am Inhalt 0…1, Geschwindigkeit];
 * beim Anwenden werden sie auf den Inhalt des Clips gelegt → der Clip zeigt danach denselben Inhalt,
 * nur seine Länge ändert sich. Danach frei im Kurven-Editor anpassbar.
 */
export interface RampPreset {
  id: string
  name: string
  description: string
  points: Array<[number, number]>
}

export const RAMP_PRESETS: readonly RampPreset[] = [
  {
    id: 'zeitlupen-moment',
    name: 'Zeitlupen-Moment',
    description: 'Normal – in der Mitte kurz Zeitlupe – wieder normal. Für den einen besonderen Moment.',
    points: [
      [0, 1],
      [0.35, 1],
      [0.5, 0.25],
      [0.65, 1],
      [1, 1]
    ]
  },
  {
    id: 'montage',
    name: 'Montage',
    description: 'Schnell rein, in der Mitte langsam, schnell raus. Gut für Zusammenschnitte.',
    points: [
      [0, 3],
      [0.4, 0.5],
      [0.6, 0.5],
      [1, 3]
    ]
  },
  {
    id: 'zeitraffer-moment',
    name: 'Zeitraffer-Moment',
    description: 'Normal – in der Mitte schnell vorspulen – wieder normal. Überspringt Langweiliges.',
    points: [
      [0, 1],
      [0.25, 1],
      [0.5, 5],
      [0.75, 1],
      [1, 1]
    ]
  },
  {
    id: 'welle',
    name: 'Welle',
    description: 'Langsam – schnell – langsam. Weicher, schwungvoller Übergang.',
    points: [
      [0, 0.5],
      [0.5, 3],
      [1, 0.5]
    ]
  },
  {
    id: 'beschleunigen',
    name: 'Beschleunigen',
    description: 'Wird immer schneller (1× → 4×).',
    points: [
      [0, 1],
      [1, 4]
    ]
  },
  {
    id: 'abbremsen',
    name: 'Abbremsen',
    description: 'Wird immer langsamer (4× → 1×), endet ruhig.',
    points: [
      [0, 4],
      [1, 1]
    ]
  }
]

export const rampPreset = (id: string): RampPreset | undefined => RAMP_PRESETS.find((r) => r.id === id)

/** Punkte einer Vorlage auf den Inhalt des Clips gelegt. */
export function presetPoints(clip: MediaClip, preset: RampPreset): SpeedPoint[] {
  const len = sourceLength(clip)
  return preset.points.map(([u, speed]) => ({ src: clip.sourceIn + u * len, speed }))
}

export function applyRampPreset(p: Project, clipId: string, presetId: string): Project {
  const clip = p.clips.find((c) => c.id === clipId)
  const preset = rampPreset(presetId)
  if (!clip || clip.type !== 'media' || !preset) return p
  return setClipRamp(p, clipId, presetPoints(clip, preset))
}
