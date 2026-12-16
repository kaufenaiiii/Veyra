import { tx } from './i18n'
/**
 * Spracherkennung (Auto-Untertitel) mit whisper.cpp.
 *
 * Programm und Modelle werden in der App heruntergeladen (nicht mitgeliefert, zusammen > 500 MB).
 * Jede Datei hat eine feste Adresse (fester Versionsstand) und eine feste SHA-256-Prüfsumme →
 * es läuft nie eine veränderte oder kaputte Datei.
 */

export interface SpeechFile {
  /** Dateiname im Speicher-Ordner */
  file: string
  url: string
  sha256: string
  /** Größe in Bytes (für Fortschritt und Anzeige) */
  size: number
}

/** whisper.cpp, fertiger Windows-Build (CPU, x64), MIT-Lizenz. Später ggf. Vulkan-Build mit gleicher Kommandozeile. */
export const WHISPER_ENGINE = {
  version: 'b5907',
  file: 'whisper-bin-x64.zip',
  url: 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip',
  sha256: 'ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b',
  size: 9_168_428,
  /** Pfad des Programms im entpackten Ordner */
  exe: 'Release/whisper-cli.exe'
} as const satisfies SpeechFile & { version: string; exe: string }

/** Erkennt Sprechpausen (Silero-VAD, MIT) – verhindert erfundenen Text in langen Pausen. */
export const VAD_MODEL: SpeechFile = {
  file: 'ggml-silero-v5.1.2.bin',
  url: 'https://huggingface.co/ggml-org/whisper-vad/resolve/9ffd54a1e1ee413ddf265af9913beaf518d1639b/ggml-silero-v5.1.2.bin',
  sha256: '29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf',
  size: 885_098
}

export interface WhisperModel extends SpeechFile {
  id: string
  name: string
  /** kurze Beschreibung für die Auswahl */
  detail: string
  /** Voreinstellung für genaue Wort-Zeiten (whisper-cli -dtw) */
  dtw: string
}

const HF = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1'

/** Wählbare Sprachmodelle (OpenAI Whisper, MIT; umgewandelt von ggerganov/whisper.cpp). Größer = genauer, aber langsamer. */
export const WHISPER_MODELS: readonly WhisperModel[] = [
  {
    id: 'base',
    name: tx('Schnell'),
    detail: tx('Flott, aber mehr Fehler bei Deutsch.'),
    file: 'ggml-base-q5_1.bin',
    url: `${HF}/ggml-base-q5_1.bin`,
    sha256: '422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898',
    size: 59_707_625,
    dtw: 'base'
  },
  {
    id: 'small',
    name: tx('Ausgewogen'),
    detail: tx('Mittlere Größe und Genauigkeit.'),
    file: 'ggml-small-q5_1.bin',
    url: `${HF}/ggml-small-q5_1.bin`,
    sha256: 'ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb',
    size: 190_085_487,
    dtw: 'small'
  },
  {
    id: 'large-v3-turbo',
    name: tx('Genau'),
    detail: tx('Beste Erkennung für Deutsch. Empfohlen.'),
    file: 'ggml-large-v3-turbo-q5_0.bin',
    url: `${HF}/ggml-large-v3-turbo-q5_0.bin`,
    sha256: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2',
    size: 574_041_195,
    dtw: 'large.v3.turbo'
  }
]

/** Sprachen für die Erkennung („auto“ = selbst erkennen). */
export const SPEECH_LANGUAGES = [
  ['de', 'Deutsch'],
  ['en', 'Englisch'],
  ['auto', 'Automatisch erkennen']
] as const
export type SpeechLanguage = (typeof SPEECH_LANGUAGES)[number][0]

/** Auftrag: diese Teile einer Datei erkennen. */
export interface TranscribeRequest {
  path: string
  /** Länge der Datei in Sekunden */
  duration: number
  ranges: [number, number][]
  modelId: string
  language: SpeechLanguage
}

export const DEFAULT_MODEL_ID = 'large-v3-turbo'

export function whisperModel(id: string): WhisperModel | undefined {
  return WHISPER_MODELS.find((m) => m.id === id)
}

/** Was ist schon eingerichtet? */
export interface SpeechStatus {
  /** whisper.cpp heruntergeladen und getestet */
  engine: boolean
  vad: boolean
  /** Modell-ID → vorhanden */
  models: Record<string, boolean>
  /** Ordner, in dem alles liegt */
  dir: string
}

/** Was für ein Modell noch geladen werden muss (Programm, Pausen-Erkennung, Modell) – in dieser Reihenfolge. */
export function missingDownloads(status: SpeechStatus, modelId: string): ('engine' | 'vad' | 'model')[] {
  const out: ('engine' | 'vad' | 'model')[] = []
  if (!status.engine) out.push('engine')
  if (!status.vad) out.push('vad')
  if (!status.models[modelId]) out.push('model')
  return out
}

/** Bytes, die für ein Modell noch heruntergeladen werden müssen. */
export function downloadSize(status: SpeechStatus, modelId: string): number {
  const m = whisperModel(modelId)
  return missingDownloads(status, modelId).reduce((sum, k) => sum + (k === 'engine' ? WHISPER_ENGINE.size : k === 'vad' ? VAD_MODEL.size : (m?.size ?? 0)), 0)
}

/** 574041195 → "547 MB" (1 MB = 1024² Bytes, wie im Explorer) */
export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 ** 2) return `${Math.round(n / 1024)} KB`
  if (n < 1024 ** 3) return `${Math.round(n / 1024 ** 2)} MB`
  return `${(n / 1024 ** 3).toFixed(1).replace('.', ',')} GB`
}
