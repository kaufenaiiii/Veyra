/**
 * Zeitberechnungen. Intern rechnet Veyra in Sekunden (Gleitkomma);
 * für Anzeige und Bild-genaue Schnitte wird auf Frames umgerechnet.
 */

/** Sekunden → Frame-Nummer (abgerundet, damit wir nie "in die Zukunft" springen). */
export function secondsToFrame(seconds: number, fps: number): number {
  // kleine Toleranz gegen Rundungsfehler, z. B. 0.1 + 0.2
  return Math.floor(seconds * fps + 1e-6)
}

export function frameToSeconds(frame: number, fps: number): number {
  return frame / fps
}

/** Auf das nächste ganze Bild einrasten. */
export function snapToFrame(seconds: number, fps: number): number {
  return Math.round(seconds * fps) / fps
}

/** Timecode wie "01:23:45:12" (Stunden:Minuten:Sekunden:Frames). */
export function formatTimecode(seconds: number, fps: number): string {
  const fpsInt = Math.round(fps)
  const totalFrames = Math.max(0, secondsToFrame(seconds, fps))
  const frames = totalFrames % fpsInt
  const totalSec = Math.floor(totalFrames / fpsInt)
  const s = totalSec % 60
  const m = Math.floor(totalSec / 60) % 60
  const h = Math.floor(totalSec / 3600)
  const p = (n: number): string => n.toString().padStart(2, '0')
  return `${p(h)}:${p(m)}:${p(s)}:${p(frames)}`
}

/** Kurze Uhrzeit-Anzeige mit Hundertsteln: "0:12.40", ab einer Stunde "1:02:03.40". */
export function formatClock(seconds: number): string {
  const cs = Math.max(0, Math.round(seconds * 100))
  const h = Math.floor(cs / 360000)
  const m = Math.floor(cs / 6000) % 60
  const s = Math.floor(cs / 100) % 60
  const p = (n: number): string => n.toString().padStart(2, '0')
  const tail = `${p(s)}.${p(cs % 100)}`
  return h ? `${h}:${p(m)}:${tail}` : `${m}:${tail}`
}

/** Eingabe wie "12.4", "0:12,40" oder "1:02:03.4" → Sekunden (null = nicht lesbar). */
export function parseClock(text: string): number | null {
  const parts = text.trim().replace(',', '.').split(':')
  if (parts.length > 3 || parts.some((x) => !/^\d+(\.\d*)?$/.test(x))) return null
  const nums = parts.map(Number)
  // nur die letzte Stelle darf Nachkommastellen haben
  if (nums.slice(0, -1).some((n) => !Number.isInteger(n))) return null
  return nums.reduce((acc, n) => acc * 60 + n, 0)
}
