import { ChevronDown, ChevronRight } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { CAPTION_PRESETS, lookOf, presetLook, presetOf } from '@shared/project/caption-styles'
import type { TextClip } from '@shared/project/types'
import { loadFonts } from '../render/fonts'
import { rasterizeText } from '../render/text-raster'
import { chooseCaptionPreset, useSpeech } from './speech-store'
import { getLocale, t, tx } from '../i18n'

const SAMPLE = tx('Das ist dein Untertitel')
/** In der Vorschau hervorgehobenes Wort („dein“) */
const SAMPLE_WORD = 2

/**
 * Stil-Vorlagen für Untertitel (Reiter „Untertitel“). Klick = auf alle Untertitel übertragen
 * und für neue merken. Die Vorschaubilder zeichnet derselbe Code wie Vorschau und Export.
 */
export function CaptionStylePicker({ first }: { first: TextClip | undefined }): React.JSX.Element {
  const chosen = useSpeech((s) => s.captionPreset)
  const active = first ? presetOf(lookOf(first)) : chosen
  const [open, setOpen] = useState(!first)
  const name = t((active ? CAPTION_PRESETS.find((p) => p.id === active)?.name : undefined) ?? 'Eigener Stil')
  return (
    <div className="rounded-control border border-border" data-caption-styles>
      <button className="flex w-full items-center gap-1 px-2 py-1.5 text-left text-xs" onClick={() => setOpen(!open)} data-caption-styles-toggle>
        {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
        <span className="flex-1 font-medium">{t('Stil')}</span>
        <span className="text-muted">{name}</span>
      </button>
      {open && (
        <div className="space-y-1.5 border-t border-border p-2">
          <div className="grid grid-cols-2 gap-1.5">
            {CAPTION_PRESETS.map((p) => (
              <PresetTile key={p.id} id={p.id} name={t(p.name)} active={active === p.id} />
            ))}
          </div>
          <p className="text-xs text-muted">
            {first ? t('Gilt sofort für alle Untertitel. Einzelne änderst du, indem du sie anklickst (rechts unter Eigenschaften).') : t('So sehen die Untertitel aus, wenn du sie erzeugst.')}
          </p>
        </div>
      )}
    </div>
  )
}

function PresetTile({ id, name, active }: { id: string; name: string; active: boolean }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    let alive = true
    void loadFonts().then(() => {
      const cv = ref.current
      if (!alive || !cv) return
      const dpr = window.devicePixelRatio || 1
      const W = Math.round(cv.clientWidth * dpr)
      const H = Math.round(cv.clientHeight * dpr)
      if (!W || !H) return
      cv.width = W
      cv.height = H
      const look = presetLook(id)
      const text = look.style.uppercase ? t(SAMPLE).toLocaleUpperCase(getLocale()) : t(SAMPLE)
      const hl = look.highlight ? { ...look.highlight, index: SAMPLE_WORD } : null
      // erst messen, dann scharf in passender Größe zeichnen (ganzer Satz passt hinein)
      const probe = rasterizeText(text, look.style, 1, -1, null)
      const k = Math.min((W * 0.88) / probe.contentWidth, (H * 0.8) / probe.contentHeight)
      const r = rasterizeText(text, look.style, k, -1, hl)
      const ctx = cv.getContext('2d')!
      ctx.clearRect(0, 0, W, H)
      ctx.drawImage(r.canvas, (W - r.width * r.drawScale) / 2, (H - r.height * r.drawScale) / 2, r.width * r.drawScale, r.height * r.drawScale)
    })
    return () => {
      alive = false
    }
  }, [id])
  return (
    <button
      onClick={() => chooseCaptionPreset(id)}
      data-caption-preset={id}
      aria-pressed={active}
      title={name}
      className={`overflow-hidden rounded-control border text-left ${active ? 'border-accent outline-1 -outline-offset-2 outline-accent' : 'border-border hover:border-muted'}`}
    >
      <canvas ref={ref} className="block h-11 w-full bg-bg" />
      <span className={`block truncate px-1.5 py-0.5 text-[11px] ${active ? 'text-text' : 'text-muted'}`}>{name}</span>
    </button>
  )
}
