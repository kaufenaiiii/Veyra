import { Range } from '../ui/Range'
import { rangeMenu } from '../ui/ContextMenu'
import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { create } from 'zustand'
import {
  applyExportPreset,
  AUDIO_KBPS,
  audioFormatOf,
  autoBitrate,
  BASIC_CAPS,
  blockedReason,
  codecLabel,
  containerInfo,
  CONTAINERS,
  DEFAULT_SPEED,
  estimateBytes,
  estimateExportSeconds,
  EXPORT_PRESETS,
  exportRange,
  exportSize,
  fixSettings,
  fpsChoices,
  learnSpeed,
  presetHint,
  resolutionInfo,
  RESOLUTIONS,
  sanitizeExportSettings,
  VIDEO_CODECS,
  videoBitrate,
  type ExportCaps,
  type ExportRequest,
  type ExportSettings,
  type ExportSpeed
} from '@shared/export'
import { FORMATS, formatOf } from '@shared/project/format'
import { srtCues, toSrt } from '@shared/srt'
import type { ExportFinishedInfo } from '@shared/ipc'
import { formatTimecode } from '@shared/time'
import { mediaUrl } from '@shared/media-url'
import { exportCaps } from '../export/export-caps'
import { ask, askOpen } from '../ui/AskDialog'
import { CheckTile } from '../ui/CheckTile'
import { Segmented, type SegmentOption } from '../ui/Segmented'
import { safeFileName } from './srt-save'
import { useEditor } from './store'
import { toast } from './toast'
import { getLocale, tr } from '../i18n'
import { projectDisplayName } from '@shared/project/factory'

/**
 * Fenster „Video exportieren“ (7.8): Vorlagen, Einstellungen in drei Reitern (Video / Ton / Mehr),
 * geschätzte Größe und Dauer, danach Fortschrittsring und Fertig-Ansicht. Was die Technik dieses
 * PCs nicht kann, ist grau – ein Klick darauf sagt, warum (`blockedReason`).
 */

interface RunState {
  outPath: string
  file: string
  started: number
  /** geschätzte Exportzeit in Sekunden */
  estimate: number
  spec: string
  finished?: ExportFinishedInfo
}

/** Ist das Export-Fenster offen? (Tastenkürzel des Editors ruhen dann.) `run` = Export aus diesem Fenster läuft/ist fertig */
export const useExportDialog = create<{ open: boolean; run: RunState | null }>(() => ({ open: false, run: null }))
export const openExportDialog = (): void => {
  const run = useExportDialog.getState().run
  // fertig angesehen → beim nächsten Mal wieder die Einstellungen
  useExportDialog.setState({ open: true, run: run && !run.finished ? run : null })
}
const closeExportDialog = (): void => {
  const run = useExportDialog.getState().run
  useExportDialog.setState({ open: false, run: run && !run.finished ? run : null })
}

const SETTINGS_KEY = 'veyra.exportSettings'
const OLD_CAPTIONS_KEY = 'veyra.exportCaptions'
const DIR_KEY = 'veyra.exportDir'
const SPEED_KEY = 'veyra.exportSpeed'

function loadSettings(fps: number): ExportSettings {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as Record<string, unknown> | null
    if (raw) return sanitizeExportSettings(raw, fps)
    // Untertitel-Wahl aus der Zeit vor 7.8 übernehmen
    const old = JSON.parse(localStorage.getItem(OLD_CAPTIONS_KEY) ?? '{}') as { burn?: boolean; srt?: boolean }
    return { ...sanitizeExportSettings(null, fps), burn: old.burn !== false, srt: old.srt === true }
  } catch {
    return sanitizeExportSettings(null, fps)
  }
}
const saveSettings = (s: ExportSettings): void => localStorage.setItem(SETTINGS_KEY, JSON.stringify(s))

function loadSpeed(): ExportSpeed {
  try {
    const v = JSON.parse(localStorage.getItem(SPEED_KEY) ?? 'null') as Partial<ExportSpeed> | null
    const ok = (x: unknown, d: number): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 && x < 100 ? x : d)
    return { gpu: ok(v?.gpu, DEFAULT_SPEED.gpu), cpu: ok(v?.cpu, DEFAULT_SPEED.cpu) }
  } catch {
    return DEFAULT_SPEED
  }
}

/** Laufende Exporte: was zum Lernen der Geschwindigkeit und für „Ordner danach öffnen“ gebraucht wird */
const pending = new Map<string, { set: ExportSettings; width: number; height: number; seconds: number; learn: boolean }>()

