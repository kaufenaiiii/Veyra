import { buildEffectRegistry, folderOf, resolveParams, sortedEffects, type EffectManifest } from '@shared/effects/effect-plugin'
import type { Clip, EffectClip, EffectParamValue, EffectRef, MediaClip } from '@shared/project/types'
import { timelineAt } from '@shared/project/speed'

/**
 * Alle Effekte: jeder Ordner unter src/plugins/effects/ mit manifest.json + effect.glsl.
 * Ein neuer Ordner = ein neuer Effekt, ohne Änderung am Kern.
 */
const manifests = import.meta.glob('../../../plugins/effects/*/manifest.json', { eager: true, import: 'default' })
const shaders = import.meta.glob('../../../plugins/effects/*/effect.glsl', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>
const built = buildEffectRegistry(Object.entries(manifests), new Map(Object.entries(shaders).map(([path, src]) => [folderOf(path), src])))

export const EFFECTS: ReadonlyMap<string, EffectManifest> = built.registry
/** Fehler in Manifesten (werden beim Start ins Log geschrieben). */
export const EFFECT_ERRORS: readonly string[] = built.errors
/** Alle Effekte nach Kategorie und Name sortiert (für Auswahllisten). */
export const EFFECT_LIST: readonly EffectManifest[] = sortedEffects(built.registry)

/** Ein Effekt, fertig zum Zeichnen: Manifest, gültige Parameter, Zeit. */
export interface EffectUse {
  manifest: EffectManifest
  params: Record<string, EffectParamValue>
  /** Sekunden; läuft beim Teilen/Trimmen nahtlos weiter */
  time: number
  duration: number
  /** 0…1 über die Länge des Clips */
  progress: number
}

/** Eingeschaltete, bekannte Effekte eines Clips zum Zeitpunkt t (Timeline-Zeit). */
export function effectUses(refs: readonly EffectRef[], clip: Clip, t: number): EffectUse[] {
  const out: EffectUse[] = []
  for (const ref of refs) {
    if (!ref.enabled) continue
    const manifest = EFFECTS.get(ref.pluginId)
    if (!manifest) continue
    const local = Math.max(0, t - clip.start)
    out.push({
      manifest,
      params: resolveParams(manifest, ref.params),
      // läuft über Teilen hinweg weiter (auch bei Geschwindigkeit ≠ 1): Zeit seit dem Anfang des Inhalts
      time: t - timelineAt(clip, 0),
      duration: clip.duration,
      progress: clip.duration > 0 ? Math.min(1, local / clip.duration) : 0
    })
  }
  return out
}

/** Effekte eines Video-/Bild-Clips. */
export const clipEffectUses = (clip: MediaClip, t: number): EffectUse[] => effectUses(clip.effects, clip, t)
/** Effekt eines Effekt-Clips (wirkt auf alles darunter). */
export const effectClipUses = (clip: EffectClip, t: number): EffectUse[] => effectUses([clip.effect], clip, t)
