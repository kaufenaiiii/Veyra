import { Range } from '../ui/Range'
import { useEffect, useRef, useState } from 'react'
import { FolderOpen, Gauge, Pause, Play, Sparkles, Upload, X, Zap } from 'lucide-react'
import { formatTimecode } from '@shared/time'
import { GlRenderer } from '../render/gl-renderer'
import { runBenchmark } from './benchmark'
import { exportRange, openMedia, Player, showFrameAt, type OpenedMedia } from './media'

interface Job {
  name: string
  label: string
  progress: number
  started: number
  abort?: () => void
}

/** Phase-0-Bildschirm: Video öffnen, abspielen, springen, Shader, Proxy, Export, Messungen. */
export function TechTest(): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rendererRef = useRef<GlRenderer | null>(null)
  const playerRef = useRef<Player | null>(null)
  const [sourcePath, setSourcePath] = useState<string | null>(null)
  const [media, setMedia] = useState<OpenedMedia | null>(null)
  const [useProxy, setUseProxy] = useState(false)
  const [proxyAvailable, setProxyAvailable] = useState(false)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [effect, setEffect] = useState(true)
  const [lines, setLines] = useState<string[]>([])
  const [job, setJob] = useState<Job | null>(null)

  const report = (line: string): void => {
    setLines((l) => [...l, line])
    window.veyra.log('info', `TECHTEST ${line}`)
  }

  const renderer = (): GlRenderer => {
    if (!rendererRef.current) rendererRef.current = new GlRenderer(canvasRef.current!)
    return rendererRef.current
  }

  // Fortschritt von FFmpeg-Jobs aus dem Hauptprozess
  useEffect(
    () => window.veyra.onJobProgress((name, p) => setJob((j) => (j && j.name === name ? { ...j, progress: p } : j))),
    []
  )

  // Automatischer Modus (VEYRA_TECHTEST_FILE gesetzt): kompletter Test, dann beenden.
  useEffect(() => {
    void window.veyra.autoConfig().then(async (cfg) => {
      if (cfg?.mode !== 'techtest') return
      try {
        await runBenchmark(cfg.file, canvasRef.current!, report)
      } catch (err) {
        report(`FEHLER: ${String(err)}`)
      }
      if (cfg.quitWhenDone) await window.veyra.quit()
    })
  }, [])

  async function load(path: string, proxy: boolean): Promise<void> {
    await playerRef.current?.stop()
    setPlaying(false)
    media?.input.dispose()
    const proxyPath = await window.veyra.proxyPath(path)
    setProxyAvailable(!!proxyPath)
    const actual = proxy && proxyPath ? proxyPath : path
    const m = await openMedia(actual)
    setMedia(m)
    setUseProxy(actual !== path)
    report(`Geöffnet (${actual !== path ? 'Proxy' : 'Original'}) in ${Math.round(m.openMs)} ms: ${m.width}×${m.height}, ${m.fps.toFixed(2)} fps, ${(m.duration / 3600).toFixed(2)} Std.`)
    playerRef.current = new Player(m, renderer())
    playerRef.current.onTime = setTime
    await showFrameAt(m, renderer(), time, effect ? 1 : 0)
  }

  async function pick(): Promise<void> {
    const p = await window.veyra.pickVideo()
    if (!p) return
    setSourcePath(p)
    setTime(0)
    await load(p, false)
  }

  async function togglePlay(): Promise<void> {
    const pl = playerRef.current
    if (!pl) return
    if (pl.isPlaying) {
      await pl.stop()
      setPlaying(false)
      return
    }
    pl.strength = effect ? 1 : 0
    setPlaying(true)
    const stats = await pl.play(time)
    setPlaying(false)
    report(`Wiedergabe: ${stats.fps.toFixed(1)} fps über ${stats.seconds.toFixed(1)} s, ${stats.dropped} Bilder übersprungen`)
  }

  // Beim Ziehen am Regler kommen sehr viele Sprünge: immer nur einen gleichzeitig
  // ausführen und danach direkt zum zuletzt gewünschten Punkt springen.
  const seekBusy = useRef(false)
  const seekTarget = useRef<number | null>(null)
  async function seek(t: number): Promise<void> {
    if (!media) return
    setTime(t)
    seekTarget.current = t
    if (seekBusy.current) return
    seekBusy.current = true
    if (playerRef.current?.isPlaying) {
      await playerRef.current.stop()
      setPlaying(false)
    }
    while (seekTarget.current !== null) {
      const target = seekTarget.current
      seekTarget.current = null
      const ms = await showFrameAt(media, renderer(), target, effect ? 1 : 0)
      setLines((l) => [...l.filter((x) => !x.startsWith('Sprung')), `Sprung auf ${formatTimecode(target, media.fps)}: ${Math.round(ms)} ms`])
    }
    seekBusy.current = false
  }

  async function makeProxy(): Promise<void> {
    if (!sourcePath || !media) return
    setJob({ name: 'proxy', label: 'Proxy wird erzeugt', progress: 0, started: Date.now(), abort: () => void window.veyra.jobCancel('proxy') })
    try {
      const r = await window.veyra.proxyCreate(sourcePath, media.duration)
      report(`Proxy fertig in ${(r.seconds / 60).toFixed(1)} min`)
      setProxyAvailable(true)
    } catch (err) {
      report(`Proxy: ${String(err)}`)
    } finally {
      setJob(null)
    }
  }

  async function exportMinute(): Promise<void> {
    if (!media || !sourcePath) return
    await playerRef.current?.stop()
    setPlaying(false)
    const ctrl = new AbortController()
    setJob({ name: 'export', label: 'Export (1 Minute, mit Effekt)', progress: 0, started: Date.now(), abort: () => ctrl.abort() })
    try {
      // Export immer vom Original (volle Qualität), auch wenn die Vorschau den Proxy nutzt.
      const src = useProxy ? await openMedia(sourcePath) : media
      const out = await window.veyra.defaultExportPath('Veyra-Technik-Test-WebCodecs.mp4')
      const r = await exportRange(src, time, Math.min(60, src.duration - time), effect ? 1 : 0, out,
        (p) => setJob((j) => (j ? { ...j, progress: p } : j)), ctrl.signal)
      if (src !== media) src.input.dispose()
      report(`Export fertig: ${r.seconds.toFixed(1)} s (${r.realtimeFactor.toFixed(1)}× Echtzeit), Hardware: ${r.hardware ? 'ja' : 'nein/unbekannt'} → ${r.path}`)
    } catch (err) {
      report(`Export: ${String(err)}`)
    } finally {
      setJob(null)
    }
  }

  async function benchmark(): Promise<void> {
    if (!sourcePath) return
    await playerRef.current?.stop()
    setJob({ name: 'bench', label: 'Messung läuft (ca. 2 Minuten)', progress: 0, started: Date.now() })
    try {
      await runBenchmark(sourcePath, canvasRef.current!, report)
    } catch (err) {
      report(`FEHLER: ${String(err)}`)
    } finally {
      setJob(null)
      await load(sourcePath, useProxy)
    }
  }

  const btn = 'flex items-center gap-2 rounded-control bg-surface-2 px-3 py-1.5 text-sm hover:bg-border disabled:opacity-40'

  return (
    <div className="flex h-full min-h-0 gap-panel">
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <button className={btn} onClick={pick} disabled={!!job}>
            <FolderOpen size={16} /> Video öffnen
          </button>
          <button className={btn} onClick={togglePlay} disabled={!media || !!job}>
            {playing ? <Pause size={16} /> : <Play size={16} />} {playing ? 'Pause' : 'Abspielen'}
          </button>
          <button
            className={`${btn} ${effect ? 'text-accent' : ''}`}
            onClick={async () => {
              const e = !effect
              setEffect(e)
              if (playerRef.current) playerRef.current.strength = e ? 1 : 0
              if (media && !playing) await showFrameAt(media, renderer(), time, e ? 1 : 0)
            }}
          >
            <Sparkles size={16} /> Test-Effekt {effect ? 'an' : 'aus'}
          </button>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={useProxy}
              disabled={!proxyAvailable || !!job}
              onChange={(e) => sourcePath && void load(sourcePath, e.target.checked)}
            />
            Proxy benutzen {proxyAvailable ? '' : '(noch keiner)'}
          </label>
          <div className="flex-1" />
          <button className={btn} onClick={makeProxy} disabled={!media || !!job || proxyAvailable}>
            <Zap size={16} /> Proxy erzeugen
          </button>
          <button className={btn} onClick={exportMinute} disabled={!media || !!job}>
            <Upload size={16} /> 1 Minute exportieren
          </button>
          <button className={btn} onClick={benchmark} disabled={!media || !!job}>
            <Gauge size={16} /> Alles messen
          </button>
        </div>

        <div className="flex min-h-0 flex-1 items-center justify-center rounded-control bg-black">
          <canvas ref={canvasRef} width={1920} height={1080} className="max-h-full max-w-full" />
        </div>

        <div className="flex items-center gap-3">
          <span className="w-28 font-mono text-sm">{formatTimecode(time, media?.fps ?? 60)}</span>
          <Range
            className="flex-1"
            min={0}
            max={media?.duration ?? 1}
            step={0.01}
            value={time}
            disabled={!media}
            onChange={(e) => void seek(Number(e.target.value))}
          />
          <span className="w-28 text-right font-mono text-sm text-muted">{formatTimecode(media?.duration ?? 0, media?.fps ?? 60)}</span>
        </div>

        {job && (
          <div className="flex items-center gap-3 rounded-control bg-surface-2 px-3 py-2 text-sm">
            <span>{job.label}</span>
            <div className="h-2 flex-1 overflow-hidden rounded bg-border">
              <div className="h-full bg-accent transition-all" style={{ width: `${job.progress * 100}%` }} />
            </div>
            <span className="w-40 text-right text-muted">{progressText(job)}</span>
            {job.abort && (
              <button className={btn} onClick={job.abort}>
                <X size={14} /> Abbrechen
              </button>
            )}
          </div>
        )}
      </div>

      <div className="flex w-[420px] flex-col rounded-panel border border-border bg-surface">
        <h2 className="border-b border-border px-3 py-2 text-sm font-medium text-muted">Messwerte</h2>
        <div className="min-h-0 flex-1 overflow-auto p-3 font-mono text-xs leading-relaxed select-text">
          {lines.length === 0 ? <p className="text-muted">Öffne ein Video und klicke auf „Alles messen“.</p> : lines.map((l, i) => <div key={i}>{l}</div>)}
        </div>
      </div>
    </div>
  )
}

function progressText(job: Job): string {
  const pct = Math.round(job.progress * 100)
  if (job.progress < 0.02) return `${pct} %`
  const elapsed = (Date.now() - job.started) / 1000
  const remaining = (elapsed / job.progress) * (1 - job.progress)
  const m = Math.floor(remaining / 60)
  const s = Math.round(remaining % 60)
  return `${pct} % · noch ${m > 0 ? `${m} min ` : ''}${s} s`
}
