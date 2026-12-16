import { contextMenu, inputDialog } from '../ui/ContextMenu'
import { CopyPlus, Pencil } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ArrowRight, CircleHelp, Film, FileText, FolderOpen, FolderSearch, House, LayoutGrid, Settings, TriangleAlert, Upload, X } from 'lucide-react'
import { APP_NAME, PROJECT_FILE_EXTENSION } from '@shared/app-info'
import type { LauncherAction, LauncherResult } from '@shared/ipc'
import { mediaUrl } from '@shared/media-url'
import { FORMATS, type FormatId } from '@shared/project/format'
import { formatLength, formatOpenedAt, shortPath, type RecentInfo } from '@shared/recent'
import { StripScrub } from '../ui/StripScrub'
import { toast } from '../editor/toast'
import { matchShortcut } from '@shared/shortcuts'
import { setSetting, useSettings } from '../settings/settings-store'
import { SettingsPage } from '../settings/SettingsDialog'
import { ShortcutsList } from '../editor/ShortcutsDialog'
import { Button } from '../ui/Button'
import { askOpen } from '../ui/AskDialog'
import { AppIcon } from '../ui/AppIcon'
import { WindowButtons } from '../ui/WindowButtons'
import { UpdateButton } from '../ui/UpdateButton'
import { FormatShape, NewProjectDialog, type NewProjectChoice } from './NewProjectDialog'
import { t } from '../i18n'

/** Seiten im rechten Bereich – sie wechseln sofort, ohne Fenster, die aufpoppen */
type Page = 'start' | 'projects' | 'new' | 'settings' | 'help'

/** „Guten Morgen“ / „Guten Tag“ / „Guten Abend“ */
function greeting(d = new Date()): string {
  const h = d.getHours()
  return h < 11 ? t('Guten Morgen') : h < 18 ? t('Guten Tag') : t('Guten Abend')
}

/**
 * Launcher wie bei CapCut: links die Navigation, rechts Neues Projekt (drei Formate), Projekt öffnen,
 * „Zuletzt geöffnet“ mit Vorschau beim Drüberfahren; Videos hineinziehen = neues Projekt.
 * windowed = eigenes Fenster (mit Fenster-Knöpfen); sonst eingebettet im Editor-Fenster (Tests).
 */
