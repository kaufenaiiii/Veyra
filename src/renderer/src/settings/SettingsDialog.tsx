import { useCallback, useEffect, useState } from 'react'
import { ChevronDown, ChevronRight, FolderOpen, Settings, Trash2, X } from 'lucide-react'
import type { JobInfo } from '@shared/ipc'
import { MATTE_MODELS } from '@shared/matte'
import { AUTOSAVE_CHOICES, busyJob, CACHE_AREAS, formatSize, type CacheArea, type CacheUsage } from '@shared/settings'
import { WHISPER_MODELS, type SpeechStatus } from '@shared/speech'
import { forgetMasks } from '../preview/mask-source'
import { refreshNets, resetMattes } from '../editor/matte-store'
import { useEditor } from '../editor/store'
import { toast } from '../editor/toast'
import { closeSettings, setSetting, useSettings, useSettingsDialog } from './settings-store'
import { CheckTile } from '../ui/CheckTile'
import { t } from '../i18n'
import { LANGUAGE_NAMES, LANGUAGES, type LanguageSetting } from '@shared/i18n'

/**
 * Einstellungen (Datei → Einstellungen, Strg+,): Vorschau/Proxys, Speicherplatz des Zwischenspeichers,
 * heruntergeladene KI-Modelle; seltene Sachen hinter „Mehr“.
 */
export function SettingsDialog(): React.JSX.Element | null {
  const open = useSettingsDialog((s) => s.open)
  return open ? <SettingsBody /> : null
}

/** Dieselben Einstellungen als Seite (Startfenster) – ohne Fenster drumherum */
export function SettingsPage(): React.JSX.Element {
  return <SettingsBody inline />
}

interface ModelRow {
  id: string
  name: string
  size: number
  remove: () => Promise<string | null>
  /** Job-Arten, die das Modell gerade benutzen könnten */
  jobs: readonly string[]
}

const running = (jobs: readonly JobInfo[], kinds: readonly string[]): JobInfo | undefined => jobs.find((j) => kinds.includes(j.kind) && (j.state === 'running' || j.state === 'queued'))

