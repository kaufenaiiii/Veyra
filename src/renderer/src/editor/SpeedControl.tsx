import { Range } from '../ui/Range'
import { rangeMenu } from '../ui/ContextMenu'
import { useState } from 'react'
import { Gauge, Spline, Trash2 } from 'lucide-react'
import { Section } from '../ui/Section'
import { Segmented } from '../ui/Segmented'
import { formatTimecode } from '@shared/time'
import { clipSpeed, formatSpeed, MAX_SPEED, MIN_SPEED, niceSpeed, rampOf, rampSpeedAt, sanitizeSpeed, sourceAt, sourceLength } from '@shared/project/speed'
import { addRampPoint, canChangeSpeed, durationAtSpeed, moveRampPoint, removeRampPoint, setClipRamp, setClipSpeed } from '@shared/project/speed-change'
import { applyRampPreset, RAMP_PRESETS, type RampPreset } from '@shared/project/ramp-presets'
import { clipEnd } from '@shared/project/timeline'
import type { MediaClip, SpeedPoint } from '@shared/project/types'
import { useEditor } from './store'
import { toast } from './toast'
import { t } from '../i18n'

const PRESETS = [0.25, 0.5, 1, 1.5, 2, 4]

/** Geschwindigkeit eines Clips setzen (ein Rückgängig-Schritt; eine Kurve wird dabei entfernt). */
export function changeSpeed(clipId: string, speed: number): void {
  const s = useEditor.getState()
  const clip = s.project.clips.find((c) => c.id === clipId)
  if (!clip) return
  if (!canChangeSpeed(s.project, clip)) return toast(t('Die Spur ist gesperrt – erst entsperren.'))
  const v = sanitizeSpeed(speed)
  s.exec({ label: t('Geschwindigkeit {speed}', { speed: formatSpeed(v) }), run: (p) => setClipSpeed(p, clipId, v) })
}

/** Kurve setzen (oder mit null entfernen) – ein Rückgängig-Schritt. */
export function changeRamp(clipId: string, points: SpeedPoint[] | null, label = t('Geschwindigkeits-Kurve ändern')): void {
  const s = useEditor.getState()
  const clip = s.project.clips.find((c) => c.id === clipId)
  if (!clip) return
  if (!canChangeSpeed(s.project, clip)) return toast(t('Die Spur ist gesperrt – erst entsperren.'))
  s.exec({ label, run: (p) => setClipRamp(p, clipId, points) })
}

/** Vorlage anwenden (ein Rückgängig-Schritt). */
export function applyRamp(clipId: string, preset: RampPreset): void {
  const s = useEditor.getState()
  const clip = s.project.clips.find((c) => c.id === clipId)
  if (!clip) return
  if (!canChangeSpeed(s.project, clip)) return toast(t('Die Spur ist gesperrt – erst entsperren.'))
  s.exec({ label: t('Tempo-Kurve „{name}“', { name: t(preset.name) }), run: (p) => applyRampPreset(p, clipId, preset.id) })
}

// Regler logarithmisch: 1× in der Mitte, 0,1× ganz links, 10× ganz rechts
const toSlider = (v: number): number => Math.log10(v)
const fromSlider = (u: number): number => niceSpeed(10 ** u)

/** Geschwindigkeit 0,1×–10× oder Kurve (Eigenschaften eines Videos/Tons). */
export function SpeedControl({ clip }: { clip: MediaClip }): React.JSX.Element {
  const [mode, setMode] = useState<'gleich' | 'kurve'>(rampOf(clip) ? 'kurve' : 'gleich')
  return (
    <Section id="speed" title={t('Geschwindigkeit')} icon={<Gauge size={15} />} info={t('Gleichmäßig: der ganze Clip schneller oder langsamer, der Ton bleibt in der Tonhöhe. Kurve: Tempo ändert sich im Clip (z. B. langsam, dann schnell).')}>
      <Segmented
        size="sm"
        aria-label={t('Art der Geschwindigkeit')}
        value={mode}
        onChange={setMode}
        options={[
          { value: 'gleich', label: t('Gleichmäßig'), data: { 'data-speed-mode': 'gleich' } },
          { value: 'kurve', label: t('Kurve'), data: { 'data-speed-mode': 'kurve' } }
        ]}
      />
      {mode === 'gleich' ? <SteadySpeed clip={clip} /> : <RampPanel clip={clip} />}
    </Section>
  )
}

