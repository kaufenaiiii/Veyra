import { create } from 'zustand'
import { DEFAULT_SETTINGS, type AppSettings } from '@shared/settings'
import { resolveLanguage, setLanguage } from '@shared/i18n'
import { setAutosaveInterval, useEditor } from '../editor/store'

/** Programm-Einstellungen (Spiegel der Datei im Hauptprozess) und ob das Einstellungs-Fenster offen ist. */
export const useSettings = create<AppSettings>(() => ({ ...DEFAULT_SETTINGS }))
export const useSettingsDialog = create<{ open: boolean }>(() => ({ open: false }))

export const openSettings = (): void => useSettingsDialog.setState({ open: true })
export const closeSettings = (): void => useSettingsDialog.setState({ open: false })

/** Sprache sofort wie Windows (bevor die Einstellungen da sind), damit nichts kurz auf Deutsch erscheint */
setLanguage(resolveLanguage('auto', navigator.languages))

function apply(s: AppSettings): void {
  const before = useSettings.getState()
  setLanguage(resolveLanguage(s.language, navigator.languages))
  useSettings.setState(s)
  setAutosaveInterval(s.autosaveSeconds)
  if (useEditor.getState().useProxies !== s.useProxies) useEditor.setState({ useProxies: s.useProxies })
  // Proxys wieder eingeschaltet → fehlende für das offene Projekt jetzt erstellen
  if (s.autoProxies && !before.autoProxies) void window.veyra.mediaPrepare(useEditor.getState().project.media)
}

export async function setSetting(patch: Partial<AppSettings>): Promise<void> {
  apply({ ...useSettings.getState(), ...patch })
  apply(await window.veyra.settingsSet(patch))
}

void window.veyra.settingsGet().then(apply)
window.veyra.onSettingsChanged(apply)
