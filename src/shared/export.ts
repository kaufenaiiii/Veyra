import { projectDuration } from './project/timeline'
import type { Project } from './project/types'
import { t, tx } from './i18n'

/*
 * Export-Einstellungen (Fenster „Video exportieren“): Vorlagen, Auflösung, Bildrate, Dateiformat,
 * Codec, Bitrate, Ton – und was die Technik dieses PCs davon wirklich kann (`ExportCaps`).
 * Geprüft (7.8, AMD-Grafikkarte, Windows 11): H.264 mit Grafikkarte und Prozessor, H.265 nur mit
 * Grafikkarte, AV1 und VP9 nur mit Prozessor, 10 Bit gar nicht; Ton AAC bis 192 kbit/s, Opus bis 320.
 * Das Export-Fenster prüft das beim Öffnen selbst noch einmal.
 */

// ---------------------------------------------------------------- Auswahl
export type ResolutionId = '720p' | '1080p' | '1440p' | '2160p'
/** kürzere Bildseite bestimmt die Auflösung (funktioniert auch für Hochkant); Bitrate für H.264 bei 50/60 fps */
export const RESOLUTIONS: readonly { id: ResolutionId; label: string; shortSide: number; bitrate60: number }[] = [
  { id: '720p', label: '720p', shortSide: 720, bitrate60: 7_500_000 },
  { id: '1080p', label: '1080p', shortSide: 1080, bitrate60: 12_000_000 },
  { id: '1440p', label: '1440p', shortSide: 1440, bitrate60: 24_000_000 },
  { id: '2160p', label: '4K', shortSide: 2160, bitrate60: 50_000_000 }
]

export type VideoCodecId = 'h264' | 'h265' | 'av1' | 'vp9'
/** factor = Bitrate im Vergleich zu H.264 bei gleicher Schärfe; slow = Rechenaufwand im Vergleich zu H.264 */
export const VIDEO_CODECS: readonly { id: VideoCodecId; label: string; hint: string; factor: number; slow: number }[] = [
  { id: 'h264', label: 'H.264', hint: tx('Spielt jedes Gerät ab'), factor: 1, slow: 1 },
  { id: 'h265', label: 'H.265', hint: tx('Fast halb so groß, gleich scharf'), factor: 0.6, slow: 1.2 },
  { id: 'av1', label: 'AV1', hint: tx('Am kleinsten, neuere Geräte'), factor: 0.5, slow: 3 },
  { id: 'vp9', label: 'VP9', hint: tx('Für Webseiten'), factor: 0.65, slow: 2.5 }
]

export type ContainerId = 'mp4' | 'mov' | 'mkv' | 'webm'
export type AudioFormat = 'aac' | 'opus'
export const CONTAINERS: readonly { id: ContainerId; label: string; hint: string; codecs: readonly VideoCodecId[]; audio: AudioFormat }[] = [
  { id: 'mp4', label: 'MP4', hint: tx('Läuft überall'), codecs: ['h264', 'h265', 'av1'], audio: 'aac' },
  { id: 'mov', label: 'MOV', hint: tx('Gut für Apple-Geräte'), codecs: ['h264', 'h265'], audio: 'aac' },
  { id: 'mkv', label: 'MKV', hint: tx('Bleibt lesbar, falls der PC abstürzt'), codecs: ['h264', 'h265', 'av1', 'vp9'], audio: 'aac' },
  { id: 'webm', label: 'WebM', hint: tx('Für Webseiten'), codecs: ['vp9', 'av1'], audio: 'opus' }
]

export const FPS_CHOICES = [24, 25, 30, 50, 60] as const
export const AUDIO_KBPS = [128, 160, 192, 256, 320] as const
export const SAMPLE_RATES = [44100, 48000] as const
/** Ziel für „Lautstärke angleichen“ (YouTube, Spotify …) und höchster Pegel */
export const LOUDNESS_TARGET = -14
export const PEAK_CEILING_DB = -1

