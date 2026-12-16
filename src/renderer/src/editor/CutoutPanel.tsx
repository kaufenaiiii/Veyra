import { useEffect, useState } from 'react'
import { Check, FolderOpen, ImagePlus, RotateCcw, ScissorsLineDashed, X } from 'lucide-react'
import { Section } from '../ui/Section'
import { Segmented } from '../ui/Segmented'
import { canCutout, CUTOUT_DEFAULTS, cutoutLook, formatMB, MATTE_MODELS, matteModel, netFor } from '@shared/matte'
import { getMedia } from '@shared/project/timeline'
import type { CutoutBg, CutoutModel, MediaClip } from '@shared/project/types'
import { remaining } from './job-time'
import { matteKey, matteMissing, pickCutoutImage, refreshNets, retryMatte, setCutout, setCutoutLook, useMatte } from './matte-store'
import { ColorField, Slider } from './Slider'
import { useEditor } from './store'

const CHOICES: { id: CutoutModel | null; label: string }[] = [{ id: null, label: 'Aus' }, ...MATTE_MODELS.map((m) => ({ id: m.id, label: m.name }))]
const BGS: { id: CutoutBg; label: string }[] = [
  { id: 'none', label: 'Durchsichtig' },
  { id: 'color', label: 'Farbe' },
  { id: 'blur', label: 'Unschärfe' },
  { id: 'image', label: 'Bild' }
]

