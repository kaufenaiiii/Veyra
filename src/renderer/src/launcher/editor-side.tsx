import { create } from 'zustand'
import type { LauncherAction, LauncherResult } from '@shared/ipc'
import { createEmptyProject } from '@shared/project/factory'
import type { FormatId } from '@shared/project/format'
import { showView } from '../app-view'
import { setRate, useEditor } from '../editor/store'
import { useToasts } from '../editor/toast'
import { setSetting, useSettings } from '../settings/settings-store'
import { ask } from '../ui/AskDialog'
import { NewProjectDialog } from './NewProjectDialog'
import { t } from '../i18n'

/**
 * Editor-Seite des Launchers: Aufträge aus dem Launcher ausführen, „Start“ (zurück zum Launcher)
 * und das Fenster „Neues Projekt“ im Editor (Strg+N).
 */

/** Neueste Fehlermeldung seit `since` (der Launcher zeigt sie, der Editor ist ja noch versteckt) */
function lastError(since: number): string | undefined {
  return useToasts
    .getState()
    .toasts.filter((t) => t.id > since && t.kind === 'error')
    .pop()?.text
}

export async function runLauncherAction(a: LauncherAction): Promise<LauncherResult> {
  const s = useEditor.getState()
  const since = Math.max(0, ...useToasts.getState().toasts.map((t) => t.id))
  let ok = false
  if (a.kind === 'new') ok = await s.createProject(a.options, a.dir)
  else if (a.kind === 'open') ok = await s.openProject(a.file)
  else ok = await s.newProjectFromMedia(a.paths)
  if (ok) showView('editor')
  return ok ? { ok } : { ok, message: lastError(since) }
}

/**
 * „Start“: zurück zum Launcher. Ungespeicherte Änderungen erst speichern (oder verwerfen);
 * danach wird das Projekt im Editor geschlossen. Ohne Launcher-Fenster (Tests) der eingebettete Start.
 */
export async function goHome(): Promise<void> {
  const s = useEditor.getState()
  if (s.rate !== 0) setRate(0)
  const hasWork = !!s.filePath || s.project.clips.length > 0 || s.project.media.length > 0
  if (s.dirty && hasWork) {
    const choice = await ask(t('Änderungen speichern?'), t('„{name}“ hat ungespeicherte Änderungen. Vor dem Wechsel zum Start speichern?', { name: s.project.name }), [
      { label: t('Speichern'), variant: 'primary' },
      { label: t('Nicht speichern'), variant: 'danger' },
      { label: t('Abbrechen') }
    ])
    if (choice === 2) return
    if (choice === 0 && !(await s.save())) return
  }
  if (!(await window.veyra.showLauncher())) return showView('start')
  // Editor ist jetzt versteckt: Projekt schließen (der Launcher öffnet das nächste)
  useEditor.getState().loadProject(createEmptyProject(), null)
}

export const useNewProjectDialog = create<{ format: FormatId | null }>(() => ({ format: null }))
export const openNewProjectDialog = (format: FormatId = '16:9'): void => useNewProjectDialog.setState({ format })

/** Fenster „Neues Projekt“ im Editor (Strg+N, Knopf in der Kopfzeile) */
export function EditorNewProjectDialog(): React.JSX.Element | null {
  const format = useNewProjectDialog((s) => s.format)
  const proxies = useSettings((s) => s.autoProxies)
  if (!format) return null
  const close = (): void => useNewProjectDialog.setState({ format: null })
  return (
    <NewProjectDialog
      format={format}
      proxies={proxies}
      onCancel={close}
      onCreate={(c) => {
        close()
        void (async () => {
          if (c.proxies !== proxies) await setSetting({ autoProxies: c.proxies, useProxies: c.proxies })
          await runLauncherAction({ kind: 'new', options: c.options, dir: c.dir })
        })()
      }}
    />
  )
}
