/**
 * Segment-Umschalter (z. B. Quer | Hochkant | Quadrat): alle Felder gleich breit, die blaue
 * Markierung gleitet weich zum gewählten Feld. Jedes Feld meldet seinen Zustand über aria-pressed.
 */
export interface SegmentOption<T> {
  value: T
  label: React.ReactNode
  title?: string
  disabled?: boolean
  /** sieht aus wie gesperrt, bleibt aber anklickbar (z. B. um zu erklären, warum es nicht geht) */
  muted?: boolean
  /** zusätzliche data-Attribute, z. B. { 'data-format': '16:9' } */
  data?: Record<string, string>
}

export function Segmented<T extends string | number>(props: {
  value: T | null
  options: SegmentOption<T>[]
  onChange: (value: T) => void
  size?: 'sm' | 'md'
  className?: string
  'aria-label'?: string
}): React.JSX.Element {
  const { value, options, onChange, size = 'md' } = props
  const index = options.findIndex((o) => o.value === value)
  const n = Math.max(1, options.length)
  const h = size === 'sm' ? 'h-7 text-[11px]' : 'h-8 text-xs'
  return (
    <div role="group" aria-label={props['aria-label']} className={`relative grid rounded-[10px] bg-white/5 p-[3px] ${props.className ?? ''}`} style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
      <span
        aria-hidden="true"
        className={`absolute top-[3px] bottom-[3px] left-[3px] rounded-[8px] bg-selected shadow-[0_1px_3px_rgba(0,0,0,0.35)] transition-[transform,opacity] duration-300 ease-veyra ${index < 0 ? 'opacity-0' : 'opacity-100'}`}
        style={{ width: `calc((100% - 6px) / ${n})`, transform: `translateX(${Math.max(0, index) * 100}%)` }}
      />
      {options.map((o) => {
        const on = o.value === value
        return (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={on}
            title={o.title}
            disabled={o.disabled}
            aria-disabled={o.muted || undefined}
            onClick={() => !on && onChange(o.value)}
            className={`relative z-10 flex min-w-0 items-center justify-center gap-1 truncate px-1.5 font-medium transition-colors duration-200 disabled:cursor-not-allowed disabled:opacity-35 ${h} ${on ? 'text-white' : o.muted ? 'cursor-help text-muted opacity-35' : 'text-muted hover:text-text'}`}
            {...o.data}
          >
            {o.label}
          </button>
        )
      })}
    </div>
  )
}
