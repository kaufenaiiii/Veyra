import { timelineMenu } from './context'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { clipEnd, projectDuration } from '@shared/project/timeline'
import type { Project } from '@shared/project/types'
import { useEditor } from '../editor/store'
import { tr } from '../i18n'

/** Farben der Striche je Clip-Art (aus den Design-Tokens) */
function miniColors(): Record<string, string> {
  const css = getComputedStyle(document.documentElement)
  const v = (n: string): string => css.getPropertyValue(n).trim() || '#888'
  return {
    video: v('--color-mini-video'),
    audio: v('--color-mini-audio'),
    text: v('--color-mini-text'),
    caption: v('--color-mini-caption'),
    effect: v('--color-mini-effect')
  }
}
let colors: Record<string, string> | null = null

/** Länge, die die Übersicht zeigt: das ganze Projekt, mindestens aber der sichtbare Ausschnitt */
export function overviewLength(project: Project, scrollTime: number, visibleSec: number): number {
  return Math.max(projectDuration(project), scrollTime + visibleSec, 1)
}

function draw(cv: HTMLCanvasElement, project: Project, total: number): void {
  const dpr = window.devicePixelRatio || 1
  const w = cv.clientWidth
  const h = cv.clientHeight
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) {
    cv.width = Math.round(w * dpr)
    cv.height = Math.round(h * dpr)
  }
  const ctx = cv.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  ctx.clearRect(0, 0, w, h)
  colors ??= miniColors()
  const tracks = project.tracks
  if (!tracks.length) return
  // Spuren als dünne Zeilen über die Höhe verteilt
  const pad = 4
  const lane = Math.max(2, Math.min(4, (h - 8) / tracks.length - 1))
  const step = tracks.length > 1 ? (h - 8 - lane) / (tracks.length - 1) : 0
  const yOf = new Map(tracks.map((t, i) => [t.id, 4 + i * step]))
  const kindOf = new Map(tracks.map((t) => [t.id, t.kind]))
  const media = new Map(project.media.map((m) => [m.id, m.kind]))
  const scale = (w - pad * 2) / total
  ctx.globalAlpha = 0.85
  for (const c of project.clips) {
    const y = yOf.get(c.trackId)
    if (y === undefined) continue
    const tk = kindOf.get(c.trackId)
    const key =
      c.type === 'text' ? (tk === 'caption' ? 'caption' : 'text') : c.type === 'effect' ? 'effect' : media.get(c.mediaId) === 'audio' ? 'audio' : 'video'
    ctx.fillStyle = colors[key]
    const x = pad + c.start * scale
    ctx.fillRect(x, y, Math.max(1, (clipEnd(c) - c.start) * scale - 0.5), lane)
  }
  ctx.globalAlpha = 1
}

/**
 * Übersichtsleiste „Ganzes Projekt“: alle Clips als feine Striche, der rote Abspielkopf und ein blauer
 * Rahmen für den Ausschnitt, den die Timeline gerade zeigt. Rahmen ziehen = durchs Projekt fahren;
 * Klick daneben = Ausschnitt dorthin.
 */
export function Minimap({ headerWidth, timelineWidth }: { headerWidth: number; timelineWidth: number }): React.JSX.Element {
  const project = useEditor((s) => s.project)
  const pxPerSec = useEditor((s) => s.pxPerSec)
  const scrollTime = useEditor((s) => s.scrollTime)
  const cvRef = useRef<HTMLCanvasElement>(null)
  const playRef = useRef<HTMLSpanElement>(null)
  const [w, setW] = useState(0)
  const drag = useRef<{ grab: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const pad = 4

  const visibleSec = timelineWidth / pxPerSec
  const total = overviewLength(project, scrollTime, visibleSec)
  const scale = Math.max(1, w - pad * 2) / total

  useLayoutEffect(() => {
    const cv = cvRef.current!
    const ro = new ResizeObserver(() => setW(cv.clientWidth))
    ro.observe(cv)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    if (cvRef.current && w > 0) draw(cvRef.current, project, total)
  }, [project, total, w])

  // Abspielkopf direkt verschieben (ohne React), wie in der Timeline
  useLayoutEffect(() => {
    const place = (): void => {
      if (playRef.current) playRef.current.style.transform = `translateX(${pad + useEditor.getState().playhead * scale}px)`
    }
    place()
    return useEditor.subscribe((s, prev) => s.playhead !== prev.playhead && place())
  }, [scale])

  const timeAt = (e: React.MouseEvent): number => (e.clientX - e.currentTarget.getBoundingClientRect().left - pad) / scale
  const moveTo = (start: number): void => {
    // höchstens so weit, dass das Projektende noch in der Mitte steht
    const max = Math.max(0, projectDuration(useEditor.getState().project) - visibleSec * 0.5)
    useEditor.getState().setView(pxPerSec, Math.min(Math.max(0, start), max))
  }

  return (
    <div className="flex h-[30px] shrink-0 gap-2.5">
      <span className="flex shrink-0 items-center pl-1 text-[11px] whitespace-nowrap text-dim" style={{ width: headerWidth - 10 }}>
        {tr('Ganzes Projekt')}
      </span>
      <button
        type="button"
        data-minimap
        aria-label={tr('Übersicht des ganzen Projekts: Ausschnitt verschieben')}
        className={`relative min-w-0 flex-1 touch-none overflow-hidden rounded-lg bg-white/3 p-0 ${dragging ? 'cursor-grabbing' : 'cursor-grab'}`}
        onContextMenu={(e) => timelineMenu(e, timeAt(e))}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.currentTarget.setPointerCapture(e.pointerId)
          const t = timeAt(e)
          // im Rahmen angefasst: dort festhalten; daneben: Rahmen mittig dorthin
          const inside = t >= scrollTime && t <= scrollTime + visibleSec
          const grab = inside ? t - scrollTime : visibleSec / 2
          if (!inside) moveTo(t - grab)
          drag.current = { grab }
          setDragging(true)
        }}
        onPointerMove={(e) => drag.current && moveTo(timeAt(e) - drag.current.grab)}
        onPointerUp={() => {
          drag.current = null
          setDragging(false)
        }}
        onPointerCancel={() => {
          drag.current = null
          setDragging(false)
        }}
      >
        <canvas ref={cvRef} className="absolute inset-0 h-full w-full" />
        <span ref={playRef} aria-hidden className="absolute top-0 bottom-0 left-0 w-0.5 bg-playhead" />
        <span
          aria-hidden
          data-minimap-view
          className="absolute top-0.5 bottom-0.5 rounded-md border-[1.5px] border-accent bg-accent/12 shadow-[0_0_14px_rgba(10,132,255,0.35)]"
          style={{ left: pad + scrollTime * scale, width: Math.max(8, visibleSec * scale) }}
        />
      </button>
    </div>
  )
}