/**
 * Export-Auftrag aus dem aktuellen Projekt bauen und starten (auch vom Selbsttest benutzt).
 * `fromDialog` = vom Nutzer gestartet: dann lernt die Zeitschätzung dazu und „Ordner danach öffnen“ gilt.
 */
export async function startExport(set: ExportSettings, onlyRange: boolean, outPath: string, fromDialog = false): Promise<boolean> {
  const p = useEditor.getState().project
  const range = exportRange(p, onlyRange)
  if (!range) {
    toast(tr('Nichts zu exportieren – die Timeline ist leer.'), 'error')
    return false
  }
  const { width, height } = exportSize(p, set.res)
  const hasCaptions = srtCues(p).length > 0
  const burn = set.burn || !hasCaptions
  // nicht einbrennen = Untertitel-Spuren fürs Bild ausblenden; die SRT-Datei kommt aus den sichtbaren Spuren
  const project = burn ? p : { ...p, tracks: p.tracks.map((t) => (t.kind === 'caption' ? { ...t, hidden: true } : t)) }
  const srt = hasCaptions && set.srt ? toSrt(srtCues(p, range)) : ''
  const req: ExportRequest = {
    project,
    start: range.start,
    end: range.end,
    width,
    height,
    fps: set.fps,
    container: set.container,
    codec: set.codec,
    encoder: set.encoder,
    videoBitrate: videoBitrate(set),
    audioBitrate: set.audioKbps * 1000,
    sampleRate: set.sampleRate,
    channels: set.channels,
    normalize: set.normalize,
    outPath,
    ...(srt ? { srt } : {})
  }
  pending.set(outPath, { set, width, height, seconds: range.end - range.start, learn: fromDialog })
  await window.veyra.exportStart(req)
  return true
}

function formatBytes(b: number): string {
  return b >= 1e9 ? `${(b / 1e9).toLocaleString(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} GB` : `${Math.max(1, Math.round(b / 1e6))} MB`
}

/** „ca. 3 Min.“, „ca. 1 Std. 20 Min.“, „unter 1 Min.“ */
function minutesText(sec: number): string {
  const m = Math.round(sec / 60)
  if (m < 1) return tr('unter 1 Min.')
  return m >= 60 ? tr('{h} Std. {m} Min.', { h: Math.floor(m / 60), m: m % 60 }) : tr('{m} Min.', { m })
}

/** Meldet fertige/fehlgeschlagene Exporte – im offenen Export-Fenster als Fertig-Ansicht, sonst unten als Hinweis. */
export function useExportFinishedToasts(): void {
  useEffect(
    () =>
      window.veyra.onExportFinished((info) => {
        const job = pending.get(info.outPath)
        pending.delete(info.outPath)
        if (info.ok && job?.learn && info.result) {
          localStorage.setItem(SPEED_KEY, JSON.stringify(learnSpeed(loadSpeed(), info.result.hardware ? 'gpu' : 'cpu', job.seconds, info.result.seconds, job.width, job.height, job.set.fps, job.set.codec)))
          if (job.set.openFolder) void window.veyra.showInFolder(info.outPath)
        }
        const name = info.outPath.split(/[\\/]/).pop()
        const d = useExportDialog.getState()
        const mine = d.run?.outPath === info.outPath
        if (mine && info.ok && d.open) return useExportDialog.setState({ run: { ...d.run!, finished: info } })
        if (mine) useExportDialog.setState({ run: null })
        if (info.ok) toast(info.srtPath ? tr('Export fertig: {name} + Untertitel-Datei', { name: name ?? '' }) : tr('Export fertig: {name}', { name: name ?? '' }), 'info', { label: tr('Im Ordner zeigen'), run: () => void window.veyra.showInFolder(info.outPath) })
        else if (info.cancelled) toast(tr('Export abgebrochen: {name}', { name: name ?? '' }))
        else toast(tr('Export fehlgeschlagen: {error} (Details: Menü ☰ → Logs öffnen)', { error: info.message ?? '' }), 'error')
      }),
    []
  )
}

export function ExportDialog(): React.JSX.Element | null {
  const open = useExportDialog((s) => s.open)
  const run = useExportDialog((s) => s.run)
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !askOpen()) closeExportDialog()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50" data-export-dialog>
      <button type="button" aria-label={tr('Export-Fenster schließen')} tabIndex={-1} className="animate-fade absolute inset-0 cursor-default bg-[rgba(3,5,10,0.6)] backdrop-blur-[6px]" onClick={closeExportDialog} />
      <div
        role="dialog"
        aria-label={tr('Video exportieren')}
        className={`animate-pop absolute top-1/2 left-1/2 flex max-h-[calc(100%-40px)] max-w-[calc(100%-40px)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[24px] bg-[rgba(20,26,42,0.97)] shadow-[0_40px_120px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.06)] backdrop-blur-[30px] transition-[width] duration-[450ms] ease-veyra ${
          run ? 'w-[460px]' : 'w-[900px]'
        }`}
      >
        {run ? run.finished ? <Done run={run} /> : <Running run={run} /> : <Setup />}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Einstellungen
