import { useEffect, useState } from 'react'
import { LifeBuoy } from 'lucide-react'
import type { RecoveryEntry } from '@shared/ipc'
import { useEditor } from './store'
import { toast } from './toast'

/** Nach einem Absturz: gesicherte Projekte zur Wiederherstellung anbieten. */
export function RecoveryDialog(): React.JSX.Element | null {
  const [entries, setEntries] = useState<RecoveryEntry[]>([])

  useEffect(() => {
    void window.veyra.recoveryList().then(setEntries)
  }, [])
  if (!entries.length) return null

  async function restore(e: RecoveryEntry): Promise<void> {
    try {
      const { project, missing } = await window.veyra.recoveryLoad(e.file)
      // als "ungespeichert" laden, damit der Nutzer bewusst speichert
      useEditor.getState().loadProject(project, e.originalFile, true)
      toast(`Wiederhergestellt: ${project.name}`)
      if (missing.length) toast(`${missing.length} Mediendatei(en) nicht gefunden`, 'error')
      await window.veyra.recoveryDiscard()
      setEntries([])
    } catch (err) {
      toast(`Wiederherstellen fehlgeschlagen: ${String(err)}`, 'error')
    }
  }

  async function discard(): Promise<void> {
    await window.veyra.recoveryDiscard()
    setEntries([])
  }

  return (
    <div className="animate-fade fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[6px]">
      <div className="w-[30rem] rounded-panel border border-border bg-surface p-5 shadow-dialog animate-pop">
        <div className="mb-3 flex items-center gap-2 text-lg font-semibold">
          <LifeBuoy className="text-accent" /> Projekt wiederherstellen?
        </div>
        <p className="mb-4 text-sm text-muted">Veyra wurde beim letzten Mal nicht richtig beendet. Es gibt eine automatische Sicherung:</p>
        <div className="mb-4 space-y-2">
          {entries.map((e) => (
            <button key={e.file} onClick={() => void restore(e)} className="w-full rounded-control border border-border bg-surface-2 p-3 text-left text-sm hover:border-accent">
              <div className="font-medium">{e.projectName}</div>
              <div className="text-xs text-muted">gesichert am {new Date(e.savedAt).toLocaleString('de-DE')}</div>
              {e.originalFile && <div className="truncate text-xs text-muted">{e.originalFile}</div>}
            </button>
          ))}
        </div>
        <div className="flex justify-end gap-2">
          <button onClick={() => void discard()} className="rounded-control px-3 py-1.5 text-sm text-muted hover:bg-border">
            Verwerfen
          </button>
          <button onClick={() => void restore(entries[0])} className="rounded-control bg-accent px-3 py-1.5 text-sm text-white hover:bg-accent-hover">
            Wiederherstellen
          </button>
        </div>
      </div>
    </div>
  )
}
