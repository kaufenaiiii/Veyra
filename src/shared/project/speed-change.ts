import { snapToFrame } from '../time'
import { clipSpeed, rampOf, rampSpeedAt, sanitizeRamp, sanitizeSpeed, sourceAt, sourceLength, timelineAt } from './speed'
import { clampEffects, clipEnd, getMedia, getTrack } from './timeline'
import type { Clip, MediaClip, Project, SpeedPoint, TextClip } from './types'

/**
 * Geschwindigkeit eines Clips ändern – gleichmäßig (`setClipSpeed`) oder als Kurve (`setClipRamp`).
 * - Der Clip behält seinen Anfang und zeigt denselben Inhalt; seine Länge ergibt sich aus der Geschwindigkeit.
 * - Clips dahinter auf derselben Spur: wird der Clip länger, rücken sie so weit nach hinten wie nötig
 *   (bei „Lücken schließen“: genau um die Längenänderung – auch nach vorn, wenn er kürzer wird).
 * - Untertitel über dem Clip werden mit umgerechnet (jedes Wort bleibt bei seinem Ton);
 *   Untertitel hinter dem Clip rücken mit den nachfolgenden Clips.
 * - Keyframes und Kurvenpunkte hängen am Inhalt und passen sich von selbst an.
 */

const EPS = 1e-6

/** Kann der Clip eine Geschwindigkeit haben? (Video/Ton auf nicht gesperrter Spur – Bilder nicht) */
export function canChangeSpeed(p: Project, clip: Clip): clip is MediaClip {
  if (clip.type !== 'media') return false
  const media = getMedia(p, clip.mediaId)
  return !!media && media.kind !== 'image' && !(getTrack(p, clip.trackId)?.locked ?? true)
}

/** Länge, mit der `next` (neue Geschwindigkeit/Kurve) `content` Sekunden Inhalt zeigt – bildgenau, nie über das Dateiende. */
function lengthFor(p: Project, next: MediaClip, content: number): number {
  const fps = p.settings.fps
  const media = getMedia(p, next.mediaId)
  let d = snapToFrame(timelineAt(next, next.sourceIn + content) - next.start, fps)
  if (media && media.duration > 0) d = Math.min(d, Math.floor((timelineAt(next, media.duration) - next.start) * fps + 1e-6) / fps)
  return Math.max(1 / fps, d)
}

/** Neue Länge auf der Timeline bei gleichmäßiger Geschwindigkeit `speed` (für die Anzeige beim Ziehen). */
export function durationAtSpeed(p: Project, clip: MediaClip, speed: number): number {
  return lengthFor(p, withSpeed(clip, speed, null), sourceLength(clip))
}

function withSpeed(clip: MediaClip, speed: number, ramp: SpeedPoint[] | null): MediaClip {
  const c: MediaClip = { ...clip }
  delete c.speed
  delete c.ramp
  if (ramp) c.ramp = ramp
  else if (speed !== 1) c.speed = speed
  return c
}

export function setClipSpeed(p: Project, clipId: string, speed: number): Project {
  const clip = p.clips.find((c) => c.id === clipId)
  if (!clip || !canChangeSpeed(p, clip)) return p
  const s = sanitizeSpeed(speed)
  if (!rampOf(clip) && Math.abs(s - clipSpeed(clip)) < 1e-9) return p
  const next = withSpeed(clip, s, null)
  return retime(p, clip, clampEffects({ ...next, duration: lengthFor(p, next, sourceLength(clip)) }))
}

/** Kurve setzen (Punkte in Quellzeit) oder mit `null` entfernen (→ gleichmäßig 1×). */
export function setClipRamp(p: Project, clipId: string, points: readonly SpeedPoint[] | null): Project {
  const clip = p.clips.find((c) => c.id === clipId)
  if (!clip || !canChangeSpeed(p, clip)) return p
  const ramp = sanitizeRamp(points)
  if (!ramp && !rampOf(clip)) return setClipSpeed(p, clipId, 1)
  if (ramp && JSON.stringify(ramp) === JSON.stringify(rampOf(clip))) return p
  const next = withSpeed(clip, 1, ramp)
  return retime(p, clip, clampEffects({ ...next, duration: lengthFor(p, next, sourceLength(clip)) }))
}

