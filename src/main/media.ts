import { BrowserWindow, ipcMain } from 'electron'
import { automaticTestRun } from './test-mode'
import { execFile, spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import { promisify } from 'node:util'
import { IPC, type FilmstripInfo, type MediaCacheInfo } from '@shared/ipc'
import { newId } from '@shared/project/factory'
import type { MediaItem } from '@shared/project/types'
import { PEAKS_PER_SECOND, PeakBuilder, WAVEFORM_SAMPLE_RATE } from '@shared/waveform'
import { cacheDir, createProxy, ffmpegPath, ffprobePath, mediaKey, proxyPathFor, runFfmpeg } from './ffmpeg'
import { enqueueJob } from './jobs'
import { log } from './logger'
import { getSettings } from './settings'
import { streamRotation } from '@shared/rotation'
import { t } from '@shared/i18n'

const run = promisify(execFile)

export const VIDEO_EXT = ['mp4', 'mkv', 'mov', 'webm', 'm4v', 'avi']
export const AUDIO_EXT = ['mp3', 'wav', 'm4a', 'aac', 'ogg', 'flac', 'opus']
export const IMAGE_EXT = ['png', 'jpg', 'jpeg', 'webp', 'bmp']

const ext = (p: string): string => extname(p).slice(1).toLowerCase()
export const isSupported = (p: string): boolean => [...VIDEO_EXT, ...AUDIO_EXT, ...IMAGE_EXT].includes(ext(p))


interface ProbeStream {
  codec_type: string
  codec_name?: string
  width?: number
  height?: number
  avg_frame_rate?: string
  disposition?: { attached_pic?: number }
  side_data_list?: { rotation?: number }[]
  tags?: { rotate?: string }
}


/** Liest Länge, Größe, fps usw. einer Mediendatei mit ffprobe. */
export async function probeMedia(path: string): Promise<MediaItem> {
  const { stdout } = await run(ffprobePath(), ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path], {
    windowsHide: true,
    maxBuffer: 10 * 1024 * 1024
  })
  const data = JSON.parse(stdout) as { format?: { duration?: string }; streams?: ProbeStream[] }
  const streams = data.streams ?? []
  const v = streams.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic)
  const a = streams.find((s) => s.codec_type === 'audio')
  const isImage = IMAGE_EXT.includes(ext(path))
  const kind: MediaItem['kind'] = isImage ? 'image' : v ? 'video' : 'audio'
  if (!v && !a) throw new Error(t('Keine Video- oder Tonspur gefunden'))
  const [num, den] = (v?.avg_frame_rate ?? '0/1').split('/').map(Number)
  // Breite/Höhe so, wie das Video angezeigt wird (hochkant gefilmt → hochkant), nicht wie gespeichert
  const turned = v ? streamRotation(v) % 180 !== 0 : false
  return {
    id: newId(),
    path,
    name: basename(path, extname(path)),
    kind,
    duration: isImage ? 0 : Number(data.format?.duration ?? 0),
    width: turned ? v?.height : v?.width,
    height: turned ? v?.width : v?.height,
    fps: den && num > 0 ? num / den : undefined, // Ton-Dateien: keine Bildrate (nicht 0)
    hasVideo: !!v,
    hasAudio: !!a && !isImage
  }
}

/**
 * Projekte von vor 6.2 haben bei hochkant gefilmten Handy-Videos die gespeicherte (quer liegende)
 * Größe. Beim Öffnen einmal nachsehen und Breite/Höhe tauschen, wo eine Dreh-Angabe ±90° ist.
 * Nur Videos, die quer eingetragen sind und noch existieren; Fehler → Eintrag bleibt, wie er ist.
 */
export async function fixRotatedSizes(items: readonly MediaItem[]): Promise<MediaItem[]> {
  return Promise.all(
    items.map(async (m) => {
      if (m.kind !== 'video' || !m.width || !m.height || m.width <= m.height || !existsSync(m.path)) return m
      try {
        const args = ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:stream_side_data=rotation:stream_tags=rotate', '-of', 'json', m.path]
        const { stdout } = await run(ffprobePath(), args, { windowsHide: true })
        const v = (JSON.parse(stdout) as { streams?: ProbeStream[] }).streams?.[0]
        return v && streamRotation(v) % 180 !== 0 ? { ...m, width: m.height, height: m.width } : m
      } catch {
        return m
      }
    })
  )
}

function notifyCacheChanged(path: string): void {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(IPC.mediaCacheChanged, path)
}

const posterPath = (path: string): string => join(cacheDir('posters'), `${mediaKey(path)}.jpg`)

