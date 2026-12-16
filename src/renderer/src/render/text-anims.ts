import { buildAnimRegistry, supportsKind, type AnimKind, type AnimManifest } from '@shared/anim/text-anim'

/**
 * Alle Text-Animationen: jeder Ordner unter src/plugins/text-animations/ mit manifest.json.
 * Ein neuer Ordner = eine neue Animation, ohne Änderung am Kern.
 */
const files = import.meta.glob('../../../plugins/text-animations/*/manifest.json', { eager: true, import: 'default' })
const built = buildAnimRegistry(Object.entries(files))

export const TEXT_ANIMS: ReadonlyMap<string, AnimManifest> = built.registry
/** Fehler in Manifesten (werden beim Start ins Log geschrieben). */
export const TEXT_ANIM_ERRORS: readonly string[] = built.errors

/** Animationen, die als Ein-, Aus- bzw. Dauer-Animation passen – in fester Reihenfolge. */
const ORDER = ['fade', 'pop', 'slide', 'bounce', 'typewriter', 'glitch']
export function animsFor(kind: AnimKind): AnimManifest[] {
  const rank = (id: string): number => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length)
  return [...TEXT_ANIMS.values()].filter((m) => supportsKind(m, kind)).sort((a, b) => rank(a.id) - rank(b.id) || a.name.localeCompare(b.name, 'de'))
}
