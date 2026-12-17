import { contextMenu } from '../ui/ContextMenu'
import { ArrowLeftRight } from 'lucide-react'
import { memo, useEffect, useRef, useState } from 'react'
import { TRANSITION_CATEGORIES, TRANSITION_CATEGORY_ORDER, type TransitionManifest } from '@shared/effects/transition-plugin'
import { LOOP_FRAMES, transitionLoop, transitionThumbs } from '../render/transition-thumbs'
import { TRANSITION_LIST } from '../render/transitions'
import { useEditor } from './store'
import { applyTransitionFromLibrary, setDraggedTransition, TRANSITION_DRAG_TYPE, transitionTargetHint } from './transition-actions'
import { tr, useLanguage } from '../i18n'

/** Reiter „Übergänge“: alle Übergänge als Kacheln mit Vorschaubild, nach Kategorie. */
export function TransitionLibrary(): React.JSX.Element {
  const [thumbs, setThumbs] = useState<Map<string, ImageBitmap> | null>(null)
  useEffect(() => {
    let alive = true
    void transitionThumbs().then((t) => alive && setThumbs(t))
    return () => {
      alive = false
    }
  }, [])
  // Ziel eines Klicks (als Text, damit sich der Reiter beim Abspielen nicht jedes Bild neu zeichnet)
  const hint = useEditor((s) => transitionTargetHint(s.project, s.selection, s.transitionSel, s.playhead))
  const [kind, text] = hint ? hint.split('|') : ['', '']
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-transition-library>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <p className="mb-2 rounded-control bg-surface-2 px-2 py-1.5 text-xs text-muted" data-transition-target={kind}>
          {text || tr('Ziehe einen Übergang auf einen Schnitt zwischen zwei Videos – oder setze den Abspielkopf auf einen Schnitt und klicke.')}
        </p>
        {TRANSITION_CATEGORY_ORDER.map((cat) => {
          const list = TRANSITION_LIST.filter((m) => m.category === cat)
          if (!list.length) return null
          return (
            <div key={cat} className="mb-3">
              <div className="mb-1 px-0.5 text-[11px] uppercase tracking-wide text-muted">{tr(TRANSITION_CATEGORIES[cat])}</div>
              <div className="grid grid-cols-2 gap-2">
                {list.map((m) => (
                  <TransitionTile key={m.id} manifest={m} thumb={thumbs?.get(m.id) ?? null} />
                ))}
              </div>
            </div>
          )
        })}
        <p className="mt-1 text-center text-xs text-muted">{tr('Ziehen: auf einen Schnitt zwischen zwei Videos · Drüberfahren: Vorschau')}</p>
      </div>
    </div>
  )
}

/** Reihenfolge der Bilder in der Schleife: kurz altes Bild, Übergang, etwas länger neues Bild. */
const LOOP_ORDER = [...Array<number>(5).fill(0), ...Array.from({ length: LOOP_FRAMES }, (_, i) => i), ...Array<number>(8).fill(LOOP_FRAMES - 1)]

const TransitionTile = memo(function TransitionTile({ manifest: m, thumb }: { manifest: TransitionManifest; thumb: ImageBitmap | null }): React.JSX.Element {
  useLanguage()
  const ref = useRef<HTMLCanvasElement>(null)
  const [hover, setHover] = useState(false)
  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    const show = (img: ImageBitmap | null | undefined): void => {
      if (!img) return
      cv.width = img.width
      cv.height = img.height
      cv.getContext('2d')!.drawImage(img, 0, 0)
    }
    if (!hover) {
      show(thumb)
      return
    }
    // Drüberfahren: Übergang als Schleife abspielen
    let alive = true
    let timer = 0
    void transitionLoop(m.id).then((frames) => {
      if (!alive || !frames.length) return
      let i = 0
      timer = window.setInterval(() => {
        show(frames[LOOP_ORDER[i % LOOP_ORDER.length]])
        cv.dataset['frame'] = String(LOOP_ORDER[i % LOOP_ORDER.length])
        i++
      }, 45)
    })
    return () => {
      alive = false
      window.clearInterval(timer)
      delete cv.dataset['frame']
    }
  }, [hover, thumb, m.id])
  return (
    <button
      draggable
      data-transition-tile={m.id}
      onContextMenu={(e) => contextMenu(e, [
        { label: tr('Übergang anwenden'), icon: ArrowLeftRight, run: () => applyTransitionFromLibrary(m.id) }
      ])}
      onDragStart={(e) => {
        e.dataTransfer.setData(TRANSITION_DRAG_TYPE, m.id)
        e.dataTransfer.effectAllowed = 'copy'
        setDraggedTransition(m.id)
        setHover(false)
      }}
      onDragEnd={() => setDraggedTransition(null)}
      onClick={() => applyTransitionFromLibrary(m.id)}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      title={`${tr(m.name)}: ${tr(m.description)}`}
      className="cursor-grab overflow-hidden rounded-control border border-border bg-surface-2 text-left hover:border-accent"
    >
      <canvas ref={ref} className="block aspect-video w-full bg-bg" />
      <div className="truncate px-1.5 py-1 text-xs">{tr(m.name)}</div>
    </button>
  )
})
