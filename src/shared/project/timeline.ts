import { snapToFrame } from '../time'
import { wordsPiece } from './caption-words'
import { keyframesPiece } from './keyframes'
import { sourceAt, sourceLength, timelineAt } from './speed'
import { createTrack, newId } from './factory'
import type { Clip, MediaClip, MediaItem, Project, TextClip, Track, TrackKind } from './types'
import { t, tx } from '../i18n'

/**
 * Reine Timeline-Operationen: bekommen ein Projekt, geben ein NEUES Projekt zurück.
 * Ungültige Aktionen (z. B. gesperrte Spur) geben das unveränderte Projekt zurück.
 * Clips auf einer Spur überlappen sich nie.
 */

const EPS = 1e-6

export const clipEnd = (c: Clip): number => c.start + c.duration

export function getClip(p: Project, id: string): Clip | undefined {
  return p.clips.find((c) => c.id === id)
}
export function getMedia(p: Project, id: string): MediaItem | undefined {
  return p.media.find((m) => m.id === id)
}
export function getTrack(p: Project, id: string): Track | undefined {
  return p.tracks.find((t) => t.id === id)
}

export function clipsOnTrack(p: Project, trackId: string, excludeIds: readonly string[] = []): Clip[] {
  return p.clips.filter((c) => c.trackId === trackId && !excludeIds.includes(c.id)).sort((a, b) => a.start - b.start)
}

/** Ende des letzten Clips = Länge des Projekts. */
export function projectDuration(p: Project): number {
  return p.clips.reduce((max, c) => Math.max(max, clipEnd(c)), 0)
}

/** Alle Clips, die zum Zeitpunkt t sichtbar/hörbar sind. */
export function clipsAt(p: Project, t: number): Clip[] {
  return p.clips.filter((c) => c.start <= t + EPS && t < clipEnd(c) - EPS)
}

/** Text- und Untertitel-Spuren nehmen Text-Clips auf. */
export const isTextTrack = (kind: TrackKind): boolean => kind === 'text' || kind === 'caption'

/** Passt ein Medium auf diese Spurart? (Video/Bild → Videospur, Ton → Tonspur, nie auf Text-/Effektspuren) */
export function trackAccepts(kind: TrackKind, media: MediaItem): boolean {
  if (kind === 'audio') return media.kind === 'audio'
  return kind === 'video' && media.kind !== 'audio'
}

/** Darf dieser Clip auf diese Spur? */
export function clipFitsTrack(p: Project, clip: Clip, track: Track): boolean {
  if (clip.type === 'text') return isTextTrack(track.kind)
  if (clip.type === 'effect') return track.kind === 'effect'
  const media = getMedia(p, clip.mediaId)
  return !!media && trackAccepts(track.kind, media)
}

/** Wie viel Inhalt nach sourceIn noch übrig ist, als Länge auf der Timeline (Bilder, Text und Effekte: unbegrenzt). */
export function sourceRemaining(p: Project, clip: Clip): number {
  if (clip.type !== 'media') return Infinity
  const media = getMedia(p, clip.mediaId)
  if (!media || media.kind === 'image' || media.duration <= 0) return Infinity
  return timelineAt(clip, media.duration) - clip.start
}

/** Blenden bzw. Ein-/Aus-Animationen dürfen nicht länger als der Clip sein. */
export function clampEffects<C extends Clip>(clip: C): C {
  const c: Clip = clip
  if (c.type === 'media') return { ...c, fadeIn: Math.min(c.fadeIn, c.duration), fadeOut: Math.min(c.fadeOut, c.duration) } as C
  if (c.type === 'effect') return clip
  const fit = (a: TextClip['animIn']): TextClip['animIn'] => (a && a.duration > c.duration ? { ...a, duration: c.duration } : a)
  return { ...c, animIn: fit(c.animIn), animOut: fit(c.animOut) } as C
}

/**
 * Teilstück [from, to) eines Clips (Timeline-Zeit), z. B. beim Teilen oder Stille-Entfernen.
 * Wird vorne abgeschnitten, entfällt das Einblenden/die Ein-Animation; hinten entsprechend das Ausblenden.
 */
