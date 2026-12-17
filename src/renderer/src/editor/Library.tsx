import { ArrowLeftRight, Captions, Clapperboard, Sparkles, Type } from 'lucide-react'
import { CaptionLibrary } from './CaptionLibrary'
import { EffectLibrary } from './EffectLibrary'
import { MediaLibrary } from './MediaLibrary'
import { TextLibrary } from './TextLibrary'
import { TransitionLibrary } from './TransitionLibrary'
import { useLibrary } from './text-library'
import { t, tx } from '../i18n'

const TABS = [
  ['media', tx('Medien'), Clapperboard],
  ['text', tx('Text'), Type],
  ['captions', tx('Untertitel'), Captions],
  ['effects', tx('Effekte'), Sparkles],
  ['transitions', tx('Übergänge'), ArrowLeftRight]
] as const

/** Linke Bibliothek: Reiter mit Symbol + Text (Medien | Text | Untertitel | Effekte | Übergänge). */
export function Library(): React.JSX.Element {
  const tab = useLibrary((s) => s.tab)
  return (
    <div className="flex h-full min-h-0 flex-col gap-3.5">
      <div className="flex shrink-0 gap-0.5" role="tablist" aria-label={t('Bibliothek')}>
        {TABS.map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            data-tab={id}
            onClick={() => useLibrary.setState({ tab: id })}
            className={`flex h-[54px] min-w-0 flex-auto flex-col px-1 items-center justify-center gap-[5px] rounded-[12px] text-[11px] font-medium transition-colors duration-200 ${
              tab === id ? 'bg-accent/14 text-accent-hover' : 'text-muted hover:bg-white/6 hover:text-white'
            }`}
          >
            <Icon size={18} strokeWidth={1.8} />
            <span className="max-w-full truncate px-0.5">{t(label)}</span>
          </button>
        ))}
      </div>
      {tab === 'text' ? <TextLibrary /> : tab === 'captions' ? <CaptionLibrary /> : tab === 'effects' ? <EffectLibrary /> : tab === 'transitions' ? <TransitionLibrary /> : <MediaLibrary />}
    </div>
  )
}
