import { useEffect, useSyncExternalStore } from 'react'
import { getLanguage, onLanguageChange, type Language } from '@shared/i18n'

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
