import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync } from 'node:fs'
import { open, writeFile, type FileHandle } from 'node:fs/promises'
import { join } from 'node:path'
import { IPC, type MemoryInfo, type TechTestAutoConfig } from '@shared/ipc'
import { amfArgs, createProxy, ffmpegPath, proxyPathFor, runFfmpeg, type FfmpegRun } from './ffmpeg'
import { log } from './logger'

/**
 * IPC-Funktionen für den Technik-Test (Phase 0).
 * Teile davon (Datei-Dialog, Schreiben, Jobs) werden in Phase 1 weiterverwendet.
 */
const writeHandles = new Map<number, FileHandle>()
let nextHandle = 1
const runningJobs = new Map<string, FfmpegRun>()

export function registerTechTestIpc(): void {
  ipcMain.handle(IPC.pickVideo, async () => {
    const res = await dialog.showOpenDialog({
      title: 'Video wählen',
      properties: ['openFile'],
      filters: [{ name: 'Videos', extensions: ['mp4', 'mkv', 'mov', 'webm'] }]
    })
    return res.canceled ? null : res.filePaths[0]
  })

  ipcMain.handle(IPC.memory, (): MemoryInfo => {
    const metrics = app.getAppMetrics()
    const mb = (kb: number): number => Math.round(kb / 1024)
    const byType = (t: string): number =>
      mb(metrics.filter((m) => m.type === t).reduce((s, m) => s + m.memory.workingSetSize, 0))
    return {
      totalMB: mb(metrics.reduce((s, m) => s + m.memory.workingSetSize, 0)),
      rendererMB: byType('Tab'),
      gpuMB: byType('GPU'),
      mainMB: byType('Browser')
    }
  })

  ipcMain.handle(IPC.autoConfig, (): TechTestAutoConfig | null => {
    const outDir = process.env['VEYRA_TEST_OUT'] ?? app.getPath('temp')
    const tech = process.env['VEYRA_TECHTEST_FILE']
    if (tech) return { mode: 'techtest', file: tech, outDir, quitWhenDone: true }
    const self = process.env['VEYRA_SELFTEST_MEDIA']
    if (self) return { mode: 'selftest', file: self, outDir, quitWhenDone: true }
    const perf = process.env['VEYRA_PERFTEST_MEDIA']
    if (perf) return { mode: 'perftest', file: perf, outDir, quitWhenDone: true }
    return null
  })
  ipcMain.handle(IPC.selftestCapture, async (e, path: string) => {
    const img = await e.sender.capturePage()
    await writeFile(path, img.toPNG())
  })
  ipcMain.handle(IPC.quit, () => app.quit())
  // Leistungs-Messung: Rechenzeit der Oberfläche aufzeichnen (Chrome-Profiler), nur im Messlauf
  ipcMain.handle(IPC.perfProfile, async (e, action: 'start' | 'stop', file?: string) => {
    if (!process.env['VEYRA_PERFTEST_MEDIA'] || !process.env['VEYRA_PERF_PROFILE']) return
    const dbg = e.sender.debugger
    if (action === 'start') {
      if (!dbg.isAttached()) dbg.attach('1.3')
      await dbg.sendCommand('Profiler.enable')
      await dbg.sendCommand('Profiler.setSamplingInterval', { interval: 250 })
      await dbg.sendCommand('Profiler.start')
      return
    }
    const { profile } = (await dbg.sendCommand('Profiler.stop')) as { profile: unknown }
    dbg.detach()
    if (file) await writeFile(file, JSON.stringify(profile))
  })

  // Vorschlag im Ordner "Videos"; gibt es die Datei schon, wird " (2)", " (3)" … angehängt.
  ipcMain.handle(IPC.defaultExportPath, (_e, name: string) => {
    const dot = name.lastIndexOf('.')
    const base = dot > 0 ? name.slice(0, dot) : name
    const ext = dot > 0 ? name.slice(dot) : ''
    let p = join(app.getPath('videos'), name)
    for (let i = 2; existsSync(p); i++) p = join(app.getPath('videos'), `${base} (${i})${ext}`)
    return p
  })

  // Schreiben in Dateien (für den Export aus der Oberfläche) – positionsgenau, stückweise.
  ipcMain.handle(IPC.fileOpenWrite, async (_e, path: string) => {
    const id = nextHandle++
    writeHandles.set(id, await open(path, 'w'))
    return id
  })
  ipcMain.handle(IPC.fileWrite, async (_e, id: number, position: number, data: Uint8Array) => {
    await writeHandles.get(id)?.write(data, 0, data.byteLength, position)
  })
  ipcMain.handle(IPC.fileClose, async (_e, id: number) => {
    await writeHandles.get(id)?.close()
    writeHandles.delete(id)
  })

  // Proxy
  ipcMain.handle(IPC.proxyPath, (_e, source: string) => {
    const p = proxyPathFor(source)
    return existsSync(p) ? p : null
  })
  ipcMain.handle(IPC.proxyCreate, async (e, source: string, durationSec: number) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const run = createProxy(source, durationSec, (p) => win?.webContents.send(IPC.jobProgress, 'proxy', p))
    runningJobs.set('proxy', run)
    try {
      const secs = await run.done
      log('info', `Proxy fertig in ${secs.toFixed(1)} s: ${run.output}`)
      return { output: run.output, seconds: secs }
    } finally {
      runningJobs.delete('proxy')
    }
  })

  // Referenz-Export mit FFmpeg + AMD (ohne Effekt), zum Vergleich mit dem WebCodecs-Export.
  ipcMain.handle(IPC.ffmpegExportTest, async (e, source: string, startSec: number, lengthSec: number, output: string) => {
    const win = BrowserWindow.fromWebContents(e.sender)
    const run = runFfmpeg(
      ['-ss', String(startSec), '-t', String(lengthSec), '-i', source, ...amfArgs('12M'), '-c:a', 'aac', '-b:a', '192k', output],
      lengthSec,
      (p) => win?.webContents.send(IPC.jobProgress, 'ffmpeg-export', p)
    )
    runningJobs.set('ffmpeg-export', run)
    try {
      return await run.done
    } finally {
      runningJobs.delete('ffmpeg-export')
    }
  })

  // Handy-Video nachbauen: Stück ohne Neukodieren kopieren, nur die Dreh-Angabe setzen (schnell, schont den PC)
  ipcMain.handle(IPC.selftestRotated, async (_e, source: string, outDir: string) => {
    const run = promisify(execFile)
    const video = join(outDir, 'hochkant-90.mp4')
    const reference = join(outDir, 'hochkant-90-ffmpeg.png')
    const q = ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y']
    await run(ffmpegPath(), [...q, '-ss', '60', '-t', '4', '-display_rotation', '90', '-i', source, '-c', 'copy', '-an', video], { windowsHide: true })
    // FFmpeg dreht beim Dekodieren selbst (so entstehen Proxys, Vorschaubilder und Masken)
    await run(ffmpegPath(), [...q, '-ss', '1', '-i', video, '-frames:v', '1', '-vf', 'scale=36:64', reference], { windowsHide: true })
    return { video, reference }
  })

  ipcMain.handle(IPC.jobCancel, (_e, job: string) => runningJobs.get(job)?.cancel())
}
