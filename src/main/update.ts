import { app, BrowserWindow, ipcMain, net, shell } from 'electron'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { APP_NAME } from '@shared/app-info'
import { IPC } from '@shared/ipc'
import {
  compareVersions,
  GITHUB_LATEST_URL,
  isGithubUpdateNewer,
  isUpdateNewer,
  parseGithubRelease,
  parseUpdateInfo,
  SILENT_INSTALL_ARGS,
  UPDATE_INFO_FILE,
  type GithubUpdate,
  type UpdateInfo,
  type UpdateState
} from '@shared/update'
import { log } from './logger'
import { getSettings, onSettingsChange } from './settings'
import { automaticTestRun } from './test-mode'
import interFont from '../renderer/src/assets/fonts/inter/Inter-VF.ttf?asset'
import { t } from '@shared/i18n'

/**
 * Updates (siehe src/shared/update.ts) aus einer von zwei Quellen:
 * - local: eigener Bau-Ordner (npm.cmd run dist) – kleine Datei lesen, Setup liegt schon da.
 * - github: veröffentlichte Version (npm.cmd run dist:public) – beim Start einmal das neueste Release
 *   bei GitHub erfragen; beim Klick das Setup herunterladen und gegen GitHubs SHA-256 prüfen.
 * Danach gleich: Veyra schließt sich (fragt vorher wie immer nach dem Speichern), das Setup läuft still
 * mit Fortschrittsfenster und startet Veyra wieder. Die Version ohne Installation (ZIP) öffnet stattdessen
 * die Download-Seite.
 */

/** Bau-Nummer und Update-Ordner werden beim Bauen eingesetzt (electron.vite.config.ts); 0 = Entwicklung */
const OWN_BUILD_ID = __VEYRA_BUILD_ID__
const updateDir = (): string => process.env['VEYRA_UPDATE_DIR'] || __VEYRA_UPDATE_DIR__
/** Öffentliche Builds haben keinen eingebauten Update-Ordner (siehe electron.vite.config.ts) */
const PUBLIC_BUILD = __VEYRA_UPDATE_DIR__ === ''
const testMode = (): boolean => !!process.env['VEYRA_UPDATE_TEST']
const localSupported = (): boolean => !!updateDir() && ((app.isPackaged && OWN_BUILD_ID > 0) || testMode())
/** Keine Anfragen ins Internet bei automatischen Selbsttests */
const githubSupported = (): boolean => PUBLIC_BUILD && (app.isPackaged || testMode()) && !automaticTestRun()
const source = (): 'local' | 'github' | null => (localSupported() ? 'local' : githubSupported() ? 'github' : null)
const supported = (): boolean => source() !== null
/** Nur für Tests: so tun, als wäre dies eine ältere Version */
const currentVersion = (): string => process.env['VEYRA_UPDATE_PRETEND_VERSION'] || app.getVersion()
/** Installiert per Setup? (sonst Version ohne Installation: dort liegt kein Deinstallationsprogramm) */
const installedWithSetup = (): boolean => existsSync(join(dirname(process.execPath), `Uninstall ${APP_NAME}.exe`))

/** Merkzettel über das gestartete Update – beim nächsten Start: geklappt oder nicht? */
const markerFile = (): string => join(app.getPath('userData'), 'update-pending.json')

let found: UpdateInfo | null = null
let gh: GithubUpdate | null = null
let downloading: number | null = null
let offline = false
let installing = false
let setupPath: string | null = null
let justUpdated: string | undefined
let failed = false

const availableVersion = (): string | undefined => found?.version ?? gh?.version

function state(): UpdateState {
  const version = availableVersion()
  return {
    status: installing && version ? 'installing' : downloading !== null ? 'downloading' : version ? 'available' : 'none',
    progress: downloading ?? undefined,
    current: app.getVersion(),
    version,
    supported: supported(),
    source: source() ?? undefined,
    manual: source() === 'github' && !installedWithSetup(),
    offline: source() === 'github' ? offline : undefined,
    publicBuild: PUBLIC_BUILD,
    justUpdated,
    failed
  }
}

