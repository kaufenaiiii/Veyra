import { app, BrowserWindow, ipcMain } from 'electron'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { IPC } from '@shared/ipc'
import { isUpdateNewer, parseUpdateInfo, SILENT_INSTALL_ARGS, UPDATE_INFO_FILE, type UpdateInfo, type UpdateState } from '@shared/update'
import { log } from './logger'
import interFont from '../renderer/src/assets/fonts/inter/Inter-VF.ttf?asset'

/**
 * Updates aus dem eigenen Bau-Ordner (siehe src/shared/update.ts): nachsehen, Knopf melden, und beim
 * Klick das neue Setup still installieren, sobald Veyra zu ist (vorher wird wie immer nach dem
 * Speichern gefragt). Das Setup startet Veyra danach von selbst wieder.
 */

/** Bau-Nummer und Update-Ordner werden beim Bauen eingesetzt (electron.vite.config.ts); 0 = Entwicklung */
const OWN_BUILD_ID = __VEYRA_BUILD_ID__
const updateDir = (): string => process.env['VEYRA_UPDATE_DIR'] || __VEYRA_UPDATE_DIR__
/** Öffentliche Builds haben keinen eingebauten Update-Ordner (siehe electron.vite.config.ts) */
const PUBLIC_BUILD = __VEYRA_UPDATE_DIR__ === ''
const supported = (): boolean => !!updateDir() && ((app.isPackaged && OWN_BUILD_ID > 0) || !!process.env['VEYRA_UPDATE_TEST'])

/** Merkzettel über das gestartete Update – beim nächsten Start: geklappt oder nicht? */
const markerFile = (): string => join(app.getPath('userData'), 'update-pending.json')

let found: UpdateInfo | null = null
let installing = false
let justUpdated: string | undefined
let failed = false

function state(): UpdateState {
  return {
    status: installing && found ? 'installing' : found ? 'available' : 'none',
    current: app.getVersion(),
    version: found?.version,
    supported: supported(),
    publicBuild: PUBLIC_BUILD,
    justUpdated,
    failed
  }
}

function broadcast(): void {
  const s = state()
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(IPC.updateState, s)
}

/** Liest veyra-update.json im Update-Ordner (nur eine kleine Datei – kein Internet, kein Herunterladen). */
function check(): void {
  if (!supported() || installing) return
  let info: UpdateInfo | null = null
  try {
    const file = join(updateDir(), UPDATE_INFO_FILE)
    if (existsSync(file)) info = parseUpdateInfo(readFileSync(file, 'utf8'))
    if (info && !existsSync(join(updateDir(), info.file))) info = null
  } catch (err) {
    log('warn', `Update-Prüfung fehlgeschlagen: ${String(err)}`)
  }
  const next = isUpdateNewer(info, OWN_BUILD_ID) ? info : null
  if (next?.buildId !== found?.buildId) {
    if (next) log('info', `Update verfügbar: ${next.version} (${next.file})`)
    found = next
    broadcast()
  }
}

function sha512(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash('sha512')
    createReadStream(path)
      .on('data', (d) => h.update(d))
      .on('end', () => resolve(h.digest('hex')))
      .on('error', reject)
  })
}

/** Vorher prüfen (Datei da, unverändert), dann merken und Veyra normal schließen. */
async function install(): Promise<{ ok: boolean; error?: string }> {
  check()
  if (!found) return { ok: false, error: 'Kein Update gefunden.' }
  const setup = join(updateDir(), found.file)
  try {
    if (statSync(setup).size !== found.size || (await sha512(setup)) !== found.sha512) {
      log('warn', `Update: ${setup} passt nicht zur Prüfsumme – wird nicht gestartet`)
      return { ok: false, error: 'Die Update-Datei ist unvollständig oder verändert. Bitte das Setup neu bauen lassen.' }
    }
  } catch (err) {
    return { ok: false, error: `Update-Datei nicht lesbar: ${String(err)}` }
  }
  installing = true
  broadcast()
  log('info', `Update auf ${found.version} wird beim Schließen installiert`)
  // Normal beenden: ungespeicherte Änderungen/laufender Export → es wird gefragt. Bricht man dort ab,
  // bleibt Veyra offen und das Update kommt beim nächsten Schließen.
  setTimeout(() => app.quit(), 300)
  return { ok: true }
}

