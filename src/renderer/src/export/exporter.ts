import {
  AudioBufferSource,
  CanvasSource,
  canEncodeAudio,
  MkvOutputFormat,
  MovOutputFormat,
  Mp4OutputFormat,
  Output,
  Quality,
  StreamTarget,
  WebMOutputFormat,
  type AudioBufferSink,
  type AudioCodec,
  type OutputFormat,
  type StreamTargetChunk,
  type VideoCodec,
  type VideoSample,
  type VideoSampleSink
} from 'mediabunny'
import { containerInfo, LOUDNESS_TARGET, PEAK_CEILING_DB, type ContainerId, type ExportRequest, type ExportResult, type VideoCodecId } from '@shared/export'
import { LoudnessMeter, normalizeGain } from '@shared/loudness'
import { gainKeyframes } from '@shared/project/audio'
import { sourceAt } from '@shared/project/speed'
import { clipEnd, getMedia, getTrack } from '@shared/project/timeline'
import type { MediaClip, MediaItem, Project } from '@shared/project/types'
import { clipAudio, type TimelineAudio } from '../render/clip-audio'
import { closeLayers, GlRenderer, type CutoutLayer, type Layer } from '../render/gl-renderer'
import { loadFonts } from '../render/fonts'
import { textSprite } from '../render/text-raster'
import { effectPass, mediaLayer, sourceTimeAt, transitionLayer, visualLayers } from '../preview/frame-source'
import { videoSpan } from '@shared/project/transitions'
import { preloadLuts } from '../render/lut-cache'
import { cutoutLayerOf, ExportMaskLane, matteFilesFor, preloadCutoutImages } from '../preview/mask-source'
import { frameOfSample, loadImage, newAudioSink, newVideoSink, openHandle } from '../preview/media-cache'
import { t } from '../i18n'

/**
 * Export: rendert Bild für Bild über DIESELBE Render-Pipeline wie die Vorschau (GlRenderer),
 * mischt den Ton mit denselben Lautstärke-/Blenden-Kurven wie die Wiedergabe und schreibt MP4.
 * Für beste Qualität werden immer die Originaldateien benutzt (nie Proxys).
 */

export interface ExportIo {
  write(position: number, data: Uint8Array): Promise<void>
  progress(p: number): void
  cancelled(): boolean
}

const AUDIO_CHUNK = 2 // Sekunden Ton pro Mischdurchgang

/** Liefert nacheinander die Bilder eines Clips (fortlaufend dekodiert, kein Springen). */
class ExportVideoLane {
  private iter: AsyncGenerator<VideoSample, void, unknown>
  private cur: VideoSample | null = null
  private next: VideoSample | null = null
  private ended = false

  constructor(sink: VideoSampleSink, from: number, to: number) {
    this.iter = sink.samples(from, to)
  }

  private async pull(): Promise<VideoSample | null> {
    if (this.ended) return null
    const r = await this.iter.next()
    if (r.done) {
      this.ended = true
      return null
    }
    return r.value
  }

  /** Bild für Quellzeit t: das letzte mit Zeitstempel ≤ t (bzw. das erste, falls noch keins passt). */
  async frameAt(t: number): Promise<VideoFrame | null> {
    if (!this.cur) this.cur = await this.pull()
    for (;;) {
      if (!this.next) this.next = await this.pull()
      if (this.next && this.next.timestamp <= t + 1e-6) {
        this.cur?.close()
        this.cur = this.next
        this.next = null
      } else break
    }
    return this.cur ? frameOfSample(this.cur) : null
  }

  close(): void {
    this.cur?.close()
    this.next?.close()
    void this.iter.return(undefined).catch(() => undefined)
  }
}

class ExportImageLane {
  constructor(private bmp: ImageBitmap) {}
  async frameAt(): Promise<VideoFrame> {
    return new VideoFrame(this.bmp, { timestamp: 0 })
  }
  close(): void {}
}