/** Vorschaubild einer Datei, falls schon im Zwischenspeicher (für den Startbildschirm). */
export function posterFor(path: string): string | null {
  try {
    if (!existsSync(path)) return null
    const p = posterPath(path)
    return existsSync(p) ? p : null
  } catch {
    return null
  }
}
const filmstripDir = (path: string): string => join(cacheDir('filmstrips'), mediaKey(path))
const waveformPath = (path: string): string => join(cacheDir('waveforms'), `${mediaKey(path)}_${PEAKS_PER_SECOND}.peaks`)

/** Was es zu einer Datei schon im Zwischenspeicher gibt. */
export function getCacheInfo(path: string): MediaCacheInfo {
  if (!existsSync(path)) return { missing: true, poster: null, proxy: null, filmstrip: null, waveform: null }
  const poster = posterPath(path)
  const proxy = proxyPathFor(path)
  const waveform = waveformPath(path)
  const manifest = join(filmstripDir(path), 'manifest.json')
  let filmstrip: FilmstripInfo | null = null
  if (existsSync(manifest)) {
    try {
      filmstrip = JSON.parse(readFileSync(manifest, 'utf8')) as FilmstripInfo
    } catch {
      filmstrip = null
    }
  }
  return {
    missing: false,
    poster: existsSync(poster) ? poster : null,
    proxy: existsSync(proxy) ? proxy : null,
    filmstrip,
    waveform: existsSync(waveform) ? waveform : null
  }
}

/**
 * Startet die Hintergrund-Jobs für eine Datei, falls noch nicht im Zwischenspeicher:
 * Vorschaubild (sofort), Filmstreifen für die Timeline, Proxy (nur für große Videos).
 */
export function prepareMedia(item: MediaItem): void {
  const { path } = item
  if (!existsSync(path)) return
  const info = getCacheInfo(path)
  const name = basename(path)

  if (!info.poster && item.kind !== 'audio') {
    const out = posterPath(path)
    const at = item.kind === 'image' ? 0 : Math.min(item.duration * 0.1, 30)
    enqueueJob({
      kind: 'poster',
      key: `poster:${path}`,
      label: t('Vorschaubild: {name}', { name }),
      lane: 'light',
      start: (p) => {
        const args = item.kind === 'image' ? ['-i', path] : ['-ss', String(at), '-i', path]
        return runFfmpeg([...args, '-frames:v', '1', '-vf', 'scale=320:-2', '-q:v', '4', out], 1, p)
      },
      onDone: () => notifyCacheChanged(path)
    })
  }

  if (!info.filmstrip && item.kind === 'video') {
    enqueueJob({
      kind: 'filmstrip',
      key: `filmstrip:${path}`,
      label: t('Filmstreifen: {name}', { name }),
      lane: 'light',
      start: (p) => createFilmstrip(path, item.duration, p),
      onDone: () => notifyCacheChanged(path)
    })
  }

  if (!info.waveform && item.hasAudio) {
    enqueueJob({
      kind: 'waveform',
      key: `waveform:${path}`,
      label: t('Tonwelle: {name}', { name }),
      lane: 'light',
      start: (p) => createWaveform(path, item.duration, p),
      onDone: () => notifyCacheChanged(path)
    })
  }

  // Proxy nur, wenn er sich lohnt: über 720p oder länger als 10 Minuten.
  // Abschaltbar in den Einstellungen („Proxys beim Import erstellen“).
  // Nicht bei automatischen Tests (Selbsttest/Technik-Test): der Proxy eines langen Videos lastet den PC
  // minutenlang voll aus und wird vom Test nicht gebraucht.
  const needsProxy = item.kind === 'video' && ((item.height ?? 0) > 720 || item.duration > 600)
  if (!info.proxy && needsProxy && !automaticTestRun() && getSettings().autoProxies) {
    enqueueJob({
      kind: 'proxy',
      key: `proxy:${path}`,
      label: t('Proxy: {name}', { name }),
      lane: 'heavy',
      start: (p) => createProxy(path, item.duration, p),
      onDone: () => {
        log('info', `Proxy fertig: ${path}`)
        notifyCacheChanged(path)
      }
    })
  }
}

/** Läuft gerade ein automatischer Test (per Umgebungsvariable gestartet)? */


/**
 * Filmstreifen: kleine Bilder (160×90) in regelmäßigen Abständen, zu Bögen à 8×8 zusammengefasst.
 * Nur Schlüsselbilder werden dekodiert → auch 3-Stunden-Videos in kurzer Zeit.
 */
