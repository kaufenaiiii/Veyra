import { create } from 'zustand'

/** Suche „Was möchtest du tun?“ (Strg+K): offen/zu */
export const useSearch = create<{ open: boolean }>(() => ({ open: false }))
export const openSearch = (): void => useSearch.setState({ open: true })
export const closeSearch = (): void => useSearch.setState({ open: false })
