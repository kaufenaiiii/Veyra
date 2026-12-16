import { ContextMenu } from './ui/ContextMenu'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { loadFonts } from './render/fonts'
import './styles.css'

window.addEventListener('error', (e) => window.veyra?.log('error', `${e.message} @ ${e.filename}:${e.lineno}`))
window.addEventListener('unhandledrejection', (e) => window.veyra?.log('error', `Promise: ${String(e.reason)}`))

/** Oberflächen-Schrift vorab laden (lokale Datei, Millisekunden) – sonst zeichnet die Timeline kurz in einer Ersatzschrift */
const uiFont = (): Promise<unknown> => document.fonts.load("500 12px 'Inter'").catch(() => undefined)

if (location.hash === '#export') {
  // Unsichtbares Export-Fenster: keine Oberfläche, nur exportieren.
  void import('./export/export-window').then((m) => m.exportWindowMain())
} else if (location.hash === '#launcher') {
  // Launcher-Fenster: nur Start, Projekte, Einstellungen (der Editor lädt in seinem eigenen Fenster)
  void Promise.all([import('./launcher/LauncherApp'), uiFont()]).then(([{ LauncherApp }]) =>
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <LauncherApp />
        <ContextMenu />
      </StrictMode>
    )
  )
} else {
  // Schriften zuerst laden (lokale Dateien, dauert nur Millisekunden), damit Texte
  // in der Vorschau nie kurz in einer Ersatzschrift erscheinen.
  void Promise.all([loadFonts(), uiFont()]).finally(() =>
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <App />
        <ContextMenu />
      </StrictMode>
    )
  )
}