export type EncoderId = 'gpu' | 'cpu'
export type BitrateMode = 'auto' | 'custom'

export interface ExportSettings {
  preset: ExportPresetId
  res: ResolutionId
  fps: number
  container: ContainerId
  codec: VideoCodecId
  bitrateMode: BitrateMode
  /** eigene Bitrate in Mbit/s */
  mbps: number
  audioKbps: number
  sampleRate: number
  channels: 1 | 2
  normalize: boolean
  encoder: EncoderId
  /** Untertitel ins Bild / als .srt daneben */
  burn: boolean
  srt: boolean
  /** Ordner zeigen, wenn fertig */
  openFolder: boolean
}

// ---------------------------------------------------------------- Was die Technik kann
export interface ExportCaps {
  video: Record<VideoCodecId, { gpu: boolean; cpu: boolean }>
  aac: boolean
  /** höchste AAC-Bitrate in kbit/s (Windows: 192) */
  aacMaxKbps: number
  opus: boolean
}

/** Bevor geprüft wurde (und in Tests): das, was auf diesem PC sicher geht */
export const BASIC_CAPS: ExportCaps = {
  video: { h264: { gpu: true, cpu: true }, h265: { gpu: false, cpu: false }, av1: { gpu: false, cpu: false }, vp9: { gpu: false, cpu: false } },
  aac: true,
  aacMaxKbps: 192,
  opus: true
}

const codecInfo = (id: VideoCodecId): (typeof VIDEO_CODECS)[number] => VIDEO_CODECS.find((c) => c.id === id)!
export const containerInfo = (id: ContainerId): (typeof CONTAINERS)[number] => CONTAINERS.find((c) => c.id === id) ?? CONTAINERS[0]
export const resolutionInfo = (id: ResolutionId): (typeof RESOLUTIONS)[number] => RESOLUTIONS.find((r) => r.id === id) ?? RESOLUTIONS[1]
export const codecLabel = (id: VideoCodecId): string => codecInfo(id).label
export const audioFormatOf = (s: Pick<ExportSettings, 'container'>): AudioFormat => containerInfo(s.container).audio

const canCodec = (caps: ExportCaps, c: VideoCodecId): boolean => caps.video[c].gpu || caps.video[c].cpu
export const maxAudioKbps = (caps: ExportCaps, f: AudioFormat): number => (f === 'aac' ? caps.aacMaxKbps : 320)

/** Warum geht diese Wahl gerade nicht? null = geht. (Grau im Fenster, mit diesem Hinweis) */
export function blockedReason(
  field: 'container' | 'codec' | 'encoder' | 'audioKbps',
  value: string | number,
  s: ExportSettings,
  caps: ExportCaps
): string | null {
  switch (field) {
    case 'container': {
      const c = containerInfo(value as ContainerId)
      if (!c.codecs.some((x) => canCodec(caps, x))) return t('{format} geht auf diesem PC nicht (kein passender Codec)', { format: c.label })
      if (c.audio === 'opus' && !caps.opus) return t('{format} braucht Opus-Ton, den dieser PC nicht kann', { format: c.label })
      return null
    }
    case 'codec': {
      const id = value as VideoCodecId
      if (!canCodec(caps, id)) return t('{codec} kann dieser PC nicht erzeugen', { codec: codecLabel(id) })
      if (!containerInfo(s.container).codecs.includes(id)) return t('{format} kann {codec} nicht speichern', { format: containerInfo(s.container).label, codec: codecLabel(id) })
      return null
    }
    case 'encoder': {
      const v = caps.video[s.codec]
      if (value === 'gpu' && !v.gpu) return t('{codec} kann hier nur der Prozessor', { codec: codecLabel(s.codec) })
      if (value === 'cpu' && !v.cpu) return t('{codec} geht hier nur mit der Grafikkarte', { codec: codecLabel(s.codec) })
      return null
    }
    case 'audioKbps': {
      const f = audioFormatOf(s)
      if (Number(value) > maxAudioKbps(caps, f)) return f === 'aac' ? t('AAC-Ton geht unter Windows höchstens mit {n} kbit/s', { n: caps.aacMaxKbps }) : t('Zu hoch')
      return null
    }
  }
}

