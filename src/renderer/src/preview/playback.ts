import type { AudioBufferSink, VideoSample, VideoSampleSink } from 'mediabunny'
import { gainKeyframes } from '@shared/project/audio'
import { clipEnd, getMedia, getTrack, projectDuration } from '@shared/project/timeline'
import { clipSpeed, maxSpeedOf, sourceAt, speedAt } from '@shared/project/speed'
import { MAX_TRANSITION_DURATION, videoSpan } from '@shared/project/transitions'
import type { MediaClip, MediaItem, Project, Track } from '@shared/project/types'
import type { CutoutLayer, GlRenderer, Layer } from '../render/gl-renderer'
import { clipAudio } from '../render/clip-audio'
import { textSprite } from '../render/text-raster'
import { effectPass, mediaLayer, sourceTimeAt, transitionLayer, visualLayers } from './frame-source'
import { cutoutLayerOf, filesStamp, ImageMaskLane, MaskLane, peekMatteFiles, type MaskLaneLike } from './mask-source'
import { frameOfSample, loadImage, newAudioSink, newVideoSink, openHandle } from './media-cache'

/**
 * Wiedergabe-Engine.
 * - Der TON ist der Taktgeber (AudioContext-Uhr), das Bild richtet sich danach → bleibt synchron.
 * - Jeder sichtbare Clip bekommt eine "Spur-Leitung" (Lane), die ein paar Bilder vorausdekodiert.
 * - Ton wird stückweise dekodiert und ~2 s im Voraus eingeplant, mit Lautstärke + Blenden.
 * - Beim Start wird gewartet, bis die ersten Bilder fertig sind → sauberer Start ohne Schwarzbild.
 * - Änderungen am Projekt während der Wiedergabe (z. B. Lautstärke) werden eingearbeitet,
 *   ohne alles neu zu starten: nur betroffene Lanes werden ersetzt.
 * - Bei Geschwindigkeit ≠ 1 (J/L mehrfach) wird nur der Abspielkopf bewegt und das Standbild
 *   nachgeführt (ohne Ton) – einfacher und für schnelles Durchsuchen ausreichend.
 */

const LOOKAHEAD_VIDEO = 1.0 // s: Lanes so früh anlegen, dass das erste Bild rechtzeitig da ist
const LOOKAHEAD_AUDIO = 2.0 // s: so weit im Voraus wird Ton eingeplant
const START_WAIT_MAX = 1500 // ms: so lange höchstens auf die ersten Bilder warten
const DECLICK = 0.015 // s: kurze Ein-/Ausblendung gegen Knacken
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** Zähler für Selbsttest und Fehlersuche. */
export const playbackStats = { newFrames: 0, audioBuffers: 0, ticks: 0, restarts: 0, blankDraws: 0, maxLag: 0, tickMs: 0, maxTickMs: 0 }

export interface PlaybackHost {
  getProject(): Project
  renderer(): GlRenderer | null
  proxyFor(path: string): string | null
  /** neue Abspielposition melden (etwa 60× pro Sekunde) */
  onTime(t: number): void
  onStop(): void
}

/**
 * Alles, was festlegt, WELCHE Bilder/Töne ein Clip liefert. Ändert sich das, muss die Lane neu.
 * `span` = Zeitraum mit Bildern (bei Übergängen länger als der Clip).
 */
function timingKey(clip: MediaClip, track: Track | undefined, media: MediaItem | undefined, src: string, span = ''): string {
  return [clip.start, clip.duration, clip.sourceIn, clipSpeed(clip), JSON.stringify(clip.ramp ?? null), clip.trackId, clip.mediaId, track?.hidden, track?.muted, media?.path, src, span].join('|')
}

class VideoLane {
  private queue: VideoSample[] = []
  private current: VideoSample | null = null
  private frame: VideoFrame | null = null
  private closed = false
  /** erfüllt, sobald das erste Bild dekodiert ist (oder nichts mehr kommt) */
  readonly ready: Promise<void>
  private markReady!: () => void

  constructor(
    private sink: VideoSampleSink,
    from: number,
    to: number,
    readonly key: string,
    /** Nur bei Geschwindigkeit > 1 (oder Kurve mit Stellen > 1): Aufholen möglich */
    catchUp?: CatchUp
  ) {
    this.ready = new Promise((r) => (this.markReady = r))
    void (catchUp ? this.pumpCatchUp(from, to, catchUp) : this.pump(from, to))
  }