export function clipPiece<C extends Clip>(c: C, from: number, to: number): C {
  const cutFront = from > c.start + EPS
  const cutBack = to < clipEnd(c) - EPS
  const piece: Clip = { ...(c as Clip), start: from, duration: to - from, sourceIn: sourceAt(c, from) }
  if (piece.type === 'media') {
    if (cutFront) piece.fadeIn = 0
    if (cutBack) {
      piece.fadeOut = 0
      delete piece.transition // der Übergang gehört zum Ende – das hat jetzt das hintere Stück
    }
  } else if (piece.type === 'text') {
    if (cutFront) piece.animIn = null
    if (cutBack) piece.animOut = null
    // Untertitel: Wörter (und damit der Text) werden mit aufgeteilt
    if (piece.words) Object.assign(piece, wordsPiece(piece, piece.sourceIn, piece.sourceIn + piece.duration, cutFront, cutBack))
  }
  // Keyframes hängen am Inhalt: jedes Stück behält die, die es zum Aussehen braucht
  if (piece.type !== 'effect' && piece.keyframes && (cutFront || cutBack)) {
    const kf = keyframesPiece(piece.keyframes, piece.sourceIn, piece.sourceIn + sourceLength(piece))
    if (kf) piece.keyframes = kf
    else delete piece.keyframes
  }
  return clampEffects(piece) as C
}

const minDuration = (p: Project): number => 1 / p.settings.fps
const frame = (p: Project, t: number): number => snapToFrame(Math.max(0, t), p.settings.fps)

/**
 * Nächstgelegene Startzeit zu `desired`, an der ein Clip der Länge `duration`
 * zwischen die vorhandenen Clips passt (ohne Überlappung).
 */
export function findFreeStart(clips: readonly Clip[], desired: number, duration: number): number {
  const sorted = [...clips].sort((a, b) => a.start - b.start)
  const gaps: Array<[number, number]> = []
  let cursor = 0
  for (const c of sorted) {
    if (c.start > cursor) gaps.push([cursor, c.start])
    cursor = Math.max(cursor, clipEnd(c))
  }
  gaps.push([cursor, Infinity])
  let best = cursor
  let bestDist = Infinity
  for (const [a, b] of gaps) {
    if (b - a + EPS < duration) continue
    const s = Math.min(Math.max(desired, a), b - duration)
    const dist = Math.abs(s - desired)
    if (dist < bestDist) {
      best = s
      bestDist = dist
    }
  }
  return Math.max(0, best)
}

function withClips(p: Project, clips: Clip[]): Project {
  return { ...p, clips }
}
function replaceClip(p: Project, clip: Clip): Project {
  return withClips(
    p,
    p.clips.map((c) => (c.id === clip.id ? clip : c))
  )
}
function isLocked(p: Project, trackId: string): boolean {
  return getTrack(p, trackId)?.locked ?? true
}

// ---------------------------------------------------------------- Medien & Clips

export function mediaKey(m: MediaItem): string {
  // Getrennter Ton und Video können dieselbe Datei verwenden.
  return m.kind + ':' + m.path.toLowerCase()
}

export function addMedia(p: Project, items: MediaItem[]): Project {
  const known = new Set(p.media.map(mediaKey))
  const fresh = items.filter((m) => !known.has(mediaKey(m)))
  return fresh.length ? { ...p, media: [...p.media, ...fresh] } : p
}

/** Fügt einen Clip ein – an der nächsten freien Stelle seiner Spur. */
export function addClip(p: Project, clip: Clip): Project {
  const track = getTrack(p, clip.trackId)
  if (!track || track.locked || !clipFitsTrack(p, clip, track)) return p
  const start = findFreeStart(clipsOnTrack(p, track.id), frame(p, clip.start), clip.duration)
  return withClips(p, [...p.clips, { ...clip, start }])
}