/** Windows PowerShell (in jedem Windows eingebaut) – zeigt das Fortschrittsfenster */
const powershell = (): string => join(process.env['SystemRoot'] || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const windowScript = (): string => (app.isPackaged ? join(process.resourcesPath, 'update', 'update-window.ps1') : join(app.getAppPath(), 'resources', 'update', 'update-window.ps1'))

/**
 * Fortschrittsfenster (resources/update/update-window.ps1) starten: wartet, bis Veyra zu ist, startet das
 * Setup still und zeigt den Fortschritt. Skript und Schrift werden vorher in den Temp-Ordner kopiert,
 * damit der Programmordner beim Installieren frei ist. false = ging nicht (dann Setup direkt starten).
 */
function startProgressWindow(setup: string, dryRun: boolean): boolean {
  try {
    if (!existsSync(powershell()) || !existsSync(windowScript())) return false
    const tmp = join(app.getPath('temp'), 'veyra-update')
    mkdirSync(tmp, { recursive: true })
    const script = join(tmp, 'update-window.ps1')
    const font = join(tmp, 'Inter.ttf')
    copyFileSync(windowScript(), script)
    try {
      copyFileSync(interFont, font)
    } catch {
      /* ohne Schrift geht es auch */
    }
    const config = join(tmp, 'update.json')
    const info = { setup, setupArgs: SILENT_INSTALL_ARGS.join(' '), waitPid: process.pid, installDir: dirname(process.execPath), from: app.getVersion(), to: found!.version, font, dryRun }
    writeFileSync(config, JSON.stringify(info), 'utf8')
    // Über „cmd start“: PowerShell braucht ein eigenes (verstecktes) Konsolenfenster und muss Veyras Ende überleben –
    // direkt losgelöst gestartet läuft es nicht, normal gestartet wird es mit Veyra beendet (ausprobiert).
    const args = ['/d', '/c', 'start', 'Veyra Update', '/min', powershell(), '-NoProfile', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-STA', '-File', script, '-Config', config]
    spawn(join(process.env['SystemRoot'] || 'C:\\Windows', 'System32', 'cmd.exe'), args, { detached: true, stdio: 'ignore', windowsHide: true, cwd: tmp }).unref()
    log('info', `Update: Fortschrittsfenster gestartet${dryRun ? ' (Probelauf)' : ''}`)
    return true
  } catch (err) {
    log('warn', `Update: Fortschrittsfenster ging nicht (${String(err)}) – Setup wird direkt gestartet`)
    return false
  }
}

/** Beim Beenden: Setup still starten (losgelöst – es wartet, bis Veyra ganz zu ist), mit Fortschrittsfenster. */
function runInstallerOnQuit(): void {
  if (!installing || !found) return
  const setup = join(updateDir(), found.file)
  try {
    writeFileSync(markerFile(), JSON.stringify({ buildId: found.buildId, version: found.version, from: app.getVersion() }))
  } catch {
    /* nur für die Meldung danach */
  }
  if (process.env['VEYRA_UPDATE_DRYRUN']) {
    log('info', `Update (Probelauf): würde starten: "${setup}" ${SILENT_INSTALL_ARGS.join(' ')}`)
    startProgressWindow(setup, true)
    return
  }
  log('info', `Update: starte "${setup}" ${SILENT_INSTALL_ARGS.join(' ')}`)
  if (startProgressWindow(setup, false)) return
  spawn(setup, [...SILENT_INSTALL_ARGS], { detached: true, stdio: 'ignore', windowsHide: false }).unref()
}

/** Beim Start: Hat das letzte Update geklappt? */
function readMarker(): void {
  const file = markerFile()
  if (!existsSync(file)) return
  try {
    const m = JSON.parse(readFileSync(file, 'utf8')) as { buildId?: number; version?: string }
    if (typeof m.buildId === 'number' && OWN_BUILD_ID >= m.buildId) {
      justUpdated = app.getVersion()
      log('info', `Update installiert: jetzt Version ${justUpdated}`)
    } else {
      failed = true
      log('warn', `Update auf ${m.version} hat nicht geklappt – noch Version ${app.getVersion()}`)
    }
  } catch {
    /* kaputter Merkzettel: ignorieren */
  }
  rmSync(file, { force: true })
}

export function registerUpdate(): void {
  if (!supported()) return registerIpc()
  readMarker()
  registerIpc()
  setTimeout(check, 4000)
  setInterval(check, 10 * 60 * 1000)
  app.on('browser-window-focus', () => check())
  app.on('will-quit', runInstallerOnQuit)
}

function registerIpc(): void {
  ipcMain.handle(IPC.updateGetState, () => {
    const s = state()
    // „Update installiert“ / „hat nicht geklappt“ nur einmal melden
    justUpdated = undefined
    failed = false
    return s
  })
  ipcMain.handle(IPC.updateCheck, () => {
    check()
    return state()
  })
  ipcMain.handle(IPC.updateInstall, () => install())
}
