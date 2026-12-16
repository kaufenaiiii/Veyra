import { useEffect, useRef } from 'react'
import { connectMeter, meterLevel } from '../preview/meter'
import { meterSource, useEditor } from './store'
import { t } from '../i18n'

export function StereoMeter(): React.JSX.Element {
  const playing = useEditor((s) => s.rate === 1)
  const root = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!playing) return
    const bars = Array.from(root.current!.querySelectorAll<HTMLElement>('[data-level]'))
    const levels = [-60, -60]
    const holdUntil = [0, 0]
    let meter: ReturnType<typeof connectMeter> | undefined
    let frame = 0
    let last = 0
    const update = (now: number): void => {
      frame = requestAnimationFrame(update)
      if (now - last < 24) return
      if (!meter) {
        const source = meterSource()
        if (!source) return
        meter = connectMeter(source)
      }
      bars.forEach((bar, i) => {
        const db = meter!.channels[i]()
        if (db >= 0) holdUntil[i] = now + 800
        levels[i] = meterLevel(levels[i], db, now - last)
        bar.style.clipPath = `inset(${-levels[i] / 60 * 100}% 0 0)`
        bar.parentElement!.classList.toggle('ring-danger', now < holdUntil[i])
      })
      last = now
    }
    frame = requestAnimationFrame(update)
    return () => {
      cancelAnimationFrame(frame)
      meter?.disconnect()
      for (const bar of bars) {
        bar.style.removeProperty('clip-path')
        bar.parentElement!.classList.remove('ring-danger')
      }
    }
  }, [playing])

  return (
    <div ref={root} role="img" aria-label={t('Stereo-Pegel der gesamten Vorschau in dBFS')} title={t('Gesamter Ton der Vorschau · Spitzenpegel in dBFS. Rot bei 0 dBFS oder darüber.')} className="flex shrink-0 gap-1 text-[10px] text-muted tabular-nums">
      {['L', 'R'].map((side) => (
        <div key={side} className="flex w-2.5 flex-col items-center gap-1">
          {side}
          <div className="mb-1.5 w-full flex-1 overflow-hidden rounded-sm bg-white/8 ring-1 ring-transparent">
            <div data-level={side} className="h-full [clip-path:inset(100%_0_0)] [background:linear-gradient(to_top,var(--color-success)_0%_76%,var(--color-warning)_83%_94%,var(--color-danger)_98%)]" />
          </div>
        </div>
      ))}
      <div className="flex w-5 flex-col text-right leading-[15px]">
        dB
        <div className="relative mt-1 mb-1.5 flex-1">
          {[0, -6, -12, -24, -36, -48, -60].map((db) => (
            <span key={db} className="absolute right-0 -translate-y-1/2" style={{ top: `${-db / 60 * 100}%` }}>{db}</span>
          ))}
        </div>
      </div>
    </div>
  )
}
