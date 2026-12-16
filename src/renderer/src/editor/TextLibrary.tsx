import { contextMenu } from '../ui/ContextMenu'
import { useEffect, useRef } from 'react'
import { Plus } from 'lucide-react'
import { displayText } from '@shared/project/text'
import { getPreset, TEXT_PRESETS, textFromPreset, type TextPreset } from '@shared/project/text-presets'
import { rasterizeText } from '../render/text-raster'
import { addTextFromPreset, setDraggedTextPreset, TEXT_DRAG_TYPE, useLibrary } from './text-library'
import { LibraryAction } from './LibraryAction'
import { t } from '../i18n'

/** Reiter „Text“: Vorlagen als Kacheln (mit dem echten Text-Zeichner gerendert). */
export function TextLibrary(): React.JSX.Element {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3.5">
      <LibraryAction onClick={() => addTextFromPreset(getPreset('standard'))} title={t('Standard-Text am Abspielkopf einfügen')}>
        <Plus size={16} strokeWidth={2} /> {t('Text einfügen')}
      </LibraryAction>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="grid grid-cols-2 gap-x-3 gap-y-4 pt-1 pb-1">
          {TEXT_PRESETS.map((p) => (
            <PresetTile key={p.id} preset={p} />
          ))}
        </div>
        <p className="mt-4 text-center text-xs text-muted">{t('Klicken: am Abspielkopf einfügen · Ziehen: auf die Timeline · Drüberfahren: Vorschau')}</p>
      </div>
    </div>
  )
}

function PresetTile({ preset }: { preset: TextPreset }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => drawThumb(ref.current!, preset), [preset])
  return (
    <button
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(TEXT_DRAG_TYPE, preset.id)
        e.dataTransfer.effectAllowed = 'copy'
        setDraggedTextPreset(preset)
        useLibrary.setState({ hoverPreset: null })
      }}
      onDragEnd={() => setDraggedTextPreset(null)}
      onContextMenu={(e) => contextMenu(e, [{ label: t('Text einfügen'), icon: Plus, run: () => addTextFromPreset(preset) }])}
      onClick={() => addTextFromPreset(preset)}
      onMouseEnter={() => useLibrary.setState({ hoverPreset: preset })}
      onMouseLeave={() => useLibrary.setState({ hoverPreset: null })}
      title={`${t(preset.name)}\n${t('Klicken: einfügen · Ziehen: auf die Timeline')}`}
      className="group flex min-w-0 cursor-grab flex-col gap-[7px] text-left transition-transform duration-300 ease-veyra hover:-translate-y-0.5"
    >
      {/* Rahmen beim Drüberfahren liegt innen (sonst schneidet der Rand der Liste ihn ab) */}
      <span className="relative block">
        <canvas ref={ref} className="block aspect-video w-full rounded-[10px] shadow-[0_8px_24px_rgba(0,0,0,0.35)]" />
        <span className="pointer-events-none absolute inset-0 rounded-[10px] opacity-0 ring-2 ring-accent ring-inset transition-opacity duration-150 group-hover:opacity-100" />
      </span>
      <div className="truncate text-xs text-[#c9cfdc]">{t(preset.name)}</div>
    </button>
  )
}

/** Vorschaubild einer Vorlage: Text eingepasst auf dunklem Hintergrund. */
function drawThumb(cv: HTMLCanvasElement, preset: TextPreset): void {
  const dpr = window.devicePixelRatio || 1
  const w = cv.clientWidth || 140
  cv.width = Math.round(w * dpr)
  cv.height = Math.round(((w * 9) / 16) * dpr)
  const ctx = cv.getContext('2d')!
  const bg = ctx.createLinearGradient(0, 0, 0, cv.height)
  bg.addColorStop(0, '#34343f')
  bg.addColorStop(1, '#18181f')
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, cv.width, cv.height)
  const clip = textFromPreset(preset, '', 0)
  const r = rasterizeText(displayText(clip), clip.style, 0.4)
  const rw = r.width * r.drawScale
  const rh = r.height * r.drawScale
  const s = Math.min((cv.width * 0.92) / rw, (cv.height * 0.85) / rh)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(r.canvas, (cv.width - rw * s) / 2, (cv.height - rh * s) / 2, rw * s, rh * s)
}
