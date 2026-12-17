import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { automaticTestRun } from './test-mode'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { APP_NAME } from '@shared/app-info'
import { IPC } from '@shared/ipc'
import { resolveLanguage, setLanguage, t } from '@shared/i18n'
import { busyJob, cacheArea, CACHE_AREAS, formatSize, sanitizeSettings, type AppSettings, type CacheClearResult, type CacheUsage } from '@shared/settings'
import { cacheDir } from './ffmpeg'
import { currentJobs } from './jobs'
import { log } from './logger'

/**
 * Programm-Einstellungen in `%APPDATA%\Veyra\settings.json` (automatische Tests: eigene Datei im
 * Test-Ordner, bei jedem Start Standardwerte) und Verwaltung des Zwischenspeichers.
 */
const testRun = automaticTestRun
const settingsFile = (): string =>
  testRun() ? join(process.env['VEYRA_TEST_OUT'] ?? app.getPath('temp'), 'settings-selftest.json') : join(app.getPath('userData'), 'settings.json')

let settings: AppSettings | null = null
const changeListeners = new Set<(s: AppSettings) => void>()
/** Hauptprozess reagiert auf geänderte Einstellungen (z. B. Glas-Effekt am Fenster) */
export function onSettingsChange(cb: (s: AppSettings) => void): void {
  changeListeners.add(cb)
}
let writing: Promise<void> = Promise.resolve()

/** Sprache für Dialoge und Meldungen des Hauptprozesses (automatisch = wie Windows) */
const applyLanguage = (s: AppSettings): void => setLanguage(resolveLanguage(s.language, app.getPreferredSystemLanguages()))

export function getSettings(): AppSettings {
  if (!settings) {
    try {
      settings = sanitizeSettings(existsSync(settingsFile()) ? JSON.parse(readFileSync(settingsFile(), 'utf8')) : null)
    } catch (err) {
      log('warn', `Einstellungen unlesbar, nehme Standardwerte: ${String(err)}`)
      settings = sanitizeSettings(null)
    }
    applyLanguage(settings)
  }
  return settings
}

function setSettings(patch: Partial<AppSettings>): AppSettings {
  const next = sanitizeSettings(patch, getSettings())
  const changed = (Object.keys(next) as (keyof AppSettings)[]).filter((k) => next[k] !== settings![k])
  if (!changed.length) return settings!
  settings = next
  log('info', `Einstellungen geändert: ${changed.map((k) => `${k} = ${String(next[k])}`).join(', ')}`)
  const file = settingsFile()
  const json = JSON.stringify(next, null, 2)
  writing = writing
    .then(async () => {
      await writeFile(`${file}.tmp`, json, 'utf8')
      await rename(`${file}.tmp`, file)
    })
    .catch((err) => log('error', `Einstellungen nicht gespeichert: ${String(err)}`))
  applyLanguage(next)
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(IPC.settingsChanged, next)
  for (const cb of changeListeners) cb(next)
  return next
}

// ---------------------------------------------------------------- Zwischenspeicher

async function sizeOf(path: string): Promise<{ bytes: number; files: number }> {
  try {
    const s = await stat(path)
    if (!s.isDirectory()) return { bytes: s.size, files: 1 }
    let bytes = 0
    let files = 0
    for (const name of await readdir(path)) {
      const sub = await sizeOf(join(path, name))
      bytes += sub.bytes
      files += sub.files
    }
    return { bytes, files }
  } catch {
    return { bytes: 0, files: 0 }
  }
}

async function cacheUsage(): Promise<CacheUsage[]> {
  return Promise.all(
    CACHE_AREAS.map(async (a) => {
      let bytes = 0
      let files = 0
      for (const d of a.dirs) {
        const s = await sizeOf(cacheDir(d))
        bytes += s.bytes
        files += s.files
      }
      return { id: a.id, bytes, files }
    })
  )
}

/** Einen Bereich leeren. Dateien, die gerade benutzt werden (Windows sperrt sie), bleiben einfach liegen. */
async function clearCache(id: string): Promise<CacheClearResult> {
  const area = cacheArea(id)
  if (!area) return { ok: false, freed: 0, kept: 0, reason: t('Unbekannter Bereich') }
  const busy = busyJob(area, currentJobs())
  if (busy) return { ok: false, freed: 0, kept: 0, reason: t('Gerade läuft „{job}“ – bitte warten oder die Aufgabe abbrechen.', { job: busy.label }) }
  let freed = 0
  let kept = 0
  for (const d of area.dirs) {
    const dir = cacheDir(d)
    for (const name of await readdir(dir).catch(() => [] as string[])) {
      const path = join(dir, name)
      const size = await sizeOf(path)
      try {
        await rm(path, { recursive: true, force: true, maxRetries: 2 })
        freed += size.bytes
      } catch {
        const left = await sizeOf(path)
        freed += size.bytes - left.bytes
        kept += Math.max(1, left.files)
      }
    }
  }
  log('info', `Zwischenspeicher „${area.name}“ geleert: ${formatSize(freed)} frei${kept ? `, ${kept} Dateien in Benutzung geblieben` : ''}`)
  return { ok: true, freed, kept }
}

export function registerSettingsIpc(): void {
  if (testRun()) {
    rmSync(settingsFile(), { force: true })
    settings = null
  }
  ipcMain.handle(IPC.settingsGet, () => getSettings())
  ipcMain.handle(IPC.settingsSet, (_e, patch: Partial<AppSettings>) => setSettings(patch))
  ipcMain.handle(IPC.cacheUsage, () => cacheUsage())
  ipcMain.handle(IPC.cacheClear, (_e, id: string) => clearCache(id))
  ipcMain.handle(IPC.openAppFolder, (_e, which: 'cache' | 'data') => {
    const base = process.env['LOCALAPPDATA'] ?? app.getPath('userData')
    void shell.openPath(which === 'cache' ? join(base, APP_NAME, 'cache') : app.getPath('userData'))
  })
}
