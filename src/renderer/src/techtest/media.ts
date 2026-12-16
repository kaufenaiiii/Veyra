import {
  ALL_FORMATS,
  CanvasSource,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  StreamTarget,
  UrlSource,
  VideoSampleSink,
  type InputVideoTrack,
  type StreamTargetChunk
} from 'mediabunny'
import { mediaUrl } from '@shared/media-url'
import { GlRenderer } from '../render/gl-renderer'

export interface OpenedMedia {
  path: string
  input: Input
  track: InputVideoTrack
  sink: VideoSampleSink
  duration: number
  width: number
  height: number
  fps: number
  codec: string
  openMs: number
}

/** Öffnet eine Videodatei, ohne sie komplett zu laden (nur die nötigen Bereiche werden gelesen). */
export async function openMedia(path: string): Promise<OpenedMedia> {
  const t0 = performance.now()
  const input = new Input({ source: new UrlSource(mediaUrl(path)), formats: ALL_FORMATS })
  const track = await input.getPrimaryVideoTrack()
  if (!track) throw new Error('Keine Videospur gefunden')
  const duration = await input.computeDuration()
  const stats = await track.computePacketStats(120)
  const sink = new VideoSampleSink(track)
  return {
    path,
    input,
    track,
    sink,
    duration,
    width: track.displayWidth,
    height: track.displayHeight,
    fps: stats.averagePacketRate,
    codec: (await track.getCodecParameterString()) ?? String(track.codec),
    openMs: performance.now() - t0
  }
}

/** Zeigt das Bild an Position t (Sekunden). Gibt die benötigte Zeit in ms zurück. */
export async function showFrameAt(media: OpenedMedia, renderer: GlRenderer, t: number, strength: number): Promise<number> {
  const t0 = performance.now()
  const sample = await media.sink.getSample(t)
  if (sample) {
    const frame = sample.toVideoFrame()
    renderer.draw(frame, strength)
    frame.close()
    sample.close()
  }
  return performance.now() - t0
}

export interface PlaybackStats {
  seconds: number
  presented: number
  dropped: number
  fps: number
  avgDrawMs: number
}

/**
 * Spielt ab Position `from` ab, im Takt der echten Uhr. Zu spät dekodierte Bilder
 * werden übersprungen (gezählt als "dropped"), damit die Vorschau nie hinterherhinkt.
 */
export class Player {
  private stopped = false
  private running: Promise<PlaybackStats> | null = null
  strength = 0
  onTime: (t: number) => void = () => {}

  constructor(
    private media: OpenedMedia,
    private renderer: GlRenderer
  ) {}

  get isPlaying(): boolean {
    return this.running !== null
  }

  play(from: number, maxSeconds = Infinity): Promise<PlaybackStats> {
    this.stopped = false
    this.running = this.loop(from, maxSeconds).finally(() => (this.running = null))
    return this.running
  }

  async stop(): Promise<void> {
    this.stopped = true
    await this.running?.catch(() => undefined)
  }

  private async loop(from: number, maxSeconds: number): Promise<PlaybackStats> {
    const frameDur = 1 / (this.media.fps || 60)
    const end = Math.min(this.media.duration, from + maxSeconds)
    let presented = 0
    let dropped = 0
    let drawMs = 0
    let tStart = -1
    for await (const sample of this.media.sink.samples(from, end)) {
      if (this.stopped) {
        sample.close()
        break
      }
      if (tStart < 0) tStart = performance.now() - (sample.timestamp - from) * 1000
      const due = tStart + (sample.timestamp - from) * 1000
      const wait = due - performance.now()
      if (wait < -frameDur * 1000) {
        dropped++
        sample.close()
        continue
      }
      if (wait > 1) await sleep(wait)
      const d0 = performance.now()
      const frame = sample.toVideoFrame()
      this.renderer.draw(frame, this.strength)
      frame.close()
      drawMs += performance.now() - d0
      presented++
      this.onTime(sample.timestamp)
      sample.close()
    }
    const seconds = tStart < 0 ? 0 : (performance.now() - tStart) / 1000
    return {
      seconds,
      presented,
      dropped,
      fps: seconds > 0 ? presented / seconds : 0,
      avgDrawMs: presented ? drawMs / presented : 0
    }
  }
}

export interface ExportResult {
  path: string
  seconds: number
  frames: number
  realtimeFactor: number
  hardware: boolean | null
}

/**
 * Exportiert einen Bereich über DIESELBE Render-Pipeline wie die Vorschau:
 * Bild dekodieren → WebGL-Shader → WebCodecs-Encoder (AMD-Hardware) → MP4.
 * (Phase-0-Test: nur Bild, ohne Ton.)
 */
export async function exportRange(
  media: OpenedMedia,
  from: number,
  length: number,
  strength: number,
  outPath: string,
  onProgress: (p: number) => void,
  signal?: AbortSignal
): Promise<ExportResult> {
  const t0 = performance.now()
  const canvas = new OffscreenCanvas(1920, 1080)
  const renderer = new GlRenderer(canvas)

  const config: VideoEncoderConfig = {
    codec: 'avc1.640032',
    width: 1920,
    height: 1080,
    bitrate: 12_000_000,
    framerate: media.fps,
    hardwareAcceleration: 'prefer-hardware'
  }
  const hwSupport = await VideoEncoder.isConfigSupported(config).catch(() => null)
  const hardware = hwSupport ? (hwSupport.supported ?? false) : null

  const handle = await window.veyra.fileOpenWrite(outPath)
  const writable = new WritableStream<StreamTargetChunk>({
    write: (chunk) => window.veyra.fileWrite(handle, chunk.position, chunk.data)
  })
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: false }),
    target: new StreamTarget(writable, { chunked: true })
  })
  const source = new CanvasSource(canvas, {
    codec: 'avc',
    quality: QUALITY_HIGH,
    hardwareAcceleration: hardware ? 'prefer-hardware' : 'no-preference',
    keyFrameInterval: 2
  })
  output.addVideoTrack(source, { frameRate: media.fps })
  await output.start()

  let frames = 0
  const frameDur = 1 / (media.fps || 60)
  const totalFrames = Math.round(length / frameDur)
  try {
    for await (const sample of media.sink.samples(from, from + length)) {
      if (frames >= totalFrames) {
        sample.close()
        break
      }
      if (signal?.aborted) {
        sample.close()
        throw new Error('abgebrochen')
      }
      const frame = sample.toVideoFrame()
      renderer.draw(frame, strength)
      frame.close()
      // Festes Bildraster: Bild n liegt bei n / fps. Das erste dekodierte Bild kann knapp VOR
      // `from` beginnen (negativer Zeitstempel) – mit dem Raster ist das egal.
      const ts = frames * frameDur
      sample.close()
      await source.add(ts, frameDur)
      frames++
      if (frames % 30 === 0) onProgress(Math.min(1, ts / length))
    }
    await output.finalize()
  } catch (err) {
    await output.cancel().catch(() => undefined)
    throw err
  } finally {
    await window.veyra.fileClose(handle)
  }
  onProgress(1)
  const seconds = (performance.now() - t0) / 1000
  return { path: outPath, seconds, frames, realtimeFactor: length / seconds, hardware }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
