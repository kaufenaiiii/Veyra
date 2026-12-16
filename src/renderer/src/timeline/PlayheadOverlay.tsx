import { useLayoutEffect, useRef } from 'react'
import { useEditor } from '../editor/store'
import { timeToX } from './geometry'

/**
 * Abspielkopf der Timeline als eigene, leichte Ebene über den Canvas-Flächen.
 * Er wird direkt verschoben (ohne React und ohne die Spuren neu zu zeichnen) –
 * so kostet die Wiedergabe in der Timeline fast nichts, auch bei Tausenden Clips.
 */
export function PlayheadOverlay(props: { height: number; withHandle?: boolean; width: number }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const { width } = props

  useLayoutEffect(() => {
    const place = (): void => {
      const el = ref.current
      if (!el) return
      const s = useEditor.getState()
      const x = Math.round(timeToX(s.playhead, { pxPerSec: s.pxPerSec, scrollTime: s.scrollTime }))
      const off = x < -10 || x > width + 10
      el.style.display = off ? 'none' : ''
      if (!off) el.style.transform = `translateX(${x}px)`
    }
    place()
    return useEditor.subscribe((s, prev) => {
      if (s.playhead !== prev.playhead || s.scrollTime !== prev.scrollTime || s.pxPerSec !== prev.pxPerSec) place()
    })
  }, [width])

  return (
    <div ref={ref} data-playhead className="pointer-events-none absolute top-0 left-0 z-10" style={{ height: props.withHandle ? 'calc(100% + var(--timeline-gap))' : props.height, width: 0 }}>
      <div className="absolute top-0 h-full" style={{ left: -0.75, width: 1.5, background: 'var(--color-playhead)' }} />
      {props.withHandle && (
        <svg className="absolute top-0" style={{ left: -6 }} width={12} height={12} viewBox="0 0 12 12" aria-hidden>
          <path d="M0 0 H12 V6 L6 12 L0 6 Z" fill="var(--color-playhead)" />
        </svg>
      )}
    </div>
  )
}