type Tab = 'video' | 'ton' | 'mehr'

function Setup(): React.JSX.Element {
  const project = useEditor((s) => s.project)
  const mediaCache = useEditor((s) => s.mediaCache)
  const fps = project.settings.fps
  const hasRange = project.inPoint !== null || project.outPoint !== null
  const [caps, setCaps] = useState<ExportCaps>(BASIC_CAPS)
  const [s, setS] = useState<ExportSettings>(() => loadSettings(fps))
  const [tab, setTab] = useState<Tab>('video')
  const [onlyRange, setOnlyRange] = useState(hasRange && !!exportRange(project, true))
  const [name, setName] = useState(() => safeFileName(projectDisplayName(project.name)))
  const [dir, setDir] = useState(() => localStorage.getItem(DIR_KEY) ?? '')
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const speed = useMemo(loadSpeed, [])

  useEffect(() => {
    void exportCaps().then((c) => {
      setCaps(c)
      setS((x) => fixSettings(x, c))
    })
    if (!dir) void window.veyra.defaultExportPath('x.mp4').then((p) => setDir(p.replace(/[\\/][^\\/]*$/, '')))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => setNote(null), [tab])
  // Wahl merken (fürs nächste Mal)
  useEffect(() => saveSettings(s), [s])

  /** Einstellung ändern; ändert sich dabei etwas an Bild oder Ton, ist es keine Vorlage mehr („Eigene“) */
  const update = (patch: Partial<ExportSettings>, keepPreset = false): void =>
    setS((prev) =>
      fixSettings(
        {
          ...prev,
          // neues Format/neuer Codec: wieder die Grafikkarte, wenn sie ihn kann (fixSettings nimmt sonst den Prozessor)
          ...(patch.container || patch.codec ? { encoder: 'gpu' as const } : {}),
          ...patch,
          preset: keepPreset ? prev.preset : 'custom'
        },
        caps
      )
    )
  /** Auswahl, die gerade nicht geht: grau, Klick erklärt warum */
  const opt = <T extends string | number>(value: T, label: React.ReactNode, why: string | null, data?: Record<string, string>): SegmentOption<T> => ({
    value,
    label,
    muted: !!why,
    title: why ?? undefined,
    data
  })
  const pick =
    <T,>(blocked: (v: T) => string | null, apply: (v: T) => void) =>
    (v: T): void => {
      const why = blocked(v)
      if (why) setNote(why)
      else {
        setNote(null)
        apply(v)
      }
    }

  const range = exportRange(project, onlyRange)
  const length = range ? range.end - range.start : 0
  const size = exportSize(project, s.res)
  const vbr = videoBitrate(s)
  const audio = audioFormatOf(s) === 'aac' ? 'AAC' : 'Opus'
  const bytes = estimateBytes(length, vbr, s.audioKbps * 1000)
  const secs = estimateExportSeconds(length, size.width, size.height, s, speed)
  const ext = containerInfo(s.container).id
  const mbps = (b: number): string => (Math.round(b / 1e5) / 10).toString().replace('.', ',')
  const spec = `${size.width} × ${size.height} · ${s.fps} fps · ${codecLabel(s.codec)} · ${mbps(vbr)} Mbit/s · ${audio} ${s.audioKbps} kbit/s`
  const fmt = formatOf(project)
  const fmtName = FORMATS.find((f) => f.id === fmt)?.name
  const hasCaptions = srtCues(project).length > 0
  const folderName = dir.split(/[\\/]/).filter(Boolean).pop() ?? '…'

  // Vorschaubild: erstes Video der Timeline
  const firstVideo = [...project.clips].sort((a, b) => a.start - b.start).find((c) => c.type === 'media' && project.media.find((m) => m.id === c.mediaId)?.kind !== 'audio')
  const posterPath = firstVideo?.type === 'media' ? mediaCache[project.media.find((m) => m.id === firstVideo.mediaId)?.path ?? '']?.poster : null
  const ratio = size.width / size.height
  const thumb = ratio >= 1 ? { w: Math.min(200, 113 * ratio), h: Math.min(200, 113 * ratio) / ratio } : { w: 113 * ratio, h: 113 }

  async function choosePlace(): Promise<void> {
    const p = await window.veyra.exportPickPath(`${dir}\\${safeFileName(name)}.${ext}`, ext)
    if (!p) return
    const d = p.replace(/[\\/][^\\/]*$/, '')
    setDir(d)
    localStorage.setItem(DIR_KEY, d)
    setName(p.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, ''))
  }

  async function go(): Promise<void> {
    if (!range || busy) return
    const file = `${safeFileName(name.trim())}.${ext}`
    const outPath = `${dir}\\${file}`
    setBusy(true)
    try {
      if ((await window.veyra.exportPathExists(outPath)) && (await ask(tr('„{file}“ gibt es schon', { file }), tr('Soll die vorhandene Datei ersetzt werden?'), [{ label: tr('Ersetzen'), variant: 'danger' }, { label: tr('Abbrechen') }])) !== 0) return
      if (!(await startExport(s, onlyRange, outPath, true))) return
      useExportDialog.setState({
        run: { outPath, file, started: Date.now(), estimate: secs, spec: `${resolutionInfo(s.res).label} · ${s.fps} fps · ${codecLabel(s.codec)} · ${mbps(vbr)} Mbit/s` }
      })
    } finally {
      setBusy(false)
    }
  }

  const tabNote =
    tab === 'video' && bytes > 20e9
      ? s.codec === 'h264' && caps.video.h265.gpu
        ? tr('Die Datei wird sehr groß. Mit H.265 oder einer niedrigeren Bitrate wird sie deutlich kleiner.')
        : tr('Die Datei wird sehr groß. Mit einer niedrigeren Bitrate wird sie deutlich kleiner.')
      : tab === 'ton'
        ? tr('Das Tonformat stellt Veyra passend zum Dateiformat ein (MP4, MOV, MKV: AAC · WebM: Opus).')
        : tab === 'mehr'
          ? tr('Mit der Grafikkarte geht der Export meist deutlich schneller. Klappt es mit ihr nicht, nimmt Veyra automatisch den Prozessor.')
          : ''

  return (
    <>
      <div className="flex items-start justify-between gap-4 px-[26px] pt-[22px]">
        <div className="flex flex-col gap-1">
          <h2 className="text-xl font-semibold">{tr('Video exportieren')}</h2>
          <span className="text-[13px] text-muted">
            {fmtName ? `${fmtName} ${fmt}` : `${project.settings.width}×${project.settings.height}`} · {range ? tr('{time} lang', { time: formatTimecode(length, fps) }) : tr('Timeline ist leer')}
          </span>
        </div>
        <button type="button" onClick={closeExportDialog} aria-label={tr('Schließen')} className="flex h-[34px] w-[34px] items-center justify-center rounded-full bg-white/6 text-[#a3aabb] hover:bg-white/10 hover:text-white">
          <X size={14} />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-[26px] pt-[18px] pb-5">
        <div className="flex flex-col gap-2">
          <span className="text-xs font-semibold text-muted">{tr('Vorlage')}</span>
          <div className="grid grid-cols-6 gap-2">
            {EXPORT_PRESETS.map((p) => {
              const on = s.preset === p.id
              return (
                <button
                  key={p.id}
                  type="button"
                  data-export-preset={p.id}
                  aria-pressed={on}
                  onClick={() => {
                    setNote(null)
                    setS((prev) => applyExportPreset(prev, p.id, fps, caps))
                  }}
                  className={`flex min-h-[62px] min-w-0 flex-col items-start justify-center gap-[3px] rounded-[14px] px-3 py-2 text-left transition-[background-color,box-shadow] duration-300 ${
                    on ? 'bg-accent/16 shadow-[inset_0_0_0_1.5px_var(--color-accent)]' : 'bg-white/5 hover:bg-white/8'
                  }`}
                >
                  <span className="truncate text-[13px] font-semibold">{tr(p.name)}</span>
                  <span className="truncate text-[11px] text-muted">{presetHint(p.id, fps, caps)}</span>
                </button>
              )
            })}
          </div>
        </div>

        <div className="grid grid-cols-[236px_minmax(0,1fr)] gap-6">
          <div className="flex min-w-0 flex-col gap-3.5">
            <div className="flex h-[133px] items-center justify-center rounded-[12px] bg-black/35">
              <div className="relative overflow-hidden rounded-lg bg-gradient-to-b from-[#2a5fc4] to-[#1b3f86] transition-[width,height] duration-500 ease-veyra" style={{ width: thumb.w, height: thumb.h }}>
                {posterPath && <img src={mediaUrl(posterPath)} alt="" className="absolute inset-0 h-full w-full object-cover" draggable={false} />}
                <span className="absolute top-1.5 left-1.5 rounded-md bg-black/55 px-1.5 py-px text-[10px] font-semibold">{resolutionInfo(s.res).label}</span>
              </div>
            </div>
            <label className="flex flex-col gap-[7px] text-xs font-semibold text-muted">
              {tr('Dateiname')}
              <span className="flex h-10 items-center gap-1.5 rounded-[11px] bg-white/6 pr-1.5 pl-3">
                <input
                  data-export-name
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && void go()}
                  spellCheck={false}
                  style={{ outline: 'none' }}
                  className="h-full min-w-0 flex-1 bg-transparent text-sm font-medium text-text"
                />
                <span className="rounded-[7px] bg-white/8 px-[7px] py-0.5 text-[11px] font-normal text-[#c9cfdc]">.{ext}</span>
              </span>
            </label>
            <div className="flex flex-col rounded-[14px] bg-white/[0.035] px-3.5 py-1" data-export-summary>
              <SummaryRow k={tr('Größe ca.')} v={range ? formatBytes(bytes) : '–'} warn={bytes > 20e9} />
              <SummaryRow k={tr('Dauer')} v={range ? formatTimecode(length, fps) : '–'} />
              <SummaryRow k={tr('Exportzeit ca.')} v={range ? minutesText(secs) : '–'} />
              <div className="flex h-[34px] items-center justify-between gap-2.5 text-xs">
                <span className="text-muted">{tr('Speicherort')}</span>
                <button type="button" data-action="export-place" onClick={() => void choosePlace()} title={`${dir}\n${tr('Klicken zum Ändern')}`} className="min-w-0 truncate font-semibold text-accent-hover hover:underline">
                  {folderName}
                </button>
              </div>
            </div>
          </div>

          <div className="flex min-w-0 flex-col gap-3.5">
            <Segmented<Tab>
              value={tab}
              onChange={setTab}
              aria-label={tr('Bereich der Einstellungen')}
              options={[
                { value: 'video', label: tr('Video'), data: { 'data-export-tab': 'video' } },
                { value: 'ton', label: tr('Ton'), data: { 'data-export-tab': 'ton' } },
                { value: 'mehr', label: tr('Mehr'), data: { 'data-export-tab': 'mehr' } }
              ]}
            />

            {tab === 'video' && (
              <>
                <Row label={tr('Auflösung')} hint={tr('{w} × {h} Pixel', { w: size.width, h: size.height })}>
                  <Segmented value={s.res} onChange={(v) => update({ res: v })} options={RESOLUTIONS.map((r) => opt(r.id, r.label, null, { 'data-export-res': r.id }))} />
                </Row>
                <Row label={tr('Bildrate')} hint={s.fps > fps ? tr('Mehr als das Projekt: Bilder doppelt') : tr('Projekt: {fps} fps', { fps })}>
                  <Segmented value={s.fps} onChange={(v) => update({ fps: v })} options={fpsChoices(fps).map((f) => opt(f, String(f), null, { 'data-export-fps': String(f) }))} />
                </Row>
                <Row label={tr('Dateiformat')} hint={tr(containerInfo(s.container).hint)}>
                  <Segmented
                    value={s.container}
                    onChange={pick(
                      (v) => blockedReason('container', v, s, caps),
                      (v) => update({ container: v })
                    )}
                    options={CONTAINERS.map((c) => opt(c.id, c.label, blockedReason('container', c.id, s, caps), { 'data-export-container': c.id }))}
                  />
                </Row>
                <Row label={tr('Codec')} hint={tr(VIDEO_CODECS.find((c) => c.id === s.codec)?.hint ?? '')}>
                  <Segmented
                    value={s.codec}
                    onChange={pick(
                      (v) => blockedReason('codec', v, s, caps),
                      (v) => update({ codec: v })
                    )}
                    options={VIDEO_CODECS.map((c) => opt(c.id, c.label, blockedReason('codec', c.id, s, caps), { 'data-export-codec': c.id }))}
                  />
                </Row>
                <Row label={tr('Bitrate')} hint={s.bitrateMode === 'auto' ? tr('Veyra wählt {n} Mbit/s', { n: mbps(autoBitrate(s)) }) : tr('Höher = schärfer, aber größer')}>
                  <Segmented
                    value={s.bitrateMode}
                    onChange={(v) => update({ bitrateMode: v, mbps: v === 'custom' ? Math.round(autoBitrate(s) / 1e6) : s.mbps })}
                    options={[opt('auto', tr('Automatisch'), null, { 'data-export-bitrate': 'auto' }), opt('custom', tr('Eigene'), null, { 'data-export-bitrate': 'custom' })]}
                  />
                </Row>
                {s.bitrateMode === 'custom' && (
                  <div className="animate-fade grid min-h-10 grid-cols-[124px_minmax(0,1fr)_82px] items-center gap-3">
                    <span className="text-[13px] text-[#e6e9f2]">{tr('Eigene Bitrate')}</span>
                    <Range
                      min={1}
                      max={100}
                      step={0.5}
                      value={s.mbps}
                      onChange={(e) => update({ mbps: Number(e.target.value) })}
                      aria-label={tr('Bitrate in Megabit pro Sekunde')}
                      onContextMenu={(e) => rangeMenu(e, tr('Bitrate (Mbit/s)'), s.mbps, 1, 100, 0.5, undefined, (mbps) => update({ mbps }))}
                      data-export-mbps
                      className="accent-[var(--color-accent)]"
                    />
                    <span className="justify-self-end text-[13px] font-semibold tabular-nums">{mbps(s.mbps * 1e6)} Mbit/s</span>
                  </div>
                )}
              </>
            )}

            {tab === 'ton' && (
              <>
                <Row label={tr('Tonformat')} hint={tr('Passend zu {format}', { format: containerInfo(s.container).label })}>
                  <Segmented
                    value={audioFormatOf(s)}
                    onChange={() => setNote(tr('Das Tonformat stellt Veyra automatisch passend zum Dateiformat ein.'))}
                    options={[opt('aac', 'AAC', audioFormatOf(s) === 'aac' ? null : tr('passt nicht zum Dateiformat')), opt('opus', 'Opus', audioFormatOf(s) === 'opus' ? null : tr('passt nicht zum Dateiformat'))]}
                  />
                </Row>
                <Row label={tr('Bitrate')} hint={tr('Für Musik 192 oder mehr')}>
                  <Segmented
                    value={s.audioKbps}
                    onChange={pick(
                      (v) => blockedReason('audioKbps', v, s, caps),
                      (v) => update({ audioKbps: v })
                    )}
                    options={AUDIO_KBPS.map((k) => opt(k as number, `${k}`, blockedReason('audioKbps', k, s, caps), { 'data-export-akbps': String(k) }))}
                  />
                </Row>
                <Row label={tr('Abtastrate')} hint={tr('48 kHz ist bei Video üblich')}>
                  <Segmented value={s.sampleRate} onChange={(v) => update({ sampleRate: v })} options={[opt(44100, tr('44,1 kHz'), null), opt(48000, tr('48 kHz'), null)]} />
                </Row>
                <Row label={tr('Kanäle')} hint={tr('Mono nur für reine Sprache')}>
                  <Segmented value={s.channels} onChange={(v) => update({ channels: v })} options={[opt<1 | 2>(2, tr('Stereo'), null, { 'data-export-channels': '2' }), opt<1 | 2>(1, tr('Mono'), null, { 'data-export-channels': '1' })]} />
                </Row>
                <CheckTile data-export-normalize on={s.normalize} onChange={(v) => update({ normalize: v }, true)} label={tr('Lautstärke angleichen')} hint={tr('Auf YouTube-Norm (−14 LUFS), nichts übersteuert. Dauert etwas länger.')} />
              </>
            )}

            {tab === 'mehr' && (
              <>
                <Row label={tr('Kodieren mit')} hint={s.encoder === 'gpu' ? tr('Schnell, nutzt die Grafikkarte') : tr('Langsamer, ohne Grafikkarte')}>
                  <Segmented
                    value={s.encoder}
                    onChange={pick(
                      (v) => blockedReason('encoder', v, s, caps),
                      (v) => update({ encoder: v }, true)
                    )}
                    options={[
                      opt('gpu', tr('Grafikkarte'), blockedReason('encoder', 'gpu', s, caps), { 'data-export-encoder': 'gpu' }),
                      opt('cpu', tr('Prozessor'), blockedReason('encoder', 'cpu', s, caps), { 'data-export-encoder': 'cpu' })
                    ]}
                  />
                </Row>
                <Row label={tr('Bereich')} hint={onlyRange ? tr('Nur zwischen In- und Out-Punkt') : tr('Vom Anfang bis zum Ende')}>
                  <Segmented
                    value={onlyRange ? 'part' : 'all'}
                    onChange={pick(
                      (v) => (v === 'part' && (!hasRange || !exportRange(project, true)) ? tr('Erst in der Timeline mit I und O einen Bereich festlegen') : null),
                      (v) => setOnlyRange(v === 'part')
                    )}
                    options={[
                      opt('all', tr('Ganzes Projekt'), null, { 'data-export-range': 'all' }),
                      opt('part', tr('Markierter Bereich'), hasRange && exportRange(project, true) ? null : tr('Erst mit I und O einen Bereich festlegen'), { 'data-export-range': 'part' })
                    ]}
                  />
                </Row>
                <Row label={tr('Farbtiefe')} hint={tr('10 Bit: feinere Farbverläufe')}>
                  <Segmented
                    value={8}
                    onChange={pick(
                      () => tr('10 Bit geht noch nicht: Vorschau und Export rechnen mit 8 Bit, und die Grafikkarte kann hier kein 10-Bit-H.265. Mehr Bits würden also nichts verbessern.'),
                      () => undefined
                    )}
                    options={[opt(8, tr('8 Bit'), null), opt(10, tr('10 Bit'), tr('geht noch nicht'))]}
                  />
                </Row>
                {hasCaptions && (
                  <>
                    <CheckTile data-export-burn on={s.burn} onChange={(v) => update({ burn: v }, true)} label={tr('Untertitel ins Video einbrennen')} hint={tr('Immer sichtbar, so wie in der Vorschau')} />
                    <CheckTile data-export-srt on={s.srt} onChange={(v) => update({ srt: v }, true)} label={tr('Untertitel als .srt-Datei dazu')} hint={tr('Zum Hochladen bei YouTube und Co.')} />
                  </>
                )}
                <CheckTile data-export-open-folder on={s.openFolder} onChange={(v) => update({ openFolder: v }, true)} label={tr('Ordner danach öffnen')} hint={tr('Zeigt dir die fertige Datei')} />
              </>
            )}

            {(note || tabNote) && (
              <span className={`text-xs leading-relaxed ${note ? 'text-[#ffb340]' : 'text-muted'}`} data-export-note>
                {note ?? tabNote}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between gap-4 px-[26px] pt-4 pb-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]">
        <span className="min-w-0 truncate text-xs text-muted" data-export-spec>
          {spec}
        </span>
        <div className="flex shrink-0 gap-2">
          <button type="button" onClick={closeExportDialog} className="h-10 rounded-full bg-white/6 px-[18px] text-sm font-medium text-[#d4d9e4] hover:bg-white/10">
            {tr('Abbrechen')}
          </button>
          <button
            type="button"
            data-action="export-start"
            onClick={() => void go()}
            disabled={!range || !dir || !name.trim() || busy}
            className="h-10 rounded-full bg-accent px-6 text-sm font-semibold text-white shadow-[0_6px_22px_rgba(10,132,255,0.35)] hover:bg-accent-hover disabled:opacity-40"
          >
            {tr('Exportieren')}
          </button>
        </div>
      </div>
    </>
  )
}

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="grid min-h-11 grid-cols-[124px_minmax(0,1fr)] items-center gap-3">
      <span className="flex flex-col gap-0.5 text-[13px] text-[#e6e9f2]">
        {label}
        {hint && <span className="text-[11px] text-dim">{hint}</span>}
      </span>
      {children}
    </div>
  )
}

