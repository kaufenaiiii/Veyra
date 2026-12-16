import { Minus, Square, X } from 'lucide-react'
import { t } from '../i18n'

/**
 * Fenster-Knöpfe für randlose Fenster (Minimieren, Maximieren, Schließen):
 * runde Knöpfe mit etwas Abstand zum Rand statt der eckigen Windows-Felder; Schließen wird beim Drüberfahren
 * zu einem weichen roten Kreis.
 */
export function WindowButtons({ height = 44 }: { height?: number }): React.JSX.Element {
  const btn =
    'flex h-8 w-8 items-center justify-center rounded-full text-muted transition-[background-color,color,transform] duration-200 ease-veyra active:scale-90 [-webkit-app-region:no-drag]'
  return (
    <div className="flex items-center gap-1 pr-2.5 pl-1" style={{ height }}>
      <button type="button" aria-label={t('Minimieren')} className={`${btn} hover:bg-white/10 hover:text-text`} onClick={() => window.veyra.windowControl('minimize')}>
        <Minus size={15} strokeWidth={1.75} />
      </button>
      <button type="button" aria-label={t('Maximieren')} className={`${btn} hover:bg-white/10 hover:text-text`} onClick={() => window.veyra.windowControl('maximize')}>
        <Square size={11} strokeWidth={1.75} />
      </button>
      <button type="button" aria-label={t('Schließen')} data-window-close className={`${btn} hover:bg-danger hover:text-white`} onClick={() => window.veyra.windowControl('close')}>
        <X size={15} strokeWidth={1.75} />
      </button>
    </div>
  )
}
