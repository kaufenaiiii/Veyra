import { Maximize } from 'lucide-react'
import { clipsNotFilling, fillAllClips } from '@shared/project/format'
import { useEditor } from './store'
import { t } from '../i18n'

/**
 * Liegen Videos nicht bildfüllend im Bild (z. B. Quer-Video im Hochkant-Projekt), lässt dieser Knopf
 * sie alle auf einmal füllen (ein Rückgängig-Schritt). Das Format selbst wählt man über dem Video
 * (preview/FormatChip.tsx).
 */
export function FillAllButton(): React.JSX.Element | null {
  const notFilling = useEditor((s) => clipsNotFilling(s.project).length)
  if (!notFilling) return null
  return (
    <button
      type="button"
      data-action="fill-all"
      onClick={() => useEditor.getState().exec({ label: t('Videos bildfüllend'), run: fillAllClips })}
      title={t('Videos in Standardlage so vergrößern, dass sie das ganze Bild ausfüllen (die Ränder werden abgeschnitten). Platzierte Clips wie eine Facecam bleiben, wie sie sind.')}
      className="flex h-9 w-full items-center justify-center gap-1.5 rounded-full bg-white/5 text-xs font-medium text-[#d4d9e4] transition-colors hover:bg-white/10"
    >
      <Maximize size={13} /> {notFilling === 1 ? t('1 Video bildfüllend machen') : t('{n} Videos bildfüllend machen', { n: notFilling })}
    </button>
  )
}