/** Abschnitt „Hintergrund entfernen“ in den Eigenschaften eines Video-/Bild-Clips. */
export function CutoutPanel({ clip }: { clip: MediaClip }): React.JSX.Element | null {
  const project = useEditor((s) => s.project)
  const jobs = useEditor((s) => s.jobs)
  const media = getMedia(project, clip.mediaId)
  const model = clip.cutout?.model ?? null
  const e = useMatte((s) => (media && model ? s.byKey[matteKey(media.path, model)] : undefined))
  const nets = useMatte((s) => s.nets)
  const [, tick] = useState(0)
  const net = media && model ? netFor(model, media.width, media.height) : null
  const dl = net ? jobs.find((j) => j.key === `matte-net:${net.file}` && (j.state === 'running' || j.state === 'queued')) : undefined
  const job = media && model ? jobs.find((j) => j.key === `matte:${model}:${media.path}` && (j.state === 'running' || j.state === 'queued')) : undefined
  // Restzeit sekündlich neu berechnen, solange etwas läuft
  useEffect(() => {
    if (!dl && !job) return
    const id = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [dl, job])
  useEffect(() => void refreshNets(), [model])
  if (!media || !canCutout(project, clip)) return null

  const btn = 'flex items-center gap-1.5 rounded-control border border-border px-2 py-1 text-xs hover:bg-border'
  const cancel = (id: number): React.JSX.Element => (
    <button type="button" data-action="cutout-cancel" className={btn} onClick={() => void window.veyra.jobsCancel(id)}>
      <X size={12} /> Abbrechen
    </button>
  )
  const missing = model ? matteMissing(project, media, model, e) : 0
  const first = e?.files?.index.segments.find((s) => s.frames > 0)

  let status: React.JSX.Element | null = null
  if (!model) {
    status = null
  } else if (dl) {
    status = (
      <div className="space-y-1.5" data-cutout-status="download">
        <p className="text-xs">
          KI-Modell wird geladen ({formatMB(net!.size)}) … {Math.round(dl.progress * 100)} %
        </p>
        {cancel(dl.id)}
      </div>
    )
  } else if (job) {
    status = (
      <div className="space-y-1.5" data-cutout-status="running">
        <p className="text-xs">{job.state === 'queued' ? 'Wartet auf eine andere KI-Aufgabe …' : `Wird freigestellt … ${remaining(job)}`}</p>
        <div className="h-1.5 overflow-hidden rounded bg-border">
          <div className="h-full bg-accent transition-all" style={{ width: `${job.progress * 100}%` }} />
        </div>
        {cancel(job.id)}
      </div>
    )
  } else if (e?.status === 'error') {
    status = (
      <div className="space-y-1.5" data-cutout-status="error">
        <p className="text-xs text-danger">{e.error === 'abgebrochen' ? 'Abgebrochen – das schon Berechnete bleibt gespeichert.' : `Fehler: ${e.error}`}</p>
        <button type="button" data-action="cutout-retry" className={btn} onClick={() => retryMatte(media.path, model)}>
          <RotateCcw size={12} /> {e.error === 'abgebrochen' ? 'Weiter berechnen' : 'Nochmal versuchen'}
        </button>
      </div>
    )
  } else if (e?.status === 'ready' && missing === 0) {
    status = (
      <div className="space-y-1.5" data-cutout-status="done">
        <p className="flex items-center gap-1.5 text-xs">
          <Check size={12} className="text-accent" /> Maske fertig (gespeichert, beim nächsten Mal sofort da).
        </p>
        {first && e.files && (
          <button type="button" data-action="cutout-show" className={btn} onClick={() => void window.veyra.showInFolder(`${e.files!.dir}\\${first.file}`)}>
            <FolderOpen size={12} /> Masken-Datei zeigen
          </button>
        )}
      </div>
    )
  } else {
    status = (
      <p className="text-xs text-muted" data-cutout-status="waiting">
        Wird vorbereitet …
      </p>
    )
  }

  const m = model ? matteModel(model) : null
  return (
    <Section
      id="cutout"
      title="Hintergrund entfernen"
      icon={<ScissorsLineDashed size={15} />}
      defaultOpen={!!clip.cutout}
      info="Die KI stellt Personen oder Gegenstände frei. Danach kannst du den Hintergrund durchsichtig machen oder ersetzen. Läuft im Hintergrund – du kannst weiterarbeiten."
      data={{ 'data-cutout-panel': '' }}
    >
      <Segmented
        size="sm"
        aria-label="Hintergrund entfernen"
        value={model ?? 'off'}
        onChange={(v) => setCutout(clip.id, CHOICES.find((c) => (c.id ?? 'off') === v)?.id ?? null)}
        options={CHOICES.map((c) => ({ value: c.id ?? 'off', label: c.label, data: { 'data-cutout': c.id ?? 'off' } }))}
      />
      {m && (
        <p className="text-xs text-muted">
          {m.detail} {media.kind === 'image' ? '' : `Tempo: ${m.speed}.`}
          {net && nets[net.file] === false && !dl ? ` Beim ersten Mal wird das KI-Modell geladen (${formatMB(net.size)}).` : ''}
        </p>
      )}
      {status}
      {clip.cutout && <CutoutLook clip={clip} />}
    </Section>
  )
}

/** Was hinter dem Freigestellten zu sehen ist + weiche Kante. */
function CutoutLook({ clip }: { clip: MediaClip }): React.JSX.Element {
  const media = useEditor((s) => s.project.media)
  const look = cutoutLook(clip.cutout!)
  const images = media.filter((m) => m.kind === 'image')
  const id = clip.id
  return (
    <div className="space-y-2 pt-1" data-cutout-look>
      <div className="text-xs">Hintergrund</div>
      <Segmented size="sm" aria-label="Hintergrund" value={look.bg} onChange={(bg) => setCutoutLook(id, { bg })} options={BGS.map((b) => ({ value: b.id, label: b.label, data: { 'data-cutout-bg': b.id } }))} />
      {look.bg === 'none' && <p className="text-xs text-muted">Spuren darunter scheinen durch (ohne sie: schwarz).</p>}
      {look.bg === 'color' && <ColorField label="Farbe" value={look.color} onChange={(c) => setCutoutLook(id, { color: c }, 'Hintergrund-Farbe ändern', `cutc:${id}`)} />}
      {look.bg === 'blur' && (
        <Slider
          label="Stärke"
          value={look.blur}
          min={0}
          max={100}
          step={1}
          unit="%"
          resetTo={CUTOUT_DEFAULTS.blur}
          onChange={(v) => setCutoutLook(id, { blur: v }, 'Unschärfe ändern', `cutb:${id}`)}
        />
      )}
      {look.bg === 'image' && (
        <div className="space-y-1.5">
          <select
            data-cutout-image
            value={look.imageId ?? ''}
            onChange={(e) => setCutoutLook(id, { imageId: e.target.value || undefined }, 'Hintergrund-Bild wählen')}
            className="w-full rounded-control border border-border bg-surface-2 px-2 py-1 text-xs"
          >
            <option value="">– Bild aus der Bibliothek –</option>
            {images.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <button type="button" data-action="cutout-pick-image" className="flex items-center gap-1.5 rounded-control border border-border px-2 py-1 text-xs hover:bg-border" onClick={() => void pickCutoutImage(id)}>
            <ImagePlus size={12} /> Bild laden …
          </button>
        </div>
      )}
      <Slider
        label="Weiche Kante"
        value={look.edge}
        min={0}
        max={100}
        step={1}
        unit="%"
        resetTo={CUTOUT_DEFAULTS.edge}
        hint="Macht den Rand der Person weicher. Doppelklick: zurücksetzen"
        onChange={(v) => setCutoutLook(id, { edge: v }, 'Weiche Kante ändern', `cute:${id}`)}
      />
    </div>
  )
}
