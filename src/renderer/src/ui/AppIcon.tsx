/** Programmsymbol (gleiche Form wie build/icon.svg): drei Clips und der Abspielkopf */
export function AppIcon({ size = 24 }: { size?: number }): React.JSX.Element {
  return (
    <svg viewBox="0 0 1024 1024" width={size} height={size} aria-hidden="true">
      <rect x="64" y="64" width="896" height="896" rx="210" fill="#0d1426" />
      <rect x="196" y="300" width="420" height="120" rx="36" fill="#0a84ff" />
      <rect x="400" y="452" width="428" height="120" rx="36" fill="#6ac4ff" />
      <rect x="246" y="604" width="360" height="120" rx="36" fill="#4b5cf0" />
      <path d="M644 236 V800" stroke="#ff4d6d" strokeWidth="40" strokeLinecap="round" />
    </svg>
  )
}
