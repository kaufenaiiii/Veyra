import { ALL_FORMATS, AudioBufferSink, EncodedPacketSink, Input, UrlSource, VideoSampleSink, type InputAudioTrack, type InputVideoTrack, type VideoSample } from 'mediabunny'
import { mediaUrl } from '@shared/media-url'

/**
 * Geöffnete Mediendateien (nur Kopfdaten im Speicher, das Video selbst wird stückweise gelesen).
 * Jede Datei wird nur einmal geöffnet und dann wiederverwendet.
 */
export interface MediaHandle {
  path: string
  input: Input
  video: InputVideoTrack | null
  audio: InputAudioTrack | null
  /** für Einzelbilder (Scrubben) – die Wiedergabe legt sich eigene Sinks an */
  stillSink: VideoSampleSink | null
}

const handles = new Map<string, Promise<MediaHandle>>()
const images = new Map<string, Promise<ImageBitmap>>()

export function openHandle(path: string): Promise<MediaHandle> {
  let p = handles.get(path)
  if (!p) {
    p = (async () => {
      const input = new Input({ source: new UrlSource(mediaUrl(path)), formats: ALL_FORMATS })
      const video = await input.getPrimaryVideoTrack()
      const audio = await input.getPrimaryAudioTrack()
      return { path, input, video, audio, stillSink: video ? new VideoSampleSink(video) : null }
    })()
    p.catch(() => handles.delete(path))
    handles.set(path, p)
  }
  return p
}

/** Zwischenbild zum Aufrichten – eins je Größe, wird für jedes Bild wiederverwendet */
const turnCanvases = new Map<string, OffscreenCanvas>()

/**
 * Videobild aus einem dekodierten Sample, **richtig herum**: Handy-Videos sind oft quer gespeichert
 * und tragen nur eine Dreh-Angabe (z. B. „90° drehen“). Solche Bilder werden hier aufgerichtet,
 * damit Vorschau, Wiedergabe und Export (alle über diese Stelle) sie gleich zeigen. Proxys,
 * Vorschaubilder und Masken macht FFmpeg schon aufrecht – sie haben keine Dreh-Angabe mehr.
 */
export function frameOfSample(sample: VideoSample): VideoFrame {
  const frame = sample.toVideoFrame()
  const r = ((sample.rotation % 360) + 360) % 360
  if (!r) return frame
  const sw = frame.displayWidth
  const sh = frame.displayHeight
  const w = r === 180 ? sw : sh
  const h = r === 180 ? sh : sw
  const key = `${w}x${h}`
  let canvas = turnCanvases.get(key)
  if (!canvas) {
    canvas = new OffscreenCanvas(w, h)
    turnCanvases.set(key, canvas)
  }
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(1, 0, 0, 1, 0, 0)
  ctx.translate(w / 2, h / 2)
  ctx.rotate((r * Math.PI) / 180) // mediabunny: im Uhrzeigersinn, wie canvas
  ctx.drawImage(frame, -sw / 2, -sh / 2, sw, sh)
  const upright = new VideoFrame(canvas, { timestamp: frame.timestamp, duration: frame.duration ?? undefined })
  frame.close()
  return upright
}

export function newVideoSink(h: MediaHandle): VideoSampleSink | null {
  return h.video ? new VideoSampleSink(h.video) : null
}
export function newAudioSink(h: MediaHandle): AudioBufferSink | null {
  return h.audio ? new AudioBufferSink(h.audio) : null
}

// ---------------------------------------------------------------- Vorlesen
/**
 * Bild- bzw. Ton-Verzeichnis einer Datei schon vorab einlesen. Die Video-Bibliothek liest es beim
 * ersten Bild am Stück ein (3-h-Aufnahme: ~130 ms, in denen die Oberfläche steht). Ohne Vorlesen
 * passiert das mitten beim Abspielen, wenn zum ersten Mal ein Clip aus dieser Datei kommt → Ruckler
 * am Schnitt. Deshalb direkt nach Öffnen/Import, eine Datei nach der anderen, jeweils in einem
 * ruhigen Moment (requestIdleCallback).
 */
const warmed = new Set<string>()
const warmQueue: (() => Promise<void>)[] = []
let warming = false

const idle = (): Promise<void> => new Promise((r) => requestIdleCallback(() => r(), { timeout: 1500 }))

export function warmUp(path: string, what: 'video' | 'audio'): void {
  const key = `${what}|${path}`
  if (warmed.has(key)) return
  warmed.add(key)
  warmQueue.push(async () => {
    await idle()
    const h = await openHandle(path)
    const track = what === 'video' ? h.video : h.audio
    if (!track) return
    await idle()
    const t0 = performance.now()
    await new EncodedPacketSink(track).getPacket(0, { metadataOnly: true })
    const ms = performance.now() - t0
    if (ms > 30) window.veyra.log('info', `Vorgelesen (${what === 'video' ? 'Bild' : 'Ton'}-Verzeichnis): ${path.split('\\').pop()} in ${Math.round(ms)} ms`)
  })
  if (!warming) void pumpWarmQueue()
}

async function pumpWarmQueue(): Promise<void> {
  warming = true
  while (warmQueue.length) {
    try {
      await warmQueue.shift()!()
    } catch {
      // Datei fehlt/kaputt – das meldet später die Vorschau
    }
  }
  warming = false
}

const loadedImages = new Map<string, ImageBitmap>()

export function loadImage(path: string): Promise<ImageBitmap> {
  let p = images.get(path)
  if (!p) {
    p = fetch(mediaUrl(path))
      .then((r) => r.blob())
      .then((b) => createImageBitmap(b))
    p.then((bmp) => loadedImages.set(path, bmp)).catch(() => images.delete(path))
    images.set(path, p)
  }
  return p
}

/** Schon geladenes Bild sofort (Wiedergabe); sonst undefined und das Laden beginnt. */
export function peekImage(path: string): ImageBitmap | undefined {
  const bmp = loadedImages.get(path)
  if (!bmp) void loadImage(path).catch(() => undefined)
  return bmp
}
