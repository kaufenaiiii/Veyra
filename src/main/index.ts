import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron'
import { existsSync } from 'node:fs'
import { APP_ID, APP_NAME } from '@shared/app-info'
import { accelerator } from '@shared/shortcuts'
import { projectFileFromArgs } from '@shared/open-file'
import { IPC, type AppInfo, type LogLevel, type StartupTimes } from '@shared/ipc'
import { getLogDir, getLogFile, initLogger, log } from './logger'
import { handleMediaProtocol, registerMediaSchemePrivileges } from './media-protocol'
import { registerExportIpc } from './export'
import { cancelAllJobs, cancelJob, currentJobs } from './jobs'
import { AUDIO_EXT, cleanStaleParts, IMAGE_EXT, registerMediaIpc, VIDEO_EXT } from './media'
import { registerProjectIpc } from './project-io'
import { onRecentChanged, recentMenu, registerRecentIpc } from './recent'
import { getSettings, onSettingsChange, registerSettingsIpc } from './settings'
import { guardWindowClose, recoveryPending, registerSessionIpc, startSession } from './session'
import { registerSpeechIpc } from './speech'
import { registerTranscribeIpc } from './transcribe'
import { registerBeatsIpc } from './beats'
import { registerMatteIpc } from './matte'
import { registerTechTestIpc } from './techtest-ipc'
import { registerUpdate } from './update'
import { loadRenderer, preloadPath } from './window-load'
import { automaticTestRun } from './test-mode'
import { Splash, splashFallback } from './splash'
import { createLauncher, editorReloading, launcherWindow, registerLauncherIpc, runInEditor } from './launcher'
import appIcon from '../../build/icon.png?asset'
import { t } from '@shared/i18n'

/** Hauptfenster (Export-Fenster sind unsichtbare Nebenfenster) */
let mainWindow: BrowserWindow | null = null
/** Mit dieser Projektdatei wurde Veyra gestartet – die Oberfläche holt sie einmal ab */
let startupFile: string | null = automaticTestRun() ? null : projectFileFromArgs(process.argv)

app.setName(APP_NAME)
// Läuft Veyra schon, übernimmt das laufende Fenster (siehe claimSingleInstance) – dieses zweite
// Programm beendet sich sofort, bevor es Sitzung, Sicherung oder Logs anfasst.
if (!claimSingleInstance()) {
  app.exit(0)
  process.exit(0) // sofort – nichts darunter darf mehr laufen
}
initLogger()
registerMediaSchemePrivileges()
// Leistungs-Messung: Speicher genau messen und vorher aufräumen können (nur im Messlauf)
if (process.env['VEYRA_PERFTEST_MEDIA']) {
  app.commandLine.appendSwitch('js-flags', '--expose-gc')
  app.commandLine.appendSwitch('enable-precise-memory-info')
}

process.on('uncaughtException', (err) => log('error', `Unbehandelter Fehler: ${err.stack ?? err}`))
process.on('unhandledRejection', (err) => log('error', `Unbehandeltes Promise: ${String(err)}`))

function openLogs(): void {
  void shell.openPath(getLogDir())
}

/** Startzeiten (ms ab Prozessstart) – im Log und für die Leistungs-Messung */
const sinceStart = (): number => Math.round(process.uptime() * 1000)
const startup = { windowShown: 0, pageLoaded: 0 }

