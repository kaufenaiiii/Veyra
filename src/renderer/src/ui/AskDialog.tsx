import { useEffect } from 'react'
import { create } from 'zustand'
import { Button } from './Button'

/**
 * Kleine Rückfrage im Veyra-Look (statt der grauen Windows-Box): Titel, Text, Knöpfe.
 * ask(...) liefert die Nummer des geklickten Knopfs; Esc oder Klick daneben = Abbrechen (cancel, sonst der letzte Knopf).
 */
interface Question {
  title: string
  message: string
  /** großes Symbol oben (optional) */
  icon?: React.ReactNode
  /** left = ganz links abgesetzt (z. B. „Nicht speichern“) */
  buttons: { label: string; variant?: 'primary' | 'secondary' | 'danger'; left?: boolean }[]
  /** Knopf für Esc / Klick daneben */
  cancel: number
  answer: (i: number) => void
}

const useAsk = create<{ q: Question | null }>(() => ({ q: null }))
export const askOpen = (): boolean => !!useAsk.getState().q

export function ask(title: string, message: string, buttons: Question['buttons'], icon?: React.ReactNode, cancel = buttons.length - 1): Promise<number> {
  return new Promise((resolve) => {
    const open = useAsk.getState().q
    open?.answer(open.cancel)
    useAsk.setState({
      q: {
        title,
        message,
        icon,
        buttons,
        cancel,
        answer: (i) => {
          useAsk.setState({ q: null })
          resolve(i)
        }
      }
    })
  })
}

export function AskDialog(): React.JSX.Element | null {
  const q = useAsk((s) => s.q)
  useEffect(() => {
    if (!q) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        q.answer(q.cancel)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [q])
  if (!q) return null
  return (
    <div className="animate-fade fixed inset-0 z-[60] flex items-center justify-center bg-black/45 backdrop-blur-[4px]" onMouseDown={(e) => e.target === e.currentTarget && q.answer(q.cancel)}>
      <div role="alertdialog" aria-label={q.title} data-ask className="animate-pop w-[420px] max-w-[calc(100vw-32px)] rounded-panel border border-white/10 bg-[#111624] p-6 shadow-dialog">
        {q.icon && <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-[14px] bg-accent/15 text-accent-hover">{q.icon}</div>}
        <h2 className="text-[15px] font-semibold">{q.title}</h2>
        <p className="mt-2 text-[13px] leading-relaxed text-muted">{q.message}</p>
        <div className="mt-5 flex justify-end gap-2">
          {q.buttons.map((b, i) => (
            <Button key={b.label} data-ask-button={i} variant={b.variant ?? 'secondary'} autoFocus={b.variant === 'primary'} className={b.left ? 'mr-auto' : ''} onClick={() => q.answer(i)}>
              {b.label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  )
}