/** Verschiebt einen Clip (optional auf eine andere Spur). Stößt an Nachbarn an, statt sie zu überschreiben. */
export function moveClip(p: Project, clipId: string, newStart: number, newTrackId?: string): Project {
  const clip = getClip(p, clipId)
  if (!clip || isLocked(p, clip.trackId)) return p
  let trackId = clip.trackId
  if (newTrackId && newTrackId !== clip.trackId) {
    const target = getTrack(p, newTrackId)
    if (target && !target.locked && clipFitsTrack(p, clip, target)) trackId = newTrackId
  }
  const start = findFreeStart(clipsOnTrack(p, trackId, [clipId]), frame(p, newStart), clip.duration)
  if (Math.abs(start - clip.start) < EPS && trackId === clip.trackId) return p
  return replaceClip(p, { ...clip, start, trackId })
}

/** Linke Kante verschieben (Ende bleibt fest). */
export function trimClipStart(p: Project, clipId: string, newStart: number): Project {
  const clip = getClip(p, clipId)
  if (!clip || isLocked(p, clip.trackId)) return p
  const prev = clipsOnTrack(p, clip.trackId, [clipId]).filter((c) => clipEnd(c) <= clip.start + EPS).pop()
  const end = clipEnd(clip)
  let start = frame(p, newStart)
  // Medien: nicht vor den Anfang der Quelldatei; Text lässt sich beliebig nach vorne ziehen
  const contentStart = clip.type === 'media' ? timelineAt(clip, 0) : 0
  start = Math.max(start, prev ? clipEnd(prev) : 0, contentStart)
  start = Math.min(start, end - minDuration(p))
  const delta = start - clip.start
  if (Math.abs(delta) < EPS) return p
  return replaceClip(p, clampEffects({ ...clip, start, duration: end - start, sourceIn: sourceAt(clip, start) }))
}

/** Rechte Kante verschieben (Anfang bleibt fest). */
export function trimClipEnd(p: Project, clipId: string, newEnd: number): Project {
  const clip = getClip(p, clipId)
  if (!clip || isLocked(p, clip.trackId)) return p
  const next = clipsOnTrack(p, clip.trackId, [clipId]).find((c) => c.start >= clipEnd(clip) - EPS)
  let end = frame(p, newEnd)
  end = Math.min(end, next ? next.start : Infinity, clip.start + sourceRemaining(p, clip))
  end = Math.max(end, clip.start + minDuration(p))
  const duration = end - clip.start
  if (Math.abs(duration - clip.duration) < EPS) return p
  return replaceClip(p, clampEffects({ ...clip, duration }))
}

/** Teilt einen Clip am Zeitpunkt t in zwei Clips. */
export function splitClip(p: Project, clipId: string, t: number): Project {
  const clip = getClip(p, clipId)
  if (!clip || isLocked(p, clip.trackId)) return p
  const at = frame(p, t)
  const min = minDuration(p) - EPS
  if (at - clip.start < min || clipEnd(clip) - at < min) return p
  const left = clipPiece(clip, clip.start, at)
  const right = { ...clipPiece(clip, at, clipEnd(clip)), id: newId() }
  const clips = p.clips.flatMap((c) => (c.id === clipId ? [left, right] : [c]))
  return withClips(p, clips)
}

/**
 * Teilen am Abspielkopf (Taste S): die gewählten Clips unter dem Abspielkopf –
 * oder, wenn keiner gewählt ist, alle Clips unter dem Abspielkopf auf nicht gesperrten Spuren.
 */
export function splitAt(p: Project, t: number, selectedIds: readonly string[] = []): Project {
  const under = clipsAt(p, t)
  const chosen = under.filter((c) => selectedIds.includes(c.id))
  const targets = chosen.length ? chosen : selectedIds.length ? [] : under
  return targets.reduce((acc, c) => splitClip(acc, c.id, t), p)
}

/** Löscht Clips. Mit `ripple` rücken die nachfolgenden Clips der Spur nach (Lücke schließen). */
export function deleteClips(p: Project, ids: readonly string[], ripple = p.settings.autoCloseGaps): Project {
  const doomed = p.clips.filter((c) => ids.includes(c.id) && !isLocked(p, c.trackId))
  if (!doomed.length) return p
  const doomedIds = new Set(doomed.map((c) => c.id))
  let clips = p.clips.filter((c) => !doomedIds.has(c.id))
  if (ripple) {
    // von hinten nach vorne, damit sich Verschiebungen nicht gegenseitig stören
    for (const d of [...doomed].sort((a, b) => b.start - a.start)) {
      clips = clips.map((c) =>
        c.trackId === d.trackId && c.start >= clipEnd(d) - EPS ? { ...c, start: c.start - d.duration } : c
      )
    }
  }
  return withClips(p, clips)
}

