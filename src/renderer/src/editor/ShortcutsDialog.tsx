import { useEffect, useRef, useState } from 'react'
import { Keyboard, Search, X } from 'lucide-react'
import { create } from 'zustand'
import { comboText, MOUSE_HINTS, shortcutMatchesQuery, SHORTCUT_GROUPS, SHORTCUTS } from '@shared/shortcuts'
import { t, tx } from '../i18n'

/** Übersicht aller Tastenkürzel (Hilfe → Tastenkürzel, F1) – aus derselben Liste, mit der die Tasten erkannt werden. */
export const useShortcutsDialog = create<{ open: boolean }>(() => ({
  open: false
}))
export const openShortcuts = (): void => useShortcutsDialog.setState({ open: true })
const close = (): void => useShortcutsDialog.setState({ open: false })

export function ShortcutsDialog(): React.JSX.Element | null {
  const open = useShortcutsDialog((s) => s.open)
  return open ? <Body /> : null
}

interface Row {
  id: string
  label: string
  combos: string[]
}

const MOUSE_GROUP = tx('Maus und Sonstiges')

/** Dieselbe Übersicht als Teil einer Seite (Startfenster → Hilfe & Tastenkürzel) */
export function ShortcutsList(): React.JSX.Element {
  return <Body inline />
}

function Body({ inline = false }: { inline?: boolean }): React.JSX.Element {
  const [q, setQ] = useState('')
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (inline) return
    input.current?.focus()
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [inline])

  const groups: { name: string; rows: Row[] }[] = [
    ...SHORTCUT_GROUPS.map((g) => ({
      name: t(g),
      rows: SHORTCUTS.filter((s) => s.group === g).map((s) => ({
        id: s.command,
        label: t(s.label),
        combos: s.keys.map(comboText)
      }))
    })),
    {
      name: t(MOUSE_GROUP),
      rows: MOUSE_HINTS.map((h, i) => ({
        id: `mouse-${i}`,
        label: t(h.label),
        combos: [t(h.keys)]
      }))
    }
  ]
    .map((g) => ({
      ...g,
      rows: g.rows.filter((r) => shortcutMatchesQuery(r.label, r.combos.join(' '), q))
    }))
    .filter((g) => g.rows.length)

  const search = (
    <label className="mb-4 flex items-center gap-2 rounded-control border border-border bg-surface-2 px-2.5 py-1.5 focus-within:border-accent">
      <Search size={14} className="text-muted" />
      <input
        ref={input}
        data-shortcuts-search
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={t('Suchen, z. B. „teilen“ oder „Strg+D“')}
        className="flex-1 bg-transparent text-sm outline-none"
      />
    </label>
  )
  const list = (
    <div className={inline ? '' : 'min-h-0 overflow-y-auto pr-1'}>
      {groups.length === 0 ? (
        <p className="text-sm text-muted">{t('Nichts gefunden für „{q}“.', { q })}</p>
      ) : (
        <div className="columns-2 gap-6">
          {groups.map((g) => (
            <section key={g.name} className="mb-4 break-inside-avoid">
              <h3 className="mb-1.5 text-xs font-semibold tracking-wide text-muted uppercase">{g.name}</h3>
              {g.rows.map((r) => (
                <div key={r.id} data-shortcut-row={r.id} className="flex items-center justify-between gap-3 border-b border-border/60 py-1.5 text-sm last:border-0">
                  <span className="min-w-0">{r.label}</span>
                  <span className="flex shrink-0 items-center gap-1">
                    {r.combos.map((c, i) => (
                      <span key={c} className="flex items-center gap-1">
                        {i > 0 && <span className="text-xs text-muted">{t('oder')}</span>}
                        <kbd className="rounded border border-border bg-surface-2 px-1.5 py-0.5 text-xs font-medium whitespace-nowrap">{c}</kbd>
                      </span>
                    ))}
                  </span>
                </div>
              ))}
            </section>
          ))}
        </div>
      )}
    </div>
  )
  const note = <p className="mt-2 text-xs text-muted">{t('Die Kürzel stehen auch im Menü neben den Befehlen. Beim Tippen in ein Textfeld gelten sie nicht.')}</p>

  if (inline)
    return (
      <div data-shortcuts-dialog="page" className="flex flex-col">
        {search}
        {list}
        {note}
      </div>
    )

  return (
    <div className="animate-fade fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[6px]" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div data-shortcuts-dialog className="flex max-h-[85vh] w-[54rem] flex-col rounded-panel border border-border bg-surface p-5 shadow-dialog animate-pop">
        <div className="mb-3 flex items-center gap-2">
          <Keyboard size={18} className="text-accent" />
          <h2 className="text-lg font-semibold">{t('Tastenkürzel')}</h2>
          <button type="button" data-action="shortcuts-close" className="ml-auto rounded-control p-1 text-muted hover:bg-border" onClick={close} title={t('Schließen (Esc)')}>
            <X size={16} />
          </button>
        </div>
        {search}
        {list}
        {note}
      </div>
    </div>
  )
}
