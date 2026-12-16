import { win32 } from 'node:path'
import { PROJECT_FILE_EXTENSION } from './app-info'
import { t } from './i18n'

/** Name als Dateiname (ohne verbotene Zeichen); leer → „Unbenanntes Projekt“ */
export function safeFileName(name: string): string {
  const clean = name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '').replace(/[. ]+$/, '').trim().slice(0, 80)
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean) || !clean ? t('Unbenanntes Projekt') : clean
}

/** Freier Pfad „<Name>.veyra“, sonst „<Name> (2).veyra“ … */
export function freeProjectPath(dir: string, name: string, exists: (p: string) => boolean): string {
  const base = safeFileName(name)
  for (let i = 1; ; i++) {
    const file = win32.join(dir, `${i === 1 ? base : `${base} (${i})`}.${PROJECT_FILE_EXTENSION}`)
    if (!exists(file)) return file
  }
}
