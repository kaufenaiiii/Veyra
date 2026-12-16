import { ChevronRight, Info } from 'lucide-react'
import { create } from 'zustand'

/**
 * Karte in der Eigenschaften-Leiste: Überschrift (mit Symbol), aufklappbar, rechts optional ⓘ (Erklärung
 * beim Drüberfahren statt langer Texte) und ein Knopf (z. B. „+ Effekt“). Ob eine Karte auf oder zu ist,
 * merkt sich Veyra (für alle Clips gleich).
 */
const KEY = 'veyra.inspectorSections'

function load(): Record<string, boolean> {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as unknown
    return v && typeof v === 'object' ? (v as Record<string, boolean>) : {}
  } catch {
    return {}
  }
}

export const useSections = create<{ open: Record<string, boolean>; allOpen: boolean }>(() => ({ open: load(), allOpen: false }))

export function setSectionOpen(id: string, on: boolean): void {
  const open = { ...useSections.getState().open, [id]: on }
  useSections.setState({ open })
  try {
    localStorage.setItem(KEY, JSON.stringify(open))
  } catch {
    /* egal */
  }
}

/** Automatische Tests: alle Karten offen (gespeichert wird nichts) */
export function allSectionsOpenForTests(): void {
  useSections.setState({ allOpen: true })
}

export function Section(props: {
  id: string
  title: string
  icon?: React.ReactNode
  /** Erklärung hinter dem ⓘ */
  info?: string
  /** Knopf rechts in der Kopfzeile */
  action?: React.ReactNode
  defaultOpen?: boolean
  children: React.ReactNode
  /** zusätzliche data-Attribute (für Tests/Suche) */
  data?: Record<string, string>
}): React.JSX.Element {
  const stored = useSections((s) => s.open[props.id])
  const allOpen = useSections((s) => s.allOpen)
  const open = allOpen || (stored ?? props.defaultOpen ?? true)
  return (
    <section data-section={props.id} data-open={open} className="rounded-tile border border-white/6 bg-white/[0.03]" {...props.data}>
      <div className="flex h-10 items-center gap-1 pr-1.5 pl-1">
        <button
          type="button"
          aria-expanded={open}
          data-section-toggle={props.id}
          onClick={() => setSectionOpen(props.id, !open)}
          className="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-lg px-1.5 text-left text-[13px] font-semibold text-text hover:bg-white/4"
        >
          <ChevronRight size={14} className={`shrink-0 text-dim transition-transform duration-150 ${open ? 'rotate-90' : ''}`} />
          {props.icon && <span className="shrink-0 text-accent">{props.icon}</span>}
          <span className="truncate">{props.title}</span>
        </button>
        {props.info && <InfoTip text={props.info} />}
        {props.action}
      </div>
      {open && <div className="space-y-3 px-3 pt-0.5 pb-3">{props.children}</div>}
    </section>
  )
}

/** ⓘ – beim Drüberfahren erscheint die Erklärung (eigener Look statt der grauen Windows-Box) */
export function InfoTip({ text }: { text: string }): React.JSX.Element {
  return (
    <span className="group/info relative flex h-7 w-7 shrink-0 cursor-help items-center justify-center rounded-full text-dim hover:bg-white/6 hover:text-text" aria-label={text} tabIndex={0}>
      <Info size={14} />
      <span
        role="tooltip"
        className="pointer-events-none invisible absolute top-8 right-0 z-30 w-[230px] rounded-[10px] border border-white/10 bg-glass p-2.5 text-xs leading-relaxed font-normal text-[#c9cfdc] opacity-0 shadow-dialog backdrop-blur-[20px] group-hover/info:visible group-hover/info:opacity-100 group-focus/info:visible group-focus/info:opacity-100"
      >
        {text}
      </span>
    </span>
  )
}

/** Kleiner Knopf für die Kopfzeile einer Karte (z. B. „+ Effekt“) */
export function SectionButton(props: React.ButtonHTMLAttributes<HTMLButtonElement>): React.JSX.Element {
  const { className, ...rest } = props
  return (
    <button
      type="button"
      className={`flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-xs font-medium text-accent-hover hover:bg-accent/12 disabled:opacity-40 disabled:hover:bg-transparent ${className ?? ''}`}
      {...rest}
    />
  )
}