/** Schiebt alle Clips einer Spur lückenlos zusammen (ab 0). */
export function closeGaps(p: Project, trackId: string): Project {
  if (isLocked(p, trackId)) return p
  let cursor = 0
  const moved = new Map<string, number>()
  for (const c of clipsOnTrack(p, trackId)) {
    moved.set(c.id, cursor)
    cursor += c.duration
  }
  return withClips(
    p,
    p.clips.map((c) => (moved.has(c.id) ? { ...c, start: moved.get(c.id)! } : c))
  )
}

/** Lautstärke und Ein-/Ausblenden eines Clips ändern (Werte werden begrenzt). */
export function updateClipAudio(p: Project, clipId: string, patch: Partial<Pick<MediaClip, 'volume' | 'fadeIn' | 'fadeOut'>>): Project {
  const clip = getClip(p, clipId)
  if (!clip || clip.type !== 'media' || isLocked(p, clip.trackId)) return p
  const volume = Math.min(4, Math.max(0, patch.volume ?? clip.volume))
  let fadeIn = Math.min(clip.duration, Math.max(0, patch.fadeIn ?? clip.fadeIn))
  let fadeOut = Math.min(clip.duration, Math.max(0, patch.fadeOut ?? clip.fadeOut))
  // Ein- und Ausblenden dürfen zusammen nicht länger als der Clip sein
  if (fadeIn + fadeOut > clip.duration) {
    if (patch.fadeIn !== undefined) fadeOut = clip.duration - fadeIn
    else fadeIn = clip.duration - fadeOut
  }
  return replaceClip(p, { ...clip, volume, fadeIn, fadeOut })
}

// ---------------------------------------------------------------- Spuren

const TRACK_NAMES: Record<TrackKind, string> = { caption: tx('Untertitel'), text: tx('Text'), effect: tx('Effekt'), video: tx('Video'), audio: tx('Ton') }

/** Spurname zum Anzeigen: Gespeichert wird deutsch („Ton 2“), angezeigt in der eingestellten Sprache. Eigene Namen bleiben. */
export function trackDisplayName(name: string): string {
  const m = /^(Untertitel|Text|Effekt|Video|Ton)( \d+)?$/.exec(name)
  return m ? t(m[1]!) + (m[2] ?? '') : name
}
/** Reihenfolge der Spurgruppen von oben nach unten. */
const TRACK_ORDER: Record<TrackKind, number> = { caption: 0, text: 1, effect: 2, video: 3, audio: 4 }

/** Neue Spur: Untertitel/Text/Effekt/Video kommen oben in ihre Gruppe, Ton ganz nach unten. */
export function addTrack(p: Project, kind: TrackKind): Project {
  return addTrackWithId(p, kind).project
}

/** Wie addTrack, liefert zusätzlich die ID der neuen Spur. */
export function addTrackWithId(p: Project, kind: TrackKind): { project: Project; trackId: string } {
  const count = p.tracks.filter((t) => t.kind === kind).length + 1
  const track = createTrack(kind, `${TRACK_NAMES[kind]} ${count}`)
  const tracks = [...p.tracks]
  if (kind === 'audio') tracks.push(track)
  else {
    const at = tracks.findIndex((t) => TRACK_ORDER[t.kind] >= TRACK_ORDER[kind])
    tracks.splice(at < 0 ? tracks.length : at, 0, track)
  }
  return { project: { ...p, tracks }, trackId: track.id }
}

export function setTrackFlag(p: Project, trackId: string, flag: 'muted' | 'locked' | 'hidden', value: boolean): Project {
  return { ...p, tracks: p.tracks.map((t) => (t.id === trackId ? { ...t, [flag]: value } : t)) }
}

