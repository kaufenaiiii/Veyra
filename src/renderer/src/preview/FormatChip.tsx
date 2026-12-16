import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown } from 'lucide-react'
import { FORMATS, formatOf, setFormat, type FormatId } from '@shared/project/format'
import { useEditor } from '../editor/store'
import { t } from '../i18n'

/** Kleines Rechteck in der Form des Formats */
function Shape({ id, w, active }: { id: FormatId | null; w: number; active?: boolean }): React.JSX.Element {
  const [a, b] = id === '9:16' ? [9, 16] : id === '1:1' ? [1, 1] : [16, 9]
  const k = w / Math.max(a, b)
  return (
    <span
      aria-hidden
      className={`box-border block rounded-[3px] border-[1.5px] transition-colors ${active ? 'border-accent-hover bg-accent/22' : 'border-current'}`}
      style={{ width: Math.round(a * k), height: Math.round(b * k) }}
    />
  )
}

/**
 * Bildformat-Knopf über dem Video: erscheint beim Drüberfahren über die Vorschau, klappt beim
 * Drüberfahren (oder Klick) auf. Wechseln ist ein Rückgängig-Schritt.
 */
export function FormatChip({ left, top }: { left: number; top: number }): React.JSX.Element {
  const project = useEditor((s) => s.project)
  const current = formatOf(project)
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const cur = FORMATS.find((f) => f.id === current)
  const label = cur ? `${t(cur.name)} · ${cur.id}` : `${project.settings.width}×${project.settings.height}`

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [open])

  const choose = (id: FormatId): void => {
    setOpen(false)
    if (id === current) return
    const f = FORMATS.find((x) => x.id === id)!
    useEditor.getState().exec({ label: t('Format {id} ({name})', { id, name: t(f.name) }), run: (p) => setFormat(p, id) })
  }

  return (
    <div ref={ref} data-project-format={current ?? 'eigen'} className="group/fmt absolute z-10 flex w-0 flex-col items-center" style={{ left, top }}>
      <button
        type="button"
        aria-expanded={open}
        aria-label={t('Bildformat wählen, jetzt {format}', { format: label })}
        onClick={() => setOpen(!open)}
        className="group/trigger rounded-full"
      >
        {/* Nur der Inhalt bewegt sich. Die Mausfläche bleibt auch beim Einblenden an Ort und Stelle. */}
        <span
          className={`pointer-events-none flex h-[34px] items-center gap-2 rounded-full bg-[rgba(10,14,24,0.82)] pr-3 pl-2.5 text-xs font-semibold whitespace-nowrap text-white shadow-[0_6px_20px_rgba(0,0,0,0.35)] transition-[opacity,transform] duration-200 ease-veyra motion-reduce:transition-none group-hover/video:transform-none group-hover/video:opacity-100 group-focus-visible/trigger:transform-none group-focus-visible/trigger:opacity-100 ${
            open ? 'transform-none opacity-100' : '[transform:translateY(-4px)] opacity-0'
          }`}
        >
          <Shape id={current} w={16} />
          {label}
          <ChevronDown size={12} strokeWidth={2.4} />
        </span>
      </button>
      <div className={open ? 'pt-2' : 'pointer-events-none pt-2 group-hover/fmt:pointer-events-auto'}>
        <div
          role="menu"
          aria-label={t('Bildformat des Projekts')}
          className={`glass flex w-[286px] origin-top flex-col gap-0.5 rounded-[16px] p-1.5 transition-[opacity,transform] duration-200 ease-veyra motion-reduce:transition-none group-hover/fmt:transform-none group-hover/fmt:opacity-100 ${
            open ? 'transform-none opacity-100' : '[transform:translateY(-4px)_scale(0.98)] opacity-0'
          }`}
        >
          <span className="px-2.5 pt-2 pb-1.5 text-[11px] font-semibold text-muted">{t('Bildformat des Projekts')}</span>
          {FORMATS.map((f) => {
            const on = f.id === current
            return (
              <button
                key={f.id}
                type="button"
                role="menuitemradio"
                aria-checked={on}
                data-format={f.id}
                onClick={() => choose(f.id)}
                className={`flex min-h-14 items-center gap-3 rounded-[11px] px-2.5 py-2 text-left text-xs transition-colors hover:bg-white/7 ${on ? 'bg-accent/14' : ''}`}
              >
                <span className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center ${on ? '' : 'text-muted'}`}>
                  <Shape id={f.id} w={30} active={on} />
                </span>
                <span className="flex flex-1 flex-col gap-[3px]">
                  <span className="flex items-center gap-2 text-sm font-semibold">
                    {t(f.name)}
                    <span className="rounded-lg bg-white/8 px-[7px] py-px text-[11px] font-semibold text-[#c9cfdc]">{f.id}</span>
                  </span>
                  <span className="text-muted">{t(f.hint)}</span>
                </span>
                <Check size={16} strokeWidth={2.6} className={`shrink-0 text-accent-hover transition-opacity ${on ? 'opacity-100' : 'opacity-0'}`} />
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
