import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, LayoutPanelTop, Menu, Redo2, Search, Undo2 } from 'lucide-react'
import { APP_NAME } from '@shared/app-info'
import { LAYOUT_PRESETS, presetOf } from '@shared/layout'
import { FORMATS, formatOf } from '@shared/project/format'
import { comboText, SHORTCUTS } from '@shared/shortcuts'
import { showView, useView } from '../app-view'
import { goHome } from '../launcher/editor-side'
import { setSetting, useSettings } from '../settings/settings-store'
import { ask } from '../ui/AskDialog'
import { Button } from '../ui/Button'
import { CheckTile } from '../ui/CheckTile'
import { WindowButtons } from '../ui/WindowButtons'
import { checkForUpdates, UpdateButton } from '../ui/UpdateButton'
import { JobsIndicator } from './JobsIndicator'
import { applyPreset, useLayout } from './layout-store'
import { runCommand } from './shortcuts'
import { useEditor } from './store'
import { t, tx } from '../i18n'
import { projectDisplayName } from '@shared/project/factory'

/** Befehle, die auch außerhalb der Editor-Ansicht gelten (alle anderen wechseln erst in den Editor) */
const FILE_COMMANDS = new Set(['new', 'open', 'save', 'saveAs', 'settings', 'shortcuts'])

const keysOf = (command: string): string | undefined => {
  const c = SHORTCUTS.find((s) => s.command === command)?.keys[0]
  return c ? comboText(c) : undefined
}

/** Klick außerhalb oder Esc schließt ein aufgeklapptes Menü */
function useDismiss(open: boolean, close: () => void): React.RefObject<HTMLDivElement | null> {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        close()
      }
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey, true)
    }
  }, [open, close])
  return ref
}

/**
 * Kopfzeile des randlosen Editor-Fensters: Projekte (zurück zum Launcher), Rückgängig/Wiederholen,
 * Menü (alle früheren Menü-Befehle), Name + Speicherstand, Hintergrund-Aufgaben, Layout, Exportieren
 * und die Fenster-Knöpfe. Die freie Fläche zieht das Fenster; Doppelklick maximiert.
 */
export function EditorHeader(): React.JSX.Element {
  const view = useView((s) => s.view)
  const name = projectDisplayName(useEditor((s) => s.project.name))
  const dirty = useEditor((s) => s.dirty)
  const saved = useEditor((s) => !!s.filePath)
  const format = useEditor((s) => formatOf(s.project))
  const undoLabel = useEditor((s) => s.undoLabel)
  const redoLabel = useEditor((s) => s.redoLabel)
  const inEditor = view === 'editor'
  const round = 'flex h-9 items-center rounded-full transition-colors duration-200 hover:bg-white/6 hover:text-white disabled:opacity-30 disabled:hover:bg-transparent'
  const noDrag = '[-webkit-app-region:no-drag]'
  const formatName = FORMATS.find((f) => f.id === format)?.name

  return (
    <header
      data-editor-header
      className="relative z-30 grid h-14 shrink-0 grid-cols-[1fr_auto_1fr] items-center pl-2 [-webkit-app-region:drag]"
      onDoubleClick={(e) => e.target === e.currentTarget && window.veyra.windowControl('maximize')}
    >
      <div className={`flex items-center gap-1.5 justify-self-start ${noDrag}`}>
        <button type="button" data-view="start" className={`${round} gap-1.5 pr-3 pl-2 text-[13px] font-medium text-[#c9cfdc]`} onClick={() => void goHome()} title={t('Zurück zu den Projekten')}>
          <ChevronLeft size={16} /> {t('Projekte')}
        </button>
        <AppMenu />
        {view === 'techtest' && (
          <button type="button" data-view="editor" className={`${round} px-3 text-[13px] font-medium text-[#c9cfdc]`} onClick={() => showView('editor')}>
            {t('Zum Editor')}
          </button>
        )}
        {inEditor && (
          <>
            <button type="button" aria-label={t('Rückgängig')} className={`${round} w-10 justify-center text-[#a3aabb]`} onClick={() => runCommand('undo')} disabled={!undoLabel} title={undoLabel ? `${t('Rückgängig: {action}', { action: undoLabel })} (${keysOf('undo')})` : t('Nichts rückgängig zu machen')}>
              <Undo2 size={18} />
            </button>
            <button type="button" aria-label={t('Wiederholen')} className={`${round} w-10 justify-center text-[#a3aabb]`} onClick={() => runCommand('redo')} disabled={!redoLabel} title={redoLabel ? `${t('Wiederholen: {action}', { action: redoLabel })} (${keysOf('redo')})` : t('Nichts zu wiederholen')}>
              <Redo2 size={18} />
            </button>
          </>
        )}
      </div>

      <div className="pointer-events-none flex min-w-0 flex-col items-center gap-px">
        {view === 'techtest' ? (
          <span className="text-sm font-semibold">{t('Technik-Test')}</span>
        ) : inEditor ? (
          <>
            <span data-project-name className="max-w-[40vw] truncate text-sm font-semibold">
              {name}
            </span>
            <span className="text-[11px] text-dim">
              {dirty ? <span className="text-accent-hover">{t('Nicht gespeichert')}</span> : saved ? t('Gespeichert') : t('Noch nicht gespeichert')}
              {formatName && ` · ${t(formatName)} ${format}`}
            </span>
          </>
        ) : (
          <span className="text-sm font-semibold">{APP_NAME}</span>
        )}
      </div>

      <div className={`flex items-center gap-2 justify-self-end ${noDrag}`}>
        <JobsIndicator />
        <UpdateButton />
        {inEditor && (
          <button
            type="button"
            data-action="open-search"
            className="flex h-9 w-[200px] items-center gap-2 rounded-full bg-white/5 pr-2 pl-3.5 text-[13px] text-muted transition-colors duration-200 hover:bg-white/8 hover:text-white max-[1180px]:w-9 max-[1180px]:justify-center max-[1180px]:p-0"
            onClick={() => runCommand('search')}
            title={`${t('Suchen: Was möchtest du tun?')} (${keysOf('search')})`}
            aria-label={`${t('Suchen')} (${keysOf('search')})`}
          >
            <Search size={15} className="shrink-0" />
            <span className="flex-1 text-left max-[1180px]:hidden">{t('Suchen …')}</span>
            <span className="rounded-[7px] bg-white/7 px-[7px] py-0.5 text-[11px] text-[#a3aabb] max-[1180px]:hidden">{keysOf('search')?.replace('+', ' ')}</span>
          </button>
        )}
        {inEditor && <LayoutMenu />}
        {inEditor && (
          <Button variant="primary" className="px-5 font-semibold" onClick={() => runCommand('export')} title={`${t('Video exportieren')} (${keysOf('export')})`}>
            {t('Exportieren')}
          </Button>
        )}
        <div className="ml-1">
          <WindowButtons height={40} />
        </div>
      </div>
    </header>
  )
}