/** Unmögliche Kombinationen geradeziehen (z. B. nach dem Wechsel auf WebM: Codec VP9/AV1, Grafikkarte → Prozessor) */
export function fixSettings(s: ExportSettings, caps: ExportCaps): ExportSettings {
  let out = { ...s }
  if (blockedReason('container', out.container, out, caps)) out.container = 'mp4'
  const allowed = containerInfo(out.container).codecs.filter((c) => canCodec(caps, c))
  if (!allowed.includes(out.codec)) out.codec = allowed[0] ?? 'h264'
  if (blockedReason('encoder', out.encoder, out, caps)) out.encoder = out.encoder === 'gpu' ? 'cpu' : 'gpu'
  const max = maxAudioKbps(caps, audioFormatOf(out))
  if (out.audioKbps > max) out = { ...out, audioKbps: max }
  if (!SAMPLE_RATES.includes(out.sampleRate as 44100 | 48000)) out.sampleRate = 48000
  return out
}

// ---------------------------------------------------------------- Vorlagen
export type ExportPresetId = 'youtube' | 'shorts' | 'instagram' | 'best' | 'small' | 'custom'
export const EXPORT_PRESETS: readonly { id: ExportPresetId; name: string }[] = [
  { id: 'youtube', name: 'YouTube' },
  { id: 'shorts', name: tx('Shorts & TikTok') },
  { id: 'instagram', name: 'Instagram' },
  { id: 'best', name: tx('Beste Qualität') },
  { id: 'small', name: tx('Kleine Datei') },
  { id: 'custom', name: tx('Eigene') }
]

/** Grundeinstellung (= Vorlage „YouTube“) */
export function defaultExportSettings(projectFps: number): ExportSettings {
  return {
    preset: 'youtube',
    res: '1080p',
    fps: projectFps,
    container: 'mp4',
    codec: 'h264',
    bitrateMode: 'auto',
    mbps: 12,
    audioKbps: 192,
    sampleRate: 48000,
    channels: 2,
    normalize: false,
    encoder: 'gpu',
    burn: true,
    srt: false,
    openFolder: false
  }
}

/** Einstellungen einer Vorlage (H.265 nur, wenn die Grafikkarte es kann – sonst H.264) */
export function applyExportPreset(s: ExportSettings, id: ExportPresetId, projectFps: number, caps: ExportCaps): ExportSettings {
  const hevc: VideoCodecId = caps.video.h265.gpu ? 'h265' : 'h264'
  const base = { ...s, preset: id, container: 'mp4' as ContainerId, bitrateMode: 'auto' as BitrateMode, encoder: 'gpu' as EncoderId, sampleRate: 48000, channels: 2 as const }
  let out: ExportSettings
  switch (id) {
    case 'youtube':
      out = { ...base, res: '1080p', fps: projectFps, codec: 'h264', audioKbps: 192 }
      break
    case 'shorts':
      out = { ...base, res: '1080p', fps: Math.min(projectFps, 30), codec: 'h264', audioKbps: 192 }
      break
    case 'instagram':
      out = { ...base, res: '1080p', fps: Math.min(projectFps, 30), codec: 'h264', bitrateMode: 'custom', mbps: 8, audioKbps: 128 }
      break
    case 'best': {
      const r = { ...base, res: '2160p' as ResolutionId, fps: projectFps, codec: hevc, audioKbps: 192 }
      out = { ...r, bitrateMode: 'custom', mbps: Math.round((autoBitrate(r) / 1e6) * 2) }
      break
    }
    case 'small':
      out = { ...base, res: '720p', fps: Math.min(projectFps, 30), codec: hevc, audioKbps: 128 }
      break
    default:
      out = { ...s, preset: 'custom' }
  }
  return fixSettings(out, caps)
}