function createFilmstrip(path: string, duration: number, onProgress: (p: number) => void): { done: Promise<unknown>; cancel(): void } {
  const dir = filmstripDir(path)
  const tmp = `${dir}.part`
  rmSync(tmp, { recursive: true, force: true })
  mkdirSync(tmp, { recursive: true })
  const interval = Math.max(2, duration / 1500)
  const cols = 8
  const rows = 8
  const w = 160
  const h = 90
  const vf = `fps=1/${interval.toFixed(3)},scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,tile=${cols}x${rows}`
  const r = runFfmpeg(['-skip_frame', 'nokey', '-i', path, '-an', '-vf', vf, '-q:v', '5', join(tmp, 'sheet_%03d.jpg')], duration, onProgress)
  const done = r.done.then(
    () => {
      const count = Math.ceil(duration / interval)
      const manifest: FilmstripInfo = {
        dir,
        interval,
        cols,
        rows,
        width: w,
        height: h,
        count,
        sheets: Math.ceil(count / (cols * rows))
      }
      writeFileSync(join(tmp, 'manifest.json'), JSON.stringify(manifest))
      rmSync(dir, { recursive: true, force: true })
      renameSync(tmp, dir)
    },
    (err) => {
      rmSync(tmp, { recursive: true, force: true })
      throw err
    }
  )
  return { done, cancel: r.cancel }
}

/**
 * Tonwelle: FFmpeg liefert den Ton als Mono-Rohdaten (8 kHz) über eine Pipe, daraus werden
 * laufend Spitzenwerte gebildet – es wird nie der ganze Ton im Speicher gehalten.
 */
function createWaveform(path: string, duration: number, onProgress: (p: number) => void): { done: Promise<unknown>; cancel(): void } {
  const out = waveformPath(path)
  const args = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-i', path, '-vn', '-sn', '-dn', '-ac', '1', '-ar', String(WAVEFORM_SAMPLE_RATE), '-f', 's16le', 'pipe:1']
  log('info', `FFmpeg (Tonwelle): ${args.join(' ')}`)
  const proc = spawn(ffmpegPath(), args, { windowsHide: true })
  const builder = new PeakBuilder()
  const expected = Math.max(1, duration * WAVEFORM_SAMPLE_RATE * 2)
  let received = 0
  let lastReport = 0
  let cancelled = false
  let stderr = ''
  const done = new Promise<void>((resolve, reject) => {
    proc.stdout.on('data', (buf: Buffer) => {
      builder.pushBytes(buf)
      received += buf.length
      if (received - lastReport > 2_000_000) {
        lastReport = received
        onProgress(Math.min(0.99, received / expected))
      }
    })
    proc.stderr.on('data', (buf: Buffer) => (stderr = (stderr + buf.toString()).slice(-4000)))
    proc.on('error', reject)
    proc.on('close', (code) => {
      if (cancelled) return reject(new Error('abgebrochen'))
      if (code !== 0) return reject(new Error(`FFmpeg Fehlercode ${code}: ${stderr.trim()}`))
      const tmp = `${out}.part`
      writeFileSync(tmp, builder.finish())
      renameSync(tmp, out)
      onProgress(1)
      resolve()
    })
  })
  return {
    done,
    cancel: () => {
      cancelled = true
      proc.kill()
    }
  }
}

/**
 * Reste abgebrochener Jobs löschen (z. B. halbfertige Proxys, wenn das Programm mitten in der
 * Arbeit geschlossen wurde). Läuft einmal beim Start, bevor neue Jobs beginnen.
 */
export function cleanStaleParts(): void {
  for (const sub of ['proxies', 'filmstrips', 'waveforms', 'posters', 'beats', 'masks']) {
    try {
      const dir = cacheDir(sub)
      for (const name of readdirSync(dir)) {
        if (!name.includes('.part')) continue
        rmSync(join(dir, name), { recursive: true, force: true })
        log('info', `Rest eines abgebrochenen Jobs gelöscht: ${sub}\\${name}`)
      }
    } catch (err) {
      log('warn', `Aufräumen im Zwischenspeicher (${sub}): ${String(err)}`)
    }
  }
}

export function registerMediaIpc(): void {
  ipcMain.handle(IPC.mediaProbe, async (_e, paths: string[]) => {
    const items: MediaItem[] = []
    const errors: string[] = []
    for (const p of paths) {
      if (!isSupported(p)) {
        errors.push(t('{file}: Dateityp wird nicht unterstützt', { file: basename(p) }))
        continue
      }
      try {
        if (!statSync(p).isFile()) continue
        items.push(await probeMedia(p))
      } catch (err) {
        log('error', `Import fehlgeschlagen: ${p}: ${String(err)}`)
        errors.push(t('{file}: konnte nicht gelesen werden', { file: basename(p) }))
      }
    }
    return { items, errors }
  })
  ipcMain.handle(IPC.mediaPrepare, (_e, items: MediaItem[]) => items.forEach(prepareMedia))
  ipcMain.handle(IPC.mediaCacheInfo, (_e, path: string) => getCacheInfo(path))
}
