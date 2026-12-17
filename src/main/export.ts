import { BrowserWindow, dialog, ipcMain, shell, type IpcMainEvent, type IpcMainInvokeEvent } from 'electron'
import { existsSync, renameSync, rmSync, statSync } from 'node:fs'
import { open, rename, writeFile, type FileHandle } from 'node:fs/promises'
import { basename } from 'node:path'
import type { ExportRequest, ExportResult } from '@shared/export'
import { IPC, type ExportFinishedInfo } from '@shared/ipc'
import { srtPathFor } from '@shared/srt'
import { enqueueJob, type JobHandle } from './jobs'
import { log } from './logger'
import { loadRenderer, preloadPath } from './window-load'
import { t, tx } from '@shared/i18n'

/**
 * Export: läuft in einem eigenen, unsichtbaren Fenster (eigener Prozess) – so bleibt die
 * Oberfläche flüssig. Das Export-Fenster benutzt dieselbe Render-Pipeline wie die Vorschau.
 * Geschrieben wird erst in eine Zwischendatei; erst wenn alles fertig ist, bekommt sie den
 * richtigen Namen. Ein abgebrochener Export hinterlässt also keine kaputte Datei.
 */
interface Running {
  req: ExportRequest
  win: BrowserWindow
  file: Promise<FileHandle>
  tmp: string
  onProgress(p: number): void
  finish(err: Error | null, result?: ExportResult): void
}
const running = new Map<number, Running>()

function notifyFinished(info: ExportFinishedInfo): void {
  taskbarProgress(-1)
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send(IPC.exportFinished, info)
}

/** Fortschritt unten in der Windows-Taskleiste (-1 = keiner) */
function taskbarProgress(p: number): void {
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed() && w.isVisible()) w.setProgressBar(p)
}

const VIDEO_EXT = /\.(mp4|mov|mkv|webm)$/i
const EXT_NAMES: Record<string, string> = { mp4: tx('MP4-Video'), mov: tx('MOV-Video (Apple)'), mkv: tx('MKV-Video'), webm: tx('WebM-Video') }

function startExport(req: ExportRequest, onProgress: (p: number) => void): JobHandle {
  const tmp = `${req.outPath}.veyra-teil`
  const win = new BrowserWindow({
    show: false,
    width: 320,
    height: 240,
    webPreferences: { preload: preloadPath(), sandbox: false, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false }
  })
  const wcId = win.webContents.id
  const file = open(tmp, 'w')
  let settled = false
  let cancelled = false
  const started = Date.now()

  const done = new Promise<void>((resolve, reject) => {
    const entry: Running = {
      req,
      win,
      file,
      tmp,
      onProgress,
      finish: (err, result) => {
        if (settled) return
        settled = true
        running.delete(wcId)
        void (async () => {
          await file.then((f) => f.close()).catch(() => undefined)
          if (!win.isDestroyed()) win.destroy()
          if (err) {
            rmSync(tmp, { force: true })
            if (!cancelled) log('error', `Export fehlgeschlagen: ${err.message}`)
            notifyFinished({ outPath: req.outPath, ok: false, cancelled, message: err.message })
            reject(err)
            return
          }
          try {
            rmSync(req.outPath, { force: true })
            renameSync(tmp, req.outPath)
          } catch (e) {
            notifyFinished({ outPath: req.outPath, ok: false, message: String(e) })
            reject(e as Error)
            return
          }
          // Untertitel-Datei daneben (ein Fehler hier macht das fertige Video nicht kaputt)
          let srtPath: string | undefined
          if (req.srt) {
            try {
              srtPath = srtPathFor(req.outPath)
              await writeSrt(srtPath, req.srt)
              log('info', `Untertitel-Datei gespeichert: ${srtPath}`)
            } catch (e) {
              log('error', `Untertitel-Datei konnte nicht gespeichert werden: ${String(e)}`)
              srtPath = undefined
            }
          }
          let bytes: number | undefined
          try {
            bytes = statSync(req.outPath).size
          } catch {
            bytes = undefined
          }
          const secs = (Date.now() - started) / 1000
          log(
            'info',
            `Export fertig: ${req.outPath} (${req.width}×${req.height} @ ${req.fps}, ${req.codec}, ${(req.end - req.start).toFixed(1)} s Video in ${secs.toFixed(1)} s, ` +
              `${result?.hardware ? 'Hardware' : 'Software'}-Kodierung, Ton ${result?.audioCodec}, ${bytes !== undefined ? `${(bytes / 1e6).toFixed(1)} MB` : '?'})`
          )
          notifyFinished({ outPath: req.outPath, ok: true, result, srtPath, bytes })
          resolve()
        })()
      }
    }
    running.set(wcId, entry)
    win.webContents.on('render-process-gone', (_e, d) => entry.finish(new Error(`Export-Prozess beendet: ${d.reason}`)))
    file.catch((err: unknown) => entry.finish(new Error(t('Datei kann nicht geschrieben werden: {error}', { error: String(err) }))))
    loadRenderer(win, 'export').catch((err: unknown) => entry.finish(new Error(`Export-Fenster: ${String(err)}`)))
  })

  return {
    done,
    cancel: () => {
      cancelled = true
      running.get(wcId)?.finish(new Error('abgebrochen'))
    }
  }
}

