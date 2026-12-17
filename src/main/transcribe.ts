import { BrowserWindow, ipcMain } from 'electron'
import { spawn } from 'node:child_process'
import { availableParallelism } from 'node:os'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { IPC } from '@shared/ipc'
import { VAD_MODEL, whisperModel, type TranscribeRequest } from '@shared/speech'
import { chunksFor, parseVadSegments, parseWhisperJson, wordsInChunk, type Chunk, type Word } from '@shared/transcript'
import { cacheDir, mediaKey, runFfmpeg } from './ffmpeg'
import { enqueueJob } from './jobs'
import { log } from './logger'
import { modelPath, speechStatus, whisperExe } from './speech'
import { t } from '@shared/i18n'

/**
 * Untertitel erkennen (whisper.cpp) als Hintergrund-Job.
 *
 * Pro 5-Minuten-Abschnitt: Ton mit FFmpeg ausschneiden (16 kHz mono WAV, ~10 MB) → whisper-cli
 * (Pausen-Erkennung, genaue Wort-Zeiten) → Wörter in Datei-Zeit → als JSON zwischenspeichern.
 * Zwischenspeicher: %LOCALAPPDATA%\Veyra\cache\transcripts\<Datei-Schlüssel>\<Modell>-<Sprache>\<Nr>.json
 */

const CACHE_VERSION = 1

function transcriptDir(path: string, modelId: string, language: string): string {
  return join(cacheDir('transcripts'), mediaKey(path), `${modelId}-${language}`)
}

interface ChunkFile {
  v: number
  start: number
  end: number
  words: Word[]
}

async function readChunk(dir: string, c: Chunk): Promise<Word[] | null> {
  try {
    const data = JSON.parse(await readFile(join(dir, `${c.index}.json`), 'utf8')) as ChunkFile
    // passt nicht (andere Version oder Dateilänge) → neu erkennen
    if (data.v !== CACHE_VERSION || Math.abs(data.start - c.start) > 1e-6 || Math.abs(data.end - c.end) > 1e-6 || !Array.isArray(data.words)) return null
    return data.words
  } catch {
    return null
  }
}

/** Alle schon erkannten Wörter für diese Bereiche (Datei-Zeit) + wie viele Sekunden Ton noch fehlen. */
export async function cachedTranscript(req: TranscribeRequest): Promise<{ words: Word[]; missing: number }> {
  const dir = transcriptDir(req.path, req.modelId, req.language)
  const words: Word[] = []
  let missing = 0
  for (const c of chunksFor(req.duration, req.ranges)) {
    const w = await readChunk(dir, c)
    if (w) words.push(...w)
    else missing += c.end - c.start
  }
  return { words, missing }
}

/** Rechenkerne für whisper: alle bis auf zwei (Oberfläche bleibt flüssig), höchstens 10 (mehr bringt laut Messung nichts). */
const threads = (): number => Math.max(2, Math.min(10, availableParallelism() - 2))

/** whisper-cli für eine WAV-Datei; meldet Fortschritt 0..1, liefert das Log (für die Pausen-Zuordnung). */
function runWhisper(args: string[], signal: AbortSignal, onProgress: (p: number) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(whisperExe(), args, { windowsHide: true, signal })
    let err = ''
    proc.stdout.on('data', () => undefined) // Text steht auch in der JSON-Datei
    proc.stderr.on('data', (d: Buffer) => {
      const s = d.toString()
      err += s
      const m = /progress =\s*(\d+)%/g
      let x: RegExpExecArray | null
      let last = -1
      while ((x = m.exec(s))) last = Number(x[1])
      if (last >= 0) onProgress(last / 100)
    })
    proc.on('error', reject)
    proc.on('close', (code) => {
      if (signal.aborted) reject(signal.reason)
      else if (code === 0) resolve(err)
      else reject(new Error(`whisper.cpp Fehlercode ${code}: ${err.trim().split('\n').slice(-4).join(' | ')}`))
    })
  })
}