/** Liefert nacheinander die Tonpuffer eines Clips und merkt sich, was noch gebraucht wird. */
class ExportAudioLane {
  private iter: AsyncGenerator<TimelineAudio, void, unknown>
  private pending: TimelineAudio[] = []
  private ended = false

  constructor(
    sink: AudioBufferSink,
    readonly clip: MediaClip,
    from: number
  ) {
    // gleiche Ton-Quelle wie die Wiedergabe (bei Geschwindigkeit ≠ 1 schon zeitgedehnt, Tonhöhe bleibt)
    this.iter = clipAudio(sink, clip, from)
  }

  /** Alle Puffer, die den Bereich [c0, c1) berühren. Danach werden die abgelaufenen verworfen. */
  async buffersFor(c0: number, c1: number): Promise<TimelineAudio[]> {
    while (!this.ended && (this.pending.length === 0 || this.pending[this.pending.length - 1].tl < c1)) {
      const r = await this.iter.next()
      if (r.done) {
        this.ended = true
        break
      }
      this.pending.push(r.value)
    }
    const hit = this.pending.filter((b) => b.tl < c1 && b.tl + b.buffer.duration > c0)
    this.pending = this.pending.filter((b) => b.tl + b.buffer.duration > c1)
    return hit
  }

  close(): void {
    void this.iter.return(undefined).catch(() => undefined)
  }
}

/** Ton-Ausgabe: Abtastrate, Kanäle (1 = Mono: wird beim Mischen zusammengelegt), Gesamt-Verstärkung */
interface MixOut {
  sampleRate: number
  channels: number
  gain: number
}

/** Mischt den Ton von [c0, c1) aller hörbaren Clips (gleiche Kurven wie bei der Wiedergabe). */
async function mixChunk(p: Project, lanes: Map<string, ExportAudioLane>, c0: number, c1: number, out: MixOut): Promise<AudioBuffer> {
  const len = Math.max(1, Math.round((c1 - c0) * out.sampleRate))
  const ctx = new OfflineAudioContext(out.channels, len, out.sampleRate)
  const master = ctx.createGain()
  master.gain.value = out.gain
  master.connect(ctx.destination)
  for (const clip of p.clips) {
    if (clip.type !== 'media') continue
    const end = clipEnd(clip)
    if (end <= c0 || clip.start >= c1) continue
    const track = getTrack(p, clip.trackId)
    const media = getMedia(p, clip.mediaId)
    if (!track || !media || track.muted || !media.hasAudio) continue
    let lane = lanes.get(clip.id)
    if (!lane) {
      const sink = newAudioSink(await openHandle(media.path))
      if (!sink) continue
      lane = new ExportAudioLane(sink, clip, Math.max(c0, clip.start))
      lanes.set(clip.id, lane)
    }
    const gain = ctx.createGain()
    gain.connect(master)
    const kf = gainKeyframes(clip, c0)
    gain.gain.setValueAtTime(kf[0]?.gain ?? 0, Math.max(0, (kf[0]?.t ?? c0) - c0))
    for (const k of kf.slice(1)) gain.gain.linearRampToValueAtTime(k.gain, k.t - c0)

    for (const { buffer, tl } of await lane.buffersFor(c0, c1)) {
      // nur der Teil, der im Chunk UND im Clip liegt
      const a = Math.max(tl, clip.start, c0)
      const b = Math.min(tl + buffer.duration, end, c1)
      if (b - a <= 0) continue
      const node = ctx.createBufferSource()
      node.buffer = buffer
      node.connect(gain)
      node.start(a - c0, a - tl, b - a)
    }
  }
  // Clips, die vorbei sind, freigeben
  for (const [id, lane] of lanes) {
    if (clipEnd(lane.clip) <= c1 || !p.clips.some((c) => c.id === id)) {
      lane.close()
      lanes.delete(id)
    }
  }
  return ctx.startRendering()
}

const CODEC: Record<VideoCodecId, VideoCodec> = { h264: 'avc', h265: 'hevc', av1: 'av1', vp9: 'vp9' }