/** Entfernt eine Spur – nur wenn sie leer ist. Die letzte Video- bzw. Tonspur bleibt immer. */
export function removeTrack(p: Project, trackId: string): Project {
  const track = getTrack(p, trackId)
  if (!track || p.clips.some((c) => c.trackId === trackId)) return p
  if ((track.kind === 'video' || track.kind === 'audio') && p.tracks.filter((t) => t.kind === track.kind).length <= 1) return p
  return { ...p, tracks: p.tracks.filter((t) => t.id !== trackId) }
}

// ---------------------------------------------------------------- Marker & In/Out

export function addMarker(p: Project, t: number, label = '', color = '#f5b942'): Project {
  const time = frame(p, t)
  if (p.markers.some((m) => Math.abs(m.time - time) < EPS)) return p
  const markers = [...p.markers, { id: newId(), time, label, color }].sort((a, b) => a.time - b.time)
  return { ...p, markers }
}

/** Taste M: Marker setzen – liegt am Abspielkopf schon einer, wird er entfernt. */
export function toggleMarker(p: Project, t: number): Project {
  const time = frame(p, t)
  const existing = p.markers.find((m) => Math.abs(m.time - time) < EPS)
  return existing ? removeMarker(p, existing.id) : addMarker(p, time)
}

/**
 * Pfeil hoch/runter: nächster Sprungpunkt vor/nach `t` – Marker, Clip-Anfänge/-Enden,
 * In/Out-Punkt, Projektanfang und zusätzliche Punkte (`extra`, z. B. Beats). `null`, wenn es in der Richtung nichts mehr gibt.
 */
export function jumpTarget(p: Project, t: number, dir: 1 | -1, extra: readonly number[] = []): number | null {
  const points = new Set<number>([0, ...extra])
  for (const m of p.markers) points.add(m.time)
  for (const c of p.clips) {
    points.add(c.start)
    points.add(clipEnd(c))
  }
  if (p.inPoint !== null) points.add(p.inPoint)
  if (p.outPoint !== null) points.add(p.outPoint)
  const half = 0.5 / p.settings.fps
  let best: number | null = null
  for (const x of points) {
    if (dir > 0 ? x > t + half : x < t - half) {
      if (best === null || (dir > 0 ? x < best : x > best)) best = x
    }
  }
  return best
}

export function removeMarker(p: Project, id: string): Project {
  return { ...p, markers: p.markers.filter((m) => m.id !== id) }
}

export function updateMarker(p: Project, id: string, patch: Partial<{ time: number; label: string; color: string }>): Project {
  const markers = p.markers
    .map((m) => (m.id === id ? { ...m, ...patch, time: patch.time !== undefined ? frame(p, patch.time) : m.time } : m))
    .sort((a, b) => a.time - b.time)
  return { ...p, markers }
}

// ---------------------------------------------------------------- Zeitbereiche entfernen

/**
 * Schneidet Zeitbereiche aus der GANZEN Timeline heraus (z. B. Stille): auf allen nicht
 * gesperrten Spuren wird der Bereich entfernt und alles Spätere rückt nach – so bleiben
 * Bild, Facecam und Ton zueinander synchron. Marker und In/Out rücken mit.
 * Gesperrte Spuren bleiben komplett unverändert.
 */