/** „Layout“: fertige Aufteilungen und der Glas-Effekt */
function LayoutMenu(): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const sizes = useLayout((s) => s.sizes)
  const glass = useSettings((s) => s.glass)
  const ref = useDismiss(open, () => setOpen(false))
  const current = presetOf(sizes)
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        data-layout-button
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium text-[#d4d9e4] transition-colors duration-200 hover:bg-white/10 ${open ? 'bg-white/10' : 'bg-white/5'}`}
      >
        <LayoutPanelTop size={15} /> {t('Layout')}
      </button>
      {open && (
        <div data-layout-menu className="glass animate-pop absolute top-11 right-0 z-40 flex w-[290px] origin-top-right flex-col gap-0.5 rounded-[16px] p-2">
          <span className="px-3 pt-2 pb-1 text-[11px] font-semibold text-muted">{t('Aufteilung')}</span>
          {LAYOUT_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              data-layout-preset={p.id}
              aria-pressed={current === p.id}
              onClick={() => {
                applyPreset(p.id)
                setOpen(false)
              }}
              className={`flex min-h-12 flex-col items-start justify-center gap-0.5 rounded-[10px] px-3 py-1.5 text-left text-sm font-medium transition-colors hover:bg-white/7 ${current === p.id ? 'bg-accent/18' : ''}`}
            >
              {t(p.name)}
              <span className="text-xs font-normal text-muted">{t(p.hint)}</span>
            </button>
          ))}
          <span className="px-3 pt-2.5 pb-1 text-[11px] font-semibold text-muted">{t('Aussehen')}</span>
          <CheckTile data-setting="glass" on={glass} onChange={(v) => void setSetting({ glass: v })} label={t('Glas-Effekt')} hint={t('Hintergrundbild schimmert leicht durch (Windows 11)')} />
        </div>
      )}
    </div>
  )
}

type MenuItem = { label: string; command?: string; run?: () => void; keys?: string; data?: string }

