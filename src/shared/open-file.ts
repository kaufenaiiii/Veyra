import { PROJECT_FILE_EXTENSION } from './app-info'

/**
 * Projektdatei aus der Befehlszeile holen (Doppelklick auf eine .veyra-Datei startet
 * `Veyra.exe "C:\…\Film.veyra"`). Schalter (`--…`) und andere Dateien werden übergangen;
 * gibt es mehrere, gilt die letzte.
 */
export function projectFileFromArgs(argv: readonly string[]): string | null {
  const ext = `.${PROJECT_FILE_EXTENSION}`.toLowerCase()
  for (let i = argv.length - 1; i >= 1; i--) {
    const a = argv[i].trim().replace(/^"(.*)"$/, '$1')
    if (!a.startsWith('-') && a.toLowerCase().endsWith(ext)) return a
  }
  return null
}
