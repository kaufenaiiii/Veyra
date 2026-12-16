import { Fragment, createElement, useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { getLanguage, onLanguageChange, t, type Language } from '@shared/i18n'

export { t, tr, tx, getLanguage, getLocale } from '@shared/i18n'

/**
 * Aktuelle Sprache. Die Wurzeln der Oberfläche (App, LauncherApp) rufen das auf: Ändert sich die Sprache,
 * zeichnet sich alles darunter neu (ohne Neuaufbau – Editor und Wiedergabe laufen weiter). Mit memo()
 * eingepackte Teile und Canvas-Zeichnungen müssen es selbst aufrufen bzw. neu zeichnen.
 */
export function useLanguage(): Language {
  const lang = useSyncExternalStore(onLanguageChange, getLanguage)
  useEffect(() => {
    document.documentElement.lang = lang
  }, [lang])
  return lang
}

/**
 * Übersetzt einen Satz, in dem Teile hervorgehoben sind (fett, Schreibmaschinenschrift …):
 * tn('{n} werden verschoben', { n: <b>{zahl}</b> }). Die Platzhalter werden durch die Elemente ersetzt.
 */
export function tn(de: string, parts: Record<string, ReactNode>): ReactNode[] {
  return t(de)
    .split(/(\{\w+\})/)
    .map((s, i) => {
      const k = /^\{(\w+)\}$/.exec(s)?.[1]
      return k !== undefined && k in parts ? createElement(Fragment, { key: i }, parts[k]) : s
    })
}
