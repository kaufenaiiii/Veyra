import { transformAt } from '@shared/project/keyframes'
import { sourceAt } from '@shared/project/speed'
import { clipsAt, getMedia, isTextTrack } from '@shared/project/timeline'
import { transitionAt, type ActiveTransition } from '@shared/project/transitions'
import type { EffectClip, MediaClip, MediaItem, Project, TextClip } from '@shared/project/types'
import { clipEffectUses, effectClipUses } from '../render/effects'
import type { CutoutLayer, EffectPass, Layer, MediaLayer, TransitionLayer } from '../render/gl-renderer'
import { transitionUse } from '../render/transitions'
import { textSprite } from '../render/text-raster'
import { cutoutLayerOf, maskStill, preloadCutoutImage } from './mask-source'
import { frameOfSample, loadImage, openHandle } from './media-cache'

export type VisualLayer =
  | { kind: 'media'; clip: MediaClip; media: MediaItem }
  /** caption = liegt auf der Untertitel-Spur (wird bei Bedarf schmaler gezeichnet) */
  | { kind: 'text'; clip: TextClip; caption: boolean }
  | { kind: 'effect'; clip: EffectClip }
  /** Übergang auf einer Videospur: beide Clips liefern gleichzeitig Bilder */
  | { kind: 'transition'; tr: ActiveTransition; fromMedia: MediaItem; toMedia: MediaItem }

/**
 * Sichtbare Clips am Zeitpunkt t, von UNTEN nach OBEN (in dieser Reihenfolge wird gezeichnet):
 * Videospuren, darüber Effekt-Clips (wirken auf alle Videos darunter), Text, ganz oben Untertitel.
 * Ausgeblendete Spuren und ausgeschaltete Effekte fehlen. Läuft auf einer Videospur gerade ein
 * Übergang, kommt statt des Clips eine Übergangs-Ebene mit beiden Clips.
 */
export function visualLayers(p: Project, t: number): VisualLayer[] {
  const under = clipsAt(p, t)
  const out: VisualLayer[] = []
  // tracks: oben → unten angezeigt; gezeichnet wird von der untersten Spur nach oben
  for (const track of [...p.tracks].reverse()) {
    if (track.kind === 'audio' || track.hidden) continue
    if (track.kind === 'video') {
      const tr = transitionAt(p, track.id, t)
      const fromMedia = tr && getMedia(p, tr.from.mediaId)
      const toMedia = tr && getMedia(p, tr.to.mediaId)
      if (tr && fromMedia && toMedia && transitionUse(tr, t)) {
        out.push({ kind: 'transition', tr, fromMedia, toMedia })
        continue
      }
    }
    const clip = under.find((c) => c.trackId === track.id)
    if (!clip) continue
    if (clip.type === 'text') {
      if (isTextTrack(track.kind)) out.push({ kind: 'text', clip, caption: track.kind === 'caption' })
      continue
    }
    if (clip.type === 'effect') {
      if (track.kind === 'effect' && clip.effect.enabled) out.push({ kind: 'effect', clip })
      continue
    }
    const media = getMedia(p, clip.mediaId)
    if (track.kind === 'video' && media && media.kind !== 'audio') out.push({ kind: 'media', clip, media })
  }
  return out
}

/** Video-/Bildebene eines Clips mit Lage, eigenen Effekten und ggf. Freistellen (Wiedergabe, Standbild und Export gleich). */
export function mediaLayer(clip: MediaClip, frame: VideoFrame, t: number, cutout?: CutoutLayer | null): MediaLayer {
  const effects = clip.effects.length ? clipEffectUses(clip, t) : []
  const layer: MediaLayer = { frame, transform: transformAt(clip, t) }
  if (effects.length) layer.effects = effects
  if (cutout) layer.cutout = cutout
  return layer
}

/** Übergangs-Ebene aus den Bildern beider Clips (null = Plugin fehlt; dann schließt der Aufrufer die Bilder). */
export function transitionLayer(
  tr: ActiveTransition,
  fromFrame: VideoFrame,
  toFrame: VideoFrame,
  t: number,
  cuts: [CutoutLayer | null, CutoutLayer | null] = [null, null]
): TransitionLayer | null {
  const use = transitionUse(tr, t)
  return use ? { transition: true, from: mediaLayer(tr.from, fromFrame, t, cuts[0]), to: mediaLayer(tr.to, toFrame, t, cuts[1]), use } : null
}

