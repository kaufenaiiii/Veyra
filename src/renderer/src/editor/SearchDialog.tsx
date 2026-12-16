import { useEffect, useMemo, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { searchEntries } from '@shared/search'
import { buildSearchActions, closeSearch, runSearchAction, useSearch, type SearchAction } from './search-actions'
import { t } from '../i18n'

/**
 * Suche „Was möchtest du tun?“ (Strg+K oder Knopf „Suchen“ oben): Befehl eintippen, mit ↑/↓ wählen,
 * Enter führt ihn aus, Esc schließt. Leeres Feld = Vorschläge.
 */
export function SearchDialog(): React.JSX.Element | null {
  const open = useSearch((s) => s.open)
  return open ? <Body /> : null
}

function Body(): React.JSX.Element {
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  // Liste beim Öffnen einmal bauen (Namen wie „Glas-Effekt ausschalten“ und „geht gerade nicht“ stimmen so)
  const actions = useMemo(() => buildSearchActions(), [])
  const found = useMemo(() => searchEntries(actions, q, 8), [actions, q])

  useEffect(() => input.current?.focus(), [])
  useEffect(() => setActive(0), [q])
  useEffect(() => {
    list.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const onKey = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.preventDefault()
      closeSearch()
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (found.length) setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : found.length - 1)) % found.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (found[active]) runSearchAction(found[active])
    } else if (e.key === 'Tab') e.preventDefault() // Fokus bleibt im Suchfeld
  }

  return (
    <div className="fixed inset-0 z-50" data-search>
      <button type="button" aria-label={t('Suche schließen')} tabIndex={-1} className="animate-fade absolute inset-0 cursor-default bg-[rgba(3,5,10,0.55)] backdrop-blur-[6px]" onClick={closeSearch} />
      <div
        role="dialog"
        aria-label={t('Was möchtest du tun?')}
        className="animate-sheet absolute top-[14%] left-1/2 w-[600px] max-w-[calc(100vw-40px)] -translate-x-1/2 overflow-hidden rounded-[20px] bg-[rgba(20,26,42,0.96)] shadow-[0_40px_120px_rgba(0,0,0,0.7)] backdrop-blur-[30px]"
      >
        <div className="flex h-[60px] items-center gap-3 border-b border-white/7 px-[18px]">
          <Search size={20} className="shrink-0 text-muted" aria-hidden />
          <input
            ref={input}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            role="combobox"
            aria-expanded
            aria-controls="veyra-search-results"
            aria-activedescendant={found[active] ? `veyra-search-${found[active].id}` : undefined}
            aria-label={t('Was möchtest du tun?')}
            placeholder={t('Was möchtest du tun? z. B. „Untertitel“, „Hochkant“, „Stille“')}
            className="h-10 min-w-0 flex-1 bg-transparent text-[17px] text-text outline-none placeholder:text-dim"
            // die Leiste selbst ist der Rahmen – kein zusätzlicher Fokus-Rahmen (die Regel in styles.css steht über den Klassen)
            style={{ outline: 'none' }}
            spellCheck={false}
          />
          <span className="shrink-0 rounded-[7px] bg-white/7 px-2 py-0.5 text-[11px] text-[#a3aabb]">Esc</span>
        </div>
        <div ref={list} id="veyra-search-results" role="listbox" className="flex max-h-[min(460px,60vh)] flex-col gap-0.5 overflow-y-auto p-2">
          <span className="px-3 pt-1.5 pb-1 text-[11px] font-semibold text-muted">{q.trim() ? t('Ergebnisse') : t('Vorschläge')}</span>
          {found.map((a, i) => (
            <Row key={a.id} a={a} index={i} active={i === active} onHover={() => setActive(i)} />
          ))}
          {!found.length && <span className="px-3 py-[18px] text-[13px] text-muted">{t('Nichts gefunden. Versuch es mit einem anderen Wort.')}</span>}
        </div>
      </div>
    </div>
  )
}

function Row({ a, index, active, onHover }: { a: SearchAction; index: number; active: boolean; onHover: () => void }): React.JSX.Element {
  const Icon = a.icon
  return (
    <button
      type="button"
      role="option"
      id={`veyra-search-${a.id}`}
      aria-selected={active}
      aria-disabled={!!a.blocked}
      data-index={index}
      data-search-result={a.id}
      tabIndex={-1}
      onMouseMove={onHover}
      onClick={() => runSearchAction(a)}
      className={`flex min-h-12 items-center gap-3 rounded-[11px] px-3 py-1.5 text-left transition-colors duration-150 ${active ? 'bg-accent/12' : ''}`}
    >
      <span aria-hidden className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-[9px] ${a.blocked ? 'bg-white/5 text-dim' : 'bg-accent/14 text-accent-hover'}`}>
        <Icon size={16} strokeWidth={1.9} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        <span className={`truncate text-sm font-medium ${a.blocked ? 'text-muted' : 'text-text'}`}>{a.label}</span>
        <span className="truncate text-xs text-muted">{a.blocked && active ? a.blocked : a.hint}</span>
      </span>
      {a.keys && <span className="shrink-0 text-[11px] text-dim">{a.keys}</span>}
    </button>
  )
}