/** Kurzbeschreibung unter dem Namen der Vorlage */
export function presetHint(id: ExportPresetId, projectFps: number, caps: ExportCaps): string {
  if (id === 'custom') return t('Selbst eingestellt')
  const s = applyExportPreset(defaultExportSettings(projectFps), id, projectFps, caps)
  if (id === 'instagram') return `1080p · ${s.mbps} Mbit/s`
  if (id === 'best' || id === 'small') return `${resolutionInfo(s.res).label} · ${codecLabel(s.codec)}`
  return `${resolutionInfo(s.res).label} · ${s.fps} fps`
}

// ---------------------------------------------------------------- Rechnen
const even = (n: number): number => Math.max(2, Math.round(n / 2) * 2)

/** Ausgabegröße: Seitenverhältnis des Projekts, kürzere Seite = Auflösung. Immer gerade Zahlen (für die Codecs). */
export function exportSize(p: Project, res: ResolutionId): { width: number; height: number } {
  const { width, height } = p.settings
  const short = resolutionInfo(res).shortSide
  return width >= height ? { width: even((width / height) * short), height: short } : { width: short, height: even((height / width) * short) }
}

/** Automatische Bitrate (bit/s): nach Auflösung, Bildrate (≤ 30 fps braucht etwa 2/3) und Codec; auf 0,5 Mbit/s gerundet */
export function autoBitrate(s: Pick<ExportSettings, 'res' | 'fps' | 'codec'>): number {
  const b = resolutionInfo(s.res).bitrate60 * (s.fps > 30 ? 1 : 2 / 3) * codecInfo(s.codec).factor
  return Math.max(1_000_000, Math.round(b / 500_000) * 500_000)
}

export function videoBitrate(s: ExportSettings): number {
  return s.bitrateMode === 'custom' ? Math.round(s.mbps * 1e6) : autoBitrate(s)
}

/** Bildraten zur Auswahl: die üblichen + die des Projekts */
export function fpsChoices(projectFps: number): number[] {
  return [...new Set([...FPS_CHOICES, projectFps])].sort((a, b) => a - b)
}

/**
 * Zu exportierender Bereich. `onlyRange` = nur zwischen In- und Out-Punkt
 * (fehlt einer davon: Projektanfang bzw. -ende). `null`, wenn nichts zu exportieren ist.
 */
export function exportRange(p: Project, onlyRange: boolean): { start: number; end: number } | null {
  const total = projectDuration(p)
  let start = 0
  let end = total
  if (onlyRange) {
    start = p.inPoint ?? 0
    end = Math.min(total, p.outPoint ?? total)
  }
  return end - start > 1e-6 ? { start, end } : null
}

/** Ungefähre Dateigröße in Bytes. */
export function estimateBytes(seconds: number, videoBps: number, audioBps: number): number {
  return Math.round(((videoBps + audioBps) / 8) * seconds * 1.02)
}

/**
 * Gemessene Export-Geschwindigkeit: Sekunden Rechenzeit je Sekunde Video bei 1080p30 H.264
 * (getrennt für Grafikkarte und Prozessor). Startwerte geschätzt, danach aus echten Exporten gelernt.
 */
export interface ExportSpeed {
  gpu: number
  cpu: number
}
export const DEFAULT_SPEED: ExportSpeed = { gpu: 0.5, cpu: 1.5 }

/** Rechenaufwand im Vergleich zu 1080p30 H.264 */
function workload(width: number, height: number, fps: number, codec: VideoCodecId): number {
  return ((width * height * fps) / (1920 * 1080 * 30)) * codecInfo(codec).slow
}

/** Geschätzte Exportzeit in Sekunden (+ einmal den Ton durchhören fürs Angleichen) */
export function estimateExportSeconds(videoSeconds: number, width: number, height: number, s: ExportSettings, speed: ExportSpeed = DEFAULT_SPEED): number {
  const t = videoSeconds * speed[s.encoder] * workload(width, height, s.fps, s.codec)
  return t + (s.normalize ? videoSeconds * 0.02 : 0)
}

