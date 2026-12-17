import { alignWords, tokenize } from './caption-words'
import { createEmptyProject } from './factory'
import { DEFAULT_TEXT_STYLE, DEFAULT_TRANSFORM, sanitizeHighlight, sanitizeStyle, sanitizeTransform } from './text'
import { MAX_CLIP_EFFECTS, readEffectRef } from './effects'
import { readKeyframes } from './keyframes'
import { sanitizeCutout } from '../matte'
import { sanitizeRamp, sanitizeSpeed } from './speed'
import { readTransitionRef } from './transitions'
import { isTextTrack } from './timeline'
import {
  PROJECT_VERSION,
  type AnimationRef,
  type CaptionHighlight,
  type CaptionWord,
  type Clip,
  type ClipKeyframes,
  type Cutout,
  type EffectRef,
  type MediaItem,
  type Project,
  type SpeedPoint,
  type TextStyle,
  type Track,
  type TrackKind,
  type Transform
} from './types'
import { t } from '../i18n'

/**
 * Projektdatei (.veyra) = JSON:
 * { "format": "veyra-project", "version": 1, "savedAt": "...", "project": { ... } }
 * Medienpfade stehen relativ zur Projektdatei drin (plus der absolute Pfad als Notlösung,
 * falls nur die Projektdatei verschoben wurde).
 */
export const FILE_FORMAT = 'veyra-project'

export interface StoredMedia extends Omit<MediaItem, 'path'> {
  /** relativ zur Projektdatei, z. B. "..\Videos\stream.mp4" */
  path: string
  absolutePath: string
}

export interface ProjectFile {
  format: typeof FILE_FORMAT
  version: number
  savedAt: string
  project: Omit<Project, 'media'> & { media: StoredMedia[] }
}

export interface PathMapper {
  /** absoluter Pfad → relativ zur Projektdatei */
  toRelative(absolute: string): string
  /** relativer Pfad → absolut */
  toAbsolute(relative: string): string
  /** gibt es die Datei? */
  exists(absolute: string): boolean
}

export function serializeProject(p: Project, paths: PathMapper, savedAt = new Date()): string {
  const file: ProjectFile = {
    format: FILE_FORMAT,
    version: PROJECT_VERSION,
    savedAt: savedAt.toISOString(),
    project: {
      ...p,
      version: PROJECT_VERSION,
      media: p.media.map((m) => ({ ...m, path: paths.toRelative(m.path), absolutePath: m.path }))
    }
  }
  return JSON.stringify(file, null, 2)
}

export class ProjectFileError extends Error {}

export interface LoadResult {
  project: Project
  /** Medien, deren Datei nicht gefunden wurde (Pfad wie gespeichert). */
  missing: MediaItem[]
}

