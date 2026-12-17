import { BrowserWindow, ipcMain } from 'electron'
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { BEAT_SAMPLE_RATE, BEATS_VERSION, type BeatResult } from '@shared/audio/beats'
import { IPC, type BeatsRequest } from '@shared/ipc'
import createBeatsWorker from './beats-worker?nodeWorker'
import { cacheDir, ffmpegPath, mediaKey } from './ffmpeg'
import { enqueueJob, type JobHandle } from './jobs'
import { log } from './logger'
import { t } from '@shared/i18n'

/**
 * Beat-Erkennung als Hintergrund-Job: FFmpeg liefert den Ton als Mono-Rohdaten (11 025 Hz) über eine
 * Pipe, ein Rechen-Thread (beats-worker) wertet ihn laufend aus. Ergebnis pro Datei im Zwischenspeicher
 * (`cache\beats\<Datei-Schlüssel>_v<Version>.json`) → beim zweiten Mal sofort da.
 */
const beatsPath = (path: string): string => join(cacheDir('beats'), `${mediaKey(path)}_v${BEATS_VERSION}.json`)

/** Schon erkannte Beats einer Datei (null = noch nicht erkannt). */
export function cachedBeats(path: string): BeatResult | null {
  try {
    if (!existsSync(path)) return null
    const file = beatsPath(path)
    if (!existsSync(file)) return null
    const r = JSON.parse(readFileSync(file, 'utf8')) as BeatResult
    return r.v === BEATS_VERSION && Array.isArray(r.beats) ? r : null
  } catch (err) {
    log('warn', `Beats im Zwischenspeicher nicht lesbar (${path}): ${String(err)}`)
    return null
  }
}

function notifyReady(path: string, error: string | null): void {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(IPC.beatsReady, path, error)
}

/** Höchstens so viele Bytes warten auf den Rechen-Thread, dann pausiert FFmpeg kurz */
const MAX_INFLIGHT = 8 * 1024 * 1024

function analyze(path: string, duration: number, onProgress: (p: number) => void): JobHandle {
  const args = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-i', path, '-vn', '-sn', '-dn', '-ac', '1', '-ar', String(BEAT_SAMPLE_RATE), '-f', 's16le', 'pipe:1']
  log('info', `FFmpeg (Beats): ${args.join(' ')}`)
  const t0 = Date.now()
  const proc = spawn(ffmpegPath(), args, { windowsHide: true })
  const worker = createBeatsWorker({})
  const expected = Math.max(1, duration * BEAT_SAMPLE_RATE * 2)
  let received = 0
  let inflight = 0
  let lastReport = 0
  let cancelled = false
  let stderr = ''
  const done = new Promise<void>((resolve, reject) => {
    const fail = (err: unknown): void => {
      proc.kill()
      void worker.terminate()
      reject(err instanceof Error ? err : new Error(String(err)))
    }
    worker.on('error', fail)
    worker.on('message', (m: { type: 'ack'; bytes: number } | { type: 'result'; result: BeatResult; onsetMs: number; trackMs: number }) => {
      if (m.type === 'ack') {
        inflight -= m.bytes
        if (inflight < MAX_INFLIGHT / 4 && proc.stdout.isPaused()) proc.stdout.resume()
        return
      }
      void worker.terminate()
      try {
        const out = beatsPath(path)
        writeFileSync(`${out}.part`, JSON.stringify(m.result))
        renameSync(`${out}.part`, out)
      } catch (err) {
        return reject(err instanceof Error ? err : new Error(String(err)))
      }
      const secs = (Date.now() - t0) / 1000
      log(
        'info',
        `Beats fertig: ${basename(path)} – ${m.result.beats.length} Beats, Tempo ${m.result.tempo ?? '–'} BPM, ${(duration / 60).toFixed(1)} min Ton in ${secs.toFixed(1)} s (Auswertung ${(m.onsetMs / 1000).toFixed(1)} s + ${(m.trackMs / 1000).toFixed(1)} s)`
      )
      onProgress(1)
      resolve()
    })
    proc.stdout.on('data', (buf: Buffer) => {
      const bytes = new Uint8Array(buf.length)
      bytes.set(buf)
      inflight += bytes.length
      received += bytes.length
      worker.postMessage({ type: 'data', bytes }, [bytes.buffer])
      if (inflight > MAX_INFLIGHT) proc.stdout.pause()
      if (received - lastReport > 1_000_000) {
        lastReport = received
        onProgress(Math.min(0.97, received / expected))
      }
    })
    proc.stderr.on('data', (buf: Buffer) => (stderr = (stderr + buf.toString()).slice(-4000)))
    proc.on('error', fail)
    proc.on('close', (code) => {
      if (cancelled) {
        void worker.terminate()
        return reject(new Error('abgebrochen'))
      }
      if (code !== 0) return fail(new Error(`FFmpeg Fehlercode ${code}: ${stderr.trim()}`))
      worker.postMessage({ type: 'end' })
    })
  })
  return {
    done,
    cancel: () => {
      cancelled = true
      proc.kill()
      void worker.terminate()
    }
  }
}

/** Beat-Erkennung für eine Datei einreihen (sofort fertig, wenn schon im Zwischenspeicher). */
export function detectBeats(req: BeatsRequest): void {
  if (cachedBeats(req.path)) return notifyReady(req.path, null)
  enqueueJob({
    label: t('Beats finden: {file}', { file: basename(req.path) }),
    kind: 'beats',
    key: `beats:${req.path}`,
    lane: 'light',
    start: (onProgress) => {
      const h = analyze(req.path, req.duration, onProgress)
      h.done.catch((err: unknown) => notifyReady(req.path, err instanceof Error ? err.message : String(err)))
      return h
    },
    onDone: () => notifyReady(req.path, null)
  })
}

export function registerBeatsIpc(): void {
  ipcMain.handle(IPC.beatsDetect, (_e, req: BeatsRequest) => detectBeats(req))
  ipcMain.handle(IPC.beatsGet, (_e, path: string) => cachedBeats(path))
}