function broadcast(): void {
  const s = state()
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(IPC.updateState, s)
}

// ---------------------------------------------------------------- Nachsehen

/** Eigener Bau-Ordner: liest veyra-update.json (nur eine kleine Datei – kein Internet, kein Herunterladen). */
function checkLocal(): void {
  if (!localSupported() || installing) return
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

const userAgent = (): string => `${APP_NAME}/${app.getVersion()}`

/** GitHub: neuestes Release erfragen (eine kleine Anfrage, nichts wird heruntergeladen). */
async function checkGithub(): Promise<void> {
  if (!githubSupported() || installing || downloading !== null) return
  let next: GithubUpdate | null = null
  try {
    const res = await net.fetch(GITHUB_LATEST_URL, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': userAgent() },
      signal: AbortSignal.timeout(15000)
    })
    if (res.status !== 404) {
      if (!res.ok) throw new Error(`GitHub antwortet mit ${res.status}`)
      next = parseGithubRelease(await res.json())
    }
    offline = false
  } catch (err) {
    log('warn', `Update-Suche bei GitHub ging nicht: ${String(err)}`)
    offline = true
    broadcast()
    return
  }
  const newer = isGithubUpdateNewer(next, currentVersion()) ? next : null
  if (newer?.version !== gh?.version) {
    log('info', newer ? `Update auf GitHub: ${newer.version} (${newer.file})` : 'Kein neueres Release auf GitHub')
    gh = newer
  }
  broadcast()
}

async function check(): Promise<void> {
  if (source() === 'local') checkLocal()
  else if (source() === 'github') await checkGithub()
}

// ---------------------------------------------------------------- Prüfen, laden, installieren

function hashFile(path: string, algorithm: 'sha256' | 'sha512'): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = createHash(algorithm)
    createReadStream(path)
      .on('data', (d) => h.update(d))
      .on('end', () => resolve(h.digest('hex')))
      .on('error', reject)
  })
}

/**
 * Verbindung zum Download öffnen. Zuerst über Node (fetch): Electrons net.fetch lädt im laufenden Veyra
 * nur mit ~100 KB/s, Node im selben Moment mit mehreren MB/s (gemessen, 16.12.2026). Geht Node nicht durch
 * (z. B. Firmen-Proxy, den nur Windows kennt), dann doch über net.fetch.
 */
async function openDownload(url: string, signal: AbortSignal): Promise<Response> {
  const init = { headers: { 'User-Agent': userAgent() }, signal }
  try {
    return await fetch(url, init)
  } catch (err) {
    if (signal.aborted) throw err
    log('warn', `Update: Download über Node ging nicht (${String(err)}) – versuche es über Electron`)
    return net.fetch(url, init)
  }
}

/** Setup herunterladen (in Stücken direkt auf die Festplatte, mit Fortschritt). Bricht ab, wenn 60 s nichts kommt. */
async function download(u: GithubUpdate, target: string): Promise<void> {
  const ctrl = new AbortController()
  let idle = setTimeout(() => ctrl.abort(), 60000)
  const part = `${target}.part`
  const out = createWriteStream(part)
  let streamError: Error | null = null
  out.on('error', (e) => (streamError = e))
  try {
    const res = await openDownload(u.url, ctrl.signal)
    if (!res.ok || !res.body) throw new Error(`Download antwortet mit ${res.status}`)
    const reader = res.body.getReader()
    let got = 0
    let shown = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      clearTimeout(idle)
      idle = setTimeout(() => ctrl.abort(), 60000)
      got += value.length
      if (got > u.size) throw new Error('Datei größer als angekündigt')
      if (streamError) throw streamError
      if (!out.write(value)) await new Promise((r) => out.once('drain', r))
      if (got / u.size - shown >= 0.01) {
        shown = got / u.size
        downloading = shown
        broadcast()
      }
    }
  } finally {
    clearTimeout(idle)
    await new Promise<void>((r) => out.end(() => r()))
  }
  if (streamError) throw streamError
  renameSync(part, target)
}

