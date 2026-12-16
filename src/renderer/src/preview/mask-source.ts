import type { VideoSample } from 'mediabunny'
import { hexToRgb } from '@shared/effects/effect-plugin'
import type { MatteFiles } from '@shared/ipc'
import { cutoutBlurPx, cutoutEdgePx, cutoutLook, maskFrameAt } from '@shared/matte'
import { getMedia } from '@shared/project/timeline'
import type { CutoutModel, MediaClip, MediaItem, Project } from '@shared/project/types'
import type { CutoutLayer } from '../render/gl-renderer'
import { loadImage, newVideoSink, openHandle, peekImage } from './media-cache'

/**
 * Masken fürs Freistellen beim Zeichnen (Vorschau, Wiedergabe, Export – gleicher Code):
 * Verzeichnis der fertigen Masken je Datei + Modell (vom Hauptprozess, neu geladen, sobald ein
 * Freistell-Job fertig ist) und die Masken-Bilder selbst (Graustufen-Videos bzw. PNG bei Bildern).
 * Wo es (noch) keine Maske gibt, wird der Clip ganz normal gezeichnet.
 */

// ---------------------------------------------------------------- Verzeichnisse

interface Entry {
  promise: Promise<MatteFiles | null>
  value?: MatteFiles | null
}
const indexes = new Map<string, Entry>()
const listeners = new Set<() => void>()
let version = 0
const keyOf = (path: string, model: CutoutModel): string => `${model}|${path}`

function changed(): void {
  version++
  for (const l of listeners) l()
}

export function matteFilesFor(path: string, model: CutoutModel): Promise<MatteFiles | null> {
  const k = keyOf(path, model)
  const known = indexes.get(k)
  if (known) return known.promise
  const entry: Entry = { promise: window.veyra.matteGet(path, model).catch(() => null) }
  indexes.set(k, entry)
  void entry.promise.then((v) => {
    entry.value = v
    if (indexes.get(k) === entry) changed()
  })
  return entry.promise
}

/** Verzeichnis sofort (Wiedergabe): undefined = wird noch geladen (das Laden beginnt). */
export function peekMatteFiles(path: string, model: CutoutModel): MatteFiles | null | undefined {
  const e = indexes.get(keyOf(path, model))
  if (!e) {
    void matteFilesFor(path, model)
    return undefined
  }
  return e.value
}

