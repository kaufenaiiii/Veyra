import { mediaUrl } from '@shared/media-url'
import { WaveformLevels } from '@shared/waveform'

/**
 * Geladene Tonwellen (≈ 1 MB je 3 Stunden), gemeinsam für Timeline-Anzeige und Stille-Suche.
 * Jede Datei wird nur einmal geladen.
 */
const cache = new Map<string, WaveformLevels | 'error'>()
const loading = new Map<string, Promise<WaveformLevels | null>>()
const listeners = new Set<() => void>()

/** Sofort verfügbare Tonwelle oder null (dann wird sie im Hintergrund geladen). */
export function getWaveform(file: string): WaveformLevels | null {
  const w = cache.get(file)
  if (w === undefined) void loadWaveform(file)
  return w instanceof WaveformLevels ? w : null
}

export function loadWaveform(file: string): Promise<WaveformLevels | null> {
  const done = cache.get(file)
  if (done !== undefined) return Promise.resolve(done instanceof WaveformLevels ? done : null)
  let p = loading.get(file)
  if (!p) {
    p = fetch(mediaUrl(file))
      .then((r) => r.arrayBuffer())
      .then((buf) => {
        const w = new WaveformLevels(new Uint8Array(buf))
        cache.set(file, w)
        return w
      })
      .catch((err: unknown) => {
        cache.set(file, 'error')
        window.veyra.log('error', `Tonwelle laden: ${String(err)}`)
        return null
      })
      .finally(() => {
        loading.delete(file)
        for (const l of listeners) l()
      })
    loading.set(file, p)
  }
  return p
}

/** Benachrichtigung, sobald eine Tonwelle fertig geladen ist (zum Neuzeichnen). */
export function onWaveformLoaded(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

/** Für den Selbsttest: ist die Tonwelle dieser Datei geladen? */
export function waveformLoaded(file: string): boolean {
  return cache.get(file) instanceof WaveformLevels
}
