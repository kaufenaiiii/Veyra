import { Preview } from '../preview/Preview'
import { Timeline } from '../timeline/Timeline'
import { Inspector } from './Inspector'
import { JobsIndicator } from './JobsIndicator'
import { Library } from './Library'
import { ExportDialog } from './ExportDialog'
import { useRef } from 'react'
import { clampPanel, LAYOUT_PRESETS, MIN_PREVIEW, PANEL_LIMITS, type PanelSizes } from '@shared/layout'
import { closeTip, endDrag, setPanel, useLayout } from './layout-store'
import { Button } from '../ui/Button'
import { t } from '../i18n'

/** Der Editor: Medien | Vorschau | Eigenschaften, darunter die Timeline – alle Grenzen verschiebbar. */
// Tastenkürzel, Menü-Befehle, Wiederherstellen und Meldungen hängen am ganzen Fenster (App.tsx),
// damit sie auch auf dem Startbildschirm funktionieren.
export function Editor(): React.JSX.Element {
  const { left, right, tl } = useLayout((s) => s.sizes)
  const dragging = useLayout((s) => s.dragging)
  const tip = useLayout((s) => s.tip)
  const grid = useRef<HTMLDivElement>(null)
  const ease = 'var(--ease-veyra)'
  // Die Wunschgrößen bleiben gespeichert. Bei Platzmangel schrumpfen zuerst die
  // Seiten und die Timeline bis zu ihren Mindestmaßen, auch während eines Layoutwechsels.
  const column = (key: 'left' | 'right', size: number): string =>
    `minmax(${size ? PANEL_LIMITS[key].min : 0}px, ${size}px)`
  const side = (w: number): string => `min-h-0 min-w-0 overflow-hidden transition-opacity duration-300 ${w < 60 ? 'pointer-events-none opacity-0' : 'opacity-100'}`
  return (
    <div
      ref={grid}
      data-editor-grid
      className="relative grid h-full min-h-0"
      style={{
        gridTemplateColumns: `${column('left', left)} 14px minmax(${MIN_PREVIEW.width}px, 1fr) 14px ${column('right', right)}`,
        gridTemplateRows: `minmax(${MIN_PREVIEW.height}px, 1fr) 14px minmax(${PANEL_LIMITS.tl.min}px, ${tl}px)`,
        transition: dragging ? 'none' : `grid-template-columns .6s ${ease}, grid-template-rows .6s ${ease}`
      }}
    >
      <section aria-label={t('Bibliothek')} className={side(left)} inert={left < 60}>
        <Library />
      </section>
      <Splitter which="left" grid={grid} label={t('Breite der Bibliothek ändern')} />
      <section data-preview-panel aria-label={t('Vorschau')} className="min-h-0 min-w-0">
        <Preview />
      </section>
      <Splitter which="right" grid={grid} label={t('Breite der Eigenschaften ändern')} />
      <section aria-label={t('Eigenschaften')} className={side(right)} inert={right < 60}>
        <Inspector />
      </section>
      <Splitter which="tl" grid={grid} label={t('Höhe der Timeline ändern')} />
      <section aria-label={t('Timeline')} className="col-span-5 min-h-0 min-w-0">
        <Timeline />
      </section>
      {tip && <LayoutTip left={left} />}
      <ExportDialog />
    </div>
  )
}

/**
 * Unsichtbarer Griff zwischen zwei Bereichen: beim Drüberfahren erscheint eine kleine Pille,
 * beim Ziehen leuchtet die Kante blau. Doppelklick = Standardgröße.
 */
function Splitter({ which, grid, label }: { which: keyof PanelSizes; grid: React.RefObject<HTMLDivElement | null>; label: string }): React.JSX.Element {
  const dragging = useLayout((s) => s.dragging === which)
  const tip = useLayout((s) => s.tip)
  const start = useRef<{ pos: number; size: number; available: number } | null>(null)
  const vertical = which === 'tl'
  return (
    <button
      type="button"
      aria-label={label}
      data-splitter={which}
      className={`group relative flex touch-none items-center justify-center border-0 bg-transparent p-0 ${vertical ? 'col-span-5 cursor-row-resize' : 'cursor-col-resize'}`}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        const container = grid.current!
        const rect = container.getBoundingClientRect()
        const grip = e.currentTarget.getBoundingClientRect()
        const picture = container.querySelector('[data-preview-panel]')!.getBoundingClientRect()
        // Bei verkleinertem Fenster weichen die sichtbaren Maße vom gespeicherten Wunsch ab.
        const size = vertical ? rect.bottom - grip.bottom : which === 'left' ? grip.left - rect.left : rect.right - grip.right
        const extra = vertical ? picture.height - MIN_PREVIEW.height : picture.width - MIN_PREVIEW.width
        start.current = { pos: vertical ? e.clientY : e.clientX, size, available: size + extra }
        closeTip()
      }}
      onPointerMove={(e) => {
        if (!start.current) return
        const d = (vertical ? e.clientY : e.clientX) - start.current.pos
        const raw = which === 'left' ? start.current.size + d : start.current.size - d
        // ein zugeklappter Bereich geht beim Aufziehen gleich auf Mindestbreite
        setPanel(which, clampPanel(which, start.current.size === 0 && raw > 20 ? Math.max(raw, PANEL_LIMITS[which].min) : raw, start.current.available))
      }}
      onPointerUp={() => {
        start.current = null
        endDrag()
      }}
      onPointerCancel={() => {
        start.current = null
        endDrag()
      }}
      onDoubleClick={() => setPanel(which, LAYOUT_PRESETS[0].sizes[which], false)}
    >
      <span
        aria-hidden
        className={`absolute rounded-full from-transparent via-accent to-transparent transition-opacity duration-300 ${vertical ? 'top-[6px] right-2 left-2 h-0.5 bg-gradient-to-r' : 'top-2 bottom-2 left-[6px] w-0.5 bg-gradient-to-b'} ${dragging ? 'opacity-70' : 'opacity-0'}`}
      />
      <span
        aria-hidden
        className={`rounded-full transition-[opacity,background-color] duration-300 group-hover:bg-white/55 group-hover:opacity-100 ${vertical ? 'h-1 w-11' : 'h-11 w-1'} ${
          dragging ? 'bg-accent opacity-100' : tip ? 'animate-[veyra-pulse_1.6s_ease-in-out_infinite] bg-white/40' : 'bg-white/40 opacity-0'
        }`}
      />
    </button>
  )
}

/** Hinweis beim ersten Mal: Bereiche lassen sich verschieben */
function LayoutTip({ left }: { left: number }): React.JSX.Element {
  return (
    <div role="status" data-layout-tip className="glass animate-pop absolute top-[30%] z-20 flex w-[250px] flex-col gap-2.5 rounded-panel px-4 py-3.5" style={{ left: left + 26, animationDelay: '1.2s' }}>
      <span className="text-[13px] font-semibold">{t('Alles lässt sich verschieben')}</span>
      <span className="text-xs leading-normal text-[#b4bbcb]">
        {t('Fahr mit der Maus in die Lücke zwischen zwei Bereichen. Dort erscheint ein kleiner Griff: einfach ziehen. Fertige Aufteilungen findest du oben unter „Layout“.')}
      </span>
      <Button variant="primary" size="sm" className="self-end" onClick={closeTip}>
        {t('Verstanden')}
      </Button>
    </div>
  )
}

export { JobsIndicator }

export { Toasts } from '../ui/Toasts'
