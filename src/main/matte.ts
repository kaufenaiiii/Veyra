import { app, BrowserWindow, ipcMain } from 'electron'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { existsSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { mkdir } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { IPC, type MatteFiles, type MatteRequest, type MatteStatus } from '@shared/ipc'
import {
  chunkRanges,
  formatMB,
  MATTE_MODELS,
  MATTE_VERSION,
  matteModel,
  matteRate,
  missingForIndex,
  netFor,
  type MatteIndex,
  type MatteNet,
  type MatteSegment,
  type SourceRange
} from '@shared/matte'
import { CUTOUT_MODELS, type CutoutModel } from '@shared/project/types'
import type { MatteWorkerOut } from './matte-worker'
import createMatteWorker from './matte-worker?nodeWorker'
import { downloadFile } from './download'
import { cacheDir, ffmpegPath, mediaKey } from './ffmpeg'
import { currentJobs, enqueueJob, type JobHandle } from './jobs'
import { log } from './logger'
import { t } from '@shared/i18n'

/**
 * Hintergrund entfernen als Hintergrund-Job:
 * 1. KI-Netz beim ersten Gebrauch herunterladen (%APPDATA%\Veyra\matte\, Prüfsumme) – eigener Job.
 * 2. Für die gebrauchten Stellen einer Datei: FFmpeg liefert Bilder in Netzgröße (höchstens 30/s) →
 *    Rechen-Thread (matte-worker) macht Masken → zweites FFmpeg schreibt sie als Graustufen-Video.
 * Ergebnis im Zwischenspeicher `cache\masks\<Datei-Schlüssel>_<Modell>_v<Version>.json` (+ Stücke).
 * Abbrechen verliert nur das gerade laufende Stück (höchstens eine Minute Video).
 */

const netsDir = (): string => join(app.getPath('userData'), 'matte')
const netPath = (net: MatteNet): string => join(netsDir(), net.file)
const indexPath = (path: string, model: CutoutModel): string => join(cacheDir('masks'), `${mediaKey(path)}_${model}_v${MATTE_VERSION}.json`)

function hasNet(net: MatteNet): boolean {
  try {
    return statSync(netPath(net)).size === net.size
  } catch {
    return false
  }
}

export function matteStatus(): MatteStatus {
  const nets: Record<string, boolean> = {}
  for (const m of MATTE_MODELS) for (const n of [m.landscape, m.portrait]) if (n) nets[n.file] = hasNet(n)
  return { nets }
}

function readIndex(path: string, model: CutoutModel): MatteIndex | null {
  try {
    if (!existsSync(path)) return null
    const file = indexPath(path, model)
    if (!existsSync(file)) return null
    const ix = JSON.parse(readFileSync(file, 'utf8')) as MatteIndex
    if (ix.v !== MATTE_VERSION || ix.model !== model || !Array.isArray(ix.segments)) return null
    // fehlt eine Masken-Datei (z. B. von Hand gelöscht), gilt diese Stelle als nicht berechnet
    const dir = cacheDir('masks')
    return { ...ix, segments: ix.segments.filter((s) => s.frames === 0 || existsSync(join(dir, s.file))) }
  } catch (err) {
    log('warn', `Masken-Verzeichnis nicht lesbar (${path}): ${String(err)}`)
    return null
  }
}

function writeIndex(path: string, ix: MatteIndex): void {
  const file = indexPath(path, ix.model)
  writeFileSync(`${file}.part`, JSON.stringify(ix))
  renameSync(`${file}.part`, file)
}

export function matteFiles(path: string, model: CutoutModel): MatteFiles | null {
  const index = readIndex(path, model)
  return index ? { index, dir: cacheDir('masks') } : null
}

function notifyReady(path: string, model: CutoutModel, error: string | null): void {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(IPC.matteReady, path, model, error)
}

// ---------------------------------------------------------------- Masken für ein Stück berechnen

/** Höchstens so viele Bilder warten auf den Rechen-Thread, dann pausiert FFmpeg kurz */
const MAX_INFLIGHT = 4

interface ChunkRun {
  done: Promise<MatteSegment>
  cancel(): void
}

/**
 * Ein Stück: Bilder holen → Masken → Datei. Der Rechen-Thread läuft über alle Stücke weiter
 * (Netz nur einmal laden); `onFrame` meldet jedes fertige Masken-Bild.
 */
function runChunk(
  req: MatteRequest,
  net: MatteNet,
  rate: number,
  range: SourceRange,
  worker: ReturnType<typeof createMatteWorker>,
  onFrame: (n: number) => void
): ChunkRun {
  const frameBytes = net.w * net.h * 3
  const scale = `scale=${net.w}:${net.h}:flags=bilinear,format=rgb24`
  const decArgs = req.image
    ? ['-hide_banner', '-nostdin', '-loglevel', 'error', '-i', req.path, '-frames:v', '1', '-an', '-sn', '-dn', '-vf', scale, '-f', 'rawvideo', 'pipe:1']
    : ['-hide_banner', '-nostdin', '-loglevel', 'error', '-ss', range.from.toFixed(3), '-i', req.path, '-t', (range.to - range.from).toFixed(3)]
        .concat(['-an', '-sn', '-dn', '-vf', `fps=${rate},${scale}`, '-f', 'rawvideo', 'pipe:1'])
  const name = `${mediaKey(req.path)}_${req.model}_v${MATTE_VERSION}_${Math.round(range.from * 1000)}.${req.image ? 'png' : 'mp4'}`
  const out = join(cacheDir('masks'), name)
  const part = `${out}.part.${req.image ? 'png' : 'mp4'}`
  const encArgs = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', `${net.w}x${net.h}`, '-r', String(rate), '-i', 'pipe:0']
    .concat(req.image ? ['-frames:v', '1', '-update', '1', part] : ['-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-g', String(rate), '-bf', '0', '-movflags', '+faststart', part])

  const dec = spawn(ffmpegPath(), decArgs, { windowsHide: true })
  let enc: ChildProcessWithoutNullStreams | null = null
  let cancelled = false
  let decErr = ''
  let encErr = ''

  const done = new Promise<MatteSegment>((resolve, reject) => {
    let finished = false
    let posted = 0
    let received = 0
    let decoderDone = false
    let cur = new Uint8Array(frameBytes)
    let fill = 0
    let encClosed: Promise<number | null> | null = null

    const cleanup = (): void => {
      worker.off('message', onMessage)
      worker.off('error', fail)
    }
    function fail(err: unknown): void {
      if (finished) return
      finished = true
      cleanup()
      dec.kill()
      // halbe Datei weg – erst wenn FFmpeg sie losgelassen hat (Windows sperrt offene Dateien)
      const removePart = (): void => {
        try {
          rmSync(part, { force: true })
        } catch {
          /* noch gesperrt → räumt der nächste Programmstart weg */
        }
      }
      if (enc && enc.exitCode === null && enc.signalCode === null) {
        enc.once('close', removePart)
        enc.kill()
      } else removePart()
      reject(err instanceof Error ? err : new Error(String(err)))
    }
    async function finish(): Promise<void> {
      if (finished) return
      if (received === 0) {
        // an dieser Stelle gibt es kein Bild → als erledigt merken, ohne Datei
        finished = true
        cleanup()
        return resolve({ from: range.from, to: range.to, frames: 0, file: '' })
      }
      enc!.stdin.end()
      const code = await encClosed!
      if (finished) return
      if (cancelled) return fail(new Error('abgebrochen'))
      if (code !== 0) return fail(new Error(`FFmpeg (Masken schreiben) Fehlercode ${code}: ${encErr.trim()}`))
      try {
        renameSync(part, out)
      } catch (err) {
        return fail(err)
      }
      finished = true
      cleanup()
      resolve({ from: range.from, to: range.to, frames: received, file: name })
    }
    function onMessage(m: MatteWorkerOut): void {
      if (finished) return
      if (m.type === 'error') return fail(new Error(m.message))
      if (m.type !== 'mask') return
      if (!enc) {
        enc = spawn(ffmpegPath(), encArgs, { windowsHide: true })
        enc.stderr.on('data', (b: Buffer) => (encErr = (encErr + b.toString()).slice(-4000)))
        enc.on('error', fail)
        enc.stdin.on('error', () => undefined) // Fehler kommt über den Rückgabecode
        const e = enc
        encClosed = new Promise((r) => e.on('close', r))
      }
      received++
      enc.stdin.write(m.gray)
      onFrame(1)
      if (received >= posted - MAX_INFLIGHT / 2 && dec.stdout.isPaused()) dec.stdout.resume()
      if (decoderDone && received === posted) void finish()
    }
    worker.on('message', onMessage)
    worker.on('error', fail)

    dec.stdout.on('data', (buf: Buffer) => {
      // nach Abbruch/Fehler nichts mehr an den Rechen-Thread schicken
      if (finished || cancelled) return
      let off = 0
      while (off < buf.length) {
        const n = Math.min(frameBytes - fill, buf.length - off)
        cur.set(buf.subarray(off, off + n), fill)
        fill += n
        off += n
        if (fill === frameBytes) {
          worker.postMessage({ type: 'frame', id: posted++, rgb: cur }, [cur.buffer])
          cur = new Uint8Array(frameBytes)
          fill = 0
        }
      }
      if (posted - received >= MAX_INFLIGHT) dec.stdout.pause()
    })
    dec.stderr.on('data', (b: Buffer) => (decErr = (decErr + b.toString()).slice(-4000)))
    dec.on('error', fail)
    dec.on('close', (code) => {
      if (cancelled) return fail(new Error('abgebrochen'))
      if (code !== 0) return fail(new Error(`FFmpeg (Bilder lesen) Fehlercode ${code}: ${decErr.trim()}`))
      decoderDone = true
      if (received === posted) void finish()
    })
  })
  return {
    done,
    cancel: () => {
      cancelled = true
      dec.kill()
      enc?.kill()
    }
  }
}

// ---------------------------------------------------------------- Job: alle fehlenden Stellen einer Datei

function computeJob(req: MatteRequest, net: MatteNet, chunks: SourceRange[], onProgress: (p: number) => void): JobHandle {
  const rate = req.image ? 1 : matteRate(req.fps)
  const total = req.image ? 1 : chunks.reduce((s, r) => s + (r.to - r.from), 0)
  const worker = createMatteWorker({ workerData: { modelPath: netPath(net), net } })
  let current: ChunkRun | null = null
  let cancelled = false
  const t0 = Date.now()
  // Rechen-Thread sauber beenden: er rechnet das laufende Bild fertig, gibt das KI-Netz frei und
  // beendet sich selbst. Hartes Beenden nur, wenn er nach 10 s noch läuft.
  let stopped = false
  const stopWorker = (why: string): void => {
    if (stopped) return
    stopped = true
    const hard = setTimeout(() => {
      log('warn', `Freistellen: Rechen-Thread reagiert nicht (${why}) – wird hart beendet`)
      void worker.terminate()
    }, 10_000)
    worker.once('exit', (code) => {
      clearTimeout(hard)
      log('info', `Freistellen: Rechen-Thread beendet (${why}, Code ${code})`)
    })
    worker.postMessage({ type: 'stop' })
  }

  const done = (async () => {
    let ep = '?'
    // Fehler zwischen zwei Stücken nur merken (im Stück selbst bricht runChunk ab)
    worker.on('error', (err) => log('warn', `Freistellen: Rechen-Thread: ${String(err)}`))
    worker.on('message', (m: MatteWorkerOut) => {
      if (m.type === 'ready') {
        ep = m.ep === 'dml' ? 'Grafikkarte' : 'Prozessor'
        log('info', `Freistellen: KI-Netz ${net.file} geladen in ${m.loadMs} ms (${ep})`)
      }
    })
    let doneSec = 0
    let frames = 0
    let ok = false
    try {
      for (const range of chunks) {
        if (cancelled) throw new Error('abgebrochen')
        const len = req.image ? 1 : range.to - range.from
        let inChunk = 0
        current = runChunk(req, net, rate, range, worker, (n) => {
          inChunk += n
          frames += n
          onProgress(Math.min(0.99, (doneSec + Math.min(len, inChunk / rate)) / total))
        })
        const seg = await current.done
        current = null
        doneSec += len
        // gleich ins Verzeichnis → bei Abbruch bleibt das Fertige erhalten
        let ix = readIndex(req.path, req.model)
        if (!ix || ix.net !== net.file || ix.rate !== rate) ix = { v: MATTE_VERSION, model: req.model, net: net.file, rate, w: net.w, h: net.h, segments: [] }
        ix.segments = [...ix.segments.filter((s) => s.from !== seg.from), seg].sort((a, b) => a.from - b.from)
        writeIndex(req.path, ix)
      }
      const secs = (Date.now() - t0) / 1000
      log('info', `Freistellen fertig: ${basename(req.path)} (${req.model}) – ${frames} Masken in ${secs.toFixed(1)} s (${ep}, ${frames ? ((secs * 1000) / frames).toFixed(1) : '–'} ms/Bild)`)
      onProgress(1)
      ok = true
    } finally {
      stopWorker(cancelled ? 'abgebrochen' : ok ? 'fertig' : 'Fehler')
    }
  })()
  return {
    done,
    cancel: () => {
      log('info', `Freistellen abgebrochen: ${basename(req.path)} (${req.model})`)
      cancelled = true
      current?.cancel()
      stopWorker('abgebrochen')
    }
  }
}

function enqueueCompute(req: MatteRequest, net: MatteNet, chunks: SourceRange[]): void {
  const key = `matte:${req.model}:${req.path}`
  enqueueJob({
    label: t('Hintergrund entfernen ({model}): {file}', { model: t(matteModel(req.model).name), file: basename(req.path) }),
    kind: 'matte',
    key,
    lane: 'ai',
    start: (onProgress) => {
      try {
        const h = computeJob(req, net, chunks, onProgress)
        h.done.catch((err: unknown) => notifyReady(req.path, req.model, err instanceof Error ? err.message : String(err)))
        return h
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err)
        notifyReady(req.path, req.model, msg)
        return { done: Promise.reject(new Error(msg)), cancel: () => undefined }
      }
    },
    onDone: () => notifyReady(req.path, req.model, null)
  })
}

