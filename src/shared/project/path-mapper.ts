import type { PathMapper } from './serialize'

/** Minimale Pfad-Funktionen (wie node:path.win32), damit dieser Code überall testbar bleibt. */
export interface PathLib {
  dirname(p: string): string
  relative(from: string, to: string): string
  resolve(...parts: string[]): string
  isAbsolute(p: string): boolean
}

/** PathMapper für eine Projektdatei: Medienpfade relativ zum Ordner der .veyra-Datei. */
export function createPathMapper(projectFile: string, path: PathLib, exists: (p: string) => boolean): PathMapper {
  const dir = path.dirname(projectFile)
  return {
    toRelative: (abs) => {
      const rel = path.relative(dir, abs)
      // anderes Laufwerk (z. B. Projekt auf C:, Video auf D:) → relativ geht nicht, absolut speichern
      return rel === '' || path.isAbsolute(rel) ? abs : rel
    },
    toAbsolute: (rel) => (path.isAbsolute(rel) ? rel : path.resolve(dir, rel)),
    exists
  }
}