/** Gleichmäßige Geschwindigkeit: Eingabefeld, Regler, Knöpfe. */
function SteadySpeed({ clip }: { clip: MediaClip }): React.JSX.Element {
  const project = useEditor((s) => s.project)
  const ramped = !!rampOf(clip)
  const speed = clipSpeed(clip)
  // Während des Ziehens nur anzeigen, beim Loslassen übernehmen (ein Rückgängig-Schritt, Clips dahinter springen nicht hin und her)
  const [draft, setDraft] = useState<number | null>(null)
  const [typed, setTyped] = useState<string | null>(null)
  const shown = draft ?? speed
  const usable = canChangeSpeed(project, clip)
  const fps = project.settings.fps
  const commit = (): void => {
    if (draft !== null && (ramped || Math.abs(draft - speed) > 1e-9)) changeSpeed(clip.id, draft)
    setDraft(null)
  }
  const commitTyped = (): void => {
    if (typed === null) return
    const v = Number(typed.replace(',', '.').replace(/[×x\s]/gi, ''))
    setTyped(null)
    if (Number.isFinite(v) && v > 0) changeSpeed(clip.id, v)
  }

  return (
    <div className="space-y-2" data-speed={shown}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted">{ramped ? t('Kurve aktiv – Wert wählen ersetzt sie') : t('Ganzer Clip gleich schnell')}</span>
        <input
          type="text"
          data-speed-input
          disabled={!usable}
          aria-label={t('Geschwindigkeit eingeben')}
          title={t('{min} bis {max} – eintippen und Enter', { min: formatSpeed(MIN_SPEED), max: formatSpeed(MAX_SPEED) })}
          value={typed ?? formatSpeed(shown)}
          onFocus={(e) => {
            setTyped(String(shown).replace('.', ','))
            requestAnimationFrame(() => e.target.select())
          }}
          onChange={(e) => setTyped(e.target.value)}
          onBlur={commitTyped}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
            if (e.key === 'Escape') {
              setTyped(null)
              ;(e.target as HTMLInputElement).blur()
            }
            e.stopPropagation()
          }}
          className="w-16 rounded-control border border-border bg-bg px-1.5 py-0.5 text-right font-mono text-xs"
        />
      </div>
      <Range
        onContextMenu={(e) => rangeMenu(e, t('Geschwindigkeit (×)'), shown, MIN_SPEED, MAX_SPEED, 0.01, 1, (v) => changeSpeed(clip.id, v))}
        data-speed-slider
        disabled={!usable}
        aria-label={t('Geschwindigkeit')}
        title={t('Doppelklick: zurück auf 1×')}
        className="w-full"
        min={toSlider(MIN_SPEED)}
        max={toSlider(MAX_SPEED)}
        step={0.005}
        value={toSlider(shown)}
        onChange={(e) => setDraft(fromSlider(Number(e.target.value)))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        onDoubleClick={() => {
          setDraft(null)
          changeSpeed(clip.id, 1)
        }}
      />
      <div className="flex justify-between text-[10px] text-muted">
        <span>{formatSpeed(MIN_SPEED)}</span>
        <span>1×</span>
        <span>{formatSpeed(MAX_SPEED)}</span>
      </div>
      <div className="grid grid-cols-6 gap-1">
        {PRESETS.map((v) => {
          const on = !ramped && Math.abs(speed - v) < 1e-9
          return (
            <button
              key={v}
              type="button"
              data-speed-preset={v}
              disabled={!usable}
              aria-pressed={on}
              onClick={() => changeSpeed(clip.id, v)}
              className={`rounded-control border px-0.5 py-1 text-[11px] disabled:opacity-40 ${on ? 'border-accent bg-accent text-white' : 'border-border text-muted hover:bg-border hover:text-text'}`}
            >
              {formatSpeed(v)}
            </button>
          )
        })}
      </div>
      <p className="text-xs text-muted" data-speed-length>
        {t('Länge: {time}', { time: formatTimecode(draft !== null ? durationAtSpeed(project, clip, draft) : clip.duration, fps) })}
        {shown !== 1 && ` · ${t('Bild, Ton und Untertitel laufen mit')}`}
      </p>
    </div>
  )
}

// ---------------------------------------------------------------- Kurve