// ---------------------------------------------------------------- KI-Netz herunterladen

/** Anfragen, die auf ein KI-Netz warten (Dateiname → Anfragen) */
const waiting = new Map<string, MatteRequest[]>()

function downloadNet(net: MatteNet, model: CutoutModel): void {
  enqueueJob({
    label: t('KI-Modell laden: {model} ({size})', { model: t(matteModel(model).name), size: formatMB(net.size) }),
    kind: 'matte-download',
    key: `matte-net:${net.file}`,
    lane: 'net',
    start: (onProgress) => {
      const ctrl = new AbortController()
      const done = (async () => {
        await mkdir(netsDir(), { recursive: true })
        const t0 = Date.now()
        log('info', `Freistellen: lade KI-Netz ${net.file} (${formatMB(net.size)})`)
        await downloadFile({ ...net, dest: netPath(net), signal: ctrl.signal, onProgress: (r, t) => onProgress(t > 0 ? Math.min(1, r / t) : 0) })
        log('info', `Freistellen: KI-Netz ${net.file} geladen in ${((Date.now() - t0) / 1000).toFixed(1)} s`)
      })()
      done.catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err)
        log('warn', `Freistellen: KI-Netz ${net.file} nicht geladen: ${msg}`)
        for (const r of waiting.get(net.file) ?? []) notifyReady(r.path, r.model, msg)
        waiting.delete(net.file)
      })
      return { done, cancel: () => ctrl.abort(new Error('abgebrochen')) }
    },
    onDone: () => {
      const list = waiting.get(net.file) ?? []
      waiting.delete(net.file)
      for (const r of list) startMatte(r)
    }
  })
}

