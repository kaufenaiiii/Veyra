import { newId } from './factory'
import { addClip, addTrackWithId, clipEnd, clipsOnTrack, getClip, getTrack } from './timeline'
import type { Clip, EffectClip, EffectParamValue, EffectRef, Project } from './types'

/**
 * Effekte im Projekt: am Clip (nur dieser Clip) oder als Effekt-Clip auf einer Effekt-Spur
 * (wirkt für seine Dauer auf alle Videos darunter). Reine Funktionen – jede Änderung läuft
 * als Befehl über die History. Gesperrte Spuren bleiben unverändert.
 * Welche Parameter es gibt, weiß nur das Plugin (Manifest) – hier werden Werte nur grob geprüft;
 * die Oberfläche begrenzt sie mit `sanitizeParam`, der Renderer mit `resolveParams`.
 */

/** Höchstens so viele Effekte auf einem Clip. */
export const MAX_CLIP_EFFECTS = 8
/** Standardlänge eines neuen Effekt-Clips (Sekunden), falls das Manifest nichts sagt. */
export const DEFAULT_EFFECT_DURATION = 3

export function createEffectRef(pluginId: string, params: Record<string, EffectParamValue> = {}): EffectRef {
  return { id: newId(), pluginId, enabled: true, params: { ...params } }
}

export function createEffectClip(effect: EffectRef, trackId: string, start: number, duration = DEFAULT_EFFECT_DURATION): EffectClip {
  return { type: 'effect', id: newId(), trackId, start, duration, sourceIn: 0, effect }
}

const locked = (p: Project, c: Clip): boolean => getTrack(p, c.trackId)?.locked ?? true

/** Oberste nicht gesperrte Effekt-Spur, auf der [start, start+duration) frei ist – sonst null. */
export function freeEffectTrack(p: Project, start: number, duration: number): string | null {
  const end = start + duration
  const free = p.tracks.find(
    (t) => t.kind === 'effect' && !t.locked && clipsOnTrack(p, t.id).every((c) => clipEnd(c) <= start + 1e-6 || c.start >= end - 1e-6)
  )
  return free?.id ?? null
}

/**
 * Effekt-Clip einfügen: auf die gewünschte Effekt-Spur (falls frei), sonst die oberste freie,
 * sonst auf eine neue Effekt-Spur – so überdecken sich Effekte nie gegenseitig.
 */
export function insertEffectClip(p: Project, clip: EffectClip): Project {
  const wanted = getTrack(p, clip.trackId)
  const fits = (id: string): boolean =>
    clipsOnTrack(p, id).every((c) => clipEnd(c) <= clip.start + 1e-6 || c.start >= clip.start + clip.duration - 1e-6)
  let trackId = wanted && wanted.kind === 'effect' && !wanted.locked && fits(wanted.id) ? wanted.id : freeEffectTrack(p, clip.start, clip.duration)
  let project = p
  if (!trackId) {
    const added = addTrackWithId(p, 'effect')
    project = added.project
    trackId = added.trackId
  }
  return addClip(project, { ...clip, trackId })
}

/** Kann dieser Clip Effekte tragen? (Videos/Bilder auf Videospuren) */
export function canHaveEffects(p: Project, clip: Clip | undefined): boolean {
  if (!clip || clip.type !== 'media') return false
  const track = getTrack(p, clip.trackId)
  const media = p.media.find((m) => m.id === clip.mediaId)
  return track?.kind === 'video' && !!media && media.kind !== 'audio'
}

/** Effekt an einen Video-/Bild-Clip anhängen (ans Ende der Liste). */
export function addClipEffect(p: Project, clipId: string, effect: EffectRef): Project {
  const clip = getClip(p, clipId)
  if (!clip || clip.type !== 'media' || !canHaveEffects(p, clip) || locked(p, clip) || clip.effects.length >= MAX_CLIP_EFFECTS) return p
  return mapClip(p, clipId, (c) => (c.type === 'media' ? { ...c, effects: [...c.effects, effect] } : c))
}

