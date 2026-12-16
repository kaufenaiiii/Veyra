import { snapToFrame } from '../time'
import { newId } from './factory'
import { addTrackWithId, clipEnd, clipFitsTrack, mediaKey, clipsOnTrack, getTrack } from './timeline'
import type { Clip, MediaItem, Project, Track, TrackKind } from './types'

/**
 * Kopieren / Einfügen / Verdoppeln von Clips (Strg+C / Strg+V / Strg+D).
 * Eingefügt wird am Abspielkopf; Clips derselben Spur bleiben zusammen und behalten ihre Abstände.
 * Ist auf ihrer Spur kein Platz, kommen sie auf eine andere Spur derselben Art – notfalls eine neue.
 * Nichts wird überschrieben oder verschoben.
 */

const EPS = 1e-6

export interface ClipboardData {
  /** Kopien der Clips (noch mit alten IDs) */
  clips: Clip[]
  /** Dateien, die die Clips brauchen (für das Einfügen in ein anderes Projekt) */
  media: MediaItem[]
  /** Spur-ID → Art der Spur, von der der Clip kommt */
  trackKinds: Record<string, TrackKind>
  /** frühester Start (Bezugspunkt fürs Einfügen) und spätestes Ende */
  start: number
  end: number
}

export function copyClips(p: Project, ids: readonly string[]): ClipboardData | null {
  const picked = p.clips.filter((c) => ids.includes(c.id)).sort((a, b) => a.start - b.start)
  if (!picked.length) return null
  const pickedIds = new Set(picked.map((c) => c.id))
  const clips = picked.map((c): Clip => {
    if (c.type !== 'media' || !c.transition) return structuredClone(c)
    // Übergang nur behalten, wenn der Clip direkt danach auch kopiert wird
    const next = p.clips.find((x) => x.trackId === c.trackId && x.id !== c.id && Math.abs(x.start - clipEnd(c)) < EPS)
    const copy = structuredClone(c)
    if (!next || !pickedIds.has(next.id)) delete copy.transition
    return copy
  })
  const mediaIds = new Set(clips.flatMap((c) => (c.type === 'media' ? [c.mediaId] : [])))
  const trackKinds: Record<string, TrackKind> = {}
  for (const c of clips) trackKinds[c.trackId] = getTrack(p, c.trackId)?.kind ?? 'video'
  return {
    clips,
    media: p.media.filter((m) => mediaIds.has(m.id)).map((m) => structuredClone(m)),
    trackKinds,
    start: Math.min(...clips.map((c) => c.start)),
    end: Math.max(...clips.map(clipEnd))
  }
}

/** Neue IDs für Clip, Effekte und Übergang (sonst teilen sich Original und Kopie IDs). */
function fresh(c: Clip): Clip {
  const out = { ...c, id: newId() }
  if (out.type === 'media') {
    out.effects = out.effects.map((e) => ({ ...e, id: newId() }))
    if (out.transition) out.transition = { ...out.transition, id: newId() }
  }
  return out
}

function fits(p: Project, track: Track, clips: readonly Clip[]): boolean {
  if (track.locked) return false
  const existing = clipsOnTrack(p, track.id)
  return clips.every((c) => clipFitsTrack(p, c, track) && existing.every((e) => clipEnd(c) <= e.start + EPS || c.start >= clipEnd(e) - EPS))
}

export interface PasteResult {
  project: Project
  /** IDs der eingefügten Clips (zum Auswählen) */
  ids: string[]
}

/** Zwischenablage so einfügen, dass ihr frühester Clip bei `at` beginnt. */
export function pasteClips(p: Project, data: ClipboardData, at: number, preferredTrack?: string): PasteResult {
  let project = p
  // Dateien: vorhandene (gleicher Pfad) wiederverwenden, fehlende mitbringen
  const mediaMap = new Map<string, string>()
  for (const m of data.media) {
    const known = project.media.find((x) => mediaKey(x) === mediaKey(m))
    if (known) mediaMap.set(m.id, known.id)
    else {
      const id = project.media.some((x) => x.id === m.id) ? newId() : m.id
      project = { ...project, media: [...project.media, { ...m, id }] }
      mediaMap.set(m.id, id)
    }
  }
  const offset = snapToFrame(Math.max(0, at), project.settings.fps) - data.start
  const groups = new Map<string, Clip[]>()
  for (const c of data.clips) {
    const moved: Clip = { ...c, start: c.start + offset }
    if (moved.type === 'media') moved.mediaId = mediaMap.get(moved.mediaId) ?? moved.mediaId
    groups.set(c.trackId, [...(groups.get(c.trackId) ?? []), moved])
  }
  const ids: string[] = []
  for (const [origTrack, clips] of groups) {
    const kind = data.trackKinds[origTrack] ?? 'video'
    const own = getTrack(project, origTrack)
    const origIndex = own ? project.tracks.indexOf(own) : 0
    // erst die eigene Spur, dann die nächstgelegenen derselben Art
    const candidates = project.tracks
      .filter((t) => t.kind === kind)
      .sort((a, b) => (a.id === origTrack ? -1 : b.id === origTrack ? 1 : Math.abs(project.tracks.indexOf(a) - origIndex) - Math.abs(project.tracks.indexOf(b) - origIndex)))
    // Rechtsklick: Eine einzelne Spur am angeklickten Ort einfügen, sofern Platz ist.
    const preferred = groups.size === 1 ? candidates.find((t) => t.id === preferredTrack) : undefined
    let target = preferred && fits(project, preferred, clips) ? preferred : candidates.find((t) => fits(project, t, clips))
    if (!target) {
      const added = addTrackWithId(project, kind)
      project = added.project
      target = getTrack(project, added.trackId)!
      if (!fits(project, target, clips)) continue
    }
    const placed = clips.map((c) => fresh({ ...c, trackId: target!.id }))
    project = { ...project, clips: [...project.clips, ...placed] }
    ids.push(...placed.map((c) => c.id))
  }
  return { project: ids.length ? project : p, ids }
}

/** Ausgewählte Clips direkt hinter die Auswahl verdoppeln. */
export function duplicateClips(p: Project, ids: readonly string[]): PasteResult {
  const data = copyClips(p, ids)
  return data ? pasteClips(p, data, data.end) : { project: p, ids: [] }
}