/** Fehlende Masken berechnen lassen (sofort fertig, wenn alles schon da ist). */
export function startMatte(req: MatteRequest): void {
  if (!CUTOUT_MODELS.includes(req.model) || !existsSync(req.path)) return notifyReady(req.path, req.model, t('Datei nicht gefunden'))
  const net = netFor(req.model, req.width, req.height)
  let index = readIndex(req.path, req.model)
  if (index && index.net !== net.file) index = null
  const missing = missingForIndex(index, req.ranges, req.image)
  if (missing.length === 0) return notifyReady(req.path, req.model, null)
  if (!hasNet(net)) {
    const list = waiting.get(net.file) ?? []
    waiting.set(net.file, [...list.filter((r) => !(r.path === req.path && r.model === req.model)), req])
    return downloadNet(net, req.model)
  }
  enqueueCompute(req, net, req.image ? missing : chunkRanges(missing))
}

/** Heruntergeladenes KI-Netz löschen (Einstellungen). Nicht, solange freigestellt oder geladen wird. */
function removeNet(file: string): string | null {
  const net = MATTE_MODELS.flatMap((m) => [m.landscape, m.portrait]).find((n) => n?.file === file)
  if (!net) return 'Unbekanntes Modell'
  const busy = currentJobs().find((j) => (j.kind === 'matte' || j.kind === 'matte-download') && (j.state === 'running' || j.state === 'queued'))
  if (busy) return t('Gerade läuft „{job}“ – bitte warten oder die Aufgabe abbrechen.', { job: busy.label })
  rmSync(netPath(net), { force: true })
  rmSync(`${netPath(net)}.part`, { force: true })
  log('info', `Freistellen: KI-Netz ${file} gelöscht`)
  return null
}

export function registerMatteIpc(): void {
  ipcMain.handle(IPC.matteStatus, () => matteStatus())
  ipcMain.handle(IPC.matteRemoveNet, (_e, file: string) => removeNet(file))
  ipcMain.handle(IPC.matteStart, (_e, req: MatteRequest) => startMatte(req))
  ipcMain.handle(IPC.matteGet, (_e, path: string, model: CutoutModel) => matteFiles(path, model))
}
