import { folderOf, resolveParams } from '@shared/effects/effect-plugin'
import { buildTransitionRegistry, sortedTransitions, type TransitionManifest } from '@shared/effects/transition-plugin'
import type { EffectParamValue } from '@shared/project/types'
import type { ActiveTransition } from '@shared/project/transitions'

/**
 * Alle Übergänge: jeder Ordner unter src/plugins/transitions/ mit manifest.json + transition.glsl.
 * Ein neuer Ordner = ein neuer Übergang, ohne Änderung am Kern.
 */
const manifests = import.meta.glob('../../../plugins/transitions/*/manifest.json', { eager: true, import: 'default' })
const shaders = import.meta.glob('../../../plugins/transitions/*/transition.glsl', { eager: true, query: '?raw', import: 'default' }) as Record<string, string>
const built = buildTransitionRegistry(Object.entries(manifests), new Map(Object.entries(shaders).map(([path, src]) => [folderOf(path), src])), folderOf)

export const TRANSITIONS: ReadonlyMap<string, TransitionManifest> = built.registry
/** Fehler in Manifesten (werden beim Start ins Log geschrieben). */
export const TRANSITION_ERRORS: readonly string[] = built.errors
/** Nach Kategorie und Name sortiert (für Auswahllisten). */
export const TRANSITION_LIST: readonly TransitionManifest[] = sortedTransitions(built.registry)

/** Ein Übergang, fertig zum Zeichnen. */
export interface TransitionUse {
  manifest: TransitionManifest
  params: Record<string, EffectParamValue>
  /** 0 = nur das alte Bild, 1 = nur das neue */
  progress: number
}

/** Übergang zum Zeitpunkt t (null = Plugin fehlt → harter Schnitt). */
export function transitionUse(tr: ActiveTransition, t: number): TransitionUse | null {
  const manifest = TRANSITIONS.get(tr.ref.pluginId)
  if (!manifest) return null
  const progress = Math.min(1, Math.max(0, (t - (tr.cut - tr.half)) / (2 * tr.half)))
  return { manifest, params: resolveParams(manifest, tr.ref.params), progress }
}