function buildMenu(win: BrowserWindow): void {
  // Seit 7.4 ist das Fenster randlos: Windows zeigt diese Menüleiste nicht mehr an. Sie bleibt als
  // unsichtbarer Träger für F11 (Vollbild), Strg+R und Strg+Umschalt+I; alle Befehle stehen im
  // kleinen Menü der Kopfzeile (src/renderer/src/editor/EditorHeader.tsx).
  // Die Tastenkürzel selbst verarbeitet die Oberfläche; im Menü werden sie nur angezeigt.
  // Die Kürzel kommen aus derselben Liste wie in der Oberfläche (src/shared/shortcuts.ts).
  const cmd = (label: string, command: string): Electron.MenuItemConstructorOptions => ({
    label,
    accelerator: accelerator(command),
    registerAccelerator: false,
    click: () => win.webContents.send(IPC.menuCommand, command)
  })
  const menu = Menu.buildFromTemplate([
    {
      label: 'Datei',
      submenu: [
        cmd('Neues Projekt', 'new'),
        cmd('Projekt öffnen …', 'open'),
        recentMenu((file) => win.webContents.send(IPC.recentOpen, file)),
        cmd('Speichern', 'save'),
        cmd('Speichern unter …', 'saveAs'),
        { type: 'separator' },
        cmd('Medien importieren …', 'import'),
        cmd('Video exportieren …', 'export'),
        { type: 'separator' },
        cmd('Einstellungen …', 'settings'),
        { type: 'separator' },
        { label: 'Beenden', click: () => win.close() }
      ]
    },
    {
      label: 'Bearbeiten',
      submenu: [
        cmd('Rückgängig', 'undo'),
        cmd('Wiederholen', 'redo'),
        { type: 'separator' },
        cmd('Ausschneiden', 'cut'),
        cmd('Kopieren', 'copy'),
        cmd('Einfügen', 'paste'),
        cmd('Verdoppeln', 'duplicate'),
        cmd('Alles auswählen', 'selectAll'),
        { type: 'separator' },
        cmd('Teilen am Abspielkopf', 'split'),
        cmd('Löschen', 'delete'),
        cmd('Marker setzen / entfernen', 'marker'),
        { type: 'separator' },
        cmd('In-Punkt setzen', 'in'),
        cmd('Out-Punkt setzen', 'out'),
        cmd('In/Out-Bereich entfernen', 'clearInOut'),
        { type: 'separator' },
        cmd('Zum vorherigen Marker/Schnitt', 'prevPoint'),
        cmd('Zum nächsten Marker/Schnitt', 'nextPoint'),
        { type: 'separator' },
        cmd('Stille entfernen …', 'silence'),
        cmd('Auf den Beat …', 'beatSync')
      ]
    },
    {
      label: 'Ansicht',
      submenu: [
        { role: 'reload', label: 'Neu laden' },
        { role: 'toggleDevTools', label: 'Entwicklerwerkzeuge' },
        { type: 'separator' },
        { role: 'togglefullscreen', label: 'Vollbild' }
      ]
    },
    {
      label: 'Hilfe',
      submenu: [
        cmd('Tastenkürzel', 'shortcuts'),
        { type: 'separator' },
        { label: 'Logs öffnen', click: openLogs },
        { label: `Über ${APP_NAME}`, click: () => win.webContents.send('menu:about') }
      ]
    }
  ])
  Menu.setApplicationMenu(menu)
}


/**
 * Nur ein Veyra gleichzeitig (außer bei automatischen Tests): Doppelklick auf eine .veyra-Datei,
 * während Veyra läuft, öffnet sie im laufenden Fenster statt in einem zweiten Programm.
 */
function claimSingleInstance(): boolean {
  if (automaticTestRun()) return true
  if (!app.requestSingleInstanceLock()) return false
  app.on('second-instance', (_e, argv) => {
    const win = mainWindow
    if (!win || win.isDestroyed()) return
    const front = win.isVisible() ? win : (launcherWindow() ?? win)
    if (front.isMinimized()) front.restore()
    front.focus()
    const file = projectFileFromArgs(argv)
    if (file && existsSync(file)) {
      log('info', `Projekt per Doppelklick (Veyra lief schon): ${file}`)
      if (win.isVisible()) win.webContents.send(IPC.recentOpen, file)
      else void runInEditor({ kind: 'open', file })
    }
  })
  return true
}

/**
 * Glas-Effekt (Windows 11 „Mica“): das Hintergrundbild schimmert durch die Lücken zwischen den Bereichen.
 * Dafür muss der Fenster-Hintergrund durchsichtig sein; die Oberfläche legt eine dunkle Schicht darüber.
 */
function applyGlass(win: BrowserWindow, on: boolean): void {
  if (process.platform !== 'win32') return
  try {
    win.setBackgroundMaterial(on ? 'mica' : 'none')
    win.setBackgroundColor(on ? '#00000000' : '#06080e')
  } catch (err) {
    log('warn', `Glas-Effekt nicht möglich: ${String(err)}`)
  }
}

/**
 * Editor-Fenster. showNow = gleich zeigen (Projekt beim Start, Wiederherstellen, automatische Tests);
 * sonst lädt es unsichtbar hinter dem Launcher.
 */