/** SRT schreiben: UTF-8 mit BOM (ältere Windows-Player zeigen Umlaute sonst falsch), erst .tmp, dann umbenennen. */
async function writeSrt(path: string, content: string): Promise<void> {
  if (!/\.srt$/i.test(path)) throw new Error('Nur .srt-Dateien')
  await writeFile(`${path}.tmp`, `\ufeff${content}`, 'utf8')
  await rename(`${path}.tmp`, path)
}

function entryFor(e: IpcMainInvokeEvent | IpcMainEvent): Running {
  const r = running.get(e.sender.id)
  if (!r) throw new Error('Kein laufender Export für dieses Fenster')
  return r
}

export function registerExportIpc(): void {
  ipcMain.handle(IPC.exportPickPath, async (e, defaultPath: string, ext: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const x = EXT_NAMES[ext] ? ext : 'mp4'
    const opts = { title: t('Video exportieren'), defaultPath, filters: [{ name: t(EXT_NAMES[x]!), extensions: [x] }] }
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    return r.canceled || !r.filePath ? null : r.filePath
  })
  ipcMain.handle(IPC.exportStart, (_e, req: ExportRequest) => {
    log('info', `Export eingereiht: ${req.outPath} (${req.width}×${req.height} @ ${req.fps}, ${req.start.toFixed(2)}–${req.end.toFixed(2)} s)`)
    enqueueJob({
      kind: 'export',
      key: `export:${req.outPath}`,
      label: t('Export: {file}', { file: basename(req.outPath) }),
      lane: 'export',
      start: (p) =>
        startExport(req, (x) => {
          p(x)
          taskbarProgress(x)
        })
    })
  })
  ipcMain.handle(IPC.srtPickPath, async (e, defaultPath: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const opts = { title: t('Untertitel speichern'), defaultPath, filters: [{ name: t('Untertitel (SRT)'), extensions: ['srt'] }] }
    const r = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts)
    return r.canceled || !r.filePath ? null : r.filePath
  })
  ipcMain.handle(IPC.srtWrite, async (_e, path: string, content: string) => {
    await writeSrt(path, content)
    log('info', `Untertitel-Datei gespeichert: ${path}`)
  })
  ipcMain.handle(IPC.exportPathExists, (_e, path: string) => existsSync(path))
  ipcMain.handle(IPC.openExported, async (_e, path: string) => {
    // nur fertige Videodateien – nichts anderes wird von hier aus gestartet
    if (!VIDEO_EXT.test(path) || !existsSync(path)) return
    const err = await shell.openPath(path)
    if (err) log('warn', `Video konnte nicht geöffnet werden: ${err}`)
  })
  ipcMain.handle(IPC.showInFolder, (_e, path: string) => {
    if (existsSync(path)) shell.showItemInFolder(path)
  })

  // ---- Export-Fenster
  ipcMain.handle(IPC.exportRequest, (e) => running.get(e.sender.id)?.req ?? null)
  ipcMain.on(IPC.exportProgress, (e, p: number) => running.get(e.sender.id)?.onProgress(Math.max(0, Math.min(1, p))))
  ipcMain.handle(IPC.exportWrite, async (e, position: number, data: Uint8Array) => {
    const f = await entryFor(e).file
    await f.write(data, 0, data.byteLength, position)
  })
  ipcMain.handle(IPC.exportReset, async (e) => {
    const f = await entryFor(e).file
    await f.truncate(0)
  })
  ipcMain.handle(IPC.exportDone, (e, result: ExportResult) => entryFor(e).finish(null, result))
  ipcMain.handle(IPC.exportFail, (e, message: string) => entryFor(e).finish(new Error(message)))
}