export function removeClipEffect(p: Project, clipId: string, effectId: string): Project {
  const clip = getClip(p, clipId)
  if (!clip || clip.type !== 'media' || locked(p, clip) || !clip.effects.some((e) => e.id === effectId)) return p
  return mapClip(p, clipId, (c) => (c.type === 'media' ? { ...c, effects: c.effects.filter((e) => e.id !== effectId) } : c))
}

/** Effekt in der Liste eines Clips nach oben (-1) oder unten (+1) schieben. */
export function moveClipEffect(p: Project, clipId: string, effectId: string, dir: -1 | 1): Project {
  const clip = getClip(p, clipId)
  if (!clip || clip.type !== 'media' || locked(p, clip)) return p
  const i = clip.effects.findIndex((e) => e.id === effectId)
  const j = i + dir
  if (i < 0 || j < 0 || j >= clip.effects.length) return p
  const effects = [...clip.effects]
  ;[effects[i], effects[j]] = [effects[j], effects[i]]
  return mapClip(p, clipId, (c) => ({ ...c, effects }) as Clip)
}

export interface EffectPatch {
  enabled?: boolean
  params?: Record<string, EffectParamValue>
  /** anderen Effekt wählen (Parameter werden dann ersetzt, nicht ergänzt) */
  pluginId?: string
}

/**
 * Effekt ändern – egal ob am Clip (effectId aus `clip.effects`) oder ein Effekt-Clip
 * (effectId = `clip.effect.id`). Parameter werden zu den vorhandenen ergänzt.
 */
export function updateEffect(p: Project, clipId: string, effectId: string, patch: EffectPatch): Project {
  const clip = getClip(p, clipId)
  if (!clip || locked(p, clip)) return p
  const apply = (e: EffectRef): EffectRef => {
    const params: Record<string, EffectParamValue> = patch.pluginId && patch.pluginId !== e.pluginId ? {} : { ...e.params }
    for (const [k, v] of Object.entries(patch.params ?? {})) if (isParamValue(v)) params[k] = v
    return { ...e, pluginId: patch.pluginId ?? e.pluginId, enabled: patch.enabled ?? e.enabled, params }
  }
  if (clip.type === 'effect') {
    if (clip.effect.id !== effectId) return p
    return mapClip(p, clipId, () => ({ ...clip, effect: apply(clip.effect) }))
  }
  if (clip.type !== 'media' || !clip.effects.some((e) => e.id === effectId)) return p
  return mapClip(p, clipId, () => ({ ...clip, effects: clip.effects.map((e) => (e.id === effectId ? apply(e) : e)) }))
}

/** Alle Effekte eines Clips entfernen. */
export function clearClipEffects(p: Project, clipId: string): Project {
  const clip = getClip(p, clipId)
  if (!clip || clip.type !== 'media' || locked(p, clip) || !clip.effects.length) return p
  return mapClip(p, clipId, () => ({ ...clip, effects: [] }))
}

function mapClip(p: Project, id: string, f: (c: Clip) => Clip): Project {
  return { ...p, clips: p.clips.map((c) => (c.id === id ? f(c) : c)) }
}

export function isParamValue(v: unknown): v is EffectParamValue {
  return (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'string' || typeof v === 'boolean'
}

/** Effekt aus einer Projektdatei lesen; kaputte Einträge → null. */
export function readEffectRef(raw: unknown): EffectRef | null {
  if (typeof raw !== 'object' || raw === null) return null
  const r = raw as Record<string, unknown>
  if (typeof r['pluginId'] !== 'string' || !/^[a-z0-9-]+$/.test(r['pluginId'])) return null
  const params: Record<string, EffectParamValue> = {}
  const rawParams = r['params']
  if (typeof rawParams === 'object' && rawParams !== null) {
    for (const [k, v] of Object.entries(rawParams)) if (/^[a-z][a-zA-Z0-9]{0,30}$/.test(k) && isParamValue(v)) params[k] = v
  }
  return {
    id: typeof r['id'] === 'string' && r['id'] ? r['id'] : newId(),
    pluginId: r['pluginId'],
    enabled: r['enabled'] !== false,
    params
  }
}
