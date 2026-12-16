import { useLayoutEffect, useRef, useState } from 'react'
import { create } from 'zustand'
import { Pencil, RotateCcw, type LucideIcon } from 'lucide-react'
import { toast } from '../editor/toast'
import { getLocale, t } from '../i18n'

export interface Entry {
  label: string
  icon: LucideIcon
  run: () => unknown
  hint?: string
  disabled?: boolean
  danger?: boolean
  divider?: boolean
}
interface Field {
  title: string
  value: string
  validate: (v: string) => string
  submit: (v: string) => unknown
}
interface Popup {
  menu: { x: number; y: number; entries: Entry[] } | null
  field: Field | null
}
const usePopup = create<Popup>(() => ({ menu: null, field: null }))
const close = (): void => usePopup.setState({ menu: null, field: null })
export function contextMenu(e: React.MouseEvent, entries: Entry[]): void {
  e.preventDefault()
  e.stopPropagation()
  menuAt(e.clientX, e.clientY, entries)
}
export function menuAt(x: number, y: number, entries: Entry[]): void {
  usePopup.setState({ menu: { x, y, entries }, field: null })
}
export function inputDialog(field: Field): void {
  usePopup.setState({ menu: null, field })
}
export function numberDialog(title: string, value: number, min: number, max: number, step: number, submit: (n: number) => void): void {
  const parse = (s: string): number => Number(s.trim().replace(',', '.'))
  inputDialog({
    title,
    value: Number(value.toFixed(5)).toLocaleString(getLocale(), { useGrouping: false, maximumFractionDigits: 5 }),
    validate: (v) => v.trim() && Number.isFinite(parse(v)) && parse(v) >= min && parse(v) <= max ? '' :
      t('Wert zwischen {min} und {max} eingeben.', { min: min.toLocaleString(getLocale()), max: max.toLocaleString(getLocale()) }),
    submit: (v) => submit(Math.min(max, Math.max(min, Number((min + Math.round((parse(v) - min) / step) * step).toFixed(8)))))
  })
}
export function rangeMenu(e: React.MouseEvent, title: string, value: number, min: number, max: number, step: number, reset: number | undefined, change: (n: number) => void): void {
  const entries: Entry[] = [{ label: t('Wert eingeben …'), icon: Pencil, run: () => numberDialog(title, value, min, max, step, change) }]
  if (reset !== undefined) entries.push({ label: t('Wert zurücksetzen'), icon: RotateCcw, run: () => change(reset) })
  contextMenu(e, entries)
}

async function invoke(fn: () => unknown): Promise<void> {
  try { await fn() } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    toast(message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 'error')
  }
}

export function ContextMenu(): React.JSX.Element | null {
  const { menu, field } = usePopup()
  const ref = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (!menu && !field) return
    const box = ref.current!
    if (menu) {
      box.scrollTop = 0
      box.style.left = Math.max(6, Math.min(menu.x, innerWidth - box.offsetWidth - 6)) + 'px'
      box.style.top = Math.max(6, Math.min(menu.y, innerHeight - box.offsetHeight - 6)) + 'px'
      box.focus({ preventScroll: true })
    }
    const outside = (e: PointerEvent): void => { if (!box.contains(e.target as Node)) close() }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        close()
        return
      }
      if (!menu) return
      e.stopImmediatePropagation()
      const buttons = Array.from(box.querySelectorAll('button:enabled')) as HTMLButtonElement[]
      const i = buttons.indexOf(document.activeElement as HTMLButtonElement)
      if (e.key === 'Tab') return close()
      if (!buttons.length) return
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
        e.preventDefault()
        const next = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 :
          e.key === 'ArrowDown' ? (i + 1) % buttons.length : (i <= 0 ? buttons.length : i) - 1
        buttons[next].focus()
      }
    }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', outside, true)
    if (menu) {
      window.addEventListener('resize', close)
      window.addEventListener('blur', close)
    }
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [menu, field])
  if (field) return <div ref={ref} className="fixed inset-0 z-[999] grid place-items-center bg-black/55" onPointerDown={(e) => { if (e.target === e.currentTarget) close() }}>
    <ValueField field={field} />
  </div>
  if (!menu) return null
  return (
    <div ref={ref} tabIndex={-1} role="menu" aria-label={t('Kontextmenü')} data-context-menu
      className="glass fixed z-[999] max-h-[calc(100vh-12px)] min-w-56 max-w-[calc(100vw-12px)] overflow-y-auto rounded-panel border border-white/10 p-1.5 text-[13px] outline-none animate-[veyra-pop_130ms_var(--ease-veyra)] motion-reduce:animate-none"
      onContextMenu={(e) => e.preventDefault()}>
      {menu.entries.map(({ icon: Icon, ...entry }) => (
        <div key={entry.label} className={entry.divider ? 'mt-1 border-t border-white/10 pt-1' : ''}>
          <button role="menuitem" type="button" disabled={entry.disabled}
            className={'flex w-full items-center gap-2.5 rounded-control px-2.5 py-2 text-left enabled:hover:bg-white/10 focus-visible:bg-white/10 disabled:opacity-40 ' + (entry.danger ? 'text-danger' : 'text-text')}
            onClick={() => { close(); void invoke(entry.run) }}>
            <Icon size={15} />{entry.label}
            {entry.hint && <span className="ml-auto pl-4 text-xs text-muted">{entry.hint}</span>}
          </button>
        </div>
      ))}
    </div>
  )
}

function ValueField({ field }: { field: Field }): React.JSX.Element {
  const [value, set] = useState(field.value)
  const error = field.validate(value)
  return <form role="dialog" aria-label={field.title} className="glass animate-pop w-80 rounded-panel border border-border p-4 text-sm"
    onKeyDown={(e) => {
      e.stopPropagation()
      if (e.key === 'Tab') {
        const controls = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('input,button:enabled'))
        const i = controls.indexOf(document.activeElement as HTMLElement)
        e.preventDefault()
        controls[(i + (e.shiftKey ? -1 : 1) + controls.length) % controls.length].focus()
      }
    }}
    onSubmit={(e) => { e.preventDefault(); if (!error) { close(); void invoke(() => field.submit(value)) } }}>
    <label>{field.title}
      <input autoFocus onFocus={(e) => e.target.select()} className="mt-3 w-full rounded-control border border-border bg-bg p-2" value={value} onChange={(e) => set(e.target.value)} />
    </label>
    {error && <p className="mt-2 text-xs text-danger">{error}</p>}
    <div className="mt-4 flex justify-end gap-3">
      <button type="button" onClick={close}>{t('Abbrechen')}</button>
      <button type="submit" className="rounded-control bg-accent px-3 py-1.5 text-white disabled:opacity-40" disabled={!!error}>{t('Übernehmen')}</button>
    </div>
  </form>
}