function outputFormat(c: ContainerId): OutputFormat {
  switch (c) {
    case 'mov':
      return new MovOutputFormat({ fastStart: false })
    case 'mkv':
      return new MkvOutputFormat()
    case 'webm':
      return new WebMOutputFormat()
    default:
      return new Mp4OutputFormat({ fastStart: false })
  }
}

/**
 * „Lautstärke angleichen“: den fertig gemischten Ton einmal ganz durchhören (nur Ton, kein Bild)
 * und die Lautheit messen. Liefert die Verstärkung für den eigentlichen Export.
 */
async function measureLoudness(req: ExportRequest, io: ExportIo, share: number): Promise<{ lufs: number; gainDb: number; gain: number }> {
  const meter = new LoudnessMeter(req.sampleRate, req.channels)
  const lanes = new Map<string, ExportAudioLane>()
  const length = req.end - req.start
  try {
    for (let c0 = 0; c0 < length; c0 += AUDIO_CHUNK) {
      if (io.cancelled()) throw new Error('abgebrochen')
      const buf = await mixChunk(req.project, lanes, req.start + c0, req.start + Math.min(length, c0 + AUDIO_CHUNK), { sampleRate: req.sampleRate, channels: req.channels, gain: 1 })
      meter.push(Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i)))
      io.progress((Math.min(length, c0 + AUDIO_CHUNK) / length) * share)
    }
  } finally {
    for (const l of lanes.values()) l.close()
  }
  const lufs = meter.integrated()
  const gain = normalizeGain(lufs, meter.peak(), LOUDNESS_TARGET, PEAK_CEILING_DB)
  const gainDb = 20 * Math.log10(gain)
  window.veyra.log('info', `Lautstärke angleichen: gemessen ${lufs.toFixed(1)} LUFS, Spitze ${(20 * Math.log10(meter.peak() || 1e-9)).toFixed(1)} dBFS → ${gainDb >= 0 ? '+' : ''}${gainDb.toFixed(1)} dB`)
  return { lufs, gainDb, gain }
}

/**
 * Ein Export-Durchgang. `hardware` = Grafikkarte verwenden (sonst Software-Kodierung mit dem Prozessor).
 * Wirft bei Fehlern – der Aufrufer versucht es dann ggf. mit Software noch einmal.
 */
