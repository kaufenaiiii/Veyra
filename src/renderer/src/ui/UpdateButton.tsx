import { useEffect, useState } from 'react'
import { ArrowDownToLine } from 'lucide-react'
import { GITHUB_REPO } from '@shared/app-info'
import type { UpdateState } from '@shared/update'
import { toast } from '../editor/toast'
import { ask } from './AskDialog'
import { t } from '../i18n'

/**
 * Knopf „Update“ oben rechts (Editor und Launcher). Er erscheint nur, wenn es eine neuere Version gibt –
 * im eigenen Bau-Ordner oder auf GitHub (src/main/update.ts). Klick → kurze Rückfrage → (bei GitHub
 * Setup herunterladen und prüfen) → Veyra schließt sich (fragt vorher wie immer nach dem Speichern),
 * installiert still und startet neu. Version ohne Installation: öffnet die Download-Seite.
 */
export function UpdateButton(): React.JSX.Element | null {
  const [s, setS] = useState<UpdateState | null>(null)

  useEffect(() => {
    let alive = true
    void window.veyra.updateGetState().then((st) => {
      if (!alive) return
      setS(st)
      if (st.justUpdated) toast(t('Veyra wurde aktualisiert – jetzt Version {v}', { v: st.justUpdated }), 'info', undefined, 6000)
      if (st.failed) toast(t('Das Update hat nicht geklappt. Menü ☰ → Logs öffnen zeigt, warum.'), 'error')
    })
    const off = window.veyra.onUpdateState(setS)
    return () => {
      alive = false
      off()
    }
  }, [])

  if (!s || s.status === 'none') return null
  if (s.status === 'downloading')
    return (
      <span data-update="downloading" className="flex h-9 items-center gap-1.5 rounded-full bg-success/12 px-3.5 text-[13px] font-medium tabular-nums text-success" title={t('Version {v} wird heruntergeladen', { v: s.version ?? '' })}>
        <ArrowDownToLine size={15} className="animate-pulse" /> {t('Update lädt …')} {Math.round((s.progress ?? 0) * 100)} %
      </span>
    )
  if (s.status === 'installing')
    return (
      <span data-update="installing" className="flex h-9 items-center gap-1.5 rounded-full bg-success/12 px-3.5 text-[13px] font-medium text-success" title={t('Das Update wird installiert, sobald Veyra geschlossen ist')}>
        <ArrowDownToLine size={15} /> {t('Update beim Schließen')}
      </span>
    )
  return (
    <button
      type="button"
      data-update="available"
      onClick={() => void installUpdate(s)}
      title={t('Neue Version {v} installieren (jetzt: {current})', { v: s.version ?? '', current: s.current })}
      className="animate-fade flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-success/14 px-3.5 text-[13px] font-semibold text-success transition-colors duration-200 ease-veyra hover:bg-success/24"
    >
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success opacity-60" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-success" />
      </span>
      {t('Update')}
    </button>
  )
}

async function installUpdate(s: UpdateState): Promise<void> {
  if (s.manual) {
    const choice = await ask(
      t('Version {v} ist da', { v: s.version ?? '' }),
      t('Du nutzt Veyra ohne Installation. Lade auf der Download-Seite die neue ZIP-Datei herunter und entpacke sie anstelle der alten. Deine Projekte und Einstellungen bleiben erhalten.'),
      [
        { label: t('Download-Seite öffnen'), variant: 'primary' },
        { label: t('Später'), variant: 'secondary' }
      ]
    )
    if (choice !== 0) return
    const r = await window.veyra.updateInstall()
    if (!r.ok) toast(r.error ?? t('Seite konnte nicht geöffnet werden'), 'error')
    return
  }
  const choice = await ask(
    t('Update auf Version {v}', { v: s.version ?? '' }),
    s.source === 'github'
      ? t('Veyra lädt das Update herunter, prüft es, schließt sich dann, installiert das Update mit einem Fortschrittsfenster und startet danach von selbst neu. Hast du ungespeicherte Änderungen, fragt Veyra vorher, ob sie gespeichert werden sollen.')
      : t('Veyra schließt sich, installiert das Update mit einem Fortschrittsfenster und startet danach von selbst neu. Hast du ungespeicherte Änderungen, fragt Veyra vorher, ob sie gespeichert werden sollen.'),
    [
      { label: t('Jetzt aktualisieren'), variant: 'primary' },
      { label: t('Später'), variant: 'secondary' }
    ]
  )
  if (choice !== 0) return
  const r = await window.veyra.updateInstall()
  if (!r.ok) toast(r.error ?? t('Update nicht möglich'), 'error')
}

/** Menü „Nach Updates suchen“ */
export async function checkForUpdates(): Promise<void> {
  const s = await window.veyra.updateCheck()
  if (!s.supported && s.publicBuild) toast(t('Neue Versionen gibt es auf {url}.', { url: `github.com/${GITHUB_REPO}` }))
  else if (!s.supported) toast(t('Updates gibt es nur im installierten Veyra (nicht beim Start aus dem Entwicklungsordner).'))
  else if (s.offline) toast(t('GitHub ist gerade nicht erreichbar. Ist das Internet da? Bitte später noch einmal versuchen.'), 'error')
  else if (s.status === 'none') toast(t('Veyra ist auf dem neuesten Stand (Version {v}).', { v: s.current }))
  else toast(t('Version {v} ist da – oben rechts auf „Update“ klicken.', { v: s.version ?? '' }))
}
