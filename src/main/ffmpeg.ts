import { app } from 'electron'
import { spawn, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { APP_NAME } from '@shared/app-info'
import { log } from './logger'

/** Ordner mit ffmpeg.exe/ffprobe.exe: im Entwicklungsmodus resources\bin, später neben der .exe. */
export function binDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'bin') : join(app.getAppPath(), 'resources', 'bin')
}
export const ffmpegPath = (): string => join(binDir(), 'ffmpeg.exe')
export const ffprobePath = (): string => join(binDir(), 'ffprobe.exe')

/** Zwischenspeicher (Proxys, Vorschaubilder, Wellenformen) in %LOCALAPPDATA%\Veyra\cache – nicht im Roaming-Profil. */
export function cacheDir(sub: string): string {
  const base = process.env['LOCALAPPDATA'] ?? app.getPath('userData')
  const dir = join(base, APP_NAME, 'cache', sub)
  mkdirSync(dir, { recursive: true })
  return dir
}

/** Eindeutiger Schlüssel je Quelldatei (Pfad + Größe + Änderungsdatum) für alle Zwischenspeicher. */
export function mediaKey(source: string): string {
  const st = statSync(source)
  return createHash('sha1').update(`${source}|${st.size}|${st.mtimeMs}`).digest('hex').slice(0, 16)
}

export function proxyPathFor(source: string): string {
  return join(cacheDir('proxies'), `${mediaKey(source)}.mp4`)
}

export interface FfmpegRun {
  /** Erfüllt sich mit der Dauer in Sekunden, scheitert mit Fehlertext. */
  done: Promise<number>
  cancel(): void
}

/**
 * Startet FFmpeg als Hintergrundprozess und meldet Fortschritt (0..1).
 * totalSeconds = erwartete Länge des Ergebnisses, für die Prozentanzeige.
 */
export function runFfmpeg(args: string[], totalSeconds: number, onProgress: (p: number) => void): FfmpegRun {
  const fullArgs = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-progress', 'pipe:1', ...args]
  log('info', `FFmpeg: ${fullArgs.join(' ')}`)
  const started = performance.now()
  let proc: ChildProcess | null = null
  let cancelled = false
  const done = new Promise<number>((resolve, reject) => {
    proc = spawn(ffmpegPath(), fullArgs, { windowsHide: true })
    let stderr = ''
    proc.stdout?.on('data', (buf: Buffer) => {
      const m = /out_time_us=(\d+)/g
      let match: RegExpExecArray | null
      let last = -1
      while ((match = m.exec(buf.toString()))) last = Number(match[1])
      if (last >= 0 && totalSeconds > 0) onProgress(Math.min(1, last / 1e6 / totalSeconds))
    })
    proc.stderr?.on('data', (buf: Buffer) => (stderr = (stderr + buf.toString()).slice(-4000)))
    proc.on('error', reject)
    proc.on('close', (code) => {
      const secs = (performance.now() - started) / 1000
      if (cancelled) reject(new Error('abgebrochen'))
      else if (code === 0) {
        onProgress(1)
        resolve(secs)
      } else reject(new Error(`FFmpeg Fehlercode ${code}: ${stderr.trim()}`))
    })
  })
  return {
    done,
    cancel: () => {
      cancelled = true
      proc?.kill()
    }
  }
}

/**
 * Proxy: 720p, H.264 über die AMD-Grafikkarte (h264_amf), Schlüsselbild alle 0,5 s
 * (schnelles Springen), Ton unverändert kopiert. Wird erst in eine .part-Datei
 * geschrieben, damit nie ein halber Proxy benutzt wird.
 */
export function createProxy(source: string, durationSec: number, onProgress: (p: number) => void): FfmpegRun & { output: string } {
  const output = proxyPathFor(source)
  const part = `${output}.part.mp4`
  const run = runFfmpeg(
    ['-i', source, '-vf', 'scale=-2:720', ...amfArgs('4M'), '-g', '30', '-bf', '0', '-c:a', 'copy', part],
    durationSec,
    onProgress
  )
  const done = run.done.then(
    (secs) => {
      renameSync(part, output)
      return secs
    },
    (err) => {
      if (existsSync(part)) unlinkSync(part)
      throw err
    }
  )
  return { output, done, cancel: run.cancel }
}

/** Gemeinsame Einstellungen für den AMD-Hardware-Encoder. */
export function amfArgs(bitrate: string): string[] {
  return ['-c:v', 'h264_amf', '-usage', 'transcoding', '-quality', 'speed', '-rc', 'cbr', '-b:v', bitrate]
}
