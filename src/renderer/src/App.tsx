import { useEffect } from 'react'
import { showView, useView } from './app-view'
import { Editor, Toasts } from './editor/Editor'
import { EditorHeader } from './editor/EditorHeader'
import { layoutForTests } from './editor/layout-store'
import { useExportFinishedToasts } from './editor/ExportDialog'
import { RecoveryDialog } from './editor/RecoveryDialog'
import { runSelftest } from './editor/selftest'
import { handleKeyDown, runCommand } from './editor/shortcuts'
import { setRate, useEditor } from './editor/store'
import { EFFECT_ERRORS, EFFECTS } from './render/effects'
import { TEXT_ANIM_ERRORS, TEXT_ANIMS } from './render/text-anims'
import { TRANSITION_ERRORS, TRANSITIONS } from './render/transitions'
import { SettingsDialog } from './settings/SettingsDialog'
import { uiStats } from './perf-stats'
import { runPerftest } from './editor/perftest'
import { ShortcutsDialog, useShortcutsDialog } from './editor/ShortcutsDialog'
import { SearchDialog } from './editor/SearchDialog'
import { matchShortcut } from '@shared/shortcuts'
import { useSettings, useSettingsDialog } from './settings/settings-store'
import { Launcher } from './launcher/Launcher'
import { EditorNewProjectDialog, runLauncherAction, useNewProjectDialog } from './launcher/editor-side'
import { AskDialog, askOpen } from './ui/AskDialog'
import { TechTest } from './techtest/TechTest'
import { t, useLanguage } from './i18n'
import { projectDisplayName } from '@shared/project/factory'

// Dateien, die NEBEN eine Ablagefläche fallen, sollen nicht das Fenster "öffnen".
window.addEventListener('dragover', (e) => e.preventDefault())
window.addEventListener('drop', (e) => e.preventDefault())

/** Befehle, die auch außerhalb des Editors gelten (sie wechseln erst nach Erfolg in den Editor). */
const FILE_COMMANDS = new Set(['new', 'open', 'save', 'saveAs', 'settings', 'shortcuts'])

/** Tasten außerhalb des Editors: nur Neu/Öffnen/Speichern, damit nichts unsichtbar geschnitten wird. */
/** Außerhalb des Editors (Startbildschirm, Technik-Test) gelten nur diese Tasten. */
function fileKey(e: KeyboardEvent): string | null {
  const cmd = matchShortcut(e)
  return cmd && FILE_COMMANDS.has(cmd) ? cmd : null
}

export function App(): React.JSX.Element {
  const view = useView((s) => s.view)
  useLanguage()
  useExportFinishedToasts()

  useEffect(() => {
    uiStats.appMountedAt = performance.now()
    window.veyra.log('info', `Oberfläche geladen (${TEXT_ANIMS.size} Text-Animationen, ${EFFECTS.size} Effekte, ${TRANSITIONS.size} Übergänge)`)
    for (const e of [...TEXT_ANIM_ERRORS, ...EFFECT_ERRORS, ...TRANSITION_ERRORS]) window.veyra.log('warn', e)
    // automatischer Technik-Test (VEYRA_TECHTEST_FILE) → gleich den Test-Bildschirm zeigen
    void window.veyra.autoConfig().then(async (cfg) => {
      if (cfg?.mode === 'techtest') showView('techtest')
      if (cfg) layoutForTests()
      if (cfg?.mode === 'selftest') {
        showView('editor')
        await new Promise((r) => setTimeout(r, 300))
        try {
          await runSelftest(cfg.file, cfg.outDir)
        } catch (err) {
          window.veyra.log('error', `SELFTEST abgebrochen: ${String(err)}`)
        }
        if (cfg.quitWhenDone) await window.veyra.closeNow()
      }
      if (cfg?.mode === 'perftest') {
        try {
          await runPerftest(cfg.file, cfg.outDir)
        } catch (err) {
          window.veyra.log('error', `PERF abgebrochen: ${String(err)}`)
        }
        if (cfg.quitWhenDone) await window.veyra.closeNow()
      }
    })
  }, [])

  // Tastenkürzel und Menü für das ganze Fenster
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (useView.getState().view === 'editor') return handleKeyDown(e)
      const cmd = fileKey(e)
      if (!cmd || useSettingsDialog.getState().open || useShortcutsDialog.getState().open || useNewProjectDialog.getState().format || askOpen()) return
      e.preventDefault()
      runCommand(cmd)
    }
    window.addEventListener('keydown', onKey)
    const offMenu = window.veyra.onMenuCommand((cmd) => {
      if (!FILE_COMMANDS.has(cmd)) showView('editor')
      runCommand(cmd)
    })
    const offRecent = window.veyra.onRecentOpen((file) => void useEditor.getState().openProject(file))
    // Aufträge aus dem Launcher-Fenster (neues Projekt, öffnen, Videos) – danach zeigt der Hauptprozess dieses Fenster
    const offLauncher = window.veyra.onLauncherRun(runLauncherAction)
    window.veyra.editorReady()
    // Mit einer .veyra-Datei gestartet (Doppelklick im Explorer) → gleich öffnen
    void window.veyra.takeStartupFile().then((file) => {
      if (file) void useEditor.getState().openProject(file)
    })
    return () => {
      window.removeEventListener('keydown', onKey)
      offMenu()
      offRecent()
      offLauncher()
    }
  }, [])

  // Editor verlassen → Wiedergabe anhalten
  useEffect(() => {
    if (view !== 'editor' && useEditor.getState().rate !== 0) setRate(0)
  }, [view])

  // Glas-Effekt: Fenster-Hintergrund durchsichtig (Windows legt „Mica“ darunter), dunkle Schicht darüber
  const glass = useSettings((s) => s.glass)
  useEffect(() => {
    document.documentElement.classList.toggle('veyra-glass', glass)
  }, [glass])

  return (
    <div className={`flex h-full flex-col transition-colors duration-500 ${glass ? 'bg-[rgba(6,8,14,0.78)]' : 'bg-bg'}`}>
      <EditorHeader />

      <main className="relative min-h-0 flex-1 px-3.5 pb-3">
        {view === 'techtest' ? (
          <TechTest />
        ) : (
          // Der Editor bleibt hinter dem Startbildschirm geladen (schnelles Zurück, keine neue Grafik-Ebene)
          <div className="h-full" inert={view === 'start'}>
            <Editor />
          </div>
        )}
        {view === 'start' && (
          // eingebetteter Start (automatische Tests; sonst hat der Launcher sein eigenes Fenster)
          <div className="absolute inset-0 z-20 px-3.5 pb-3">
            <EmbeddedLauncher />
          </div>
        )}
      </main>
      <RecoveryDialog />
      <EditorNewProjectDialog />
      <AskDialog />
      <SettingsDialog />
      <ShortcutsDialog />
      <SearchDialog />
      <Toasts />
    </div>
  )
}

function EmbeddedLauncher(): React.JSX.Element {
  const name = projectDisplayName(useEditor((s) => s.project.name))
  const dirty = useEditor((s) => s.dirty)
  const hasWork = useEditor((s) => !!s.filePath || s.project.clips.length > 0 || s.project.media.length > 0)
  const activeFile = useEditor((s) => s.filePath)
  return <Launcher activeFile={activeFile} windowed={false} run={runLauncherAction} back={hasWork ? { label: dirty ? t('{name} (ungespeichert)', { name }) : name, onClick: () => showView('editor') } : undefined} />
}
