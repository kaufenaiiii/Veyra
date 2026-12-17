import { BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { APP_NAME } from '@shared/app-info'
import { IPC, type LauncherAction, type LauncherResult, type WindowControl } from '@shared/ipc'
import { log } from './logger'
import { loadRenderer, preloadPath } from './window-load'
import { splashFallback, type Splash } from './splash'
import { t } from '@shared/i18n'

/**
 * Launcher wie bei CapCut: eigenes, randloses Fenster (Neues Projekt, Öffnen, Zuletzt geöffnet).
 * Das Editor-Fenster lädt unsichtbar dahinter. Ein Auftrag aus dem Launcher (neues Projekt, öffnen,
 * Videos hineingezogen) geht an den Editor; klappt er, blendet der Launcher aus und der Editor ein.
 */

let launcher: BrowserWindow | null = null
let editor: (() => BrowserWindow | null) | null = null
let icon = ''

/** Editor-Oberfläche hört zu → Aufträge können ankommen */
let editorReady = false
const readyWaiters: (() => void)[] = []
const whenEditorReady = (): Promise<void> => (editorReady ? Promise.resolve() : new Promise((r) => readyWaiters.push(r)))
function markEditorReady(): void {
  editorReady = true
  for (const r of readyWaiters.splice(0)) r()
}
let nextId = 1
const pending = new Map<number, (r: LauncherResult) => void>()

export function launcherWindow(): BrowserWindow | null {
  return launcher && !launcher.isDestroyed() ? launcher : null
}

/** Launcher-Fenster bauen (unsichtbar); mit Startfenster zeigt es sich nach dessen Animation */
export function createLauncher(splash: Splash | null = null): BrowserWindow {
  const win = new BrowserWindow({
    width: 1060,
    height: 700,
    minWidth: 880,
    minHeight: 600,
    frame: false,
    title: APP_NAME,
    icon,
    backgroundColor: '#0b0f1a',
    show: false,
    webPreferences: { preload: preloadPath(), sandbox: false, contextIsolation: true, nodeIntegration: false }
  })
  launcher = win
  let shown = false
  const show = (): void => {
    if (shown || win.isDestroyed()) return
    shown = true
    win.show()
    log('info', 'Launcher sichtbar')
  }
  win.once('ready-to-show', () => (splash ? splash.handOver(show) : show()))
  if (splash) {
    splash.status(t('Oberfläche wird geladen …'))
    win.webContents.once('dom-ready', () => splash.status(t('Projekte werden gesucht …')))
    win.on('closed', () => splash.close())
    splashFallback(() => {
      if (shown) return
      log('warn', 'Start: Launcher nach 15 s noch nicht fertig – wird trotzdem gezeigt')
      splash.close()
      show()
    })
  }
  win.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('render-process-gone', (_e, d) => log('error', `Launcher abgestürzt: ${d.reason}`))
  // Launcher zu und der Editor ist nicht zu sehen → Programm beenden (über das Editor-Fenster,
  // damit dessen Schutz vor ungespeicherten Änderungen greift)
  win.on('closed', () => {
    if (launcher === win) launcher = null
    const ed = editor?.()
    if (ed && !ed.isDestroyed() && !ed.isVisible()) ed.close()
  })
  void loadRenderer(win, 'launcher')
  return win
}

/** Sanft ausblenden (Fenster-Deckkraft), dann verstecken */
function fadeOutAndHide(win: BrowserWindow): Promise<void> {
  return new Promise((resolve) => {
    let o = 1
    const t = setInterval(() => {
      o -= 0.2
      if (win.isDestroyed()) {
        clearInterval(t)
        return resolve()
      }
      if (o > 0) return win.setOpacity(o)
      clearInterval(t)
      win.hide()
      win.setOpacity(1)
      resolve()
    }, 16)
  })
}

/** Auftrag im Editor ausführen; bei Erfolg Editor zeigen und Launcher ausblenden */
export async function runInEditor(action: LauncherAction): Promise<LauncherResult> {
  const ed = editor?.()
  if (!ed || ed.isDestroyed()) return { ok: false, message: t('Der Editor ist nicht bereit.') }
  await whenEditorReady()
  const id = nextId++
  const result = await new Promise<LauncherResult>((resolve) => {
    pending.set(id, resolve)
    ed.webContents.send(IPC.launcherRun, id, action)
  })
  log('info', `Launcher → Editor: ${action.kind} ${result.ok ? 'ok' : `nicht ausgeführt${result.message ? ` (${result.message})` : ''}`}`)
  if (result.ok) {
    if (!ed.isVisible()) ed.show()
    ed.focus()
    const l = launcherWindow()
    if (l?.isVisible()) await fadeOutAndHide(l)
  }
  return result
}

/** Zurück zum Launcher (Editor wird versteckt, bleibt aber geladen) */
async function showLauncher(): Promise<boolean> {
  const ed = editor?.()
  let l = launcherWindow()
  if (!l) {
    l = createLauncher()
    await new Promise<void>((resolve) => l!.once('ready-to-show', () => resolve()))
  }
  if (ed && !ed.isDestroyed()) {
    // Launcher dort zeigen, wo der Editor gerade ist
    const b = ed.getBounds()
    const lb = l.getBounds()
    l.setPosition(Math.round(b.x + (b.width - lb.width) / 2), Math.round(b.y + (b.height - lb.height) / 2))
  }
  l.show()
  l.focus()
  if (ed && !ed.isDestroyed()) ed.hide()
  return true
}

/**
 * IPC für Launcher und eigene Fenster-Knöpfe.
 * @param getEditor liefert das Editor-Fenster
 * @param enabled false = kein Launcher-Fenster (automatische Tests: der Editor zeigt ihn selbst)
 */
export function registerLauncherIpc(getEditor: () => BrowserWindow | null, windowIcon: string, enabled: boolean): void {
  editor = getEditor
  icon = windowIcon
  ipcMain.on(IPC.editorReady, (e) => {
    if (e.sender === getEditor()?.webContents) markEditorReady()
  })
  ipcMain.on(IPC.launcherResult, (_e, id: number, r: LauncherResult) => {
    pending.get(id)?.(r)
    pending.delete(id)
  })
  ipcMain.handle(IPC.launcherAct, (_e, action: LauncherAction) => runInEditor(action))
  ipcMain.handle(IPC.launcherShow, () => (enabled ? showLauncher() : false))
  ipcMain.on(IPC.windowControl, (e, c: WindowControl) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    if (!win) return
    if (c === 'minimize') win.minimize()
    else if (c === 'maximize') {
      if (win.isMaximized()) win.unmaximize()
      else win.maximize()
    } else if (c === 'fullscreen') win.setFullScreen(!win.isFullScreen())
    else if (c === 'devtools') win.webContents.toggleDevTools()
    else if (c === 'reload') win.webContents.reload()
    else win.close()
  })
  ipcMain.handle(IPC.pickFolder, async (e, title: string, defaultPath?: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const opts = { title, defaultPath, properties: ['openDirectory' as const, 'createDirectory' as const] }
    const r = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts)
    return r.canceled || !r.filePaths[0] ? null : r.filePaths[0]
  })
}

/** Editor-Fenster lädt neu (z. B. Ansicht → Neu laden) → wieder auf „bereit“ warten */
export function editorReloading(): void {
  editorReady = false
}
