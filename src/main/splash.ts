import { BrowserWindow } from 'electron'
import { APP_NAME } from '@shared/app-info'
import { log } from './logger'
import { basename, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { splashHtml } from './splash-page'
import interFont from '../renderer/src/assets/fonts/inter/Inter-VF.ttf?asset'
import { t } from '@shared/i18n'

/** So lange steht das Startfenster mindestens (die Animation braucht etwa so lange) */
const MIN_SHOW_MS = 2600
/** Spätestens dann geht das Hauptfenster auf, auch wenn es noch nicht fertig gezeichnet hat */
const MAX_WAIT_MS = 15000

/**
 * Startfenster wie bei DaVinci: rahmenlos, mit Animation, solange das Hauptfenster im Hintergrund
 * lädt. Danach blendet das Hauptfenster ein und das Startfenster geht zu.
 */
export class Splash {
  private win: BrowserWindow | null
  private shownAt = 0

  constructor(version: string, icon: string) {
    const win = new BrowserWindow({
      width: 1040,
      height: 440,
      frame: false,
      transparent: true,
      resizable: false,
      maximizable: false,
      fullscreenable: false,
      show: false,
      center: true,
      title: APP_NAME,
      icon,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false }
    })
    this.win = win
    win.once('ready-to-show', () => {
      this.shownAt = Date.now()
      win.show()
    })
    win.on('closed', () => (this.win = null))
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', (e) => e.preventDefault())
    // Basis-Adresse = Ordner der Schrift, damit die Seite sie als Datei laden darf
    const html = splashHtml(APP_NAME, version, basename(interFont))
    void win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html), { baseURLForDataURL: pathToFileURL(dirname(interFont)).href + '/' }).catch((err) => {
      log('warn', `Startfenster ließ sich nicht laden: ${String(err)}`)
      this.close()
    })
  }

  /** Text unter dem Namen („Oberfläche wird geladen“ …) */
  status(text: string, done = false): void {
    const win = this.win
    if (!win || win.isDestroyed()) return
    void win.webContents.executeJavaScript(`setStatus(${JSON.stringify(text)}, ${done})`).catch(() => {})
  }

  /**
   * Hauptfenster ist bereit: Startfenster noch so lange stehen lassen, bis die Animation durch ist,
   * dann das Hauptfenster zeigen und das Startfenster schließen.
   */
  handOver(show: () => void): void {
    const win = this.win
    if (!win || win.isDestroyed()) return show()
    const since = this.shownAt ? Date.now() - this.shownAt : 0
    const wait = this.shownAt ? Math.max(0, MIN_SHOW_MS - since) : 400
    setTimeout(() => {
      this.status(t('Bereit'), true)
      setTimeout(() => {
        show()
        this.close()
      }, 350)
    }, wait)
  }

  close(): void {
    const win = this.win
    this.win = null
    if (win && !win.isDestroyed()) win.destroy()
  }
}

/** Sicherheitsnetz: hängt das Hauptfenster, nicht ewig nur das Startfenster zeigen */
export function splashFallback(show: () => void): void {
  setTimeout(show, MAX_WAIT_MS)
}