function SettingsBody({ inline = false }: { inline?: boolean }): React.JSX.Element {
  const settings = useSettings()
  const jobs = useEditor((s) => s.jobs)
  const [usage, setUsage] = useState<CacheUsage[] | null>(null)
  const [speech, setSpeech] = useState<SpeechStatus | null>(null)
  const [nets, setNets] = useState<Record<string, boolean> | null>(null)
  const [more, setMore] = useState(false)
  const [working, setWorking] = useState<string | null>(null)

  const reload = useCallback(async (): Promise<void> => {
    const [u, sp, mt] = await Promise.all([window.veyra.cacheUsage(), window.veyra.speechStatus().catch(() => null), window.veyra.matteStatus().catch(() => null)])
    setUsage(u)
    setSpeech(sp)
    setNets(mt?.nets ?? {})
  }, [])

  useEffect(() => {
    void reload()
    if (inline) return
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') closeSettings()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [reload, inline])

  /** Nach dem Leeren: Oberfläche vergessen lassen, was weg ist, und Nötiges neu anstoßen. */
  function afterClear(area: CacheArea): void {
    const s = useEditor.getState()
    if (area.id === 'masks') {
      forgetMasks()
      resetMattes()
    }
    if (area.id === 'proxies' || area.id === 'pictures' || area.id === 'waveforms') {
      for (const m of s.project.media) void s.refreshCache(m.path)
      void window.veyra.mediaPrepare(s.project.media)
    }
  }

  async function clear(areas: readonly CacheArea[], ask: boolean): Promise<void> {
    const sizes = new Map((usage ?? []).map((u) => [u.id, u.bytes]))
    const todo = areas.filter((a) => (sizes.get(a.id) ?? 0) > 0)
    if (!todo.length) return
    const total = todo.reduce((n, a) => n + (sizes.get(a.id) ?? 0), 0)
    const question =
      todo.length === 1
        ? t('„{name}“ leeren ({size})?', { name: t(todo[0].name), size: formatSize(total) })
        : t('Den ganzen Zwischenspeicher leeren ({size})?', { size: formatSize(total) })
    // eslint-disable-next-line no-alert
    if (ask && !window.confirm(`${question}\n\n${t('Das ist gefahrlos: Was ein Projekt braucht, erstellt Veyra bei Bedarf neu.')}`)) return
    setWorking(todo.length === 1 ? todo[0].id : 'all')
    let freed = 0
    let kept = 0
    const refused: string[] = []
    for (const a of todo) {
      const r = await window.veyra.cacheClear(a.id)
      if (!r.ok) {
        refused.push(r.reason ?? t(a.name))
        continue
      }
      freed += r.freed
      kept += r.kept
      afterClear(a)
    }
    setWorking(null)
    await reload()
    for (const why of refused) toast(why, 'error')
    if (freed || !refused.length)
      toast(
        !kept
          ? t('{size} frei gemacht.', { size: formatSize(freed) })
          : kept === 1
            ? t('{size} frei gemacht (1 Datei wird gerade benutzt und bleibt).', { size: formatSize(freed) })
            : t('{size} frei gemacht ({n} Dateien werden gerade benutzt und bleiben).', { size: formatSize(freed), n: kept })
      )
  }

  const models: ModelRow[] = []
  if (speech)
    for (const m of WHISPER_MODELS)
      if (speech.models[m.id])
        models.push({
          id: `speech:${m.id}`,
          name: `${t('Untertitel')} – ${t(m.name)}`,
          size: m.size,
          jobs: ['transcribe', 'speech-download'],
          remove: async () => {
            await window.veyra.speechRemoveModel(m.id)
            return null
          }
        })
  if (nets)
    for (const m of MATTE_MODELS)
      for (const [net, label] of [
        [m.landscape, ''],
        [m.portrait, ` (${t('Hochformat')})`]
      ] as const)
        if (net && nets[net.file])
          models.push({
            id: `matte:${net.file}`,
            name: `${t('Hintergrund entfernen')} – ${t(m.name)}${label}`,
            size: net.size,
            jobs: ['matte', 'matte-download'],
            remove: async () => {
              const why = await window.veyra.matteRemoveNet(net.file)
              void refreshNets()
              return why
            }
          })

  async function removeModel(m: ModelRow): Promise<void> {
    // eslint-disable-next-line no-alert
    if (!window.confirm(`${t('KI-Modell „{name}“ ({size}) löschen?', { name: m.name, size: formatSize(m.size) })}\n\n${t('Beim nächsten Gebrauch lädt Veyra es wieder herunter.')}`)) return
    setWorking(m.id)
    const why = await m.remove()
    setWorking(null)
    if (why) toast(why, 'error')
    else toast(t('„{name}“ gelöscht – {size} frei.', { name: m.name, size: formatSize(m.size) }))
    await reload()
  }

  const totalCache = (usage ?? []).reduce((n, u) => n + u.bytes, 0)
  const btn = 'rounded-control border border-border px-2.5 py-1 text-xs hover:bg-border disabled:cursor-not-allowed disabled:opacity-40'
  const h3 = 'mb-2 text-xs font-semibold tracking-wide text-muted uppercase'

  const content = (
    <>
      <section className="mb-5">
        <h3 className={h3}>{t('Sprache')}</h3>
        <select
          data-setting="language"
          value={settings.language}
          onChange={(e) => void setSetting({ language: e.target.value as LanguageSetting })}
          className="rounded-control border border-border bg-surface-2 px-2 py-1 text-sm"
        >
          <option value="auto">{t('Automatisch (wie Windows)')}</option>
          {LANGUAGES.map((l) => (
            <option key={l} value={l}>
              {LANGUAGE_NAMES[l]}
            </option>
          ))}
        </select>
      </section>

      <section className="mb-5">
        <h3 className={h3}>{t('Vorschau')}</h3>
        <Toggle
          id="useProxies"
          checked={settings.useProxies}
          onChange={(v) => void setSetting({ useProxies: v })}
          label={t('Proxys in der Vorschau benutzen')}
          hint={t('Lange oder große Videos laufen damit flüssiger. Der Export nimmt immer die Originaldateien.')}
        />
        <Toggle
          id="autoProxies"
          checked={settings.autoProxies}
          onChange={(v) => void setSetting({ autoProxies: v })}
          label={t('Proxys beim Import erstellen')}
          hint={t('Für Videos über 720p oder länger als 10 Minuten. Braucht Rechenzeit und Speicherplatz – aus: Die Vorschau nimmt die Originale.')}
        />
      </section>

      <section className="mb-5">
        <h3 className={h3}>{t('Speicherplatz (Zwischenspeicher)')}</h3>
        <div className="divide-y divide-border rounded-control border border-border">
          {CACHE_AREAS.map((a) => {
            const u = usage?.find((x) => x.id === a.id)
            const busy = busyJob(a, jobs)
            return (
              <div key={a.id} data-cache-row={a.id} data-cache-bytes={u?.bytes ?? ''} className="flex items-center gap-3 px-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-sm">{t(a.name)}</div>
                  <div className="truncate text-xs text-muted">{busy ? t('Läuft gerade: {job}', { job: busy.label }) : t(a.hint)}</div>
                </div>
                <span className="w-20 text-right font-mono text-xs text-muted">{u ? formatSize(u.bytes) : '…'}</span>
                <button
                  type="button"
                  data-action="cache-clear"
                  data-cache={a.id}
                  className={btn}
                  disabled={!u?.bytes || !!busy || !!working}
                  title={busy ? t('Erst wenn die Aufgabe fertig ist') : undefined}
                  onClick={() => void clear([a], true)}
                >
                  {working === a.id ? t('Leert …') : t('Leeren')}
                </button>
              </div>
            )
          })}
          <div className="flex items-center gap-3 bg-surface-2 px-3 py-2">
            <span className="flex-1 text-sm font-medium">{t('Zusammen')}</span>
            <span className="w-20 text-right font-mono text-xs">{usage ? formatSize(totalCache) : '…'}</span>
            <button type="button" data-action="cache-clear-all" className={btn} disabled={!totalCache || !!working} onClick={() => void clear(CACHE_AREAS, true)}>
              {working === 'all' ? t('Leert …') : t('Alles leeren')}
            </button>
          </div>
        </div>
        <p className="mt-1.5 text-xs text-muted">{t('Leeren ist gefahrlos: Was ein Projekt braucht, erstellt Veyra bei Bedarf neu (das kostet dann wieder etwas Rechenzeit).')}</p>
      </section>

      <section className="mb-5">
        <h3 className={h3}>{t('KI-Modelle')}</h3>
        {models.length === 0 ? (
          <p data-models-empty className="text-sm text-muted">
            {speech && nets ? t('Noch keine KI-Modelle heruntergeladen.') : t('Lädt …')}
          </p>
        ) : (
          <div className="divide-y divide-border rounded-control border border-border">
            {models.map((m) => {
              const busy = running(jobs, m.jobs)
              return (
                <div key={m.id} data-model-row={m.id} className="flex items-center gap-3 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{t(m.name)}</div>
                    {busy && <div className="truncate text-xs text-muted">{t('Wird gerade benutzt: {job}', { job: busy.label })}</div>}
                  </div>
                  <span className="w-20 text-right font-mono text-xs text-muted">{formatSize(m.size)}</span>
                  <button type="button" data-action="model-remove" className={btn} disabled={!!busy || !!working} onClick={() => void removeModel(m)} title={t('Löschen')}>
                    <Trash2 size={13} />
                  </button>
                </div>
              )
            })}
          </div>
        )}
        <p className="mt-1.5 text-xs text-muted">{t('Gelöschte Modelle lädt Veyra beim nächsten Gebrauch wieder herunter.')}</p>
      </section>

      <button type="button" data-action="settings-more" className="flex items-center gap-1 text-sm text-muted hover:text-text" onClick={() => setMore(!more)} aria-expanded={more}>
        {more ? <ChevronDown size={15} /> : <ChevronRight size={15} />} {t('Mehr')}
      </button>
      {more && (
        <section data-settings-more className="mt-3 space-y-4 rounded-control border border-border p-3">
          <label className="block text-sm">
            <span className="mb-1 block">{t('Sicherung gegen Absturz')}</span>
            <select
              data-setting="autosaveSeconds"
              value={settings.autosaveSeconds}
              onChange={(e) => void setSetting({ autosaveSeconds: Number(e.target.value) })}
              className="rounded-control border border-border bg-surface-2 px-2 py-1 text-sm"
            >
              {AUTOSAVE_CHOICES.map((c) => (
                <option key={c.seconds} value={c.seconds}>
                  {t(c.label)}
                </option>
              ))}
            </select>
            <span className="mt-1 block text-xs text-muted">
              {t('Veyra sichert ungespeicherte Änderungen im Hintergrund, damit nach einem Absturz nichts verloren geht. Deine Projektdatei wird dabei nicht überschrieben.')}
            </span>
          </label>
          <CheckTile
            data-setting="updateCheck"
            on={settings.updateCheck}
            onChange={(v) => void setSetting({ updateCheck: v })}
            label={t('Beim Start nach Updates suchen')}
            hint={t('Fragt bei GitHub nach einer neuen Version. Dabei sieht GitHub deine IP-Adresse – sonst wird nichts übertragen.')}
          />
          <div className="text-sm">
            <span className="mb-1 block">{t('Ordner')}</span>
            <div className="flex flex-wrap gap-2">
              <button type="button" className={`${btn} flex items-center gap-1.5`} onClick={() => void window.veyra.openAppFolder('cache')}>
                <FolderOpen size={13} /> {t('Zwischenspeicher')}
              </button>
              <button type="button" className={`${btn} flex items-center gap-1.5`} onClick={() => void window.veyra.openAppFolder('data')}>
                <FolderOpen size={13} /> {t('Einstellungen, KI-Modelle und Logs')}
              </button>
            </div>
          </div>
        </section>
      )}
    </>
  )

  if (inline)
    return (
      <div data-settings-dialog="page" className="flex max-w-[640px] flex-col">
        <h1 className="mb-5 text-[26px] font-semibold tracking-[-0.02em]">{t('Einstellungen')}</h1>
        {content}
      </div>
    )

  return (
    <div className="animate-fade fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[6px]" onMouseDown={(e) => e.target === e.currentTarget && closeSettings()}>
      <div data-settings-dialog className="max-h-[85vh] w-[40rem] overflow-y-auto rounded-panel border border-border bg-surface p-5 shadow-dialog animate-pop">
        <div className="mb-4 flex items-center gap-2">
          <Settings size={18} className="text-accent" />
          <h2 className="text-lg font-semibold">{t('Einstellungen')}</h2>
          <button type="button" data-action="settings-close" className="ml-auto rounded-control p-1 text-muted hover:bg-border" onClick={closeSettings} title={t('Schließen (Esc)')}>
            <X size={16} />
          </button>
        </div>
        {content}
      </div>
    </div>
  )
}

function Toggle(props: { id: string; checked: boolean; onChange: (v: boolean) => void; label: string; hint: string }): React.JSX.Element {
  return <CheckTile className="mb-1.5" data-setting={props.id} on={props.checked} onChange={props.onChange} label={props.label} hint={props.hint} />
}
