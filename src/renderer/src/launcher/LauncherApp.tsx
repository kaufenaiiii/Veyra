import { useEffect } from 'react'
import { AskDialog } from '../ui/AskDialog'
import { Toasts } from '../ui/Toasts'
import { Launcher } from './Launcher'
import { useLanguage } from '../i18n'

// Dateien, die neben eine Ablagefläche fallen, sollen nicht das Fenster „öffnen“
window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('drop', (e) => e.preventDefault())

/** Eigenes Launcher-Fenster (#launcher): Aufträge gehen über den Hauptprozess an den Editor */
export function LauncherApp(): React.JSX.Element {
  useLanguage()
  useEffect(() => {
    window.veyra.log('info', 'Launcher geladen')
  }, [])
  // Einstellungen und Tastenkürzel sind Seiten im Launcher selbst (keine Fenster darüber)
  return (
    <div className="h-full">
      <Launcher windowed run={(a) => window.veyra.launcherAct(a)} />
      <AskDialog />
      <Toasts />
    </div>
  )
}
