import { tx } from '../i18n'
/**
 * Verlaufsformen (Easing): wie ein Wert zwischen zwei Keyframes vom alten zum neuen Wert läuft.
 * Benutzt von Text-Animationen (Plugins) und Clip-Keyframes (Lage im Bild).
 */

export const EASINGS = ['linear', 'in', 'out', 'inOut', 'backIn', 'backOut', 'bounceOut', 'elasticOut', 'hold'] as const
export type Easing = (typeof EASINGS)[number]

export const isEasing = (v: unknown): v is Easing => typeof v === 'string' && (EASINGS as readonly string[]).includes(v)

const C1 = 1.70158
const C3 = C1 + 1

function bounceOut(u: number): number {
  const n = 7.5625
  const d = 2.75
  if (u < 1 / d) return n * u * u
  if (u < 2 / d) return n * (u -= 1.5 / d) * u + 0.75
  if (u < 2.5 / d) return n * (u -= 2.25 / d) * u + 0.9375
  return n * (u -= 2.625 / d) * u + 0.984375
}

/** Verlaufsform: u (0…1) → Fortschritt (darf bei back/elastic kurz über 1 schießen). */
export function ease(name: Easing, u: number): number {
  switch (name) {
    case 'linear':
      return u
    case 'in':
      return u * u * u
    case 'out':
      return 1 - (1 - u) ** 3
    case 'inOut':
      return u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2
    case 'backIn':
      return C3 * u * u * u - C1 * u * u
    case 'backOut':
      return 1 + C3 * (u - 1) ** 3 + C1 * (u - 1) ** 2
    case 'bounceOut':
      return bounceOut(u)
    case 'elasticOut':
      return u <= 0 ? 0 : u >= 1 ? 1 : 2 ** (-10 * u) * Math.sin((u * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1
    case 'hold':
      return 0
  }
}

/** Vorlagen zum Auswählen (Reihenfolge = Anzeige). */
export interface EasingPreset {
  id: Easing
  name: string
  description: string
}

export const EASING_PRESETS: readonly EasingPreset[] = [
  { id: 'linear', name: tx('Gleichmäßig'), description: tx('Gleiches Tempo vom einen Keyframe bis zum nächsten.') },
  { id: 'inOut', name: tx('Sanft'), description: tx('Startet langsam, wird schneller und bremst weich ab.') },
  { id: 'in', name: tx('Beschleunigen'), description: tx('Startet langsam und wird immer schneller.') },
  { id: 'out', name: tx('Abbremsen'), description: tx('Startet schnell und kommt weich zum Stehen.') },
  { id: 'backOut', name: tx('Überschwingen'), description: tx('Schießt kurz übers Ziel hinaus und federt zurück.') },
  { id: 'backIn', name: tx('Ausholen'), description: tx('Holt kurz in die Gegenrichtung aus und startet dann.') },
  { id: 'bounceOut', name: tx('Hüpfen'), description: tx('Prallt am Ende ein paarmal ab wie ein Ball.') },
  { id: 'elasticOut', name: tx('Federn'), description: tx('Schwingt am Ende wie eine Feder nach.') },
  { id: 'hold', name: tx('Halten'), description: tx('Wert bleibt stehen und springt erst beim nächsten Keyframe um.') }
]

export const easingPreset = (id: Easing): EasingPreset => EASING_PRESETS.find((e) => e.id === id) ?? EASING_PRESETS[0]