export function Launcher(props: {
  run: (a: LauncherAction) => Promise<LauncherResult>
  windowed: boolean
  /** eingebettet: zurück zum offenen Projekt */
  activeFile?: string | null
  back?: { label: string; onClick: () => void }
}): React.JSX.Element {
  const [page, setPage] = useState<Page>('start')
  const [items, setItems] = useState<RecentInfo[] | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [np, setNp] = useState<FormatId | null>(null)
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState('')
  const proxies = useSettings((s) => s.autoProxies)
  // Die kleine Einblend-Animation der Startseite gibt es nur beim allerersten Zeigen; danach wechseln
  // die Seiten ohne jeden Übergang (wie eine Seitenleiste bei macOS).
  const [intro, setIntro] = useState(true)
  const mainRef = useRef<HTMLElement>(null)
  const go = (p: Page): void => {
    setIntro(false)
    setPage(p)
  }
  useEffect(() => {
    mainRef.current?.scrollTo({ top: 0 })
  }, [page])

  // Tasten im Startfenster: F1 = Tastenkürzel, Strg+, = Einstellungen, Esc = zurück zur Startseite
  useEffect(() => {
    // eingebettet im Editor-Fenster kümmert sich der Editor um die Tasten
    if (!props.windowed) return
    const onKey = (e: KeyboardEvent): void => {
      if (askOpen()) return
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement
      const cmd = matchShortcut(e)
      if (cmd === 'settings') {
        e.preventDefault()
        go('settings')
      } else if (cmd === 'shortcuts' && !typing) {
        e.preventDefault()
        go('help')
      } else if (e.key === 'Escape' && !e.defaultPrevented) go('start')
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  },[props.windowed])

  useEffect(() => {
    let alive = true
    const load = (): void => void window.veyra.recentList().then((list) => alive && setItems(list))
    load()
    const off = window.veyra.onRecentChanged(load)
    void window.veyra.getAppInfo().then((i) => alive && setVersion(i.version))
    return () => {
      alive = false
      off()
    }
  }, [])

  async function act(a: LauncherAction): Promise<boolean> {
    if (busy) return false
    setBusy(true)
    try {
      const r = await props.run(a)
      if (!r.ok && r.message) toast(r.message, 'error')
      return r.ok
    } catch (err) {
      toast(t('Das hat nicht geklappt: {error}', { error: String(err) }), 'error')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function create(c: NewProjectChoice): Promise<void> {
    if (c.proxies !== proxies) await setSetting({ autoProxies: c.proxies, useProxies: c.proxies })
    // geklappt: das Startfenster geht weg; für das nächste Mal wieder die Startseite
    if (await act({ kind: 'new', options: c.options, dir: c.dir })) setTimeout(() => go('start'), 800)
  }

  async function openFile(file?: string): Promise<void> {
    const path = file ?? (await window.veyra.projectPickOpen())
    if (path) await act({ kind: 'open', file: path })
  }

  const openRecent = (it: RecentInfo): void => {
    if (!it.exists) {
      toast(t('„{name}“ gibt es nicht mehr an diesem Ort (verschoben oder gelöscht?).', { name: it.name }), 'error', {
        label: t('Aus der Liste entfernen'),
        run: () => void window.veyra.recentRemove(it.file)
      })
      return
    }
    void openFile(it.file)
  }

  async function onDrop(e: React.DragEvent): Promise<void> {
    e.preventDefault()
    setDragOver(false)
    const paths = [...e.dataTransfer.files].map((f) => window.veyra.getPathForFile(f)).filter(Boolean)
    const project = paths.find((p) => p.toLowerCase().endsWith(`.${PROJECT_FILE_EXTENSION}`))
    if (project) return void openFile(project)
    if (paths.length) await act({ kind: 'media', paths })
  }

  const nav = (id: Page | 'settings', icon: React.ReactNode, label: string, onClick: () => void): React.JSX.Element => {
    const on = page === id || (id === 'start' && page === 'new')
    return (
      <button
        type="button"
        data-launcher-nav={id}
        onClick={onClick}
        aria-current={on ? 'page' : undefined}
        className={`flex h-10 items-center gap-3 rounded-[10px] px-3 text-left text-sm ${on ? 'bg-accent/16 font-medium text-white' : 'text-[#c9cfdc] hover:bg-white/5'}`}
      >
        <span className={on ? 'text-accent' : ''}>{icon}</span>
        {label}
      </button>
    )
  }

  return (
    <div
      data-start-screen
      data-launcher={props.windowed ? 'window' : 'embedded'}
      className={`relative flex h-full flex-col overflow-hidden bg-[#0b0f1a] text-text ${props.windowed ? '' : 'rounded-panel border border-border'}`}
      onDragOver={(e) => {
        e.preventDefault()
        setDragOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragOver(false)
      }}
      onDrop={(e) => void onDrop(e)}
    >
      <div aria-hidden className="pointer-events-none absolute top-[-80px] left-[18%] h-[760px] w-[760px] rounded-full bg-[radial-gradient(closest-side,rgba(20,60,160,0.22),transparent)]" />
      {props.windowed && <TitleBar />}
      <div className={`relative flex min-h-0 flex-1 ${props.windowed ? '' : 'pt-4'}`}>
        <nav className="flex w-[220px] shrink-0 flex-col gap-1 border-r border-white/6 px-3.5 pb-5">
          <div className="flex items-center gap-2.5 px-2.5 pb-5">
            <AppIcon size={30} />
            <span className="text-lg font-semibold tracking-[-0.01em]">{APP_NAME}</span>
          </div>
          {nav('start', <House size={18} />, t('Start'), () => go('start'))}
          {nav('projects', <LayoutGrid size={18} />, t('Projekte'), () => go('projects'))}
          {nav('settings', <Settings size={18} />, t('Einstellungen'), () => go('settings'))}
          {nav('help', <CircleHelp size={18} />, t('Hilfe & Tastenkürzel'), () => go('help'))}
          <div className="flex-1" />
          {props.back && (
            <button
              type="button"
              data-action="start-back"
              onClick={props.back.onClick}
              className="mb-3 flex items-center gap-2 rounded-[10px] bg-white/5 px-3 py-2 text-left text-xs text-[#c9cfdc] hover:bg-white/8"
            >
              <ArrowRight size={14} className="shrink-0 text-accent" />
              <span className="min-w-0">
                <span className="block font-medium text-text">{t('Zurück zum Projekt')}</span>
                <span className="block truncate text-dim">{props.back.label}</span>
              </span>
            </button>
          )}
          <div className="px-3 text-xs text-dim">{version && t('Version {v}', { v: version })}</div>
        </nav>

        <main ref={mainRef} className="min-w-0 flex-1 overflow-y-auto px-10 pt-[30px] pb-8">
          {page === 'start' && (
            <div className="flex flex-col gap-7">
              <div className={`flex items-end justify-between gap-5 ${intro ? 'animate-fade' : ''}`}>
                <div className="flex flex-col gap-1.5">
                  <h1 className="text-[32px] leading-tight font-semibold tracking-[-0.02em]">{greeting()}</h1>
                  <p className="text-[15px] text-muted">{t('Was möchtest du heute schneiden?')}</p>
                </div>
                <Button variant="secondary" data-action="start-open" className="h-10 border border-white/12 px-[18px] text-sm" onClick={() => void openFile()}>
                  <FolderOpen size={16} /> {t('Projekt öffnen …')}
                </Button>
              </div>

              <section className="flex flex-col gap-3.5">
                <h2 className="text-[17px] font-semibold">{t('Neues Projekt')}</h2>
                <div className="grid grid-cols-3 gap-4">
                  {FORMATS.map((f, i) => (
                    <button
                      key={f.id}
                      type="button"
                      data-action={f.id === '16:9' ? 'start-new' : `start-new-${f.id.replace(':', '-')}`}
                      data-new-format={f.id}
                      onClick={() => {
                        setNp(f.id)
                        go('new')
                      }}
                      style={intro ? { animationDelay: `${0.08 + i * 0.08}s` } : undefined}
                      className={`${intro ? 'animate-fade' : ''} flex h-[150px] flex-col justify-between rounded-panel border border-white/8 bg-white/[0.035] p-5 text-left transition-[transform,border-color,background-color] duration-300 ease-veyra hover:-translate-y-1 hover:border-accent/70 hover:bg-accent/8`}
                    >
                      <span className="flex h-[54px] items-center">
                        <FormatShape id={f.id} size={f.id === '16:9' ? 88 : 54} />
                      </span>
                      <span className="flex flex-col gap-0.5">
                        <span className="text-base font-semibold">
                          {t(f.name)} · {f.id}
                        </span>
                        <span className="text-[13px] text-muted">{t(f.hint)}</span>
                      </span>
                    </button>
                  ))}
                </div>
                <div
                  data-drop-zone
                  className={`flex h-14 items-center justify-center gap-2.5 rounded-tile border border-dashed text-sm transition-colors duration-200 ${dragOver ? 'border-accent bg-accent/10 text-text' : 'border-white/14 text-muted'}`}
                >
                  <Upload size={18} />
                  {t('Videos hierher ziehen – daraus wird sofort ein neues Projekt')}
                </div>
              </section>

              <section className="flex flex-col gap-3.5">
                <div className="flex items-baseline justify-between">
                  <h2 className="text-[17px] font-semibold">{t('Zuletzt geöffnet')}</h2>
                  {items && items.length > 4 && (
                    <button type="button" className="text-[13px] text-accent-hover hover:underline" onClick={() => go('projects')}>
                      {t('Alle anzeigen')}
                    </button>
                  )}
                </div>
                <RecentGrid activeFile={props.activeFile} items={items} limit={4} onOpen={openRecent} intro={intro} />
              </section>
            </div>
          )}

          {page === 'projects' && (
            <div className="flex flex-col gap-5">
              <div className="flex items-end justify-between gap-5">
                <h1 className="text-[26px] font-semibold tracking-[-0.02em]">{t('Projekte')}</h1>
                <Button variant="secondary" className="h-10 border border-white/12 px-[18px] text-sm" onClick={() => void openFile()}>
                  <FolderOpen size={16} /> {t('Anderes Projekt öffnen …')}
                </Button>
              </div>
              <RecentGrid activeFile={props.activeFile} items={items} onOpen={openRecent} />
            </div>
          )}

          {page === 'new' && np && <NewProjectDialog key={np} inline format={np} proxies={proxies} busy={busy} onCancel={() => go('start')} onCreate={(c) => void create(c)} />}

          {page === 'settings' && <SettingsPage />}

          {page === 'help' && <HelpPage version={version} />}
        </main>
      </div>
    </div>
  )
}

/** Fläche zum Verschieben und Fenster-Knöpfe (randloses Fenster) */
function TitleBar(): React.JSX.Element {
  return (
    <div className="relative flex h-11 shrink-0 items-center justify-end [-webkit-app-region:drag]" onDoubleClick={() => window.veyra.windowControl('maximize')}>
      <div className="mt-2 [-webkit-app-region:no-drag]">
        <UpdateButton />
      </div>
      <WindowButtons />
    </div>
  )
}

function RecentGrid(props: { activeFile?: string | null; items: RecentInfo[] | null; limit?: number; onOpen: (it: RecentInfo) => void; intro?: boolean }): React.JSX.Element {
  if (props.items === null) return <p className="text-sm text-muted">{t('Lädt …')}</p>
  if (props.items.length === 0)
    return (
      <div data-recent-empty className="flex items-center gap-3 rounded-panel border border-dashed border-white/12 p-6 text-sm text-muted">
        <Film size={22} />
        {t('Noch keine Projekte. Leg oben mit einem neuen Projekt los – es erscheint dann hier.')}
      </div>
    )
  const list = props.limit ? props.items.slice(0, props.limit) : props.items
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-4">
      {list.map((it, i) => (
        <RecentCard active={props.activeFile === it.file} key={it.file} it={it} index={i} intro={!!props.intro} onOpen={() => props.onOpen(it)} />
      ))}
    </div>
  )
}

/** Projekt-Kachel: beim Drüberfahren läuft das erste Video mit der Maus mit (Filmstreifen) */
function RecentCard({ it, index, intro, onOpen, active }: { active: boolean; it: RecentInfo; index: number; intro: boolean; onOpen: () => void }): React.JSX.Element {
  const [scrub, setScrub] = useState<{
    frac: number
    w: number
    h: number
  } | null>(null)
  const manage = (action: 'rename' | 'duplicate'): void => {
    const duplicate = action === 'duplicate'
    inputDialog({
      title: duplicate ? t('Projekt duplizieren') : t('Projekt umbenennen'),
      value: duplicate ? `${it.name.slice(0, 72)} – ${t('Kopie')}` : it.name,
      validate: (v) => !v.trim() || v.length > 80 || /[<>:"/\\|?*]|[. ]$/.test(v) ? t('Bitte einen gültigen Namen eingeben.') :
        v.trim().toLowerCase() === it.name.toLowerCase() ? t('Bitte einen anderen Namen wählen.') : '',
      submit: async (v) => {
        await window.veyra.recentManage(it.file, action, v.trim())
        toast(duplicate ? t('Projekt dupliziert') : t('Projekt umbenannt'))
      }
    })
  }
  const folder = shortPath(it.file.replace(/[\\/][^\\/]*$/, ''), 30)
  const iconBtn = 'rounded-control bg-black/70 p-1 text-white hover:bg-accent'
  const strip = it.exists ? it.strip : null
  return (
    <div
      role="button"
      tabIndex={0}
      data-recent-item={it.file}
      onContextMenu={(e) => contextMenu(e, [
        { label: t('Öffnen'), icon: FolderOpen, run: onOpen, disabled: !it.exists },
        { label: t('Umbenennen …'), icon: Pencil, run: () => manage('rename'), disabled: !it.exists || active },
        { label: t('Duplizieren …'), icon: CopyPlus, run: () => manage('duplicate'), disabled: !it.exists },
        { label: t('Im Explorer anzeigen'), icon: FolderSearch, run: () => window.veyra.showInFolder(it.file), disabled: !it.exists },
        { label: t('Aus der Liste entfernen'), icon: X, divider: true, run: () => window.veyra.recentRemove(it.file) }
      ])}
      data-recent-missing={it.exists ? undefined : ''}
      title={it.file}
      onClick={onOpen}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      style={intro ? { animationDelay: `${0.15 + index * 0.05}s` } : undefined}
      className={`group ${intro ? 'animate-fade' : ''} flex cursor-pointer flex-col gap-2.5 outline-none transition-transform duration-300 ease-veyra hover:-translate-y-[3px]`}
    >
      <div
        className="relative aspect-video overflow-hidden rounded-[10px] border border-white/7 bg-black/40 group-focus-visible:border-accent"
        onPointerMove={(e) => {
          if (!strip) return
          const r = e.currentTarget.getBoundingClientRect()
          setScrub({
            frac: (e.clientX - r.left) / r.width,
            w: r.width,
            h: r.height
          })
        }}
        onPointerLeave={() => setScrub(null)}
      >
        {it.poster ? (
          <img src={mediaUrl(it.poster)} className={`h-full w-full object-cover ${it.exists ? '' : 'opacity-30'}`} draggable={false} />
        ) : (
          <div className="flex h-full items-center justify-center text-muted">
            <Film size={28} />
          </div>
        )}
        {strip && scrub && <StripScrub strip={strip} scrub={scrub} />}
        {!it.exists && (
          <div className="absolute inset-0 flex items-center justify-center gap-1.5 bg-black/50 text-xs text-white">
            <TriangleAlert size={14} className="text-danger" /> {t('Datei nicht gefunden')}
          </div>
        )}
        {it.duration !== null && it.duration > 0 && (
          <span className="absolute right-1.5 bottom-1.5 rounded-md bg-black/60 px-1.5 py-px text-[11px] text-[#e6e9f2] tabular-nums">{formatLength(it.duration)}</span>
        )}
        <div className={`absolute top-1.5 right-1.5 flex gap-1 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 ${it.exists ? 'opacity-0' : 'opacity-100'}`}>
          {it.exists && (
            <button
              type="button"
              data-action="recent-folder"
              className={iconBtn}
              title={t('Im Ordner zeigen')}
              onClick={(e) => {
                e.stopPropagation()
                void window.veyra.showInFolder(it.file)
              }}
            >
              <FolderSearch size={13} />
            </button>
          )}
          <button
            type="button"
            data-action="recent-remove"
            className={iconBtn}
            title={t('Aus der Liste entfernen (die Datei bleibt)')}
            onClick={(e) => {
              e.stopPropagation()
              void window.veyra.recentRemove(it.file)
            }}
          >
            <X size={13} />
          </button>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-sm font-medium">{it.name}</span>
        <span className="truncate text-xs text-muted">
          {formatOpenedAt(it.openedAt)}
          {it.clips > 0 && ` · ${it.clips === 1 ? t('1 Clip') : t('{n} Clips', { n: it.clips })}`}
        </span>
        <span className="truncate text-[11px] text-dim">{folder}</span>
      </div>
    </div>
  )
}

function HelpPage({ version }: { version: string }): React.JSX.Element {
  return (
    <div className="flex max-w-[880px] flex-col gap-6">
      <div className="flex items-end justify-between gap-5">
        <h1 className="text-[26px] font-semibold tracking-[-0.02em]">{t('Hilfe & Tastenkürzel')}</h1>
        <Button
          variant="secondary"
          data-action="help-logs"
          className="h-10 border border-white/12 px-[18px] text-sm"
          onClick={() => void window.veyra.openLogs()}
          title={t('Bei Fehlern: die neueste Datei aus diesem Ordner mitschicken')}
        >
          <FileText size={16} /> {t('Logs öffnen')}
        </Button>
      </div>
      <ShortcutsList />
      <p className="px-1 text-xs text-dim">
        {APP_NAME} {version} · {t('kostenlos, für den eigenen Gebrauch. Die Lizenzen der enthaltenen Programme liegen im Programmordner unter resources\\licenses.')}
      </p>
    </div>
  )
}