/** Zähler, der sich ändert, sobald neue Masken da sind (Standbild neu zeichnen). */
export const masksVersion = (): number => version
export function subscribeMasks(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

window.veyra.onMatteReady((path, model) => {
  const k = keyOf(path, model)
  const old = indexes.get(k)
  indexes.delete(k)
  void matteFilesFor(path, model)
  // bis das neue Verzeichnis da ist, gilt das alte (Wiedergabe soll nicht kurz hängen)
  const fresh = indexes.get(k)
  if (fresh && fresh.value === undefined && old?.value !== undefined) fresh.value = old.value
})

/** Zwischenspeicher der Masken wurde geleert → alles vergessen und neu nachsehen. */
export function forgetMasks(): void {
  indexes.clear()
  for (const f of stills.values()) f.close()
  stills.clear()
  changed()
}

/** Kurzer Text, der sich ändert, wenn neue Masken-Stücke dazukommen (für Lane-Schlüssel). */
export const filesStamp = (f: MatteFiles | null | undefined): string => (f ? f.index.segments.map((s) => `${s.from}:${s.frames}`).join(',') : String(f))

const segPath = (f: MatteFiles, file: string): string => `${f.dir}\\${file}`

// ---------------------------------------------------------------- Einstellungen → Zeichen-Ebene

/** Hintergrund-Bild eines Clips laden (vor Standbild/Export, damit das erste Bild schon stimmt). */
export async function preloadCutoutImage(p: Project, clip: MediaClip): Promise<void> {
  const id = clip.cutout?.bg === 'image' ? clip.cutout.imageId : undefined
  const m = id ? getMedia(p, id) : undefined
  if (m?.kind === 'image') await loadImage(m.path).catch(() => undefined)
}

export async function preloadCutoutImages(p: Project): Promise<void> {
  await Promise.all(p.clips.map((c) => (c.type === 'media' && c.cutout ? preloadCutoutImage(p, c) : undefined)))
}

/** Maske + Einstellungen des Clips als Zeichen-Ebene (die Maske gehört danach der Ebene). */
export function cutoutLayerOf(p: Project, clip: MediaClip, mask: VideoFrame): CutoutLayer {
  const look = cutoutLook(clip.cutout!)
  const imgMedia = look.bg === 'image' && look.imageId ? getMedia(p, look.imageId) : undefined
  const image = imgMedia?.kind === 'image' ? peekImage(imgMedia.path) : undefined
  return {
    mask,
    // Bild fehlt (noch nicht gewählt/geladen) → durchsichtig
    bg: look.bg === 'image' && !image ? 'none' : look.bg,
    color: hexToRgb(look.color),
    blurPx: cutoutBlurPx(look.blur),
    edgePx: cutoutEdgePx(look.edge),
    image
  }
}

// ---------------------------------------------------------------- Einzelbild (Standbild, Scrubben)

const STILL_CACHE = 6
const stills = new Map<string, VideoFrame>()

/** Maske eines Clips zur Datei-Zeit src (null = keine Maske dort). Der Aufrufer schließt das Bild. */
export async function maskStill(clip: MediaClip, media: MediaItem, src: number): Promise<VideoFrame | null> {
  if (!clip.cutout) return null
  const files = await matteFilesFor(media.path, clip.cutout.model)
  if (!files) return null
  if (media.kind === 'image') {
    const seg = files.index.segments.find((s) => s.frames > 0)
    return seg ? new VideoFrame(await loadImage(segPath(files, seg.file)), { timestamp: 0 }) : null
  }
  const hit = maskFrameAt(files.index, src)
  if (!hit) return null
  const key = `${files.dir}|${hit.segment.file}|${hit.frame}`
  const known = stills.get(key)
  if (known) {
    stills.delete(key)
    stills.set(key, known)
    return known.clone()
  }
  const h = await openHandle(segPath(files, hit.segment.file))
  const sample = await h.stillSink?.getSample((hit.frame + 0.25) / files.index.rate)
  if (!sample) return null
  const frame = sample.toVideoFrame()
  sample.close()
  stills.set(key, frame)
  while (stills.size > STILL_CACHE) {
    const [oldKey, old] = stills.entries().next().value!
    stills.delete(oldKey)
    old.close()
  }
  return frame.clone()
}

// ---------------------------------------------------------------- der Reihe nach (Wiedergabe, Export)

interface MaskSample {
  /** Datei-Zeit, zu der die Maske gehört */
  t: number
  sample: VideoSample
}

/** Masken-Bilder für Datei-Zeit from…to, über Stücke hinweg (Lücken ohne Maske werden übersprungen). */
async function* maskSamples(files: MatteFiles, from: number, to: number): AsyncGenerator<MaskSample> {
  const r = files.index.rate
  for (const seg of files.index.segments) {
    if (seg.frames <= 0 || seg.to + 1 / r < from || seg.from - 1 / r > to) continue
    const sink = newVideoSink(await openHandle(segPath(files, seg.file)))
    if (!sink) continue
    const a = Math.max(0, from - seg.from - 1 / r)
    const b = Math.min(seg.frames / r, to - seg.from + 1 / r)
    if (b <= a) continue
    for await (const s of sink.samples(a, b)) yield { t: seg.from + s.timestamp, sample: s }
  }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export interface MaskLaneLike {
  readonly key: string
  readonly ready: Promise<void>
  /** Maske für Datei-Zeit src: Bild, 'none' (dort gibt es keine Maske → normal zeichnen) oder null (noch nicht da) */
  frameAt(src: number): VideoFrame | 'none' | null
  close(): void
}

/** Wiedergabe: Masken eines Video-Clips im Voraus dekodieren (wie die Bild-Lane, höchstens 8 auf Vorrat). */
export class MaskLane implements MaskLaneLike {
  private queue: MaskSample[] = []
  private current: MaskSample | null = null
  private frame: VideoFrame | null = null
  private closed = false
  readonly ready: Promise<void>
  private markReady!: () => void

  constructor(
    private files: MatteFiles,
    from: number,
    to: number,
    readonly key: string
  ) {
    this.ready = new Promise((r) => (this.markReady = r))
    void this.pump(from, to)
  }

  private async pump(from: number, to: number): Promise<void> {
    try {
      for await (const m of maskSamples(this.files, from, to)) {
        if (this.closed) {
          m.sample.close()
          break
        }
        this.queue.push(m)
        this.markReady()
        while (this.queue.length >= 8 && !this.closed) await sleep(4)
      }
    } catch (err) {
      if (!this.closed) window.veyra.log('error', `Wiedergabe (Maske): ${String(err)}`)
    }
    this.markReady()
  }

  frameAt(src: number): VideoFrame | 'none' | null {
    if (!maskFrameAt(this.files.index, src)) return 'none'
    const lim = src + 0.5 / this.files.index.rate + 1e-4
    let changed = false
    while (this.queue.length && this.queue[0].t <= lim) {
      this.current?.sample.close()
      this.current = this.queue.shift()!
      changed = true
    }
    if (changed) {
      this.frame?.close()
      this.frame = this.current ? this.current.sample.toVideoFrame() : null
    }
    return this.frame
  }

  close(): void {
    this.closed = true
    for (const m of this.queue) m.sample.close()
    this.queue = []
    this.current?.sample.close()
    this.frame?.close()
    this.current = null
    this.frame = null
  }
}

/** Wiedergabe: Maske eines Bild-Clips (ein PNG). */
export class ImageMaskLane implements MaskLaneLike {
  private frame: VideoFrame | null = null
  private closed = false
  readonly ready: Promise<void>
  constructor(files: MatteFiles, readonly key: string) {
    const seg = files.index.segments.find((s) => s.frames > 0)
    this.ready = seg
      ? loadImage(segPath(files, seg.file))
          .then((bmp) => {
            if (!this.closed) this.frame = new VideoFrame(bmp, { timestamp: 0 })
          })
          .catch((err) => window.veyra.log('error', `Wiedergabe (Maske): ${String(err)}`))
      : Promise.resolve()
  }
  frameAt(): VideoFrame | 'none' | null {
    return this.frame ?? 'none'
  }
  close(): void {
    this.closed = true
    this.frame?.close()
  }
}

/** Export: Masken der Reihe nach; jedes gelieferte Bild gehört dem Aufrufer. */
export class ExportMaskLane {
  private iter: AsyncGenerator<MaskSample>
  private cur: MaskSample | null = null
  private next: MaskSample | null = null
  private ended = false
  private image: Promise<ImageBitmap | null> | null = null

  constructor(
    private files: MatteFiles,
    image: boolean,
    from: number,
    to: number
  ) {
    this.iter = maskSamples(files, from, to)
    if (image) {
      const seg = files.index.segments.find((s) => s.frames > 0)
      this.image = seg ? loadImage(segPath(files, seg.file)).catch(() => null) : Promise.resolve(null)
    }
  }

  private async pull(): Promise<MaskSample | null> {
    if (this.ended) return null
    const r = await this.iter.next()
    if (r.done) {
      this.ended = true
      return null
    }
    return r.value
  }

  async frameAt(src: number): Promise<VideoFrame | null> {
    if (this.image) {
      const bmp = await this.image
      return bmp ? new VideoFrame(bmp, { timestamp: 0 }) : null
    }
    if (!maskFrameAt(this.files.index, src)) return null
    const lim = src + 0.5 / this.files.index.rate + 1e-6
    if (!this.cur) this.cur = await this.pull()
    for (;;) {
      if (!this.next) this.next = await this.pull()
      if (this.next && this.next.t <= lim) {
        this.cur?.sample.close()
        this.cur = this.next
        this.next = null
      } else break
    }
    return this.cur && this.cur.t <= lim ? this.cur.sample.toVideoFrame() : null
  }

  close(): void {
    this.cur?.sample.close()
    this.next?.sample.close()
    void this.iter.return(undefined).catch(() => undefined)
  }
}