export async function runExport(req: ExportRequest, io: ExportIo, hardware: boolean): Promise<ExportResult> {
  const t0 = performance.now()
  const { project: p, width, height, fps, start, end } = req
  await loadFonts() // Texte brauchen die mitgelieferten Schriften
  await preloadLuts(p) // LUT-Dateien der Effekte vorher laden, sonst wären die ersten Bilder ohne Look
  await preloadCutoutImages(p) // Hintergrund-Bilder fürs Freistellen ebenso

  const audioCodec: AudioCodec = containerInfo(req.container).audio
  const audioQuality = new Quality({ bitrate: req.audioBitrate })
  if (!(await canEncodeAudio(audioCodec, { numberOfChannels: req.channels, sampleRate: req.sampleRate, quality: audioQuality })))
    throw new Error(t('Ton {codec} mit {kbps} kbit/s, {hz} Hz kann dieser PC nicht erzeugen', { codec: audioCodec.toUpperCase(), kbps: req.audioBitrate / 1000, hz: req.sampleRate }))

  // Lautstärke angleichen: erst messen (≈ 10 % des Balkens), dann mit dieser Verstärkung exportieren
  const share = req.normalize ? 0.1 : 0
  const loud = req.normalize ? await measureLoudness(req, io, share) : null
  const mixOut: MixOut = { sampleRate: req.sampleRate, channels: req.channels, gain: loud?.gain ?? 1 }

  const canvas = new OffscreenCanvas(width, height)
  const renderer = new GlRenderer(canvas)
  const writable = new WritableStream<StreamTargetChunk>({ write: (chunk) => io.write(chunk.position, chunk.data) })
  const output = new Output({ format: outputFormat(req.container), target: new StreamTarget(writable, { chunked: true }) })

  let encoderError: unknown = null
  const video = new CanvasSource(canvas, {
    codec: CODEC[req.codec],
    // Achtung: nur eine Zahl wäre eine Qualitätsstufe, keine Bitrate. Konstante Bitrate, damit auch
    // schnelle Spielszenen die volle Qualität bekommen (der AMD-Encoder spart bei "variabel" stark).
    quality: new Quality({ bitrate: req.videoBitrate, bitrateMode: 'constant' }),
    hardwareAcceleration: hardware ? 'prefer-hardware' : 'prefer-software',
    keyFrameInterval: 2,
    latencyMode: 'quality'
  })
  const audio = new AudioBufferSource({ codec: audioCodec, quality: audioQuality })
  output.addVideoTrack(video, { frameRate: fps })
  output.addAudioTrack(audio)
  await output.start()

  const videoLanes = new Map<string, ExportVideoLane | ExportImageLane>()
  /** Masken fürs Freistellen je Clip (null = Clip hat keine fertigen Masken → normal zeichnen) */
  const maskLanes = new Map<string, ExportMaskLane | null>()
  const audioLanes = new Map<string, ExportAudioLane>()
  const total = Math.max(1, Math.round((end - start) * fps))
  const frameDur = 1 / fps
  let audioDone = 0 // Sekunden ab Exportbeginn, bis zu denen Ton fertig ist
  const length = total * frameDur

  /** Bild eines Clips zur Timeline-Zeit t (Lane wird beim ersten Mal angelegt; bei Übergängen auch vor/nach dem Clip). */
  async function frameOf(clip: MediaClip, media: MediaItem, t: number): Promise<VideoFrame | null> {
    let lane = videoLanes.get(clip.id)
    if (!lane) {
      if (media.kind === 'image') lane = new ExportImageLane(await loadImage(media.path))
      else {
        const sink = newVideoSink(await openHandle(media.path))
        if (!sink) return null
        const span = videoSpan(p, clip)
        lane = new ExportVideoLane(sink, sourceTimeAt(clip, media, t), sourceAt(clip, span.to))
      }
      videoLanes.set(clip.id, lane)
    }
    return lane.frameAt(sourceTimeAt(clip, media, t))
  }

  /** Freistellen: Maske + Einstellungen eines Clips zur Timeline-Zeit t (null = ohne Freistellen zeichnen). */
  async function cutoutOf(clip: MediaClip, media: MediaItem, t: number): Promise<CutoutLayer | null> {
    if (!clip.cutout) return null
    let lane = maskLanes.get(clip.id)
    if (lane === undefined) {
      const files = await matteFilesFor(media.path, clip.cutout.model)
      lane = files ? new ExportMaskLane(files, media.kind === 'image', sourceTimeAt(clip, media, t), sourceAt(clip, videoSpan(p, clip).to)) : null
      maskLanes.set(clip.id, lane)
    }
    const mask = lane ? await lane.frameAt(sourceTimeAt(clip, media, t)) : null
    return mask ? cutoutLayerOf(p, clip, mask) : null
  }

  /** Bilder aller sichtbaren Ebenen für Bild n (von unten nach oben); Ebenen werden parallel dekodiert. */
  async function framesFor(n: number): Promise<Layer[]> {
    const d0 = performance.now()
    try {
      return await framesForInner(n)
    } finally {
      decodeBusy += performance.now() - d0
    }
  }
  let decodeBusy = 0
  async function framesForInner(n: number): Promise<Layer[]> {
    const t = start + n * frameDur
    const layers = visualLayers(p, t)
    // Lanes von Clips, die nicht mehr sichtbar sind, freigeben
    const visible = new Set(layers.flatMap((l) => (l.kind === 'transition' ? [l.tr.from.id, l.tr.to.id] : [l.clip.id])))
    for (const [id, lane] of videoLanes) {
      if (!visible.has(id)) {
        lane.close()
        videoLanes.delete(id)
      }
    }
    for (const [id, lane] of maskLanes) {
      if (!visible.has(id)) {
        lane?.close()
        maskLanes.delete(id)
      }
    }
    const frames = await Promise.all(
      layers.map(async (layer): Promise<Layer | null> => {
        if (layer.kind === 'text') return textSprite(layer.clip, width, height, t, layer.caption)
        if (layer.kind === 'effect') return effectPass(layer.clip, t)
        if (layer.kind === 'transition') {
          const [a, b, ca, cb] = await Promise.all([
            frameOf(layer.tr.from, layer.fromMedia, t),
            frameOf(layer.tr.to, layer.toMedia, t),
            cutoutOf(layer.tr.from, layer.fromMedia, t),
            cutoutOf(layer.tr.to, layer.toMedia, t)
          ])
          const tl = a && b ? transitionLayer(layer.tr, a, b, t, [ca, cb]) : null
          if (!tl) {
            a?.close()
            b?.close()
            ca?.mask.close()
            cb?.mask.close()
          }
          return tl
        }
        const [frame, cut] = await Promise.all([frameOf(layer.clip, layer.media, t), cutoutOf(layer.clip, layer.media, t)])
        if (!frame) cut?.mask.close()
        return frame ? mediaLayer(layer.clip, frame, t, cut) : null
      })
    )
    return frames.filter((f): f is Layer => f !== null)
  }

  // Zeitmessung (landet im Log): wo verbringt der Export seine Zeit?
  const ms = { waitDecode: 0, draw: 0, waitEncode: 0, audio: 0 }
  let mark = performance.now()
  const lap = (k: keyof typeof ms): void => {
    const now = performance.now()
    ms[k] += now - mark
    mark = now
  }

  let pending: Promise<Layer[]> = framesFor(0)
  try {
    for (let n = 0; n < total; n++) {
      if (io.cancelled()) throw new Error('abgebrochen')

      // ---- Bild zeichnen und an den Encoder geben (das Bild wird dabei sofort abgegriffen) …
      const frames = await pending
      lap('waitDecode')
      renderer.drawLayers(frames)
      closeLayers(frames)
      const added = video.add(n * frameDur, frameDur)
      lap('draw')
      // … und währenddessen schon das nächste Bild dekodieren
      if (n + 1 < total) {
        pending = framesFor(n + 1)
        pending.catch(() => undefined)
      }
      await added
      lap('waitEncode')

      // ---- Ton: immer etwas vor dem Bild herlaufen lassen (der Muxer braucht beides)
      while (audioDone < length && audioDone < (n + 1) * frameDur + 1) {
        const c0 = audioDone
        const c1 = Math.min(length, audioDone + AUDIO_CHUNK)
        await audio.add(await mixChunk(p, audioLanes, start + c0, start + c1, mixOut))
        audioDone = c1
      }
      lap('audio')

      if (n % 15 === 0) io.progress(share + (n / total) * (1 - share))
    }
    await output.finalize()
    const f = (x: number): string => `${(x / 1000).toFixed(1)} s`
    window.veyra.log(
      'info',
      `Export-Zeiten: warten auf Dekodieren ${f(ms.waitDecode)}, Zeichnen ${f(ms.draw)}, warten auf Encoder ${f(ms.waitEncode)}, Ton ${f(ms.audio)}, gesamt ${f(performance.now() - t0)} (Dekodierer beschäftigt ${f(decodeBusy)})`
    )
  } catch (err) {
    encoderError = err
    await output.cancel().catch(() => undefined)
    throw err
  } finally {
    // ein schon vorbereitetes Bild freigeben (doppeltes close() schadet nicht)
    await pending.then(closeLayers).catch(() => undefined)
    for (const l of videoLanes.values()) l.close()
    for (const l of maskLanes.values()) l?.close()
    for (const l of audioLanes.values()) l.close()
    if (encoderError) window.veyra.log('warn', `Export-Durchgang (${hardware ? 'Hardware' : 'Software'}) abgebrochen: ${String(encoderError)}`)
  }
  io.progress(1)
  return {
    frames: total,
    seconds: (performance.now() - t0) / 1000,
    hardware,
    audioCodec,
    ...(loud ? { loudness: { lufs: loud.lufs, gainDb: loud.gainDb } } : {})
  }
}
