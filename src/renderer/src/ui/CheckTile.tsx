/**
 * Ein/Aus ohne iOS-Schalter: runder Haken (leerer Ring → blau gefüllt mit Häkchen).
 * - CheckDot: nur der Haken (Anzeige)
 * - CheckButton: kleiner Knopf mit Haken, z. B. im Kopf eines Abschnitts
 * - CheckTile: ganze Zeile zum Anklicken mit Name, Hinweis und optional Symbol
 * Alle Knöpfe melden ihren Zustand über aria-pressed.
 */
type ButtonBase = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onChange' | 'children' | 'type'>

export function CheckDot(props: { on: boolean; small?: boolean }): React.JSX.Element {
  const size = props.small ? 'size-4' : 'size-5'
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full border-[1.5px] transition-[background-color,border-color,transform] duration-300 ease-veyra ${size} ${
        props.on ? 'scale-100 border-accent bg-accent' : 'scale-[0.92] border-white/30 bg-transparent'
      }`}
    >
      <svg viewBox="0 0 24 24" className={`${props.small ? 'size-2.5' : 'size-3'} transition-opacity duration-200 ${props.on ? 'opacity-100' : 'opacity-0'}`} fill="none" stroke="#fff" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round">
        <path d="M5 12l5 5 9-10" />
      </svg>
    </span>
  )
}

export function CheckButton(props: ButtonBase & { on: boolean; onChange: (on: boolean) => void; small?: boolean }): React.JSX.Element {
  const { on, onChange, small, className, ...rest } = props
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onChange(!on)}
      className={`grid shrink-0 place-items-center rounded-full p-0.5 hover:brightness-125 disabled:cursor-not-allowed disabled:opacity-40 ${className ?? ''}`}
      {...rest}
    >
      <CheckDot on={on} small={small} />
    </button>
  )
}

export function CheckTile(
  props: ButtonBase & { on: boolean; onChange: (on: boolean) => void; label: React.ReactNode; hint?: React.ReactNode; icon?: React.ReactNode; size?: 'sm' | 'md' }
): React.JSX.Element {
  const { on, onChange, label, hint, icon, size = 'md', className, ...rest } = props
  const sm = size === 'sm'
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => onChange(!on)}
      className={`flex w-full items-center gap-3 text-left transition-[background-color,filter] duration-200 ease-veyra hover:brightness-115 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:brightness-100 ${
        sm ? 'rounded-control px-2.5 py-1.5' : 'rounded-tile px-3 py-2'
      } ${on ? 'bg-accent/14' : 'bg-white/[0.035]'} ${className ?? ''}`}
      {...rest}
    >
      {icon && (
        <span className={`grid shrink-0 place-items-center rounded-[9px] transition-colors duration-200 ${sm ? 'size-6' : 'size-8'} ${on ? 'bg-accent text-white' : 'bg-white/8 text-text'}`}>
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1">
        <span className={`block font-medium ${sm ? 'text-xs' : 'text-[13px]'}`}>{label}</span>
        {hint && <span className="block text-[11px] leading-snug text-muted">{hint}</span>}
      </span>
      <CheckDot on={on} small={sm} />
    </button>
  )
}
