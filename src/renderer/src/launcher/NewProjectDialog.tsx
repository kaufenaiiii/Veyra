import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, X } from 'lucide-react'
import { FORMATS, type FormatId } from '@shared/project/format'
import { DEFAULT_NEW_PROJECT, FRAME_RATES, RESOLUTIONS, shortSideOf, sizeFor, type NewProjectOptions, type ResolutionId } from '@shared/project/new-project'
import { Button } from '../ui/Button'
import { CheckTile } from '../ui/CheckTile'
import { Segmented } from '../ui/Segmented'
import { t } from '../i18n'

export interface NewProjectChoice {
  options: NewProjectOptions
  dir: string
  /** Vorschau-Dateien (Proxys) erstellen und benutzen */
  proxies: boolean
}

/** kleines Rechteck in der Form des Formats */
export function FormatShape({ id, size = 18 }: { id: FormatId; size?: number }): React.JSX.Element {
  const [w, h] = id === '16:9' ? [size, size * 0.6] : id === '9:16' ? [size * 0.56, size] : [size * 0.8, size * 0.8]
  return <span aria-hidden className="inline-block shrink-0 rounded-[3px] border-[1.5px] border-accent bg-accent/18" style={{ width: w, height: h }} />
}

/** Ordner kurz zeigen: „Dokumente › Veyra“ statt C:\Users\…\Documents\Veyra */
function niceFolder(dir: string): string {
  const parts = dir.split(/[\\/]/).filter(Boolean)
  const docs = parts.findIndex((p) => /^(documents|dokumente)$/i.test(p))
  if (docs >= 0 && docs > 0 && /^users$/i.test(parts[docs - 2] ?? '')) return [t('Dokumente'), ...parts.slice(docs + 1)].join(' › ')
  return parts.length > 3 ? `${parts[0]} › … › ${parts.slice(-2).join(' › ')}` : parts.join(' › ')
}

/**
 * Fenster „Neues Projekt“: Name, Speicherort, Bildformat, „Wie mein erstes Video“ (sonst Auflösung
 * und Bildrate von Hand), Vorschau-Dateien. Alles lässt sich später ändern.
 */