/** Liest eine Projektdatei. Wirft ProjectFileError mit verständlichem Text bei kaputten Dateien. */
export function deserializeProject(json: string, paths: PathMapper): LoadResult {
  let raw: unknown
  try {
    raw = JSON.parse(json)
  } catch {
    throw new ProjectFileError(t('Die Projektdatei ist beschädigt (kein gültiges JSON).'))
  }
  if (!isObject(raw) || raw['format'] !== FILE_FORMAT || !isObject(raw['project'])) {
    throw new ProjectFileError(t('Das ist keine Veyra-Projektdatei.'))
  }
  const version = Number(raw['version'])
  if (!Number.isFinite(version)) throw new ProjectFileError(t('Die Projektdatei hat keine Versionsnummer.'))
  if (version > PROJECT_VERSION) {
    throw new ProjectFileError(t('Diese Projektdatei stammt aus einer neueren Veyra-Version. Bitte Veyra aktualisieren.'))
  }
  const data = migrate(raw['project'] as Record<string, unknown>, version)

  // Mit Standardwerten auffüllen, damit fehlende Felder nie zum Absturz führen.
  const base = createEmptyProject()
  const missing: MediaItem[] = []
  const media = asArray(data['media']).filter(isObject).map((m): MediaItem => {
    const rel = String(m['path'] ?? '')
    const abs = String(m['absolutePath'] ?? '')
    const fromRel = rel ? paths.toAbsolute(rel) : ''
    // erst relativ (Projektordner wurde mitverschoben), dann absolut (nur Projektdatei verschoben)
    const path = fromRel && paths.exists(fromRel) ? fromRel : abs && paths.exists(abs) ? abs : fromRel || abs
    const item: MediaItem = {
      id: String(m['id']),
      path,
      name: String(m['name'] ?? ''),
      kind: m['kind'] === 'audio' || m['kind'] === 'image' ? m['kind'] : 'video',
      duration: num(m['duration'], 0),
      width: optNum(m['width']),
      height: optNum(m['height']),
      fps: optNum(m['fps']),
      hasVideo: Boolean(m['hasVideo'] ?? true),
      hasAudio: Boolean(m['hasAudio'] ?? false)
    }
    if (!paths.exists(path)) missing.push(item)
    return item
  })
  const mediaIds = new Set(media.map((m) => m.id))
  const tracks = asArray(data['tracks'])
    .filter(isObject)
    .map(
      (t): Track => ({
        id: String(t['id']),
        kind: TRACK_KINDS.includes(t['kind'] as TrackKind) ? (t['kind'] as TrackKind) : 'video',
        name: String(t['name'] ?? ''),
        muted: Boolean(t['muted']),
        locked: Boolean(t['locked']),
        hidden: Boolean(t['hidden'])
      })
    )
  const trackKind = new Map(tracks.map((t) => [t.id, t.kind]))
  const clips = asArray(data['clips'])
    .filter(isObject)
    .map((c): Clip | null => {
      const common = {
        id: String(c['id']),
        trackId: String(c['trackId']),
        start: num(c['start'], 0),
        duration: num(c['duration'], 1),
        sourceIn: num(c['sourceIn'], 0)
      }
      if (c['type'] === 'text') {
        const text = String(c['text'] ?? '')
        const words = readWords(c['words'], text)
        const highlight = isObject(c['highlight']) ? sanitizeHighlight(c['highlight'] as unknown as CaptionHighlight) : null
        return {
          ...common,
          type: 'text',
          text,
          ...(words ? { words } : {}),
          ...(highlight ? { highlight } : {}),
          style: readStyle(c['style']),
          transform: readTransform(c['transform']),
          ...withKeyframes(c['keyframes']),
          animIn: readAnim(c['animIn']),
          animOut: readAnim(c['animOut']),
          animLoop: readAnim(c['animLoop'])
        }
      }
      if (c['type'] === 'effect') {
        const effect = readEffectRef(c['effect'])
        return effect ? { ...common, type: 'effect', effect } : null
      }
      const transition = readTransitionRef(c['transition'])
      return {
        ...common,
        type: 'media',
        mediaId: String(c['mediaId']),
        volume: num(c['volume'], 1),
        ...(num(c['unmuteVolume'], 0) > 0 ? { unmuteVolume: num(c['unmuteVolume'], 1) } : {}),
        fadeIn: num(c['fadeIn'], 0),
        fadeOut: num(c['fadeOut'], 0),
        ...readSpeed(c['speed'], c['ramp']),
        ...(c['beats'] === true ? { beats: true as const } : {}),
        ...readCutout(c['cutout']),
        transform: readTransform(c['transform']),
        ...withKeyframes(c['keyframes']),
        effects: asArray(c['effects'])
          .map(readEffectRef)
          .filter((e): e is EffectRef => e !== null)
          .slice(0, MAX_CLIP_EFFECTS),
        ...(transition ? { transition } : {})
      }
    })
    // Clips ohne gültige Spur/Medium (oder auf der falschen Spurart) würden später Fehler verursachen
    .filter((c): c is Clip => {
      if (!c) return false
      const kind = trackKind.get(c.trackId)
      if (!kind) return false
      if (c.type === 'text') return isTextTrack(kind)
      if (c.type === 'effect') return kind === 'effect'
      return mediaIds.has(c.mediaId) && (kind === 'video' || kind === 'audio')
    })
  const settings = isObject(data['settings']) ? data['settings'] : {}

  const project: Project = {
    version: PROJECT_VERSION,
    id: String(data['id'] ?? base.id),
    name: String(data['name'] ?? base.name),
    settings: {
      width: num(settings['width'], base.settings.width),
      height: num(settings['height'], base.settings.height),
      fps: num(settings['fps'], base.settings.fps),
      sampleRate: num(settings['sampleRate'], base.settings.sampleRate),
      autoCloseGaps: bool(settings['autoCloseGaps'], base.settings.autoCloseGaps),
      snapping: bool(settings['snapping'], base.settings.snapping),
      ...(settings['matchFirstVideo'] === 'size' || settings['matchFirstVideo'] === 'all' ? { matchFirstVideo: settings['matchFirstVideo'] } : {})
    },
    media,
    tracks: tracks.length ? tracks : base.tracks,
    clips,
    markers: asArray(data['markers'])
      .filter(isObject)
      .map((m) => ({ id: String(m['id']), time: num(m['time'], 0), label: String(m['label'] ?? ''), color: String(m['color'] ?? '#f5b942') })),
    inPoint: data['inPoint'] == null ? null : num(data['inPoint'], 0),
    outPoint: data['outPoint'] == null ? null : num(data['outPoint'], 0)
  }
  return { project, missing }
}

