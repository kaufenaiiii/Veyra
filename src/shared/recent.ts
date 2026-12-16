/**
 * Liste „Zuletzt geöffnet“ (Startbildschirm, Menü Datei): reine Regeln ohne Dateizugriff.
 * Ein Eintrag entsteht beim Öffnen und beim Speichern eines Projekts; der neueste steht oben.
 */
import type { FilmstripInfo } from './ipc'

export interface RecentEntry {
  /** Projektdatei (absoluter Pfad) */
  file: string
  name: string
  /** ISO-Zeit des letzten Öffnens/Speicherns */
  openedAt: string
}

/** Was der Startbildschirm zu einem Eintrag zeigt (der Hauptprozess schaut in die Datei). */
export interface RecentInfo extends RecentEntry {
  /** Datei noch da? */
  exists: boolean
  /** Vorschaubild des ersten Videos/Bilds im Projekt (Zwischenspeicher), falls vorhanden */
  poster: string | null
  /** Filmstreifen desselben Videos (Vorschau beim Drüberfahren), falls schon erstellt */
  strip: FilmstripInfo | null
  /** Länge der Timeline in Sekunden (null = Datei unlesbar oder fehlt) */
  duration: number | null
  clips: number
}

export const RECENT_MAX = 12

const sameFile = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase()

/** Eintrag nach oben holen (doppelte Pfade fallen weg, Groß-/Kleinschreibung egal wie unter Windows). */
export function addRecent(list: readonly RecentEntry[], entry: RecentEntry, max = RECENT_MAX): RecentEntry[] {
  return [entry, ...list.filter((e) => !sameFile(e.file, entry.file))].slice(0, max)
}

export function removeRecent(list: readonly RecentEntry[], file: string): RecentEntry[] {
  return list.filter((e) => !sameFile(e.file, file))
}

/** Gespeicherte Liste prüfen: kaputte Einträge fallen weg, nie mehr als `max`. */
export function parseRecent(raw: unknown, max = RECENT_MAX): RecentEntry[] {
  if (!Array.isArray(raw)) return []
  let out: RecentEntry[] = []
  for (const v of raw as unknown[]) {
    if (!v || typeof v !== 'object') continue
    const { file, name, openedAt } = v as Record<string, unknown>
    if (typeof file !== 'string' || !file.trim() || typeof openedAt !== 'string' || Number.isNaN(Date.parse(openedAt))) continue
    if (out.some((e) => sameFile(e.file, file))) continue
    const fallback = fileTitle(file)
    out.push({ file, name: typeof name === 'string' && name.trim() ? name : fallback, openedAt })
  }
  out = out.slice(0, max)
  return out
}

const sameDay = (a: Date, b: Date): boolean => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()

/** Anzeigename = Dateiname ohne Endung (bleibt eindeutig, auch wenn Projekte gleich heißen). */
export function fileTitle(file: string): string {
  return file.split(/[\\/]/).pop()!.replace(/\.[^.]+$/, '')
}

/** Langen Ordnerpfad vorne kürzen – das Ende ist der interessante Teil. */
export function shortPath(path: string, max = 40): string {
  return path.length > max ? `…${path.slice(-(max - 1))}` : path
}

/** „Heute, 14:32“ / „Gestern, 09:10“ / „3. Dezember 2026“ (Ortszeit). */
export function formatOpenedAt(iso: string, now = new Date()): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const time = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (sameDay(d, now)) return `Heute, ${time}`
  const y = new Date(now)
  y.setDate(now.getDate() - 1)
  if (sameDay(d, y)) return `Gestern, ${time}`
  const months = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
  return `${d.getDate()}. ${months[d.getMonth()]} ${d.getFullYear()}`
}

/** Länge kurz: „0:42“, „12:05“, „2:03:10“. */
export function formatLength(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

/** Kachel im Filmstreifen bei einem Anteil 0..1 der Videolänge: Bogen-Datei und Lage im Bogen (Pixel) */
export function stripFrame(fs: FilmstripInfo, fraction: number): { sheet: string; x: number; y: number } {
  const idx = Math.min(fs.count - 1, Math.max(0, Math.floor(Math.min(1, Math.max(0, fraction)) * fs.count)))
  const perSheet = fs.cols * fs.rows
  const cell = idx % perSheet
  return {
    sheet: `${fs.dir}\\sheet_${String(Math.floor(idx / perSheet) + 1).padStart(3, '0')}.jpg`,
    x: (cell % fs.cols) * fs.width,
    y: Math.floor(cell / fs.cols) * fs.height
  }
}