  /**
   * Schneller Clip: nur die Bilder anfordern, die auch gezeigt werden. Kommt das Dekodieren nicht
   * hinterher (z. B. 10× = 600 Bilder pro Sekunde), wird zum gerade gebrauchten Zeitpunkt gesprungen
   * → das Bild ruckelt eher, bleibt aber beim Ton.
   */
  private async pumpCatchUp(from: number, to: number, { tl0, fps, srcAt, now }: CatchUp): Promise<void> {
    let tl = tl0 // Timeline-Zeit des nächsten angeforderten Bilds
    const isClosed = (): boolean => this.closed
    async function* stamps(): AsyncGenerator<number> {
      while (!isClosed()) {
        // hinterher? → etwas (6 Bilder) vor den gerade gebrauchten Zeitpunkt springen (Zeit zum Dekodieren)
        const n = now()
        if (tl < n) tl = n + 6 / fps
        const s = Math.max(from, srcAt(tl))
        if (s >= to) break
        yield s
        tl += 1 / fps
      }
    }
    let last = Number.NEGATIVE_INFINITY
    try {
      for await (const s of this.sink.samplesAtTimestamps(stamps())) {
        if (!s) continue
        if (this.closed) {
          s.close()
          break
        }
        // dasselbe Bild für mehrere Zeitpunkte → nur einmal
        if (s.timestamp <= last + 1e-6) {
          s.close()
          continue
        }
        last = s.timestamp
        this.queue.push(s)
        this.markReady()
        while (this.queue.length >= 8 && !this.closed) await sleep(4)
      }
    } catch (err) {
      if (!this.closed) window.veyra.log('error', `Wiedergabe (Bild): ${String(err)}`)
    }
    this.markReady()
  }

  private async pump(from: number, to: number): Promise<void> {
    try {
      for await (const s of this.sink.samples(from, to)) {
        if (this.closed) {
          s.close()
          break
        }
        this.queue.push(s)
        this.markReady()
        while (this.queue.length >= 8 && !this.closed) await sleep(4)
      }
    } catch (err) {
      if (!this.closed) window.veyra.log('error', `Wiedergabe (Bild): ${String(err)}`)
    }
    this.markReady()
  }

  /** Bild für Quellzeit `t`: das letzte dekodierte Bild mit Zeitstempel ≤ t. */
  frameAt(t: number): VideoFrame | null {
    let changed = false
    while (this.queue.length && this.queue[0].timestamp <= t + 1e-4) {
      this.current?.close()
      this.current = this.queue.shift()!
      changed = true
    }
    // Noch gar kein Bild gezeigt? Dann lieber das erste vorhandene als gar keins.
    if (!this.current && this.queue.length) {
      this.current = this.queue.shift()!
      changed = true
    }
    if (changed) {
      playbackStats.newFrames++
      this.frame?.close()
      this.frame = this.current ? frameOfSample(this.current) : null
    }
    return this.frame
  }

  /** Quellzeit des gerade gezeigten Bilds (für die Messung, ob das Bild hinterherhinkt). */
  shownTime(): number | null {
    return this.current?.timestamp ?? null
  }

  close(): void {
    this.closed = true
    for (const s of this.queue) s.close()
    this.queue = []
    this.current?.close()
    this.frame?.close()
    this.current = null
    this.frame = null
  }
}

/** Aufholen bei schnellen Clips: Timeline-Zeit des ersten Bilds, Bildrate, Timeline → Quelle, aktuelle Abspielzeit */
interface CatchUp {
  tl0: number
  fps: number
  srcAt: (t: number) => number
  now: () => number
}

class ImageLane {
  private frame: VideoFrame | null = null
  private closed = false
  readonly ready: Promise<void>
  constructor(
    path: string,
    readonly key: string
  ) {
    this.ready = loadImage(path)
      .then((bmp) => {
        if (!this.closed) this.frame = new VideoFrame(bmp, { timestamp: 0 })
      })
      .catch((err) => window.veyra.log('error', `Wiedergabe (Bild): ${String(err)}`))
  }
  frameAt(): VideoFrame | null {
    return this.frame
  }
  close(): void {
    this.closed = true
    this.frame?.close()
  }
}

class AudioLane {
  private nodes = new Set<AudioBufferSourceNode>()
  private gain: GainNode
  private closed = false