/** Nach einem Export: Geschwindigkeit nachführen (gleitend, damit ein Ausreißer nicht alles verdirbt) */
export function learnSpeed(speed: ExportSpeed, encoder: EncoderId, videoSeconds: number, tookSeconds: number, width: number, height: number, fps: number, codec: VideoCodecId): ExportSpeed {
  if (videoSeconds < 2 || tookSeconds <= 0) return speed
  const measured = tookSeconds / (videoSeconds * workload(width, height, fps, codec))
  if (!Number.isFinite(measured) || measured <= 0) return speed
  return { ...speed, [encoder]: speed[encoder] * 0.5 + measured * 0.5 }
}

/** Gespeicherte Einstellungen prüfen (aus dem Fenster-Speicher; alles Unbekannte → Grundeinstellung) */
export function sanitizeExportSettings(raw: unknown, projectFps: number): ExportSettings {
  const d = defaultExportSettings(projectFps)
  if (!raw || typeof raw !== 'object') return d
  const v = raw as Record<string, unknown>
  const pick = <T>(x: unknown, ok: readonly T[], def: T): T => (ok.includes(x as T) ? (x as T) : def)
  const num = (x: unknown, lo: number, hi: number, def: number): number => (typeof x === 'number' && Number.isFinite(x) && x >= lo && x <= hi ? x : def)
  const bool = (x: unknown, def: boolean): boolean => (typeof x === 'boolean' ? x : def)
  return {
    preset: pick(v['preset'], EXPORT_PRESETS.map((p) => p.id), d.preset),
    res: pick(v['res'], RESOLUTIONS.map((r) => r.id), d.res),
    // Bildrate gehört zum Projekt: nur „Eigene“ merkt sie sich
    fps: v['preset'] === 'custom' ? num(v['fps'], 1, 240, d.fps) : d.fps,
    container: pick(v['container'], CONTAINERS.map((c) => c.id), d.container),
    codec: pick(v['codec'], VIDEO_CODECS.map((c) => c.id), d.codec),
    bitrateMode: pick(v['bitrateMode'], ['auto', 'custom'] as const, d.bitrateMode),
    mbps: num(v['mbps'], 1, 200, d.mbps),
    audioKbps: pick(v['audioKbps'], AUDIO_KBPS as readonly number[], d.audioKbps),
    sampleRate: pick(v['sampleRate'], SAMPLE_RATES as readonly number[], d.sampleRate),
    channels: pick(v['channels'], [1, 2] as const, d.channels),
    normalize: bool(v['normalize'], d.normalize),
    encoder: pick(v['encoder'], ['gpu', 'cpu'] as const, d.encoder),
    burn: bool(v['burn'], d.burn),
    srt: bool(v['srt'], d.srt),
    openFolder: bool(v['openFolder'], d.openFolder)
  }
}

// ---------------------------------------------------------------- Auftrag ans Export-Fenster
/** Alles, was das Export-Fenster für seine Arbeit braucht. */
export interface ExportRequest {
  project: Project
  start: number
  end: number
  width: number
  height: number
  fps: number
  container: ContainerId
  codec: VideoCodecId
  /** gpu = erst die Grafikkarte, bei Fehler der Prozessor; cpu = gleich der Prozessor */
  encoder: EncoderId
  videoBitrate: number
  audioBitrate: number
  sampleRate: number
  channels: 1 | 2
  /** Lautstärke angleichen (LOUDNESS_TARGET, höchstens PEAK_CEILING_DB) */
  normalize: boolean
  /** endgültiger Dateiname (es wird erst in eine Zwischendatei geschrieben) */
  outPath: string
  /** Untertitel als SRT neben das Video legen (Inhalt; nur wenn der Export klappt) */
  srt?: string
}

export interface ExportResult {
  frames: number
  seconds: number
  hardware: boolean
  audioCodec: string
  /** gemessene Lautheit vor dem Angleichen (LUFS) und angewandte Verstärkung (dB), falls angeglichen */
  loudness?: { lufs: number; gainDb: number }
}