/**
 * Stelle in der Datei, die ein Clip zur Timeline-Zeit t zeigt. Während eines Übergangs kann das
 * vor seinem Anfang oder hinter seinem Ende liegen; fehlt dort Material, bleibt das erste/letzte Bild stehen.
 */
export function sourceTimeAt(clip: MediaClip, media: MediaItem, t: number): number {
  const x = sourceAt(clip, t)
  return media.kind === 'video' && media.duration > 0 ? Math.min(Math.max(0, x), media.duration - 0.001) : Math.max(0, x)
}

/** Effekt-Clip als Effekt auf alles darunter (null = kein bekannter Effekt). */
export function effectPass(clip: EffectClip, t: number): EffectPass | null {
  const effects = effectClipUses(clip, t)
  return effects.length ? { pass: true, effects } : null
}

/**
 * Zuletzt dekodierte Standbilder (Datei + Zeitpunkt). Beim Verschieben/Skalieren im Vorschaubild
 * ändert sich nur die Lage – dann wird das Bild nicht jedes Mal neu dekodiert (sonst ~150 ms je Bewegung).
 * Ausgegeben werden Kopien (`clone`), die der Aufrufer wie gewohnt schließt.
 */
const STILL_CACHE_SIZE = 6
const stills = new Map<string, VideoFrame>()

async function stillFrame(path: string, time: number): Promise<VideoFrame | null> {
  const key = `${path}|${time.toFixed(6)}`
  const hit = stills.get(key)
  if (hit) {
    stills.delete(key) // ans Ende = zuletzt benutzt
    stills.set(key, hit)
    return hit.clone()
  }
  const h = await openHandle(path)
  const sample = await h.stillSink?.getSample(time)
  if (!sample) return null
  const frame = frameOfSample(sample)
  sample.close()
  stills.set(key, frame)
  while (stills.size > STILL_CACHE_SIZE) {
    const [oldKey, old] = stills.entries().next().value!
    stills.delete(oldKey)
    old.close()
  }
  return frame.clone()
}

/**
 * Alle Ebenen am Zeitpunkt t (für Scrubben/Standbild), in Projektgröße.
 * Der Aufrufer muss die Videobilder freigeben (`closeLayers`).
 */
export async function framesAt(p: Project, t: number, proxyFor: (path: string) => string | null): Promise<Layer[]> {
  const { width, height } = p.settings
  const layers = await Promise.all(
    visualLayers(p, t).map(async (l): Promise<Layer | null> => {
      if (l.kind === 'text') return textSprite(l.clip, width, height, t, l.caption)
      if (l.kind === 'effect') return effectPass(l.clip, t)
      const frameOf = async (clip: MediaClip, media: MediaItem): Promise<VideoFrame | null> =>
        media.kind === 'image'
          ? new VideoFrame(await loadImage(media.path), { timestamp: 0 })
          : stillFrame(proxyFor(media.path) ?? media.path, sourceTimeAt(clip, media, t))
      const cutOf = async (clip: MediaClip, media: MediaItem): Promise<CutoutLayer | null> => {
        if (!clip.cutout) return null
        const [mask] = await Promise.all([maskStill(clip, media, sourceTimeAt(clip, media, t)), preloadCutoutImage(p, clip)])
        return mask ? cutoutLayerOf(p, clip, mask) : null
      }
      if (l.kind === 'transition') {
        const [a, b, ca, cb] = await Promise.all([frameOf(l.tr.from, l.fromMedia), frameOf(l.tr.to, l.toMedia), cutOf(l.tr.from, l.fromMedia), cutOf(l.tr.to, l.toMedia)])
        const layer = a && b ? transitionLayer(l.tr, a, b, t, [ca, cb]) : null
        if (!layer) {
          a?.close()
          b?.close()
          ca?.mask.close()
          cb?.mask.close()
        }
        return layer
      }
      const [frame, cut] = await Promise.all([frameOf(l.clip, l.media), cutOf(l.clip, l.media)])
      if (!frame) cut?.mask.close()
      return frame ? mediaLayer(l.clip, frame, t, cut) : null
    })
  )
  return layers.filter((f): f is Layer => f !== null)
}