/** Ältere Projektversionen Schritt für Schritt auf den aktuellen Stand bringen. */
export function migrate(data: Record<string, unknown>, fromVersion: number): Record<string, unknown> {
  let d = data
  // 1 → 2: Clips bekommen eine Art ("media"); Text-Clips und Textspuren gab es vorher nicht.
  if (fromVersion < 2) {
    d = { ...d, clips: asArray(d['clips']).map((c) => (isObject(c) ? { type: 'media', ...c } : c)) }
  }
  // 2 → 3: Untertitel-Clips können Wörter mit Zeiten haben (`words`) – ältere Dateien haben keine, nichts zu tun.
  // 3 → 4: Untertitel können eine Hervorhebung haben (`highlight`) – fehlt sie, ist sie aus, nichts zu tun.
  // 4 → 5: Video-/Bild-Clips haben eine Lage (`transform`) – fehlt sie, gilt die Standardlage (bildfüllend wie bisher).
  // 5 → 6: Effekte am Clip (`effects`, fehlt = keine) und Effekt-Clips/-Spuren (gab es vorher nicht) – nichts zu tun.
  // 6 → 7: Übergänge am Clip-Ende (`transition`, fehlt = harter Schnitt) – nichts zu tun.
  return d
}

const TRACK_KINDS: readonly TrackKind[] = ['caption', 'text', 'effect', 'video', 'audio']

function readStyle(v: unknown): TextStyle {
  if (!isObject(v)) return { ...DEFAULT_TEXT_STYLE }
  const d = DEFAULT_TEXT_STYLE
  const obj = (x: unknown): Record<string, unknown> | null => (isObject(x) ? x : null)
  const g = obj(v['gradient'])
  const st = obj(v['stroke'])
  const sh = obj(v['shadow'])
  const bx = obj(v['box'])
  return sanitizeStyle({
    font: typeof v['font'] === 'string' ? v['font'] : d.font,
    weight: num(v['weight'], d.weight),
    italic: bool(v['italic'], d.italic),
    size: num(v['size'], d.size),
    color: String(v['color'] ?? d.color),
    gradient: g ? { color: String(g['color'] ?? '#000000'), angle: num(g['angle'], 90) } : null,
    align: v['align'] as TextStyle['align'],
    lineHeight: num(v['lineHeight'], d.lineHeight),
    letterSpacing: num(v['letterSpacing'], d.letterSpacing),
    uppercase: bool(v['uppercase'], d.uppercase),
    stroke: st ? { color: String(st['color'] ?? '#000000'), width: num(st['width'], 4) } : null,
    shadow: sh ? { color: String(sh['color'] ?? '#000000'), opacity: num(sh['opacity'], 0.5), blur: num(sh['blur'], 8), x: num(sh['x'], 0), y: num(sh['y'], 4) } : null,
    box: bx ? { color: String(bx['color'] ?? '#000000'), opacity: num(bx['opacity'], 0.6), padding: num(bx['padding'], 16), radius: num(bx['radius'], 8) } : null
  })
}

/** Geschwindigkeit nur speichern, wenn ≠ 1; eine gültige Kurve gilt statt der Geschwindigkeit. */
function readCutout(v: unknown): { cutout?: Cutout } {
  const c = sanitizeCutout(v)
  return c ? { cutout: c } : {}
}

function readSpeed(v: unknown, ramp: unknown): { speed?: number; ramp?: SpeedPoint[] } {
  const r = sanitizeRamp(Array.isArray(ramp) ? ramp : null)
  if (r) return { ramp: r }
  const s = v === undefined || v === null ? 1 : sanitizeSpeed(Number(v))
  return s === 1 ? {} : { speed: s }
}

/** Keyframes nur übernehmen, wenn gültige vorhanden sind (sonst fehlt das Feld ganz). */
function withKeyframes(v: unknown): { keyframes?: ClipKeyframes } {
  const keyframes = readKeyframes(v)
  return keyframes ? { keyframes } : {}
}

function readTransform(v: unknown): Transform {
  const d = DEFAULT_TRANSFORM
  if (!isObject(v)) return { ...d }
  return sanitizeTransform({
    x: num(v['x'], d.x),
    y: num(v['y'], d.y),
    scale: num(v['scale'], d.scale),
    rotation: num(v['rotation'], d.rotation),
    opacity: num(v['opacity'], d.opacity)
  })
}

/** Untertitel-Wörter: nur übernehmen, wenn sie zum Text passen (ein Eintrag je Wort). */
function readWords(v: unknown, text: string): CaptionWord[] | undefined {
  if (!Array.isArray(v)) return undefined
  const words = v.filter(isObject).map((w) => ({ text: String(w['text'] ?? ''), start: num(w['start'], 0), end: num(w['end'], 0) }))
  return words.length === tokenize(text).length ? words : alignWords(words, text, { start: 0, end: 0 })
}

function readAnim(v: unknown): AnimationRef | null {
  if (!isObject(v) || typeof v['id'] !== 'string' || !v['id']) return null
  return { id: v['id'], duration: Math.max(0.05, num(v['duration'], 0.5)) }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const asArray = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback)
const optNum = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const bool = (v: unknown, fallback: boolean): boolean => (typeof v === 'boolean' ? v : fallback)
