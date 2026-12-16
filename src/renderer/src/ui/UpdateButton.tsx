import { useEffect, useState } from 'react'
import { ArrowDownToLine } from 'lucide-react'
import type { UpdateState } from '@shared/update'
import { toast } from '../editor/toast'
import { ask } from './AskDialog'

/**
 * Knopf „Update“ oben rechts (Editor und Launcher). Er erscheint nur, wenn im Bau-Ordner ein neueres
 * Setup liegt (src/main/update.ts). Klick → kurze Rückfrage → Veyra schließt sich (fragt vorher wie
 * immer nach dem Speichern), installiert still und startet neu.
 */
export function UpdateButton(): React.JSX.Element | null {
  const [s, setS] = useState<UpdateState | null>(null)

  useEffect(() => {
    let alive = true
    void window.veyra.updateGetState().then((st) => {
      if (!alive) return
      setS(st)
      if (st.justUpdated) toast(`Veyra wurde aktualisiert – jetzt Version ${st.justUpdated}`, 'info', undefined, 6000)
      if (st.failed) toast('Das Update hat nicht geklappt. Menü ☰ → Logs öffnen zeigt, warum.', 'error')
    })
    const off = window.veyra.onUpdateState(setS)
    return () => {
      alive = false
      off()
    }
  }, [])

  if (!s || s.status === 'none') return null
  if (s.status === 'installing')
    return (
      <span data-update="installing" className="flex h-9 items-center gap-1.5 rounded-full bg-success/12 px-3.5 text-[13px] font-medium text-success" title="Das Update wird installiert, sobald Veyra geschlossen ist">
        <ArrowDownToLine size={15} /> Update beim Schließen
      </span>
    )
  return (
    <button
      type="button"
      data-update="available"
      onClick={() => void installUpdate(s)}
      title={`Neue Version ${s.version} installieren (jetzt: ${s.current})`}
      className="animate-fade flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-success/14 px-3.5 text-[13px] font-semibold text-success transition-colors duration-200 ease-veyra hover:bg-success/24"
    >
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
      </span>
      Update
    </button>
  )
}

async function installUpdate(s: UpdateState): Promise<void> {
  const choice = await ask(
    `Update auf Version ${s.version}`,
    'Veyra schließt sich, installiert das Update (dauert etwa eine Minute, man sieht dabei nichts) und startet danach von selbst neu. Hast du ungespeicherte Änderungen, fragt Veyra vorher, ob sie gespeichert werden sollen.',
    [
      { label: 'Jetzt aktualisieren', variant: 'primary' },
      { label: 'Später', variant: 'secondary' }
    ]
  )
  if (choice !== 0) return
  const r = await window.veyra.updateInstall()
  if (!r.ok) toast(r.error ?? 'Update nicht möglich', 'error')
}

/** Menü „Nach Updates suchen“ */
export async function checkForUpdates(): Promise<void> {
  const s = await window.veyra.updateCheck()
  if (!s.supported && s.publicBuild) toast(`Diese Version ${s.current} sucht nicht selbst nach Updates. Neue Versionen gibt es auf github.com/kaufenaiiii/Veyra.`)
  else if (!s.supported) toast('Updates gibt es nur im installierten Veyra (nicht beim Start aus dem Entwicklungsordner).')
  else if (s.status === 'none') toast(`Veyra ist auf dem neuesten Stand (Version ${s.current}).`)
  else toast(`Version ${s.version} ist da – oben rechts auf „Update“ klicken.`)
}