function SummaryRow({ k, v, warn }: { k: string; v: string; warn?: boolean }): React.JSX.Element {
  return (
    <div className="flex h-[34px] items-center justify-between gap-2.5 text-xs shadow-[inset_0_-1px_0_rgba(255,255,255,0.05)]">
      <span className="text-muted">{k}</span>
      <span className={`font-semibold whitespace-nowrap tabular-nums ${warn ? 'text-[#ffb340]' : 'text-text'}`}>{v}</span>
    </div>
  )
}

// ---------------------------------------------------------------- Läuft
const RING = 2 * Math.PI * 54

function Running({ run }: { run: RunState }): React.JSX.Element {
  const job = useEditor((s) => s.jobs.find((j) => j.key === `export:${run.outPath}`))
  const progress = job?.progress ?? 0
  const pct = Math.floor(progress * 100)
  // Restzeit: anfangs geschätzt, später aus dem echten Tempo
  const runningSince = useRef<number | null>(null)
  if (job?.state === 'running' && runningSince.current === null) runningSince.current = Date.now()
  const [, tick] = useState(0)
  useEffect(() => {
    const t = setInterval(() => tick((x) => x + 1), 1000)
    return () => clearInterval(t)
  }, [])
  const elapsed = runningSince.current ? (Date.now() - runningSince.current) / 1000 : 0
  const left = progress > 0.05 ? (elapsed / progress) * (1 - progress) : Math.max(0, run.estimate - elapsed)
  const waiting = !job || job.state === 'queued'

  return (
    <div className="flex flex-col items-center gap-4 px-7 pt-[30px] pb-6" data-export-running>
      <div className="relative h-32 w-32">
        <svg width="128" height="128" viewBox="0 0 128 128" aria-hidden className="-rotate-90">
          <circle cx="64" cy="64" r="54" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="8" />
          <circle
            cx="64"
            cy="64"
            r="54"
            fill="none"
            stroke="#0a84ff"
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={RING}
            strokeDashoffset={RING * (1 - progress)}
            className="transition-[stroke-dashoffset] duration-500 ease-linear drop-shadow-[0_0_6px_rgba(10,132,255,0.7)]"
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-[28px] font-semibold tabular-nums" data-export-pct>
          {pct} %
        </span>
      </div>
      <div className="flex flex-col items-center gap-[5px] text-center">
        <span className="text-base font-semibold">{waiting ? tr('Wartet, bis der andere Export fertig ist …') : tr('Video wird exportiert …')}</span>
        {!waiting && <span className="text-[13px] text-muted">{progress >= 0.99 ? tr('Gleich fertig') : left < 60 ? tr('Noch weniger als eine Minute') : tr('Noch etwa {time}', { time: minutesText(left) })}</span>}
        <span className="rounded-[9px] bg-white/6 px-2.5 py-[3px] text-[11px] text-[#c9cfdc]">{run.spec}</span>
        <span className="text-[11px] text-dim">{tr('Der Fortschritt steht auch unten in der Windows-Taskleiste. Du kannst weiterarbeiten.')}</span>
      </div>
      <div className="flex gap-2">
        <button type="button" onClick={closeExportDialog} className="h-[38px] rounded-full bg-white/6 px-[18px] text-[13px] font-medium text-[#d4d9e4] hover:bg-white/10">
          {tr('Im Hintergrund weiter')}
        </button>
        <button
          type="button"
          data-action="export-cancel"
          disabled={!job}
          onClick={() => job && void window.veyra.jobsCancel(job.id)}
          className="h-[38px] rounded-full bg-white/6 px-[18px] text-[13px] font-medium text-[#ff8a9b] hover:bg-white/10"
        >
          {tr('Abbrechen')}
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- Fertig
function Done({ run }: { run: RunState }): React.JSX.Element {
  const info = run.finished!
  const loud = info.result?.loudness
  return (
    <div className="flex flex-col items-center gap-3.5 px-7 pt-[30px] pb-6" data-export-done>
      <svg width="84" height="84" viewBox="0 0 84 84" aria-hidden className="animate-pop">
        <circle cx="42" cy="42" r="40" fill="#30d158" />
        <path d="M25 43l11 11 23-25" fill="none" stroke="#fff" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="60" className="animate-[veyra-draw_0.5s_0.25s_ease-out_both]" />
      </svg>
      <div className="flex flex-col items-center gap-1 text-center">
        <span className="text-xl font-semibold">{tr('Fertig!')}</span>
        <span className="text-[13px] text-muted">
          {run.file}
          {info.bytes !== undefined && ` · ${formatBytes(info.bytes)}`}
          {info.srtPath && ` · ${tr('mit Untertitel-Datei')}`}
        </span>
        {loud && Number.isFinite(loud.lufs) && (
          <span className="text-[11px] text-dim">
            {tr('Lautstärke angeglichen ({db} dB)', { db: `${loud.gainDb >= 0 ? '+' : '−'}${Math.abs(loud.gainDb).toLocaleString(getLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 })}` })}
          </span>
        )}
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          data-action="export-play"
          onClick={() => void window.veyra.openExported(info.outPath)}
          className="h-10 rounded-full bg-accent px-5 text-sm font-semibold text-white hover:bg-accent-hover"
        >
          {tr('Video abspielen')}
        </button>
        <button type="button" data-action="export-show" onClick={() => void window.veyra.showInFolder(info.outPath)} className="h-10 rounded-full bg-white/6 px-[18px] text-sm font-medium text-[#d4d9e4] hover:bg-white/10">
          {tr('Im Ordner zeigen')}
        </button>
        <button type="button" onClick={closeExportDialog} className="h-10 rounded-full px-[18px] text-sm font-medium text-[#a3aabb] hover:bg-white/6">
          {tr('Schließen')}
        </button>
      </div>
    </div>
  )
}
