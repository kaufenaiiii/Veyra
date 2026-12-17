import { CubeLutError, parseCube, type CubeLut } from '@shared/effects/cube-lut'
import { mediaUrl } from '@shared/media-url'
import type { EffectRef, Project } from '@shared/project/types'
import { EFFECTS } from './effects'
import { t } from '../i18n'

/**
 * LUT-Dateien (.cube) für Effekte: einmal laden, dann behalten.
 * Wiedergabe fragt synchron (`lutFor`) und zeichnet bis zum Laden neutral;
 * Standbild und Export warten vorher auf alle LUTs des Projekts (`preloadLuts`) – so sind sie exakt.
 */
type Entry = { state: 'loading'; promise: Promise<CubeLut | null> } | { state: 'ok'; lut: CubeLut } | { state: 'error'; message: string }

const cache = new Map<string, Entry>()
const listeners = new Set<() => void>()
let version = 0

/** Zählt bei jedem fertigen Laden hoch (für useSyncExternalStore). */
export const lutVersion = (): number => version
export function subscribeLuts(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function loadLut(path: string): Promise<CubeLut | null> {
  const known = cache.get(path)
  if (known) return known.state === 'loading' ? known.promise : Promise.resolve(known.state === 'ok' ? known.lut : null)
  const promise = (async (): Promise<CubeLut | null> => {
    try {
      const res = await fetch(mediaUrl(path))
      if (!res.ok) throw new CubeLutError(t('Datei nicht gefunden'))
      const lut = parseCube(await res.text())
      cache.set(path, { state: 'ok', lut })
      return lut
    } catch (err) {
      const message = err instanceof CubeLutError ? err.message : t('Datei nicht lesbar ({error})', { error: String(err) })
      cache.set(path, { state: 'error', message })
      try {
        window.veyra.log('warn', `LUT „${path}“: ${message}`)
      } catch {
        /* ohne Log weiter */
      }
      return null
    } finally {
      version++
      for (const l of listeners) l()
    }
  })()
  cache.set(path, { state: 'loading', promise })
  return promise
}

/** Geladene LUT oder null (noch nicht geladen → Laden wird angestoßen; Fehler → null). */
export function lutFor(path: string): CubeLut | null {
  if (!path) return null
  const e = cache.get(path)
  if (!e) {
    void loadLut(path)
    return null
  }
  return e.state === 'ok' ? e.lut : null
}

/** Für die Anzeige: '' = keine Datei, 'loading', 'ok' oder eine Fehlermeldung. */
export function lutStatus(path: string): string {
  if (!path) return ''
  const e = cache.get(path)
  if (!e) {
    void loadLut(path)
    return 'loading'
  }
  return e.state === 'error' ? e.message : e.state
}

/** Datei neu einlesen lassen (z. B. nach erneutem Auswählen). */
export function forgetLut(path: string): void {
  cache.delete(path)
}

/** Alle LUT-Dateien, die Effekte im Projekt benutzen. */
export function lutPaths(p: Project): string[] {
  const out = new Set<string>()
  const visit = (ref: EffectRef): void => {
    const m = EFFECTS.get(ref.pluginId)
    if (!m || !ref.enabled) return
    for (const param of m.params) {
      const v = ref.params[param.id]
      if (param.type === 'lut' && typeof v === 'string' && v) out.add(v)
    }
  }
  for (const c of p.clips) {
    if (c.type === 'media') c.effects.forEach(visit)
    else if (c.type === 'effect') visit(c.effect)
  }
  return [...out]
}

/** Wartet, bis alle LUTs des Projekts geladen (oder als fehlerhaft erkannt) sind. */
export async function preloadLuts(p: Project): Promise<void> {
  const paths = lutPaths(p)
  if (paths.length) await Promise.all(paths.map(loadLut))
}
