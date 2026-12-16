import { LANGUAGES, tx, type Language, type LanguageSetting } from './i18n'
/**
 * Programm-Einstellungen (gelten für alle Projekte, gespeichert in `%APPDATA%\Veyra\settings.json`)
 * und die Bereiche des Zwischenspeichers, die man in den Einstellungen sehen und leeren kann.
 */

export interface AppSettings {
  /** Sicherung gegen Absturz alle … Sekunden (nur bei ungespeicherten Änderungen) */
  autosaveSeconds: number
  /** Proxys in der Vorschau benutzen (sonst immer die Originaldatei) */
  useProxies: boolean
  /** Proxys langer/großer Videos beim Import automatisch erstellen */
  autoProxies: boolean
  /** Glas-Effekt im Editor (Windows 11: das Hintergrundbild schimmert leicht durch) – zum Ausprobieren */
  glass: boolean
  /** Veröffentlichte Version: beim Start bei GitHub nach einer neuen Version fragen */
  updateCheck: boolean
  /** Sprache der Oberfläche: automatisch (wie Windows) oder fest */
  language: LanguageSetting
}

export const AUTOSAVE_CHOICES: readonly { seconds: number; label: string }[] = [
  { seconds: 30, label: tx('alle 30 Sekunden') },
  { seconds: 60, label: tx('jede Minute') },
  { seconds: 120, label: tx('alle 2 Minuten') },
  { seconds: 300, label: tx('alle 5 Minuten') }
]

export const DEFAULT_SETTINGS: AppSettings = { autosaveSeconds: 30, useProxies: true, autoProxies: true, glass: true, updateCheck: true, language: 'auto' }

/** Gespeicherte (oder geänderte) Einstellungen prüfen: Unbekanntes fällt weg, Fehlendes = Standard. */
export function sanitizeSettings(raw: unknown, base: AppSettings = DEFAULT_SETTINGS): AppSettings {
  const v = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const bool = (x: unknown, d: boolean): boolean => (typeof x === 'boolean' ? x : d)
  const secs = AUTOSAVE_CHOICES.some((c) => c.seconds === v['autosaveSeconds']) ? (v['autosaveSeconds'] as number) : base.autosaveSeconds
  return {
    autosaveSeconds: secs,
    useProxies: bool(v['useProxies'], base.useProxies),
    autoProxies: bool(v['autoProxies'], base.autoProxies),
    glass: bool(v['glass'], base.glass),
    updateCheck: bool(v['updateCheck'], base.updateCheck),
    language: v['language'] === 'auto' || LANGUAGES.includes(v['language'] as Language) ? (v['language'] as LanguageSetting) : base.language
  }
}

// ---------------------------------------------------------------- Zwischenspeicher

export type CacheKind = 'proxies' | 'pictures' | 'waveforms' | 'beats' | 'masks' | 'transcripts'

export interface CacheArea {
  id: CacheKind
  name: string
  hint: string
  /** Unterordner von `%LOCALAPPDATA%\Veyra\cache` */
  dirs: readonly string[]
  /** Job-Arten, die in diese Ordner schreiben (solange einer läuft, wird nicht geleert) */
  jobs: readonly string[]
}

export const CACHE_AREAS: readonly CacheArea[] = [
  { id: 'proxies', name: tx('Proxys'), hint: tx('Kleinere Kopien großer Videos für eine flüssige Vorschau'), dirs: ['proxies'], jobs: ['proxy'] },
  { id: 'pictures', name: tx('Vorschaubilder'), hint: tx('Bilder in der Medienbibliothek und auf den Clips'), dirs: ['posters', 'filmstrips'], jobs: ['poster', 'filmstrip'] },
  { id: 'waveforms', name: tx('Tonwellen'), hint: tx('Wellenformen auf den Clips'), dirs: ['waveforms'], jobs: ['waveform'] },
  { id: 'beats', name: tx('Beats'), hint: tx('Erkannte Beats der Musik'), dirs: ['beats'], jobs: ['beats'] },
  { id: 'masks', name: tx('Masken'), hint: tx('Hintergrund entfernen'), dirs: ['masks'], jobs: ['matte'] },
  { id: 'transcripts', name: tx('Erkannte Sprache'), hint: tx('Grundlage für Untertitel'), dirs: ['transcripts'], jobs: ['transcribe'] }
]

export const cacheArea = (id: string): CacheArea | undefined => CACHE_AREAS.find((a) => a.id === id)

export interface CacheUsage {
  id: CacheKind
  bytes: number
  files: number
}

export interface CacheClearResult {
  ok: boolean
  /** freigegebene Bytes */
  freed: number
  /** Dateien, die gerade benutzt werden und bleiben mussten */
  kept: number
  /** Grund, falls nichts gelöscht wurde (z. B. es läuft gerade ein Job) */
  reason?: string
}

/** Job, der gerade in einen Bereich schreibt (läuft oder wartet), sonst null. */
export function busyJob<J extends { kind: string; state: string; label: string }>(area: CacheArea, jobs: readonly J[]): J | null {
  return jobs.find((j) => area.jobs.includes(j.kind) && (j.state === 'running' || j.state === 'queued')) ?? null
}

/** 1536 → "1,5 KB", 0 → "0 KB" (1 KB = 1024 Bytes wie im Explorer). */
export function formatSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 && bytes > 0 ? 1 : 0).replace('.', ',')} KB`
  if (bytes < 1024 ** 3) return `${(bytes / 1024 ** 2).toFixed(bytes < 10 * 1024 ** 2 ? 1 : 0).replace('.', ',')} MB`
  return `${(bytes / 1024 ** 3).toFixed(1).replace('.', ',')} GB`
}