async function installLocal(): Promise<{ ok: boolean; error?: string }> {
  checkLocal()
  if (!found) return { ok: false, error: t('Kein Update gefunden.') }
  const setup = join(updateDir(), found.file)
  try {
    if (statSync(setup).size !== found.size || (await hashFile(setup, 'sha512')) !== found.sha512) {
      log('warn', `Update: ${setup} passt nicht zur Prüfsumme – wird nicht gestartet`)
      return { ok: false, error: t('Die Update-Datei ist unvollständig oder verändert. Bitte das Setup neu bauen lassen.') }
    }
  } catch (err) {
    return { ok: false, error: t('Update-Datei nicht lesbar: {error}', { error: String(err) }) }
  }
  setupPath = setup
  return startInstall(found.version)
}

const sameFile = async (file: string, u: GithubUpdate): Promise<boolean> =>
  existsSync(file) && statSync(file).size === u.size && (await hashFile(file, 'sha256')) === u.sha256

async function installGithub(): Promise<{ ok: boolean; error?: string; opened?: boolean }> {
  const u = gh
  if (!u) return { ok: false, error: t('Kein Update gefunden.') }
  if (!installedWithSetup()) {
    await shell.openExternal(u.page)
    return { ok: true, opened: true }
  }
  if (downloading !== null) return { ok: false, error: t('Das Update wird schon heruntergeladen.') }
  const dir = join(app.getPath('temp'), 'veyra-update')
  const file = join(dir, u.file)
  try {
    mkdirSync(dir, { recursive: true })
    if (!(await sameFile(file, u))) {
      log('info', `Update: lade ${u.url}`)
      downloading = 0
      broadcast()
      await download(u, file)
      downloading = null
      if (!(await sameFile(file, u))) {
        rmSync(file, { force: true })
        log('warn', `Update: ${u.file} passt nicht zur Prüfsumme von GitHub – gelöscht`)
        broadcast()
        return { ok: false, error: t('Die heruntergeladene Datei passt nicht zur Prüfsumme. Bitte später noch einmal versuchen.') }
      }
      log('info', `Update: ${u.file} geladen und geprüft (SHA-256 ${u.sha256})`)
    }
  } catch (err) {
    downloading = null
    rmSync(`${file}.part`, { force: true })
    log('warn', `Update: Download fehlgeschlagen: ${String(err)}`)
    broadcast()
    return { ok: false, error: t('Das Update konnte nicht heruntergeladen werden. Ist das Internet da? Bitte später noch einmal versuchen.') }
  }
  setupPath = file
  return startInstall(u.version)
}

/** Merken und Veyra normal schließen – das Setup startet beim Beenden (runInstallerOnQuit). */
function startInstall(version: string): { ok: boolean } {
  installing = true
  broadcast()
  log('info', `Update auf ${version} wird beim Schließen installiert`)
  // Normal beenden: ungespeicherte Änderungen/laufender Export → es wird gefragt. Bricht man dort ab,
  // bleibt Veyra offen und das Update kommt beim nächsten Schließen.
  setTimeout(() => app.quit(), 300)
  return { ok: true }
}

async function install(): Promise<{ ok: boolean; error?: string; opened?: boolean }> {
  if (source() === 'local') return installLocal()
  if (source() === 'github') return installGithub()
  return { ok: false, error: t('Updates gibt es nur im installierten Veyra.') }
}