/** Untertitel-Clip über einem umgerechneten Clip: Anfang, Ende und jedes Wort über `map` (alte → neue Timeline-Zeit). */
function remapCaption(c: TextClip, map: (t: number) => number, fps: number): TextClip {
  const start = snapToFrame(map(c.start), fps)
  const duration = Math.max(1 / fps, snapToFrame(map(c.start + c.duration), fps) - start)
  const words = c.words?.map((w) => ({
    ...w,
    start: c.sourceIn + map(c.start + (w.start - c.sourceIn)) - start,
    end: c.sourceIn + map(c.start + (w.end - c.sourceIn)) - start
  }))
  return clampEffects({ ...c, start, duration, ...(words ? { words } : {}) })
}

/** `old` wird durch `updated` ersetzt (gleicher Anfang, neue Länge/Geschwindigkeit): Clips dahinter und Untertitel mitnehmen. */
function retime(p: Project, old: MediaClip, updated: MediaClip): Project {
  const oldEnd = clipEnd(old)
  const delta = updated.duration - old.duration
  // Clips dahinter auf derselben Spur
  const after = p.clips.filter((c) => c.trackId === old.trackId && c.id !== old.id && c.start >= oldEnd - EPS)
  let shift = 0
  if (after.length) {
    if (p.settings.autoCloseGaps) shift = delta
    else if (delta > 0) shift = Math.max(0, old.start + updated.duration - Math.min(...after.map((c) => c.start)))
  }
  const shifted = new Set(shift ? after.map((c) => c.id) : [])

  // Untertitel: über dem Clip neu zuordnen (alte Timeline-Zeit → Inhalt → neue Timeline-Zeit), dahinter mitschieben
  const fps = p.settings.fps
  const newEnd = clipEnd(updated)
  // davor unverändert, im Clip über den Inhalt, dahinter um die Längenänderung versetzt (stetig, steigend)
  const map = (t: number): number => (t <= old.start ? t : t >= oldEnd ? newEnd + (t - oldEnd) : timelineAt(updated, sourceAt(old, t)))
  const captionTracks = new Set(p.tracks.filter((t) => t.kind === 'caption' && !t.locked).map((t) => t.id))
  let clips = p.clips.map((c): Clip => {
    if (c.id === old.id) return updated
    if (shifted.has(c.id)) return { ...c, start: c.start + shift }
    if (c.type === 'text' && captionTracks.has(c.trackId)) {
      const mid = c.start + c.duration / 2
      if (mid >= old.start && mid < oldEnd) return remapCaption(c, map, fps)
      if (shift && mid >= oldEnd) return { ...c, start: c.start + shift }
    }
    return c
  })
  // Untertitel dürfen sich nie überlappen (Randfälle beim Umrechnen)
  for (const trackId of captionTracks) {
    const list = clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start)
    let end = -Infinity
    const fixed = new Map<string, number>()
    for (const c of list) {
      const start = Math.max(c.start, end)
      if (start !== c.start) fixed.set(c.id, start)
      end = start + c.duration
    }
    if (fixed.size) clips = clips.map((c) => (fixed.has(c.id) ? { ...c, start: fixed.get(c.id)! } : c))
  }
  return { ...p, clips }
}

// ---------------------------------------------------------------- Kurve bearbeiten (für den Kurven-Editor)

/** Punkt i verschieben: zwischen den Nachbarn (Mindestabstand), Geschwindigkeit begrenzt. */
export function moveRampPoint(points: readonly SpeedPoint[], i: number, src: number, speed: number): SpeedPoint[] {
  const gap = 1 / 30
  const lo = i > 0 ? points[i - 1].src + gap : -Infinity
  const hi = i < points.length - 1 ? points[i + 1].src - gap : Infinity
  return points.map((p, j) => (j === i ? { src: Math.min(hi, Math.max(lo, Math.max(0, src))), speed: sanitizeSpeed(speed) } : p))
}

/** Neuen Punkt an Quellzeit `src` einfügen – mit der Geschwindigkeit, die die Kurve dort schon hat (nichts springt). */
export function addRampPoint(points: readonly SpeedPoint[], src: number): SpeedPoint[] {
  return sanitizeRamp([...points, { src, speed: rampSpeedAt(points, src) }]) ?? [...points]
}

/** Punkt i löschen (mindestens 2 bleiben). */
export function removeRampPoint(points: readonly SpeedPoint[], i: number): SpeedPoint[] {
  return points.length <= 2 ? [...points] : points.filter((_, j) => j !== i)
}
