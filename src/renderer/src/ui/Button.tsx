/**
 * Knöpfe im Veyra-Look: rund, ruhig, mit weichem Übergang.
 * - primary: blau gefüllt (die eine Hauptaktion, z. B. „Exportieren“)
 * - secondary: leicht hinterlegt (Abbrechen, Ändern …)
 * - ghost: nur Text, hinterlegt beim Drüberfahren
 * - danger: rote Schrift (Löschen)
 */
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'

const VARIANTS: Record<Variant, string> = {
  primary: 'bg-accent text-white shadow-cta hover:bg-accent-hover',
  secondary: 'bg-white/6 text-text hover:bg-white/10',
  ghost: 'bg-transparent text-muted hover:bg-white/6 hover:text-text',
  danger: 'bg-transparent text-danger hover:bg-danger/12'
}

export function Button(props: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: 'sm' | 'md' }): React.JSX.Element {
  const { variant = 'secondary', size = 'md', className, type, ...rest } = props
  const sz = size === 'sm' ? 'h-7 px-3 text-xs' : 'h-9 px-4 text-[13px]'
  return (
    <button
      type={type ?? 'button'}
      className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-200 ease-veyra disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none ${sz} ${VARIANTS[variant]} ${className ?? ''}`}
      {...rest}
    />
  )
}
