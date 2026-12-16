import { create } from 'zustand'

/** Welcher Bildschirm gerade zu sehen ist. Beim Programmstart: der Startbildschirm. */
export type View = 'start' | 'editor' | 'techtest'

export const useView = create<{ view: View }>(() => ({ view: 'start' }))

export function showView(view: View): void {
  if (useView.getState().view !== view) useView.setState({ view })
}