function createWindow(splash: Splash | null = null, showNow = true): void {
  const win = new BrowserWindow({
    width: 1600,
    height: 900,
    minWidth: 1100,
    minHeight: 650,
    title: APP_NAME,
    icon: appIcon,
    // randlos: eigene Kopfzeile mit Fenster-Knöpfen (Windows behält Ränder zum Ziehen und das Einrasten)
    frame: false,
    backgroundColor: '#06080e',
    show: false,
    webPreferences: {
      preload: preloadPath(),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow = win
  applyGlass(win, getSettings().glass)
  onSettingsChange((s) => !win.isDestroyed() && applyGlass(win, s.glass))
  buildMenu(win)
  // Liste „Zuletzt geöffnet“ geändert → Menü neu bauen
  onRecentChanged(() => {
    if (!win.isDestroyed()) buildMenu(win)
  })
  guardWindowClose(win)
  let shown = false
  const show = (): void => {
    if (shown || win.isDestroyed()) return
    shown = true
    startup.windowShown = sinceStart()
    win.show()
    log('info', `Start: Fenster sichtbar nach ${startup.windowShown} ms${splash ? ' (nach dem Startfenster)' : ''}`)
  }
  win.once('ready-to-show', () => {
    if (showNow) splash ? splash.handOver(show) : show()
    else startup.windowShown = sinceStart() // fertig gezeichnet, wartet hinter dem Launcher
  })
  win.webContents.on('did-start-loading', editorReloading)
  if (splash && showNow) {
    splashFallback(() => {
      if (shown) return
      log('warn', 'Start: Hauptfenster nach 15 s noch nicht fertig – wird trotzdem gezeigt')
      splash.close()
      show()
    })
    splash.status(t('Oberfläche wird geladen …'))
    win.webContents.once('dom-ready', () => splash.status(t('Projekt wird vorbereitet …')))
    win.on('closed', () => splash.close())
  }
  win.webContents.once('did-finish-load', () => (startup.pageLoaded = sinceStart()))

  win.webContents.on('render-process-gone', (_e, details) =>
    log('error', `Oberfläche abgestürzt: ${details.reason} (exit ${details.exitCode})`)
  )
  // Externe Links im normalen Browser öffnen, nicht im Programm.
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })

  // Hauptfenster zu → laufende Jobs beenden und unsichtbare Fenster (Export) schließen,
  // sonst würde das Programm im Hintergrund weiterlaufen.
  win.on('closed', () => {
    cancelAllJobs()
    for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.destroy()
  })

  void loadRenderer(win)
}

ipcMain.handle(IPC.getAppInfo, (): AppInfo => ({
  name: APP_NAME,
  version: app.getVersion(),
  electron: process.versions.electron,
  chrome: process.versions.chrome,
  node: process.versions.node,
  logFile: getLogFile()
}))
ipcMain.handle(IPC.openLogs, () => openLogs())
ipcMain.handle(IPC.startupFile, () => {
  const file = startupFile
  startupFile = null
  return file
})
ipcMain.handle(IPC.startupTimes, (): StartupTimes => ({ ...startup, processStart: Date.now() - sinceStart() }))
ipcMain.on(IPC.log, (_e, level: LogLevel, message: string) => log(level, `[UI] ${message}`))

ipcMain.handle(IPC.pickMedia, async () => {
  const r = await dialog.showOpenDialog({
    title: t('Medien importieren'),
    properties: ['openFile', 'multiSelections'],
    filters: [
      { name: t('Alle Medien'), extensions: [...VIDEO_EXT, ...AUDIO_EXT, ...IMAGE_EXT] },
      { name: t('Videos'), extensions: VIDEO_EXT },
      { name: t('Ton'), extensions: AUDIO_EXT },
      { name: t('Bilder'), extensions: IMAGE_EXT }
    ]
  })
  return r.canceled ? [] : r.filePaths
})
ipcMain.handle(IPC.lutPickPath, async (e) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  const opts = { title: t('LUT-Datei wählen'), properties: ['openFile' as const], filters: [{ name: t('LUT (3D, .cube)'), extensions: ['cube'] }] }
  const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
  return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
})
ipcMain.handle(IPC.jobsList, () => currentJobs())
ipcMain.handle(IPC.jobsCancel, (_e, id: number) => cancelJob(id))

startSession()
registerTechTestIpc()
registerProjectIpc()
registerRecentIpc()
registerSettingsIpc()
registerMediaIpc()
registerSessionIpc()
registerExportIpc()
registerSpeechIpc()
registerTranscribeIpc()
registerBeatsIpc()
registerMatteIpc()
registerUpdate()

// Windows: Taskleiste und Verknüpfungen ordnen das Fenster dieser ID zu (gleich wie appId im Setup)
if (process.platform === 'win32') app.setAppUserModelId(APP_ID)

if (startupFile && !existsSync(startupFile)) startupFile = null
if (startupFile) log('info', `Gestartet mit Projekt: ${startupFile}`)

app.whenReady().then(() => {
  cleanStaleParts()
  handleMediaProtocol()
  // Startfenster wie bei DaVinci – nicht bei automatischen Tests (dort zählt die Startzeit).
  // Danach der Launcher; gleich in den Editor bei Projekt-Datei, Wiederherstellen oder Tests.
  getSettings() // legt auch die Sprache fest – vor dem Startfenster
  const test = automaticTestRun()
  const direct = test || !!startupFile || recoveryPending()
  const splash = test ? null : new Splash(app.getVersion(), appIcon)
  registerLauncherIpc(() => mainWindow, appIcon, !test)
  createWindow(splash, direct)
  if (!direct) createLauncher(splash)
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(null, true)
  })
})

app.on('window-all-closed', () => {
  log('info', 'Programm beendet')
  app.quit()
})