  constructor(
    private ctx: AudioContext,
    destination: AudioNode,
    private sink: AudioBufferSink,
    private clip: MediaClip,
    from: number,
    /** Timeline-Zeit → AudioContext-Zeit (erst gültig, wenn `clock` erfüllt ist) */
    private toCtx: (t: number) => number,
    /** Timeline-Zeit, die gerade eingeplant wird (für Lautstärke-Änderungen) */
    private nowTimeline: () => number,
    clock: Promise<void>,
    readonly key: string
  ) {
    this.gain = ctx.createGain()
    this.gain.gain.value = 0
    this.gain.connect(destination)
    void clock.then(() => {
      if (this.closed) return
      this.scheduleGain(from, false)
      void this.pump(from)
    })
  }

  /** Lautstärke-Kurve (Volumen + Blenden) ab Timeline-Zeit `from` einplanen. */
  private scheduleGain(from: number, smooth: boolean): void {
    const g = this.gain.gain
    const now = this.ctx.currentTime
    const kf = gainKeyframes(this.clip, from)
    g.cancelScheduledValues(now)
    if (smooth) {
      // laufende Änderung weich übernehmen (kein Knacken)
      g.setValueAtTime(g.value, now)
      g.linearRampToValueAtTime(kf[0]?.gain ?? 0, now + DECLICK)
    } else {
      g.setValueAtTime(kf[0]?.gain ?? 0, Math.max(now, this.toCtx(kf[0]?.t ?? from)))
    }
    const minT = smooth ? now + DECLICK : now
    for (const k of kf.slice(1)) {
      const at = this.toCtx(k.t)
      if (at > minT) g.linearRampToValueAtTime(k.gain, at)
    }
  }

  /** Nur Lautstärke/Blenden haben sich geändert → Kurve neu einplanen, Ton läuft weiter. */
  updateGain(clip: MediaClip): void {
    this.clip = clip
    if (!this.closed) this.scheduleGain(Math.max(clip.start, this.nowTimeline()), true)
  }

  private async pump(from: number): Promise<void> {
    try {
      // gleiche Ton-Quelle wie der Export (bei Geschwindigkeit ≠ 1 schon zeitgedehnt, Tonhöhe bleibt)
      for await (const { buffer, tl } of clipAudio(this.sink, this.clip, from)) {
        if (this.closed) break
        const when = this.toCtx(tl)
        const now = this.ctx.currentTime
        // Puffer, der schon komplett vorbei ist, überspringen
        if (when + buffer.duration <= now) continue
        const node = this.ctx.createBufferSource()
        node.buffer = buffer
        node.connect(this.gain)
        // Anfang/Ende des Clips genau einhalten (nicht über die Schnittkante hinaus spielen)
        const clipStartCtx = this.toCtx(this.clip.start)
        const clipEndCtx = this.toCtx(clipEnd(this.clip))
        const startAt = Math.max(when, now, clipStartCtx)
        const offset = startAt - when
        const length = Math.min(buffer.duration - offset, clipEndCtx - startAt)
        if (length > 0) {
          playbackStats.audioBuffers++
          node.start(startAt, offset, length)
          this.nodes.add(node)
          node.onended = () => this.nodes.delete(node)
        }
        // nicht zu weit vorausplanen
        while (!this.closed && when - this.ctx.currentTime > LOOKAHEAD_AUDIO) await sleep(100)
      }
    } catch (err) {
      if (!this.closed) window.veyra.log('error', `Wiedergabe (Ton): ${String(err)}`)
    }
  }

  /** Ton kurz ausblenden und dann stoppen (verhindert Knacken). */
  close(): void {
    if (this.closed) return
    this.closed = true
    const now = this.ctx.currentTime
    const g = this.gain.gain
    g.cancelScheduledValues(now)
    g.setValueAtTime(g.value, now)
    g.linearRampToValueAtTime(0, now + DECLICK)
    for (const n of this.nodes) {
      try {
        n.stop(now + DECLICK + 0.005)
      } catch {
        /* schon gestoppt */
      }
    }
    this.nodes.clear()
    const gain = this.gain
    setTimeout(() => gain.disconnect(), 100)
  }
}

