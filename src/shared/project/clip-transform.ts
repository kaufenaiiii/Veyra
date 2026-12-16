import { sanitizeTransform } from './text'
import { getClip, getTrack } from './timeline'
import { DEFAULT_TRANSFORM, type Project, type Transform } from './types'

/**
 * Lage von Clips im Bild (Video, Bild, Text): Position, Größe, Drehung, Deckkraft.
 * Ein Video/Bild mit scale 1 passt genau ins Ausgabebild (Seitenverhältnis bleibt, Rest schwarz) –
 * so sah es vor Version 5 immer aus.
 */

/** Lage eines Clips ändern (Werte werden begrenzt; gesperrte Spuren bleiben unverändert). */
export function updateClipTransform(p: Project, clipId: string, patch: Partial<Transform>): Project {
  const c = getClip(p, clipId)
  if (!c || c.type === 'effect' || (getTrack(p, c.trackId)?.locked ?? true)) return p
  const transform = sanitizeTransform({ ...c.transform, ...patch })
  return { ...p, clips: p.clips.map((x) => (x.id === clipId ? { ...x, transform } : x)) }
}

/** Lage zurück auf Standard (bildfüllend, Mitte) – Keyframes der Lage verschwinden mit. */
export function resetClipTransform(p: Project, clipId: string): Project {
  const next = updateClipTransform(p, clipId, DEFAULT_TRANSFORM)
  const c = getClip(next, clipId)
  if (next === p || !c || c.type === 'effect' || !c.keyframes) return next
  const rest = { ...c }
  delete rest.keyframes
  return { ...next, clips: next.clips.map((x) => (x.id === clipId ? rest : x)) }
}

/** Größe, in der ein Bild (fw × fh) bei scale 1 ins Ausgabebild (W × H) passt. */
export function fitSize(fw: number, fh: number, W: number, H: number): { w: number; h: number } {
  if (!(fw > 0 && fh > 0)) return { w: W, h: H }
  const k = Math.min(W / fw, H / fh)
  return { w: fw * k, h: fh * k }
}

export interface Bounds {
  /** Mittelpunkt in Ausgabe-Pixeln */
  cx: number
  cy: number
  w: number
  h: number
  /** Grad im Uhrzeigersinn */
  rotation: number
}

/** Fläche eines Videos/Bilds (fw × fh) im Ausgabebild W × H. */
export function mediaBounds(t: Transform, fw: number, fh: number, W: number, H: number): Bounds {
  const f = fitSize(fw, fh, W, H)
  return { cx: t.x * W, cy: t.y * H, w: f.w * t.scale, h: f.h * t.scale, rotation: t.rotation }
}

/**
 * Wurde der Clip im Bild verschoben/verkleinert/gedreht (z. B. eine Facecam)?
 * Nur solche Clips kann man direkt im Vorschaubild anklicken – ein Klick auf das bildfüllende
 * Hauptvideo bleibt Abspielen/Pause.
 */
export function isPlaced(t: Transform): boolean {
  return Math.abs(t.x - 0.5) > 1e-3 || Math.abs(t.y - 0.5) > 1e-3 || t.scale < 0.999 || Math.abs(t.rotation % 360) > 1e-3
}

/** Liegt der Punkt (Ausgabe-Pixel) im (gedrehten) Rechteck? `slack` = Rand in Pixeln. */
export function hitBounds(b: Bounds, x: number, y: number, slack = 6): boolean {
  const a = (-b.rotation * Math.PI) / 180
  const dx = x - b.cx
  const dy = y - b.cy
  const rx = dx * Math.cos(a) - dy * Math.sin(a)
  const ry = dx * Math.sin(a) + dy * Math.cos(a)
  return Math.abs(rx) <= b.w / 2 + slack && Math.abs(ry) <= b.h / 2 + slack
}

/** Ecken eines (gedrehten) Rechtecks in Ausgabe-Pixeln: oben links, oben rechts, unten rechts, unten links. */
export function boundsCorners(b: Bounds): Array<{ x: number; y: number }> {
  const a = (b.rotation * Math.PI) / 180
  const cos = Math.cos(a)
  const sin = Math.sin(a)
  return [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1]
  ].map(([sx, sy]) => {
    const x = (sx * b.w) / 2
    const y = (sy * b.h) / 2
    return { x: b.cx + x * cos - y * sin, y: b.cy + x * sin + y * cos }
  })
}

/**
 * Neue Größe beim Ziehen an einer Ecke: Verhältnis der Abstände Mittelpunkt → Maus (jetzt / beim Anfassen).
 * Seitenverhältnis bleibt immer erhalten.
 */
export function scaleFromDrag(scale0: number, b: Bounds, from: { x: number; y: number }, to: { x: number; y: number }): number {
  const d0 = Math.hypot(from.x - b.cx, from.y - b.cy)
  const d1 = Math.hypot(to.x - b.cx, to.y - b.cy)
  if (d0 < 1) return scale0
  return scale0 * (d1 / d0)
}