/** Weg einer Kurve als SVG-Pfad: x über [x0, x1] (Quellzeit), y logarithmisch 0,1×–10×. */
function curvePath(points: readonly SpeedPoint[], x0: number, x1: number, w: number, h: number, pad: number): string {
  const n = 80
  let d = ''
  for (let i = 0; i <= n; i++) {
    const s = x0 + ((x1 - x0) * i) / n
    const x = pad + ((w - 2 * pad) * i) / n
    const y = speedY(rampSpeedAt(points, s), h, pad)
    d += `${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`
  }
  return d
}
const speedY = (v: number, h: number, pad: number): number => pad + (h - 2 * pad) * (1 - (Math.log10(v) + 1) / 2)
const ySpeed = (y: number, h: number, pad: number): number => 10 ** ((1 - (y - pad) / (h - 2 * pad)) * 2 - 1)

function RampPanel({ clip }: { clip: MediaClip }): React.JSX.Element {
  const project = useEditor((s) => s.project)
  const usable = canChangeSpeed(project, clip)
  const ramp = rampOf(clip)
  const fps = project.settings.fps
  const custom = (): void => {
    const len = sourceLength(clip)
    const v = clipSpeed(clip)
    changeRamp(
      clip.id,
      [
        { src: clip.sourceIn, speed: v },
        { src: clip.sourceIn + len / 2, speed: v },
        { src: clip.sourceIn + len, speed: v }
      ],
      t('Eigene Geschwindigkeits-Kurve')
    )
  }
  return (
    <div className="space-y-2" data-ramp-panel>
      <div className="grid grid-cols-3 gap-1">
        {RAMP_PRESETS.map((r) => {
          const pts = r.points.map(([u, speed]) => ({ src: u, speed }))
          return (
            <button
              key={r.id}
              type="button"
              data-ramp-preset={r.id}
              disabled={!usable}
              title={t(r.description)}
              onClick={() => applyRamp(clip.id, r)}
              className="flex flex-col items-center gap-0.5 rounded-control border border-border px-1 py-1 text-[10px] text-muted hover:bg-border hover:text-text disabled:opacity-40"
            >
              <svg viewBox="0 0 60 24" className="h-5 w-full">
                <line x1="2" x2="58" y1={speedY(1, 24, 2)} y2={speedY(1, 24, 2)} stroke="currentColor" strokeOpacity="0.25" strokeDasharray="2 2" />
                <path d={curvePath(pts, 0, 1, 60, 24, 2)} fill="none" stroke="var(--color-accent)" strokeWidth="1.5" />
              </svg>
              <span className="leading-tight">{t(r.name)}</span>
            </button>
          )
        })}
      </div>
      {ramp ? (
        <RampEditor key={`${clip.id}:${JSON.stringify(ramp)}`} clip={clip} points={ramp} usable={usable} />
      ) : (
        <button
          type="button"
          data-action="ramp-custom"
          disabled={!usable}
          onClick={custom}
          className="flex w-full items-center justify-center gap-1.5 rounded-control border border-border py-1 text-xs text-muted hover:bg-border hover:text-text disabled:opacity-40"
        >
          <Spline size={12} /> {t('Eigene Kurve zeichnen')}
        </button>
      )}
      <p className="text-xs text-muted" data-ramp-length>
        {t('Länge: {time}', { time: formatTimecode(clip.duration, fps) })}
        {` · ${ramp ? t('Bild, Ton und Untertitel folgen der Kurve') : t('Vorlage wählen oder eigene Kurve zeichnen')}`}
      </p>
    </div>
  )
}

const W = 240
const H = 110
const PAD = 8

/**
 * Kurven-Editor: waagrecht der Inhalt des Clips (Anfang → Ende), senkrecht die Geschwindigkeit
 * (logarithmisch, 1× in der Mitte). Punkte ziehen; Doppelklick auf freie Fläche = Punkt einfügen,
 * Doppelklick auf Punkt = Punkt löschen. Übernommen wird beim Loslassen (ein Rückgängig-Schritt).
 */