type AnyVideoLane = VideoLane | ImageLane
interface Pending {
  loading: true
  key: string
  /** Öffnen ist fehlgeschlagen → Ebene wird übersprungen statt das Bild anzuhalten */
  failed?: boolean
}
const MAX_HOLD = 400 // ms: so lange höchstens das letzte Bild halten, wenn eine Ebene noch lädt

/**
 * Was gerade aus den Lautsprechern kommt, in AudioContext-Zeit. `currentTime` springt in Blöcken
 * der Soundkarte (unter Windows oft 10–40 ms) – damit würden bei 60 fps Bilder übersprungen.
 * `getOutputTimestamp` sagt, welche Ton-Zeit zu welchem Moment gehört; dazwischen läuft die Uhr gleichmäßig weiter.
 */
function heardNow(ctx: AudioContext): number {
  const ts = ctx.getOutputTimestamp?.()
  if (ts?.contextTime && ts.performanceTime) return ts.contextTime + Math.max(0, performance.now() - ts.performanceTime) / 1000
  return ctx.currentTime - ((ctx.outputLatency || 0) + (ctx.baseLatency || 0))
}

export class PlaybackEngine {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private videoLanes = new Map<string, AnyVideoLane | Pending>()
  private audioLanes = new Map<string, AudioLane | Pending>()
  /** Masken fürs Freistellen je Clip (nur Clips mit eingeschaltetem Freistellen und fertigen Masken) */
  private maskLanes = new Map<string, MaskLaneLike>()
  private raf = 0
  private generation = 0
  private startTimeline = 0
  private startClock = Number.POSITIVE_INFINITY
  private clockReady: Promise<void> = Promise.resolve()
  private project: Project | null = null
  private holdSince = 0
  /** zuletzt gemeldete Abspielzeit (läuft nie rückwärts) */
  private lastTime = 0
  rate = 0

  constructor(private host: PlaybackHost) {}

  get playing(): boolean {
    return this.rate !== 0
  }

  get meterSource(): GainNode | null {
    return this.master
  }