export function removeTimeRanges(p: Project, ranges: ReadonlyArray<{ start: number; end: number }>): Project {
  // auf ganze Bilder runden, überlappende zusammenfassen, zu kurze verwerfen
  const min = minDuration(p) - EPS
  const norm = ranges
    .map((r) => ({ start: frame(p, r.start), end: frame(p, r.end) }))
    .filter((r) => r.end - r.start >= min)
    .sort((a, b) => a.start - b.start)
  const merged: Array<{ start: number; end: number }> = []
  for (const r of norm) {
    const last = merged[merged.length - 1]
    if (last && r.start <= last.end + EPS) last.end = Math.max(last.end, r.end)
    else merged.push({ ...r })
  }
  if (!merged.length) return p

  let clips = p.clips
  let markers = p.markers
  let { inPoint, outPoint } = p
  const shiftTime = (t: number, a: number, b: number): number => (t >= b - EPS ? t - (b - a) : t > a ? a : t)

  // von hinten nach vorne: so verschieben sich die noch offenen Bereiche nicht
  for (const { start: a, end: b } of merged.reverse()) {
    const d = b - a
    clips = clips.flatMap((c): Clip[] => {
      if (isLocked(p, c.trackId)) return [c]
      const e = clipEnd(c)
      if (e <= a + EPS) return [c]
      if (c.start >= b - EPS) return [{ ...c, start: c.start - d }]
      const pieces: Clip[] = []
      if (c.start < a - EPS && a - c.start >= min) pieces.push(clipPiece(c, c.start, a))
      if (e > b + EPS && e - b >= min) {
        // rechter Rest rückt an die Schnittstelle a
        pieces.push({ ...clipPiece(c, b, e), id: pieces.length ? newId() : c.id, start: a })
      }
      // Untertitel-Stücke ohne ein einziges Wort (nur Pause) fallen weg
      return pieces.filter((x) => !(x.type === 'text' && x.words && x.words.length === 0))
    })
    markers = markers.map((m) => ({ ...m, time: shiftTime(m.time, a, b) }))
    if (inPoint !== null) inPoint = shiftTime(inPoint, a, b)
    if (outPoint !== null) outPoint = shiftTime(outPoint, a, b)
  }
  if (inPoint !== null && outPoint !== null && outPoint <= inPoint + EPS) outPoint = null
  return { ...p, clips, markers, inPoint, outPoint }
}

/** In-Punkt setzen (Taste I). Liegt er hinter dem Out-Punkt, wird der Out-Punkt entfernt. */
export function setInPoint(p: Project, t: number | null): Project {
  const inPoint = t === null ? null : frame(p, t)
  const outPoint = inPoint !== null && p.outPoint !== null && p.outPoint <= inPoint ? null : p.outPoint
  return { ...p, inPoint, outPoint }
}

/** Out-Punkt setzen (Taste O). Liegt er vor dem In-Punkt, wird der In-Punkt entfernt. */
export function setOutPoint(p: Project, t: number | null): Project {
  const outPoint = t === null ? null : frame(p, t)
  const inPoint = outPoint !== null && p.inPoint !== null && p.inPoint >= outPoint ? null : p.inPoint
  return { ...p, inPoint, outPoint }
}

export function toggleClipMute(p: Project, id: string): Project {
  const c = getClip(p, id)
  if (c?.type !== 'media' || getTrack(p, c.trackId)?.locked || !getMedia(p, c.mediaId)?.hasAudio) return p
  return replaceClip(p, c.volume > 0 ? { ...c, unmuteVolume: c.volume, volume: 0 }
    : { ...c, volume: c.unmuteVolume ?? 1, unmuteVolume: undefined })
}

/** Zweiter Verweis auf dieselbe Datei, nur als Ton. Nie eine vorhandene Spur verschieben. */
export function detachAudio(p: Project, id: string): Project {
  const c = getClip(p, id)
  if (c?.type !== 'media' || getTrack(p, c.trackId)?.locked || !c.volume) return p
  const source = getMedia(p, c.mediaId)
  if (source?.kind !== 'video' || !source.hasAudio) return p
  let audio = p.media.find((m) => m.kind === 'audio' && m.path.toLowerCase() === source.path.toLowerCase())
  if (!audio) {
    audio = { id: newId(), kind: 'audio', name: source.name + ' · Ton', path: source.path, duration: source.duration, hasAudio: true, hasVideo: false }
    p = { ...p, media: [...p.media, audio] }
  }
  let trackId = p.tracks.find((t) => t.kind === 'audio' && !t.locked && !t.muted &&
    clipsOnTrack(p, t.id).every((o) => clipEnd(o) <= c.start + EPS || o.start >= clipEnd(c) - EPS))?.id
  if (!trackId) {
    const added = addTrackWithId(p, 'audio')
    p = added.project
    trackId = added.trackId
  }
  const tone: MediaClip = {
    ...c, id: newId(), trackId, mediaId: audio.id, effects: [], transition: undefined, keyframes: undefined, cutout: undefined
  }
  return withClips(p, [...p.clips.map((clip) => clip.id === id ? { ...c, volume: 0, unmuteVolume: c.volume, beats: undefined } : clip), tone])
}
