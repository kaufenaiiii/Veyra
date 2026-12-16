import type { BrowserWindow } from 'electron'
import { join } from 'node:path'

/** Lädt die Oberfläche in ein Fenster (Entwicklungsmodus: Vite-Server, sonst gebaute Dateien). */
export function loadRenderer(win: BrowserWindow, hash = ''): Promise<void> {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) return win.loadURL(hash ? `${devUrl}#${hash}` : devUrl)
  return win.loadFile(join(__dirname, '../renderer/index.html'), hash ? { hash } : undefined)
}

export const preloadPath = (): string => join(__dirname, '../preload/index.js')