async function transcribeChunk(req: TranscribeRequest, c: Chunk, dir: string, signal: AbortSignal, onProgress: (p: number) => void): Promise<number> {
  const model = whisperModel(req.modelId)!
  const tmp = join(cacheDir('transcripts'), 'tmp')
  await mkdir(tmp, { recursive: true })
  const base = join(tmp, `${mediaKey(req.path)}-${req.modelId}-${req.language}-${c.index}`)
  const wav = `${base}.wav`
  try {
    // 1) Ton ausschneiden (schnell: ~0,2 s für 3 min)
    const ff = runFfmpeg(['-ss', c.from.toFixed(3), '-t', (c.to - c.from).toFixed(3), '-i', req.path, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav], c.to - c.from, () => undefined)
    const onAbort = (): void => ff.cancel()
    signal.addEventListener('abort', onAbort)
    try {
      await ff.done
    } finally {
      signal.removeEventListener('abort', onAbort)
    }
    signal.throwIfAborted()
    onProgress(0.03)

    // 2) erkennen
    const args = ['-m', modelPath(model), '-f', wav, '-l', req.language, '-t', String(threads()), '--vad', '-vm', modelPath(VAD_MODEL)]
    args.push('-ojf', '-of', base, '-nfa', '-dtw', model.dtw, '-sns', '-pp')
    const whisperLog = await runWhisper(args, signal, (p) => onProgress(0.03 + 0.97 * p))

    // 3) Ergebnis lesen, Zeiten aufs Original zurückrechnen, speichern
    const json: unknown = JSON.parse(await readFile(`${base}.json`, 'utf8'))
    const vad = parseVadSegments(whisperLog)
    if (!vad.length && /VAD is enabled/.test(whisperLog)) log('warn', 'Spracherkennung: keine Pausen-Zuordnung im Log gefunden – Wort-Zeiten evtl. ungenau')
    const words = wordsInChunk(parseWhisperJson(json, vad, c.from), c)
    const file: ChunkFile = { v: CACHE_VERSION, start: c.start, end: c.end, words }
    await writeFile(join(dir, `${c.index}.json`), JSON.stringify(file))
    return words.length
  } finally {
    await rm(wav, { force: true })
    await rm(`${base}.json`, { force: true })
  }
}

function notifyReady(path: string): void {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(IPC.transcriptReady, path)
}

export const transcribeJobKey = (req: Pick<TranscribeRequest, 'path' | 'modelId' | 'language'>): string => `transcribe:${req.path}|${req.modelId}|${req.language}`

/** Erkennung als Hintergrund-Job einreihen (Fortschritt + Abbrechen oben rechts und im Reiter „Untertitel“). */
export function transcribe(req: TranscribeRequest): void {
  if (!whisperModel(req.modelId)) throw new Error(`Unbekanntes Modell: ${req.modelId}`)
  enqueueJob({
    label: t('Untertitel erkennen: {file}', { file: basename(req.path) }),
    kind: 'transcribe',
    key: transcribeJobKey(req),
    lane: 'ai',
    start: (onProgress) => {
      const ctrl = new AbortController()
      const done = (async () => {
        const st = await speechStatus()
        if (!st.engine || !st.vad || !st.models[req.modelId]) throw new Error(t('Spracherkennung ist nicht eingerichtet (Reiter „Untertitel“ → Herunterladen)'))
        const dir = transcriptDir(req.path, req.modelId, req.language)
        await mkdir(dir, { recursive: true })
        const chunks = chunksFor(req.duration, req.ranges)
        const todo: Chunk[] = []
        for (const c of chunks) if (!(await readChunk(dir, c))) todo.push(c)
        const total = todo.reduce((s, c) => s + (c.end - c.start), 0)
        log('info', `Untertitel: ${basename(req.path)} – ${todo.length} von ${chunks.length} Abschnitten zu erkennen (${(total / 60).toFixed(1)} min, Modell ${req.modelId}, Sprache ${req.language}, ${threads()} Kerne, ${whisperExe()})`)
        const t0 = Date.now()
        let doneSecs = 0
        let wordCount = 0
        for (const c of todo) {
          const len = c.end - c.start
          const tc = Date.now()
          const n = await transcribeChunk(req, c, dir, ctrl.signal, (p) => onProgress(total > 0 ? (doneSecs + len * p) / total : 1))
          wordCount += n
          doneSecs += len
          log('info', `Untertitel: Abschnitt ${c.index} (${len.toFixed(0)} s) → ${n} Wörter in ${((Date.now() - tc) / 1000).toFixed(1)} s`)
          notifyReady(req.path) // Zwischenstand schon anzeigen
        }
        const secs = (Date.now() - t0) / 1000
        if (todo.length) log('info', `Untertitel fertig: ${wordCount} Wörter, ${(total / 60).toFixed(1)} min Ton in ${secs.toFixed(0)} s (${(total / Math.max(secs, 0.1)).toFixed(1)}× Echtzeit)`)
      })()
      return { done, cancel: () => ctrl.abort(new Error('abgebrochen')) }
    },
    onDone: () => notifyReady(req.path)
  })
}

export function registerTranscribeIpc(): void {
  // Reste eines hart beendeten Laufs (WAV-Stücke) wegräumen – beim Start läuft noch keine Erkennung
  void rm(join(cacheDir('transcripts'), 'tmp'), { recursive: true, force: true })
  ipcMain.handle(IPC.transcribe, (_e, req: TranscribeRequest) => transcribe(req))
  ipcMain.handle(IPC.transcriptGet, (_e, req: TranscribeRequest) => cachedTranscript(req))
}
