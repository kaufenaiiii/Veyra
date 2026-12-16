import { dismissToast, useToasts } from '../editor/toast'

/**
 * Kurze Meldungen oben in der Mitte, gleich unter der Kopfzeile (Editor und Launcher): dunkle Pille, gleitet von oben
 * herein. Dort verdecken sie nicht die Timeline, in der man gerade arbeitet. Die neueste steht oben.
 * Mit Knopf (z. B. „Clip gelöscht · Rückgängig“) ist sie anklickbar.
 */
export function Toasts(): React.JSX.Element {
  const toasts = useToasts((s) => s.toasts)
  return (
    <div className="pointer-events-none fixed top-[52px] left-1/2 z-50 flex -translate-x-1/2 flex-col items-center gap-2.5">
      {[...toasts].reverse().map((t) => (
        <div
          key={t.id}
          role="status"
          data-toast
          className={`animate-toast flex h-11 max-w-[min(640px,90vw)] items-center gap-3.5 rounded-full pl-[18px] text-[13px] whitespace-nowrap shadow-[0_16px_40px_rgba(0,0,0,0.55)] backdrop-blur-[20px] ${t.action ? 'pointer-events-auto pr-1.5' : 'pr-[18px]'} ${
            t.kind === 'error' ? 'bg-[rgba(120,28,40,0.96)] text-white' : 'bg-[rgba(28,34,52,0.96)] text-text'
          }`}
        >
          <span className="truncate">{t.text}</span>
          {t.action && (
            <button
              type="button"
              data-toast-action
              className="h-8 shrink-0 rounded-full bg-accent/18 px-3.5 text-[13px] font-semibold text-accent-hover transition-colors hover:bg-accent/28"
              onClick={() => {
                t.action!.run()
                dismissToast(t.id)
              }}
            >
              {t.action.label}
            </button>
          )}
        </div>
      ))}
    </div>
  )
}