/** Kleines Menü mit allen Befehlen der früheren Windows-Menüleiste */
function AppMenu(): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const ref = useDismiss(open, () => setOpen(false))
  const cmd = (label: string, command: string): MenuItem => ({ label: t(label), command, keys: keysOf(command) })
  const columns: { title: string; items: MenuItem[] }[][] = [
    [
      {
        title: t('Projekt'),
        items: [
          cmd(tx('Neues Projekt …'), 'new'),
          cmd(tx('Projekt öffnen …'), 'open'),
          cmd(tx('Speichern'), 'save'),
          cmd(tx('Speichern unter …'), 'saveAs'),
          cmd(tx('Medien importieren …'), 'import'),
          cmd(tx('Video exportieren …'), 'export')
        ]
      },
      {
        title: t('Programm'),
        items: [
          cmd(tx('Suchen …'), 'search'),
          { ...cmd(tx('Einstellungen …'), 'settings'), data: 'open-settings' },
          cmd(tx('Tastenkürzel'), 'shortcuts'),
          { label: t('Logs öffnen'), run: () => void window.veyra.openLogs(), data: 'open-logs' },
          { label: t('Nach Updates suchen'), run: () => void checkForUpdates(), data: 'check-updates' },
          { label: t('Technik-Test'), run: () => showView('techtest'), data: 'techtest' },
          { label: t('Vollbild'), run: () => window.veyra.windowControl('fullscreen'), keys: 'F11' },
          { label: t('Neu laden'), run: () => window.veyra.windowControl('reload') },
          { label: t('Entwicklerwerkzeuge'), run: () => window.veyra.windowControl('devtools') },
          {
            label: t('Über {app}', { app: APP_NAME }),
            run: () =>
              void window.veyra.getAppInfo().then((i) =>
                ask(`${APP_NAME} ${i.version}`, t('Kostenlos, für den eigenen Gebrauch. Electron {electron}, Chrome {chrome}. Logdatei: {log}', { electron: i.electron, chrome: i.chrome, log: i.logFile }), [{ label: 'OK', variant: 'primary' }])
              )
          }
        ]
      }
    ],
    [
      {
        title: t('Bearbeiten'),
        items: [
          cmd(tx('Rückgängig'), 'undo'),
          cmd(tx('Wiederholen'), 'redo'),
          cmd(tx('Ausschneiden'), 'cut'),
          cmd(tx('Kopieren'), 'copy'),
          cmd(tx('Einfügen'), 'paste'),
          cmd(tx('Verdoppeln'), 'duplicate'),
          cmd(tx('Alles auswählen'), 'selectAll'),
          cmd(tx('Teilen am Abspielkopf'), 'split'),
          cmd(tx('Löschen'), 'delete'),
          cmd(tx('Marker setzen / entfernen'), 'marker'),
          cmd(tx('In-Punkt setzen'), 'in'),
          cmd(tx('Out-Punkt setzen'), 'out'),
          cmd(tx('In/Out-Bereich entfernen'), 'clearInOut'),
          cmd(tx('Zum vorherigen Marker/Schnitt'), 'prevPoint'),
          cmd(tx('Zum nächsten Marker/Schnitt'), 'nextPoint'),
          cmd(tx('Stille entfernen …'), 'silence'),
          cmd(tx('Auf den Beat …'), 'beatSync')
        ]
      }
    ]
  ]
  const run = (it: MenuItem): void => {
    setOpen(false)
    if (it.run) return it.run()
    if (!it.command) return
    if (!FILE_COMMANDS.has(it.command)) showView('editor')
    runCommand(it.command)
  }
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={t('Menü')}
        title={t('Menü (alle Befehle)')}
        data-app-menu-button
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className={`flex h-9 w-10 items-center justify-center rounded-full text-[#a3aabb] transition-colors duration-200 hover:bg-white/6 hover:text-white ${open ? 'bg-white/8 text-white' : ''}`}
      >
        <Menu size={18} />
      </button>
      {open && (
        <div data-app-menu className="glass animate-pop absolute top-11 left-0 z-40 grid w-[560px] origin-top-left grid-cols-2 gap-2 rounded-[16px] p-2">
          {columns.map((col, i) => (
            <div key={i} className="flex flex-col gap-1">
              {col.map((g) => (
                <div key={g.title} className="flex flex-col">
                  <span className="px-3 pt-2 pb-1 text-[11px] font-semibold text-muted">{g.title}</span>
                  {g.items.map((it) => (
                    <button
                      key={it.label}
                      type="button"
                      data-menu-command={it.command ?? it.data}
                      data-action={it.data}
                      onClick={() => run(it)}
                      className="flex h-8 items-center justify-between gap-4 rounded-[8px] px-3 text-left text-[13px] transition-colors hover:bg-white/8"
                    >
                      <span className="truncate">{it.label}</span>
                      {it.keys && <span className="shrink-0 text-[11px] text-dim">{it.keys}</span>}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
