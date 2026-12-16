import { clipMenu, timelineMenu } from '../timeline/context'
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { previewStats } from '../perf-stats'
import { ChevronLeft, ChevronRight, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { formatTimecode } from '@shared/time'
import { boundsCorners, hitBounds, isPlaced, mediaBounds, scaleFromDrag, type Bounds } from '@shared/project/clip-transform'
import { applyTransformAt, transformAt } from '@shared/project/keyframes'
import { snapTextPosition } from '@shared/project/text'
import { textFromPreset } from '@shared/project/text-presets'
import { getTrack, projectDuration } from '@shared/project/timeline'
import type { PlacedClip, Project } from '@shared/project/types'
import { defaultParams } from '@shared/effects/effect-plugin'
import { EFFECTS } from '../render/effects'
import { closeLayers, GlRenderer, isEffectPass, isMediaLayer, isTransitionLayer, type Layer } from '../render/gl-renderer'
import { lutVersion, preloadLuts, subscribeLuts } from '../render/lut-cache'
import { textBounds, textSprite } from '../render/text-raster'
import { playbackTime, registerPlayback, setRate, useEditor } from '../editor/store'
import { runCommand } from '../editor/shortcuts'
import { useLibrary } from '../editor/text-library'
import { TEXT_INPUT_ID } from '../editor/TextInspector'
import { framesAt, visualLayers } from './frame-source'
import { masksVersion, subscribeMasks } from './mask-source'
import { PlaybackEngine } from './playback'
import { FormatChip } from './FormatChip'
import { tr } from '../i18n'

const proxyFor = (path: string): string | null => {
  const s = useEditor.getState()
  return s.useProxies ? (s.mediaCache[path]?.proxy ?? null) : null
}

interface ItemDrag {
  id: string
  /** verschieben oder an einer Ecke größer/kleiner ziehen */
  mode: 'move' | 'scale'
  /** Startpunkt der Maus (Ausgabe-Pixel) und Lage beim Anfassen */
  px: number
  py: number
  x0: number
  y0: number
  scale0: number
  bounds: Bounds
  isText: boolean
  mergeKey: string
  moved: boolean
}

interface Pickable {
  clip: PlacedClip
  b: Bounds
}

/**
 * Was man im Vorschaubild anklicken kann, oben zuerst: Texte immer; Videos/Bilder, wenn sie verschoben/
 * verkleinert sind (z. B. Facecam) oder gerade ausgewählt – ein Klick aufs bildfüllende Hauptvideo bleibt Abspielen/Pause.
 */
function pickables(p: Project, t: number, selection: readonly string[], includeBackground = false): Pickable[] {
  const { width: W, height: H } = p.settings
  const out: Pickable[] = []
  for (const l of visualLayers(p, t)) {
    if (l.kind === 'text') out.push({ clip: l.clip, b: textBounds(l.clip, W, H, t, l.caption) })
    else if (l.kind === 'effect') continue
    else {
      // während eines Übergangs zählt der Clip, der laut Timeline gerade dran ist
      const [clip, media] = l.kind === 'transition' ? (t < l.tr.cut ? [l.tr.from, l.fromMedia] : [l.tr.to, l.toMedia]) : [l.clip, l.media]
      const tf = transformAt(clip, t)
      if (includeBackground || isPlaced(tf) || selection.includes(clip.id)) out.push({ clip, b: mediaBounds(tf, media.width ?? W, media.height ?? H, W, H) })
    }
  }
  return out.reverse()
}

/** Ecken-Anfasser: Abstand in Bildschirm-Pixeln, ab dem die Ecke greift. */
const HANDLE_PX = 9

/**
 * Probeansicht eines Effekts aus der Bibliothek: wie ein Effekt-Clip über allen Videos,
 * aber unter Texten und Untertiteln (dort, wo eine Effekt-Spur liegen würde).
 */
function addHoverEffect(layers: Layer[], pluginId: string, time: number): void {
  const m = EFFECTS.get(pluginId)
  if (!m) return
  let at = 0
  layers.forEach((l, i) => {
    if (isMediaLayer(l) || isEffectPass(l) || isTransitionLayer(l)) at = i + 1
  })
  // progress 0,15: z. B. der Blitz ist dann schon etwas abgeklungen statt ganz weiß
  layers.splice(at, 0, { pass: true, effects: [{ manifest: m, params: defaultParams(m), time, duration: m.duration, progress: 0.15 }] })
}

/** Vorschaufenster mit Wiedergabe (mehrere Ebenen, Ton als Taktgeber); Texte und Videos im Bild verschieben/skalieren. */
export function Preview(): React.JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const rendererRef = useRef<GlRenderer | null>(null)
  const project = useEditor((s) => s.project)
  const playhead = useEditor((s) => s.playhead)
  const useProxies = useEditor((s) => s.useProxies)
  const rate = useEditor((s) => s.rate)
  const selection = useEditor((s) => s.selection)
  const hoverPreset = useLibrary((s) => s.hoverPreset)
  const hoverEffect = useLibrary((s) => s.hoverEffect)
  // Probeansicht eines Effekts läuft als kleine Animation (Glitch, Wackeln … bewegen sich)
  const [hoverTick, setHoverTick] = useState(0)
  const hoverSince = useRef(0)
  useEffect(() => {
    if (!hoverEffect) return
    hoverSince.current = performance.now()
    const id = window.setInterval(() => setHoverTick((n) => n + 1), 80)
    return () => window.clearInterval(id)
  }, [hoverEffect])
  // fertig geladene LUT-Dateien → Standbild neu zeichnen
  const luts = useSyncExternalStore(subscribeLuts, lutVersion)
  // neue Masken fürs Freistellen fertig → Standbild neu zeichnen
  const masks = useSyncExternalStore(subscribeMasks, masksVersion)
  const busy = useRef(false)
  const pending = useRef(false)
  const drag = useRef<ItemDrag | null>(null)
  const downOnItem = useRef(false)
  const [guides, setGuides] = useState<{ x: boolean; y: boolean } | null>(null)
  const [cursor, setCursor] = useState('pointer')
  const [box, setBox] = useState({ left: 0, top: 0, width: 1, height: 1 })

  const renderer = (): GlRenderer | null => {
    if (!rendererRef.current && canvasRef.current) rendererRef.current = new GlRenderer(canvasRef.current)
    return rendererRef.current
  }

  // Wiedergabe-Engine anlegen und beim Store anmelden
  useEffect(() => {
    const engine = new PlaybackEngine({
      getProject: () => useEditor.getState().project,
      renderer,
      proxyFor,
      onTime: playbackTime,
      onStop: () => useEditor.setState({ rate: 0 })
    })
    registerPlayback(engine)
    return () => {
      engine.stop()
      registerPlayback(null)
    }
  }, [])

  // Lage des Canvas im Panel (für Auswahlrahmen und Hilfslinien)
  useLayoutEffect(() => {
    const cv = canvasRef.current!
    const update = (): void => setBox({ left: cv.offsetLeft, top: cv.offsetTop, width: cv.offsetWidth, height: cv.offsetHeight })
    const ro = new ResizeObserver(update)
    ro.observe(cv)
    // das Bild kann sich verschieben, ohne seine Größe zu ändern (Panel breiter/höher)
    if (cv.parentElement) ro.observe(cv.parentElement)
    update()
    return () => ro.disconnect()
  }, [])

  // Standbild (Scrubben, Pause, schnelles Vor-/Zurückspulen). Bei normaler Wiedergabe zeichnet die Engine.
  useEffect(() => {
    if (rate === 1) return
    pending.current = true
    if (busy.current) return
    busy.current = true
    void (async () => {
      while (pending.current) {
        pending.current = false
        const s = useEditor.getState()
        if (s.rate === 1) break
        const r = renderer()
        if (!r) break
        try {
          await preloadLuts(s.project)
          const layers = await framesAt(s.project, s.playhead, proxyFor)
          // Vorschau beim Drüberfahren über eine Text-Vorlage bzw. einen Effekt (nicht im Projekt)
          const lib = useLibrary.getState()
          if (lib.hoverPreset) layers.push(textSprite(textFromPreset(lib.hoverPreset, '', s.playhead), s.project.settings.width, s.project.settings.height))
          if (lib.hoverEffect) addHoverEffect(layers, lib.hoverEffect, s.playhead + (performance.now() - hoverSince.current) / 1000)
          if (useEditor.getState().rate !== 1) {
            r.drawLayers(layers)
            previewStats.stills++
            previewStats.lastStillTime = s.playhead
            previewStats.lastStillAt = performance.now()
          }
          closeLayers(layers)
        } catch (err) {
          window.veyra.log('error', `Vorschau: ${String(err)}`)
        }
      }
      busy.current = false
    })()
  }, [project, playhead, useProxies, rate, hoverPreset, hoverEffect, hoverTick, luts, masks])

  const { width, height, fps } = project.settings
  const scale = box.width / width

  // ------------------------------------------------------------ Texte und Videos anklicken / verschieben / skalieren
  const toOutput = (e: React.PointerEvent | React.MouseEvent): { x: number; y: number } => {
    const r = canvasRef.current!.getBoundingClientRect()
    return { x: ((e.clientX - r.left) / r.width) * width, y: ((e.clientY - r.top) / r.height) * height }
  }
  const currentPickables = (): Pickable[] => {
    const s = useEditor.getState()
    return s.rate !== 0 ? [] : pickables(s.project, s.playhead, s.selection)
  }
  /** Oberstes anklickbares Ding unter der Maus (nur im Pausen-Modus). */
  const itemAt = (x: number, y: number): Pickable | null => currentPickables().find((i) => hitBounds(i.b, x, y)) ?? null
  /** Gewählter Clip, wenn er gerade im Bild ist */
  const selectedItem = (): Pickable | null => {
    const sel = useEditor.getState().selection
    return sel.length === 1 ? (currentPickables().find((i) => i.clip.id === sel[0]) ?? null) : null
  }
  /** Ecke (0–3) des gewählten Clips unter der Maus, sonst −1 */
  const cornerAt = (item: Pickable | null, x: number, y: number): number =>
    item ? boundsCorners(item.b).findIndex((c) => Math.hypot(c.x - x, c.y - y) <= HANDLE_PX / scale) : -1

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>): void {
    downOnItem.current = false
    if (e.button !== 0) return
    const pt = toOutput(e)
    const sel = selectedItem()
    const corner = cornerAt(sel, pt.x, pt.y)
    const hit = corner >= 0 ? sel : itemAt(pt.x, pt.y)
    if (!hit) return
    downOnItem.current = true
    useEditor.getState().select([hit.clip.id])
    if (getTrack(useEditor.getState().project, hit.clip.trackId)?.locked) return
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      // nachgestellte Ereignisse (Selbsttest) haben keinen echten Zeiger – Ziehen klappt trotzdem
    }
    const t = transformAt(hit.clip, useEditor.getState().playhead)
    drag.current = {
      id: hit.clip.id,
      mode: corner >= 0 ? 'scale' : 'move',
      px: pt.x,
      py: pt.y,
      x0: t.x,
      y0: t.y,
      scale0: t.scale,
      bounds: hit.b,
      isText: hit.clip.type === 'text',
      mergeKey: `drag:${hit.clip.id}:${performance.now()}`,
      moved: false
    }
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>): void {
    const pt = toOutput(e)
    const d = drag.current
    if (!d) {
      const corner = cornerAt(selectedItem(), pt.x, pt.y)
      setCursor(corner >= 0 ? (corner % 2 === 0 ? 'nwse-resize' : 'nesw-resize') : itemAt(pt.x, pt.y) ? 'move' : 'pointer')
      return
    }
    const dx = pt.x - d.px
    const dy = pt.y - d.py
    if (!d.moved && Math.hypot(dx, dy) < 3 / scale) return // kleiner Wackler = nur Klick
    d.moved = true
    const id = d.id
    if (d.mode === 'scale') {
      const sc = scaleFromDrag(d.scale0, d.bounds, { x: d.px, y: d.py }, pt)
      useEditor.getState().exec({ label: d.isText ? tr('Text skalieren') : tr('Clip skalieren'), mergeKey: d.mergeKey, run: (p) => applyTransformAt(p, id, useEditor.getState().playhead, { scale: sc }) })
      return
    }
    const snapped = e.altKey ? { x: d.x0 + dx / width, y: d.y0 + dy / height, snapX: false, snapY: false } : snapTextPosition(d.x0 + dx / width, d.y0 + dy / height)
    setGuides({ x: snapped.snapX, y: snapped.snapY })
    useEditor.getState().exec({ label: d.isText ? tr('Text verschieben') : tr('Clip verschieben'), mergeKey: d.mergeKey, run: (p) => applyTransformAt(p, id, useEditor.getState().playhead, { x: snapped.x, y: snapped.y }) })
  }

  function onPointerUp(): void {
    drag.current = null
    setGuides(null)
  }

  // Klick ins leere Bild = Abspielen/Pause (wie bisher); Klick auf Text/verschobenes Video wählt es aus
  function onClick(): void {
    if (downOnItem.current) return
    setRate(rate === 0 ? 1 : 0)
  }

  // Doppelklick auf einen Text → Textfeld rechts zum Tippen
  function onDoubleClick(e: React.MouseEvent): void {
    const pt = toOutput(e)
    if (itemAt(pt.x, pt.y)?.clip.type !== 'text') return
    requestAnimationFrame(() => {
      const el = document.getElementById(TEXT_INPUT_ID) as HTMLTextAreaElement | null
      el?.focus()
      el?.select()
    })
  }

  // Auswahlrahmen + Ecken-Anfasser um den gewählten Clip, wenn er gerade im Bild ist
  const sel = rate === 0 && selection.length === 1 ? (pickables(project, playhead, selection).find((i) => i.clip.id === selection[0])?.b ?? null) : null
  const corners = sel ? boundsCorners(sel) : []

  const btn = 'flex h-10 w-10 items-center justify-center rounded-full text-[#a3aabb] transition-colors duration-200 hover:bg-white/6 hover:text-white'
  return (
    <div className="@container flex h-full min-h-0 flex-col">
      {/* overflow-hidden: Rahmen und Ecken eines vergrößerten Clips bleiben in der Vorschau, statt über die Eigenschaften zu ragen */}
      <div className="group/video relative flex min-h-0 flex-1 items-center justify-center overflow-hidden">
        <canvas
          ref={canvasRef}
          id="veyra-preview"
          width={width}
          height={height}
          className="max-h-full max-w-full rounded-[12px] bg-black shadow-[0_30px_80px_rgba(0,0,0,0.55)]"
          style={{ aspectRatio: `${width} / ${height}`, cursor }}
          onContextMenu={(e) => {
            const pt = toOutput(e)
            const item = pickables(project, playhead, selection, true).find((i) => hitBounds(i.b, pt.x, pt.y))
            if (item) clipMenu(e, item.clip, playhead)
            else timelineMenu(e, playhead)
          }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onClick={onClick}
          onDoubleClick={onDoubleClick}
        />
        {sel && (
          <div
            className="pointer-events-none absolute border border-dashed border-white outline outline-1 outline-black/60"
            style={{
              left: box.left + (sel.cx - sel.w / 2) * scale,
              top: box.top + (sel.cy - sel.h / 2) * scale,
              width: sel.w * scale,
              height: sel.h * scale,
              transform: `rotate(${sel.rotation}deg)`
            }}
          />
        )}
        {corners.map((c, i) => (
          <div
            key={i}
            data-handle={i}
            className="pointer-events-none absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-sm border border-black/60 bg-white"
            style={{ left: box.left + c.x * scale, top: box.top + c.y * scale }}
          />
        ))}
        {guides?.x && <div className="pointer-events-none absolute w-px bg-accent" style={{ left: box.left + box.width / 2, top: box.top, height: box.height }} />}
        {guides?.y && <div className="pointer-events-none absolute h-px bg-accent" style={{ top: box.top + box.height / 2, left: box.left, width: box.width }} />}
        <FormatChip left={box.left + box.width / 2} top={box.top + 12} />
      </div>
      <div className="relative mt-3.5 grid h-[60px] shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 @max-[740px]:mt-2 @max-[740px]:h-[78px] @max-[740px]:grid-cols-1 @max-[740px]:grid-rows-[20px_48px] @max-[740px]:justify-items-center @max-[740px]:gap-1 @max-[740px]:px-2 @max-[740px]:pt-0.5 rounded-[18px] border border-white/7 bg-white/3 pr-2.5 pl-[18px] shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
        <span data-timecode className="truncate text-[13px] font-medium text-[#e6e9f2] tabular-nums @max-[740px]:text-xs">
          {formatTimecode(playhead, fps)} <span className="text-dim">/ {formatTimecode(projectDuration(project), fps)}</span>
        </span>
        <div className="flex items-center gap-1.5">
          <button type="button" className={btn} onClick={() => runCommand('home')} title={tr('Zum Anfang (Pos1)')} aria-label={tr('Zum Anfang')}>
            <SkipBack size={17} fill="currentColor" />
          </button>
          <button type="button" className={btn} onClick={() => runCommand('frameBack')} title={tr('Ein Bild zurück (←)')} aria-label={tr('Ein Bild zurück')}>
            <ChevronLeft size={19} />
          </button>
          <button
            type="button"
            data-action="play"
            className="mx-1 flex h-12 w-12 items-center justify-center rounded-full bg-[#f5f7fb] text-[#06080e] shadow-[0_6px_20px_rgba(255,255,255,0.12)] transition-transform duration-200 ease-veyra hover:scale-105 active:scale-95"
            onClick={() => setRate(rate === 0 ? 1 : 0)}
            title={tr('Abspielen / Pause (Leertaste)')}
            aria-label={rate === 0 ? tr('Abspielen') : tr('Pause')}
          >
            {rate === 0 ? <Play size={18} fill="currentColor" className="translate-x-px" /> : <Pause size={18} fill="currentColor" />}
          </button>
          <button type="button" className={btn} onClick={() => runCommand('frameFwd')} title={tr('Ein Bild vor (→)')} aria-label={tr('Ein Bild vor')}>
            <ChevronRight size={19} />
          </button>
          <button type="button" className={btn} onClick={() => runCommand('end')} title={tr('Zum Ende (Ende)')} aria-label={tr('Zum Ende')}>
            <SkipForward size={17} fill="currentColor" />
          </button>
        </div>
        <span className="justify-self-end pr-2 @max-[740px]:absolute @max-[740px]:top-0.5 @max-[740px]:right-0">
          {rate !== 0 && rate !== 1 && <span className="rounded-full bg-accent/25 px-2 py-0.5 text-xs font-semibold tabular-nums">{rate > 0 ? `${rate}×` : `◀ ${-rate}×`}</span>}
        </span>
      </div>
    </div>
  )
}
