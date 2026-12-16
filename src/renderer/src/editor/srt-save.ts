import { srtCues, toSrt } from '@shared/srt'
import { useEditor } from './store'
import { toast } from './toast'

/** Projektname als Dateiname (verbotene Zeichen ersetzt). */
export const safeFileName = (name: string, fallback = 'Video'): string => name.replace(/[\\/:*?"<>|]/g, '_').trim() || fallback

/**
 * Alle sichtbaren Untertitel als SRT-Datei speichern. Ohne `path` fragt ein Speichern-Dialog.
 * Gibt den Pfad zurück (null = abgebrochen/nichts zu speichern).
 */
export async function saveSrt(path?: string): Promise<string | null> {
  const p = useEditor.getState().project
  const cues = srtCues(p)
  if (!cues.length) {
    toast('Keine sichtbaren Untertitel zum Speichern', 'error')
    return null
  }
  const target = path ?? (await window.veyra.srtPickPath(await window.veyra.defaultExportPath(`${safeFileName(p.name)}.srt`)))
  if (!target) return null
  try {
    await window.veyra.srtWrite(target, toSrt(cues))
  } catch (e) {
    toast(`Untertitel-Datei konnte nicht gespeichert werden (Details: Hilfe → Logs öffnen)`, 'error')
    window.veyra.log('error', `SRT speichern fehlgeschlagen: ${String(e)}`)
    return null
  }
  const name = target.split(/[\\/]/).pop()
  toast(`${cues.length} Untertitel gespeichert: ${name}`, 'info', { label: 'Im Ordner zeigen', run: () => void window.veyra.showInFolder(target) })
  return target
}
