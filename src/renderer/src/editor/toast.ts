import { create } from 'zustand'

/** Kurze Meldungen oben in der Mitte ("Gespeichert", Fehler …), optional mit einem Knopf. */
export interface Toast {
  id: number
  text: string
  kind: 'info' | 'error'
  action?: { label: string; run: () => void }
}

export const useToasts = create<{ toasts: Toast[] }>(() => ({ toasts: [] }))
let next = 1

export function toast(text: string, kind: Toast['kind'] = 'info', action?: Toast['action'], ms?: number): void {
  const id = next++
  // Eine neue kurze Info ersetzt die vorige (z. B. mehrmals Rückgängig hintereinander) – Meldungen mit Knopf
  // und Fehler bleiben stehen. Höchstens drei gleichzeitig, damit sich nichts stapelt.
  const plain = kind === 'info' && !action
  useToasts.setState((s) => ({
    toasts: [...s.toasts.filter((t) => !(plain && t.kind === 'info' && !t.action)).slice(-2), { id, text, kind, action }]
  }))
  if (kind === 'error') window.veyra.log('warn', `Meldung: ${text}`)
  setTimeout(() => dismissToast(id), ms ?? (action ? 12000 : kind === 'error' ? 8000 : 2500))
}

export function dismissToast(id: number): void {
  useToasts.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }))
}