/** Windows PowerShell (in jedem Windows eingebaut) – zeigt das Fortschrittsfenster */
const powershell = (): string => join(process.env['SystemRoot'] || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
const windowScript = (): string => (app.isPackaged ? join(process.resourcesPath, 'update', 'update-window.ps1') : join(app.getAppPath(), 'resources', 'update', 'update-window.ps1'))

/**
 * Fortschrittsfenster (resources/update/update-window.ps1) starten: wartet, bis Veyra zu ist, startet das
 * Setup still und zeigt den Fortschritt. Skript und Schrift werden vorher in den Temp-Ordner kopiert,
 * damit der Programmordner beim Installieren frei ist. false = ging nicht (dann Setup direkt starten).
 */
function startProgressWindow(setup: string, version: string, dryRun: boolean): boolean {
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
    const texts = {
      title: t('Veyra wird aktualisiert'),
      waiting: t('Warte, bis Veyra geschlossen ist …'),
      removing: t('Alte Version wird entfernt …'),
      installing: t('Neue Version wird installiert …'),
      failedTitle: t('Update hat nicht geklappt'),
      failed: t('Das Setup meldet Fehler {code}. Starte das Setup notfalls von Hand.'),
      done: t('Fertig – Veyra startet gleich neu …')
    }
    const info = { setup, setupArgs: SILENT_INSTALL_ARGS.join(' '), waitPid: process.pid, installDir: dirname(process.execPath), from: app.getVersion(), to: version, font, dryRun, texts }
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
  const version = availableVersion()
  if (!installing || !version || !setupPath) return
  const setup = setupPath
  try {
    writeFileSync(markerFile(), JSON.stringify({ buildId: found?.buildId, version, from: app.getVersion() }))
  } catch {
    /* nur für die Meldung danach */
  }
  if (process.env['VEYRA_UPDATE_DRYRUN']) {
    log('info', `Update (Probelauf): würde starten: "${setup}" ${SILENT_INSTALL_ARGS.join(' ')}`)
    startProgressWindow(setup, version, true)
    return
  }
  log('info', `Update: starte "${setup}" ${SILENT_INSTALL_ARGS.join(' ')}`)
  if (startProgressWindow(setup, version, false)) return
  spawn(setup, [...SILENT_INSTALL_ARGS], { detached: true, stdio: 'ignore', windowsHide: false }).unref()
}

/** Beim Start: Hat das letzte Update geklappt? (eigener Bau: Bau-Nummer, GitHub: Versionsnummer) */
function readMarker(): void {
  const file = markerFile()
  if (!existsSync(file)) return
  try {
    const m = JSON.parse(readFileSync(file, 'utf8')) as { buildId?: number; version?: string }
    const ok = typeof m.buildId === 'number' ? OWN_BUILD_ID >= m.buildId : typeof m.version === 'string' && compareVersions(app.getVersion(), m.version) >= 0
    if (ok) {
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
  const src = source()
  if (!src) return registerIpc()
  readMarker()
  registerIpc()
  app.on('will-quit', runInstallerOnQuit)
  if (src === 'local') {
    setTimeout(checkLocal, 4000)
    setInterval(checkLocal, 10 * 60 * 1000)
    app.on('browser-window-focus', () => checkLocal())
    return
  }
  // GitHub: einmal kurz nach dem Start und dann alle 6 Stunden – nur wenn in den Einstellungen erlaubt
  const auto = (): void => {
    if (getSettings().updateCheck) void checkGithub()
  }
  setTimeout(auto, 8000)
  setInterval(auto, 6 * 60 * 60 * 1000)
  onSettingsChange((s) => {
    if (s.updateCheck && !gh) void checkGithub()
  })
}

function registerIpc(): void {
  ipcMain.handle(IPC.updateGetState, () => {
    const s = state()
    // „Update installiert“ / „hat nicht geklappt“ nur einmal melden
    justUpdated = undefined
    failed = false
    return s
  })
  // „Nach Updates suchen“ fragt immer nach – auch wenn die automatische Suche ausgeschaltet ist
  ipcMain.handle(IPC.updateCheck, async () => {
    await check()
    return state()
  })
  ipcMain.handle(IPC.updateInstall, () => install())
}