export function NewProjectDialog(props: {
  format: FormatId
  proxies: boolean
  onCancel: () => void
  onCreate: (c: NewProjectChoice) => void
  busy?: boolean
  /** als Seite im Startfenster statt als Fenster darüber */
  inline?: boolean
}): React.JSX.Element {
  const [o, setO] = useState<NewProjectOptions>({
    ...DEFAULT_NEW_PROJECT,
    name: t(DEFAULT_NEW_PROJECT.name),
    format: props.format
  })
  const [dir, setDir] = useState<string | null>(null)
  const [proxies, setProxies] = useState(props.proxies)
  const nameRef = useRef<HTMLInputElement>(null)
  const set = (part: Partial<NewProjectOptions>): void => setO((x) => ({ ...x, ...part }))

  useEffect(() => {
    void window.veyra.projectDefaultDir().then(setDir)
    nameRef.current?.select()
  }, [])
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') props.onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [props])

  const px = sizeFor(o.format, shortSideOf(o.resolution))
  const create = (): void => {
    if (dir && !props.busy) props.onCreate({ options: o, dir, proxies })
  }
  const row = 'grid grid-cols-[120px_minmax(0,1fr)] items-center gap-3'
  const label = 'text-[13px] text-text/80'

  const form = (
    <form
      className="flex flex-col gap-3 px-6 pt-[18px] pb-5"
      onSubmit={(e) => {
        e.preventDefault()
        create()
      }}
    >
      <div className={row}>
        <label htmlFor="np-name" className={label}>
          {t('Name')}
        </label>
        <input
          id="np-name"
          ref={nameRef}
          data-np-name
          value={o.name}
          maxLength={80}
          onChange={(e) => set({ name: e.target.value })}
          className="h-9 rounded-[9px] border border-white/10 bg-black/25 px-3 text-[13px] outline-none focus:border-accent"
        />
      </div>
      <div className="grid grid-cols-[120px_minmax(0,1fr)_auto] items-center gap-3">
        <span className={label}>{t('Speicherort')}</span>
        <span data-np-dir={dir ?? ''} title={dir ?? ''} className="flex h-9 items-center truncate rounded-[9px] border border-white/6 px-3 text-[13px] text-[#a3aabb]">
          {dir ? niceFolder(dir) : '…'}
        </span>
        <Button variant="secondary" type="button" className="rounded-[9px]" onClick={() => void window.veyra.pickFolder(t('Speicherort für das Projekt'), dir ?? undefined).then((d) => d && setDir(d))}>
          {t('Ändern …')}
        </Button>
      </div>

      <span aria-hidden className="my-1 h-px bg-white/6" />

      <div className={row}>
        <span className={label}>{t('Bildformat')}</span>
        <div className="grid grid-cols-3 gap-1.5">
          {FORMATS.map((f) => (
            <button
              key={f.id}
              type="button"
              data-np-format={f.id}
              aria-pressed={o.format === f.id}
              onClick={() => set({ format: f.id })}
              className={`flex h-10 items-center gap-2.5 rounded-[9px] px-3 text-[13px] transition-[background,box-shadow] duration-200 ${
                o.format === f.id ? 'bg-selected text-white shadow-[inset_0_0_0_1px_rgba(10,132,255,0.6)]' : 'bg-white/[0.035] text-[#c9cfdc] hover:bg-white/7'
              }`}
            >
              <FormatShape id={f.id} size={16} />
              <span>
                {t(f.name)} <span className="text-dim">{f.id}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
      <div className={row}>
        <span />
        <CheckTile data-np-match on={o.matchFirstVideo} onChange={(v) => set({ matchFirstVideo: v })} label={t('Wie mein erstes Video')} hint={t('Auflösung und Bildrate werden vom ersten Video übernommen')} />
      </div>
      <div className={`flex flex-col gap-2 transition-opacity duration-300 ${o.matchFirstVideo ? 'opacity-40' : ''}`} inert={o.matchFirstVideo}>
        <div className={row}>
          <span className={label}>
            {t('Auflösung')}
            <span className="block text-[11px] text-dim">{o.matchFirstVideo ? t('Vom ersten Video') : `${px.width} × ${px.height}`}</span>
          </span>
          <Segmented<ResolutionId>
            size="sm"
            aria-label={t('Auflösung')}
            value={o.resolution}
            onChange={(v) => set({ resolution: v })}
            options={RESOLUTIONS.map((r) => ({
              value: r.id,
              label: r.id,
              data: { 'data-np-res': r.id }
            }))}
          />
        </div>
        <div className={row}>
          <span className={label}>
            {t('Bildrate')}
            <span className="block text-[11px] text-dim">{o.matchFirstVideo ? t('Vom ersten Video') : t('{n} Bilder pro Sek.', { n: o.fps })}</span>
          </span>
          <Segmented<number>
            size="sm"
            aria-label={t('Bildrate')}
            value={o.fps}
            onChange={(v) => set({ fps: v })}
            options={FRAME_RATES.map((f) => ({
              value: f,
              label: String(f),
              data: { 'data-np-fps': String(f) }
            }))}
          />
        </div>
      </div>

      <span aria-hidden className="my-1 h-px bg-white/6" />

      <div className={row}>
        <span className={label}>{t('Schneiden')}</span>
        <CheckTile data-np-proxies on={proxies} onChange={setProxies} label={t('Vorschau-Dateien erstellen')} hint={t('Flüssiger bei 4K oder sehr langen Videos, braucht Platz')} />
      </div>

      <div className="mt-2 flex items-center justify-between gap-3">
        <span className="text-xs text-dim">{t('Alles lässt sich später ändern.')}</span>
        <div className="flex gap-2">
          <Button variant="secondary" type="button" onClick={props.onCancel}>
            {t('Abbrechen')}
          </Button>
          <Button variant="primary" type="submit" data-np-create disabled={!dir || props.busy}>
            {props.busy ? t('Wird erstellt …') : t('Projekt erstellen')}
          </Button>
        </div>
      </div>
    </form>
  )

  // Im Startfenster: eine ganz normale Seite (kein Fenster, das aufpoppt) – „Zurück“ führt zur Startseite
  if (props.inline)
    return (
      <div role="region" aria-label={t('Neues Projekt')} data-new-project="page" className="flex max-w-[640px] flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <button
            type="button"
            data-action="np-back"
            onClick={props.onCancel}
            className="-ml-1.5 flex w-fit items-center gap-1 rounded-full py-1 pr-2.5 pl-1.5 text-[13px] text-muted transition-colors duration-200 hover:bg-white/5 hover:text-text"
          >
            <ChevronLeft size={16} /> {t('Zurück')}
          </button>
          <h1 className="text-[26px] font-semibold tracking-[-0.02em]">{t('Neues Projekt')}</h1>
        </div>
        <div className="rounded-panel border border-white/8 bg-white/[0.035]">{form}</div>
      </div>
    )

  return (
    <div className="animate-fade fixed inset-0 z-40 flex items-center justify-center bg-black/40 backdrop-blur-[4px]" onMouseDown={(e) => e.target === e.currentTarget && props.onCancel()}>
      <div
        role="dialog"
        aria-label={t('Neues Projekt')}
        data-new-project
        className="animate-pop flex w-[580px] max-w-[calc(100vw-32px)] flex-col overflow-hidden rounded-panel border border-white/10 bg-[#111624] shadow-dialog"
      >
        <div className="flex h-[46px] shrink-0 items-center justify-between pl-5 shadow-[inset_0_-1px_0_rgba(255,255,255,0.06)]">
          <span className="text-[13px] font-semibold">{t('Neues Projekt')}</span>
          <button
            type="button"
            aria-label={t('Schließen')}
            onClick={props.onCancel}
            className="mr-2 flex h-8 w-8 items-center justify-center rounded-full text-muted transition-colors duration-200 hover:bg-danger hover:text-white"
          >
            <X size={14} />
          </button>
        </div>

        {form}
      </div>
    </div>
  )
}
