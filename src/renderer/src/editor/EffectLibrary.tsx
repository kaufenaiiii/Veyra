import { contextMenu } from '../ui/ContextMenu'
import { Plus, Sparkles } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { CATEGORY_ORDER, EFFECT_CATEGORIES, type EffectManifest } from '@shared/effects/effect-plugin'
import { getClip } from '@shared/project/timeline'
import { EFFECT_LIST } from '../render/effects'
import { effectThumbs } from '../render/effect-thumbs'
import { addEffectClip, applyEffectFromLibrary, EFFECT_DRAG_TYPE, effectTargetClip, setDraggedEffect } from './effect-actions'
import { useEditor } from './store'
import { useLibrary } from './text-library'
import { tn, tr } from '../i18n'

/** Reiter „Effekte“: alle Effekte als Kacheln mit Vorschaubild, nach Kategorie. */
export function EffectLibrary(): React.JSX.Element {
  const [thumbs, setThumbs] = useState<Map<string, ImageBitmap> | null>(null)
  useEffect(() => {
    let alive = true
    void effectThumbs().then((t) => alive && setThumbs(t))
    return () => {
      alive = false
    }
  }, [])
  // Ziel eines Klicks: ausgewählter Clip (nur dieser) oder neuer Effekt-Clip
  const target = useEditor((s) => (s.selection.length === 1 ? s.selection[0] : null))
  const targetName = useEditor((s) => {
    const id = effectTargetClip()
    const c = id ? getClip(s.project, id) : undefined
    return c?.type === 'media' ? (s.project.media.find((m) => m.id === c.mediaId)?.name ?? tr('Clip')) : null
  })
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-effect-library>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <p className="mb-2 rounded-control bg-surface-2 px-2 py-1.5 text-xs text-muted" data-effect-target={target ?? ''}>
          {targetName ? (
            <>
              {tn('Klick legt den Effekt nur auf {name}.', { name: <span className="text-text">{targetName.length > 32 ? `${targetName.slice(0, 30)}…` : targetName}</span> })}
            </>
          ) : (
            <>{tr('Klick setzt einen Effekt-Clip an den Abspielkopf – er wirkt auf alle Videos darunter.')}</>
          )}
        </p>
        {CATEGORY_ORDER.map((cat) => {
          const list = EFFECT_LIST.filter((m) => m.category === cat)
          if (!list.length) return null
          return (
            <div key={cat} className="mb-3">
              <div className="mb-1 px-0.5 text-[11px] uppercase tracking-wide text-muted">{tr(EFFECT_CATEGORIES[cat])}</div>
              <div className="grid grid-cols-2 gap-2">
                {list.map((m) => (
                  <EffectTile key={m.id} manifest={m} thumb={thumbs?.get(m.id) ?? null} />
                ))}
              </div>
            </div>
          )
        })}
        <p className="mt-1 text-center text-xs text-muted">{tr('Ziehen: auf einen Clip (nur dieser) oder auf freie Fläche (alle Videos darunter) · Drüberfahren: Vorschau')}</p>
      </div>
    </div>
  )
}

function EffectTile({ manifest: m, thumb }: { manifest: EffectManifest; thumb: ImageBitmap | null }): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const cv = ref.current
    if (!cv || !thumb) return
    cv.width = thumb.width
    cv.height = thumb.height
    cv.getContext('2d')!.drawImage(thumb, 0, 0)
  }, [thumb])
  return (
    <button
      draggable
      data-effect-tile={m.id}
      onContextMenu={(e) => contextMenu(e, [
        { label: tr('Effekt anwenden'), icon: Sparkles, disabled: !effectTargetClip(), run: () => applyEffectFromLibrary(m.id) },
        { label: tr('Als Effekt-Clip einfügen'), icon: Plus, run: () => addEffectClip(m.id) }
      ])}
      onDragStart={(e) => {
        e.dataTransfer.setData(EFFECT_DRAG_TYPE, m.id)
        e.dataTransfer.effectAllowed = 'copy'
        setDraggedEffect(m.id)
        useLibrary.setState({ hoverEffect: null })
      }}
      onDragEnd={() => setDraggedEffect(null)}
      onClick={() => applyEffectFromLibrary(m.id)}
      onMouseEnter={() => useLibrary.setState({ hoverEffect: m.id })}
      onMouseLeave={() => useLibrary.setState({ hoverEffect: null })}
      title={`${tr(m.name)}: ${tr(m.description)}`}
      className="cursor-grab overflow-hidden rounded-control border border-border bg-surface-2 text-left hover:border-accent"
    >
      <canvas ref={ref} className="block aspect-video w-full bg-bg" />
      <div className="truncate px-1.5 py-1 text-xs">{tr(m.name)}</div>
    </button>
  )
}