  private audio(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: 48000, latencyHint: 'playback' })
      this.master = this.ctx.createGain()
      this.master.connect(this.ctx.destination)
    }
    return this.ctx
  }

  /** Aktuelle Abspielzeit (was gerade zu HÖREN ist). Vor dem Start: die Startposition. */
  time(): number {
    if (this.rate === 1 && this.ctx) {
      if (!Number.isFinite(this.startClock)) return this.startTimeline
      const t = Math.max(this.startTimeline, this.startTimeline + (heardNow(this.ctx) - this.startClock))
      // nie rückwärts (die Messwerte der Soundkarte schwanken minimal)
      this.lastTime = Math.max(this.lastTime, t)
      return this.lastTime
    }
    return Math.max(0, this.startTimeline + ((performance.now() - this.startClock) / 1000) * this.rate)
  }

  /** Timeline-Zeit, die gerade an die Soundkarte geht (ohne Ausgabe-Verzögerung). */
  private scheduledTime(): number {
    if (!this.ctx || !Number.isFinite(this.startClock)) return this.startTimeline
    return this.startTimeline + (this.ctx.currentTime - this.startClock)
  }

  async play(from: number, rate = 1): Promise<void> {
    playbackStats.restarts++
    this.holdSince = 0
    this.stopLanes()
    cancelAnimationFrame(this.raf)
    const gen = ++this.generation
    const p = (this.project = this.host.getProject())
    this.rate = rate
    this.startTimeline = from
    this.lastTime = from

    if (rate !== 1) {
      this.startClock = performance.now()
    } else {
      this.startClock = Number.POSITIVE_INFINITY
      let releaseClock!: () => void
      this.clockReady = new Promise((r) => (releaseClock = r))
      const ctx = this.audio()
      const resumed = ctx.state === 'suspended' ? ctx.resume() : Promise.resolve()
      // Bild- und Ton-Lanes vorbereiten und auf die ersten Bilder warten
      const waits = this.updateLanes(p, from)
      await Promise.race([Promise.all([...waits, resumed]), sleep(START_WAIT_MAX)])
      if (gen !== this.generation) return
      // erst jetzt läuft die Uhr los – Bild und Ton starten gemeinsam
      this.startClock = ctx.currentTime + 0.1
      releaseClock()
    }

    const loop = (): void => {
      if (gen !== this.generation) return
      this.tick()
      this.raf = requestAnimationFrame(loop)
    }
    this.raf = requestAnimationFrame(loop)
  }

  /**
   * Projekt wurde während der Wiedergabe bearbeitet. Nur Lanes, deren Clip sich in Lage/Quelle
   * geändert hat, werden ersetzt; reine Lautstärke-Änderungen passen nur die Ton-Kurve an.
   */
  projectChanged(): void {
    if (!this.playing) return
    const p = this.host.getProject()
    this.project = p
    if (this.rate !== 1) return
    for (const [id, lane] of this.videoLanes) {
      const clip = p.clips.find((c): c is MediaClip => c.id === id && c.type === 'media')
      if (!clip || this.videoKey(p, clip) !== lane.key) {
        if (!('loading' in lane)) lane.close()
        this.videoLanes.delete(id)
      }
    }
    for (const [id, lane] of this.audioLanes) {
      const clip = p.clips.find((c): c is MediaClip => c.id === id && c.type === 'media')
      if (!clip || this.audioKey(p, clip) !== lane.key) {
        if (!('loading' in lane)) lane.close()
        this.audioLanes.delete(id)
      } else if (!('loading' in lane)) {
        lane.updateGain(clip)
      }
    }
    for (const [id, lane] of this.maskLanes) {
      const clip = p.clips.find((c) => c.id === id)
      if (clip?.type !== 'media' || !clip.cutout) {
        lane.close()
        this.maskLanes.delete(id)
      }
    }
    // fehlende (bzw. veraltete) Lanes legt der nächste tick() an
  }

  stop(): void {
    this.generation++
    cancelAnimationFrame(this.raf)
    this.rate = 0
    this.stopLanes()
  }

  private stopLanes(): void {
    for (const l of this.videoLanes.values()) if (!('loading' in l)) l.close()
    for (const l of this.audioLanes.values()) if (!('loading' in l)) l.close()
    for (const l of this.maskLanes.values()) l.close()
    this.videoLanes.clear()
    this.audioLanes.clear()
    this.maskLanes.clear()
  }

  private tick(): void {
    const t0 = performance.now()
    this.tickInner()
    const ms = performance.now() - t0
    playbackStats.tickMs += ms
    if (ms > playbackStats.maxTickMs) playbackStats.maxTickMs = ms
  }

  private tickInner(): void {
    const p = this.project!
    const t = this.time()
    const end = projectDuration(p)
    if ((this.rate > 0 && t >= end) || (this.rate < 0 && t <= 0)) {
      this.host.onTime(Math.min(Math.max(0, t), end))
      this.stop()
      this.host.onStop()
      return
    }
    this.host.onTime(t)
    playbackStats.ticks++
    if (this.rate !== 1) return // Standbild-Modus: die Vorschau zeichnet selbst

    void this.updateLanes(p, t)
    const frames: Layer[] = []
    const transient: VideoFrame[] = []
    let missing = false
    const { width, height } = p.settings
    for (const layer of visualLayers(p, t)) {
      if (layer.kind === 'text') {
        frames.push(textSprite(layer.clip, width, height, t, layer.caption))
        continue
      }
      if (layer.kind === 'effect') {
        const fx = effectPass(layer.clip, t)
        if (fx) frames.push(fx)
        continue
      }
      if (layer.kind === 'transition') {
        const a = this.laneFrame(layer.tr.from, layer.fromMedia, t)
        const b = this.laneFrame(layer.tr.to, layer.toMedia, t)
        if (a === 'skip' || b === 'skip') continue
        if (a && b) {
          // Bilder gehören der Lane – für den Übergang Kopien (werden nach dem Zeichnen geschlossen)
          const cut = (clip: MediaClip, media: MediaItem): CutoutLayer | null => {
            const m = this.maskFrame(clip, media, t)
            if (m === null) missing = true
            return m instanceof VideoFrame ? cutoutLayerOf(p, clip, m.clone()) : null
          }
          const cuts: [CutoutLayer | null, CutoutLayer | null] = [cut(layer.tr.from, layer.fromMedia), cut(layer.tr.to, layer.toMedia)]
          const tl = transitionLayer(layer.tr, a.clone(), b.clone(), t, cuts)
          if (tl) {
            frames.push(tl)
            transient.push(tl.from.frame, tl.to.frame)
          }
          for (const c of cuts) if (c) transient.push(c.mask)
        } else missing = true
        continue
      }
      const f = this.laneFrame(layer.clip, layer.media, t)
      if (f === 'skip') continue
      if (!f) {
        missing = true
        continue
      }
      // Freistellen: Maske noch nicht dekodiert → kurz halten (notfalls ohne Freistellen zeichnen)
      const m = layer.clip.cutout ? this.maskFrame(layer.clip, layer.media, t) : 'none'
      if (m === null) missing = true
      frames.push(mediaLayer(layer.clip, f, t, m instanceof VideoFrame ? cutoutLayerOf(p, layer.clip, m) : null))
    }
    // Ein sichtbarer Clip hat (noch) kein Bild → kurz das letzte Bild stehen lassen statt schwarz/flackern
    if (missing) {
      const now = performance.now()
      this.holdSince ||= now
      if (now - this.holdSince < MAX_HOLD) {
        playbackStats.blankDraws++
        for (const f of transient) f.close()
        return
      }
    } else this.holdSince = 0
    this.host.renderer()?.drawLayers(frames)
    for (const f of transient) f.close()
  }

  /** Aktuelles Bild eines Clips aus seiner Lane ('skip' = Öffnen fehlgeschlagen, null = noch nicht da). */
  private laneFrame(clip: MediaClip, media: MediaItem, t: number): VideoFrame | null | 'skip' {
    const lane = this.videoLanes.get(clip.id)
    if (lane && 'loading' in lane && lane.failed) return 'skip'
    if (!lane || 'loading' in lane) return null
    if (lane instanceof ImageLane) return lane.frameAt()
    const src = sourceTimeAt(clip, media, t)
    const frame = lane.frameAt(src)
    // Wie weit hinkt das Bild hinterher? (Timeline-Sekunden; ein Bild Abstand ist normal)
    const shown = lane.shownTime()
    if (shown !== null && t >= clip.start) playbackStats.maxLag = Math.max(playbackStats.maxLag, (src - shown) / speedAt(clip, t))
    return frame
  }

  /** Maske eines Clips mit Freistellen: Bild (gehört der Lane), 'none' = dort keine Maske, null = noch nicht da. */
  private maskFrame(clip: MediaClip, media: MediaItem, t: number): VideoFrame | 'none' | null {
    const lane = this.maskLanes.get(clip.id)
    if (lane) return lane.frameAt(sourceTimeAt(clip, media, t))
    const files = clip.cutout ? peekMatteFiles(media.path, clip.cutout.model) : null
    return files === undefined ? null : 'none'
  }

  /** Masken-Lane anlegen bzw. ersetzen, wenn sich Clip, Modell oder die fertigen Masken geändert haben. */
  private updateMaskLane(p: Project, clip: MediaClip, media: MediaItem, t: number, span: { from: number; to: number }): Promise<void> | null {
    const old = this.maskLanes.get(clip.id)
    if (!clip.cutout) {
      old?.close()
      this.maskLanes.delete(clip.id)
      return null
    }
    const files = peekMatteFiles(media.path, clip.cutout.model)
    const key = `${this.videoKey(p, clip)}|${clip.cutout.model}|${filesStamp(files)}`
    if (old?.key === key) return null
    old?.close()
    this.maskLanes.delete(clip.id)
    if (!files) return null
    const from = Math.max(t, span.from)
    const lane = media.kind === 'image' ? new ImageMaskLane(files, key) : new MaskLane(files, Math.max(0, sourceAt(clip, from)), sourceAt(clip, span.to), key)
    this.maskLanes.set(clip.id, lane)
    return lane.ready
  }

  private videoSource(media: MediaItem): string {
    return media.kind === 'image' ? media.path : (this.host.proxyFor(media.path) ?? media.path)
  }
  private videoKey(p: Project, clip: MediaClip): string {
    const media = getMedia(p, clip.mediaId)
    const span = videoSpan(p, clip)
    return timingKey(clip, getTrack(p, clip.trackId), media, media ? this.videoSource(media) : '', `${span.from}|${span.to}`)
  }
  private audioKey(p: Project, clip: MediaClip): string {
    return timingKey(clip, getTrack(p, clip.trackId), getMedia(p, clip.mediaId), '')
  }

  /** Lanes für bald sichtbare/hörbare Clips anlegen, abgelaufene schließen. Liefert "Bild bereit"-Versprechen. */
  private updateLanes(p: Project, t: number): Promise<void>[] {
    const gen = this.generation
    const toCtx = (x: number): number => this.startClock + (x - this.startTimeline)
    const nowTl = (): number => this.scheduledTime()
    const waits: Promise<void>[] = []

    for (const clip of p.clips) {
      if (clip.type !== 'media') continue
      const end = clipEnd(clip)
      const track = getTrack(p, clip.trackId)
      const media = getMedia(p, clip.mediaId)
      if (!track || !media) continue

      // ---- Bild (bei Übergängen liefert ein Clip schon vor seinem Anfang bzw. noch nach seinem Ende Bilder)
      // Weit weg vom Abspielkopf und ohne Lane: nichts zu tun (videoSpan ist bei Tausenden Clips teuer).
      const near = clip.start - MAX_TRANSITION_DURATION / 2 - LOOKAHEAD_VIDEO <= t && t < end + MAX_TRANSITION_DURATION / 2
      if (track.kind === 'video' && !track.hidden && media.kind !== 'audio' && (near || this.videoLanes.has(clip.id) || this.maskLanes.has(clip.id))) {
        const span = videoSpan(p, clip)
        const active = span.from - LOOKAHEAD_VIDEO <= t && t < span.to
        if (active) {
          const maskReady = this.updateMaskLane(p, clip, media, t, span)
          if (maskReady && span.from <= t) waits.push(maskReady)
        } else if (t >= span.to && this.maskLanes.has(clip.id)) {
          this.maskLanes.get(clip.id)!.close()
          this.maskLanes.delete(clip.id)
        }
        const lane = this.videoLanes.get(clip.id)
        if (active && !lane) {
          const key = this.videoKey(p, clip)
          this.videoLanes.set(clip.id, { loading: true, key })
          const from = Math.max(t, span.from)
          const src = this.videoSource(media)
          const visibleNow = span.from <= t
          const ready = (async () => {
            const l =
              media.kind === 'image'
                ? new ImageLane(src, key)
                : await openHandle(src).then((h) => {
                    const sink = newVideoSink(h)
                    if (!sink) return null
                    const catchUp = maxSpeedOf(clip) > 1 ? { tl0: from, fps: p.settings.fps, srcAt: (x: number) => sourceAt(clip, x), now: () => this.time() } : undefined
                    return new VideoLane(sink, Math.max(0, sourceAt(clip, from)), sourceAt(clip, span.to), key, catchUp)
                  })
            const cur = this.videoLanes.get(clip.id)
            if (gen !== this.generation || !l || !cur || !('loading' in cur) || cur.key !== key) {
              l?.close()
              if (!l && cur && 'loading' in cur && cur.key === key) cur.failed = true
              return
            }
            this.videoLanes.set(clip.id, l)
            await l.ready
          })().catch((err) => {
            const cur = this.videoLanes.get(clip.id)
            if (cur && 'loading' in cur && cur.key === key) cur.failed = true
            window.veyra.log('error', `Wiedergabe (Bild): ${String(err)}`)
          })
          if (visibleNow) waits.push(ready)
        } else if (!active && lane && t >= span.to) {
          if (!('loading' in lane)) lane.close()
          this.videoLanes.delete(clip.id)
        }
      }

      // ---- Ton (Videoclips mit Ton und Tonclips)
      if (media.hasAudio && !track.muted) {
        const active = clip.start - LOOKAHEAD_AUDIO <= t && t < end
        const lane = this.audioLanes.get(clip.id)
        if (active && !lane) {
          const key = this.audioKey(p, clip)
          this.audioLanes.set(clip.id, { loading: true, key })
          const from = Math.max(t, clip.start)
          const clock = this.clockReady
          void openHandle(media.path)
            .then((h) => {
              const sink = newAudioSink(h)
              const cur = this.audioLanes.get(clip.id)
              if (gen !== this.generation || !sink || !this.ctx || !this.master || !cur || !('loading' in cur) || cur.key !== key) return
              this.audioLanes.set(clip.id, new AudioLane(this.ctx, this.master, sink, clip, from, toCtx, nowTl, clock, key))
            })
            .catch((err) => window.veyra.log('error', `Wiedergabe (Ton): ${String(err)}`))
        } else if (!active && lane && t >= end) {
          if (!('loading' in lane)) lane.close()
          this.audioLanes.delete(clip.id)
        }
      }
    }
    return waits
  }
}
