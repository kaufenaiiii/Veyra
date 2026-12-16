import { useState } from 'react'
import type { FilmstripInfo } from '@shared/ipc'
import { mediaUrl } from '@shared/media-url'
import { stripFrame } from '@shared/recent'

export interface Scrub {
  /** 0…1: wo die Maus über dem Bild steht */
  frac: number
  w: number
  h: number
}

/** Maus über einem Vorschaubild verfolgen (für die Video-Vorschau beim Drüberfahren) */
export function useScrub(enabled: boolean): {
  scrub: Scrub | null
  handlers: { onPointerMove: (e: React.PointerEvent<HTMLElement>) => void; onPointerLeave: () => void }
} {
  const [scrub, setScrub] = useState<Scrub | null>(null)
  return {
    scrub,
    handlers: {
      onPointerMove: (e) => {
        if (!enabled) return
        const r = e.currentTarget.getBoundingClientRect()
        setScrub({ frac: Math.min(0.999, Math.max(0, (e.clientX - r.left) / r.width)), w: r.width, h: r.height })
      },
      onPointerLeave: () => setScrub(null)
    }
  }
}

/**
 * Bild aus dem Filmstreifen an der Mausposition, bildfüllend über das Vorschaubild gelegt,
 * dazu die rote Abspielkopf-Linie. Der Filmstreifen ist derselbe wie auf den Timeline-Clips.
 */
export function StripScrub({ strip, scrub }: { strip: FilmstripInfo; scrub: Scrub }): React.JSX.Element {
  const frame = stripFrame(strip, scrub.frac)
  const cover = Math.max(scrub.w / strip.width, scrub.h / strip.height)
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none absolute top-1/2 left-1/2"
        style={{
          width: strip.width,
          height: strip.height,
          backgroundImage: `url("${mediaUrl(frame.sheet)}")`,
          backgroundPosition: `-${frame.x}px -${frame.y}px`,
          backgroundRepeat: 'no-repeat',
          transform: `translate(-50%, -50%) scale(${cover})`
        }}
      />
      <span aria-hidden className="pointer-events-none absolute top-0 bottom-0 w-0.5 bg-playhead shadow-[0_0_8px_rgba(255,77,109,0.8)]" style={{ left: `${scrub.frac * 100}%` }} />
    </>
  )
}