function RampEditor({ clip, points, usable }: { clip: MediaClip; points: readonly SpeedPoint[]; usable: boolean }): React.JSX.Element {
  const playhead = useEditor((s) => s.playhead)
  const [draft, setDraft] = useState<SpeedPoint[] | null>(null)
  const [active, setActive] = useState<number | null>(null)
  const [range] = useState(() => ({ x0: clip.sourceIn, x1: clip.sourceIn + sourceLength(clip) }))
  const pts = draft ?? points
  const { x0, x1 } = range
  const xOf = (s: number): number => PAD + ((W - 2 * PAD) * (s - x0)) / Math.max(1e-6, x1 - x0)
  const sOf = (x: number): number => x0 + ((x - PAD) / (W - 2 * PAD)) * (x1 - x0)
  const toView = (e: React.PointerEvent | React.MouseEvent): { x: number; y: number } => {
    const r = (e.currentTarget as Element).closest('svg')!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H }
  }
  const commit = (next: SpeedPoint[], label?: string): void => {
    setDraft(null)
    setActive(null)
    changeRamp(clip.id, next, label)
  }
  const onClip = playhead >= clip.start && playhead < clipEnd(clip)
  const ph = onClip ? xOf(sourceAt(clip, playhead)) : null
  const sel = active ?? null

  return (
    <div className="space-y-1" data-ramp-editor>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className={`w-full touch-none select-none rounded-control border border-border bg-bg ${usable ? 'cursor-crosshair' : 'opacity-50'}`}
        data-ramp-svg
        onDoubleClick={(e) => {
          if (!usable || (e.target as Element).hasAttribute('data-ramp-point')) return
          const { x } = toView(e)
          commit(addRampPoint(pts, Math.min(x1, Math.max(x0, sOf(x)))), t('Kurvenpunkt einfügen'))
        }}
        onPointerMove={(e) => {
          if (active === null || !draft) return
          const { x, y } = toView(e)
          setDraft(moveRampPoint(draft, active, sOf(x), niceSpeed(ySpeed(y, H, PAD))))
        }}
        onPointerUp={() => {
          if (active !== null && draft) commit(draft)
          else setActive(null)
        }}
      >
        {[0.25, 0.5, 1, 2, 4].map((v) => (
          <g key={v}>
            <line x1={PAD} x2={W - PAD} y1={speedY(v, H, PAD)} y2={speedY(v, H, PAD)} stroke="currentColor" strokeOpacity={v === 1 ? 0.35 : 0.12} strokeDasharray={v === 1 ? '' : '3 3'} />
            <text x={W - PAD - 1} y={speedY(v, H, PAD) - 2} textAnchor="end" fontSize="7" fill="currentColor" fillOpacity="0.45">
              {formatSpeed(v)}
            </text>
          </g>
        ))}
        {ph !== null && <line x1={ph} x2={ph} y1={PAD / 2} y2={H - PAD / 2} stroke="var(--color-accent)" strokeOpacity="0.6" data-ramp-playhead />}
        <path d={curvePath(pts, x0, x1, W, H, PAD)} fill="none" stroke="var(--color-accent)" strokeWidth="2" />
        {pts.map((p, i) =>
          p.src < x0 - 1e-6 || p.src > x1 + 1e-6 ? null : (
            <circle
              key={i}
              data-ramp-point={i}
              cx={xOf(p.src)}
              cy={speedY(p.speed, H, PAD)}
              r={sel === i ? 5.5 : 4.5}
              fill={sel === i ? 'var(--color-accent)' : 'white'}
              stroke="var(--color-accent)"
              strokeWidth="1.5"
              className={usable ? 'cursor-grab' : ''}
              onPointerDown={(e) => {
                if (!usable) return
                e.stopPropagation()
                try {
                  ;(e.currentTarget.closest('svg') as SVGSVGElement).setPointerCapture(e.pointerId)
                } catch {
                  /* Zeiger nicht mehr aktiv – Ziehen klappt trotzdem, solange er über der Fläche bleibt */
                }
                setActive(i)
                setDraft([...pts])
              }}
              onDoubleClick={(e) => {
                e.stopPropagation()
                if (usable && pts.length > 2) commit(removeRampPoint(pts, i), t('Kurvenpunkt löschen'))
              }}
            />
          )
        )}
      </svg>
      <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
        <span data-ramp-info>{sel !== null && pts[sel] ? t('Punkt: {speed}', { speed: formatSpeed(pts[sel].speed) }) : t('Punkte ziehen · Doppelklick: Punkt hinzufügen/löschen')}</span>
        <button
          type="button"
          data-action="ramp-remove"
          disabled={!usable}
          onClick={() => changeRamp(clip.id, null, t('Geschwindigkeits-Kurve entfernen'))}
          title={t('Kurve entfernen (zurück auf 1×)')}
          className="flex items-center gap-1 rounded px-1 py-0.5 hover:bg-border hover:text-text disabled:opacity-40"
        >
          <Trash2 size={11} /> {t('Entfernen')}
        </button>
      </div>
    </div>
  )
}
