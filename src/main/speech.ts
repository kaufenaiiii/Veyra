import { app, BrowserWindow, ipcMain } from 'electron'
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { IPC } from '@shared/ipc'
import {
  downloadSize,
  formatBytes,
  missingDownloads,
  VAD_MODEL,
  WHISPER_ENGINE,
  WHISPER_MODELS,
  whisperModel,
  type SpeechFile,
  type SpeechStatus
} from '@shared/speech'
import { downloadFile } from './download'
import { binDir } from './ffmpeg'
import { enqueueJob } from './jobs'
import { log } from './logger'
import { t } from '@shared/i18n'

/**
 * Spracherkennung einrichten: Pausen-Erkennung + Sprachmodell herunterladen (whisper.cpp selbst kommt
 * mit dem Programm; fehlt es – z. B. in alten Entwicklungs-Ständen –, wird es ebenfalls geladen).
 * Heruntergeladenes liegt in %APPDATA%\Veyra\speech\ (engine\<version>\, models\).
 * Später (2.8) startet hier auch die eigentliche Erkennung.
 */

export const speechDir = (): string => join(app.getPath('userData'), 'speech')
const engineDir = (): string => join(speechDir(), 'engine', WHISPER_ENGINE.version)
const modelsDir = (): string => join(speechDir(), 'models')
/** Mitgeliefertes whisper.cpp (Setup, portable Version und Entwicklung: resources\bin\whisper, siehe scripts\get-whisper.ps1) */
const bundledExe = (): string => join(binDir(), 'whisper', 'whisper-cli.exe')
const downloadedExe = (): string => join(engineDir(), ...WHISPER_ENGINE.exe.split('/'))
/** Mitgeliefert hat Vorrang; sonst die in der App heruntergeladene Version. */
export const whisperExe = (): string => (existsSync(bundledExe()) ? bundledExe() : downloadedExe())
export const modelPath = (m: SpeechFile): string => join(modelsDir(), m.file)
/** Markierung: Programm wurde entpackt und ließ sich starten */
const OK_MARK = '.veyra-ok'
/** Windows-eigenes tar (kann ZIP entpacken) – fester Pfad statt Suche im PATH */
const tarExe = (): string => join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe')

async function hasFile(path: string, size: number): Promise<boolean> {
  try {
    return (await stat(path)).size === size
  } catch {
    return false
  }
}

export async function speechStatus(): Promise<SpeechStatus> {
  const models: Record<string, boolean> = {}
  for (const m of WHISPER_MODELS) models[m.id] = await hasFile(modelPath(m), m.size)
  return {
    engine: existsSync(bundledExe()) || (existsSync(join(engineDir(), OK_MARK)) && existsSync(downloadedExe())),
    vad: await hasFile(modelPath(VAD_MODEL), VAD_MODEL.size),
    models,
    dir: speechDir()
  }
}

/** Kurzes Programm starten und Ausgabe sammeln (ohne Fenster). */
function runTool(exe: string, args: string[], signal: AbortSignal, timeoutMs = 30_000): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(exe, args, { windowsHide: true, signal })
    let out = ''
    proc.stdout.on('data', (d: Buffer) => (out += d.toString()))
    proc.stderr.on('data', (d: Buffer) => (out += d.toString()))
    const timer = setTimeout(() => proc.kill(), timeoutMs)
    proc.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
    proc.on('close', (code) => {
      clearTimeout(timer)
      resolve({ code, out })
    })
  })
}

/** whisper.cpp laden, entpacken, Probestart – erst dann gilt es als eingerichtet. */
async function installEngine(signal: AbortSignal, onBytes: (n: number) => void): Promise<void> {
  const downloads = join(speechDir(), 'downloads')
  await mkdir(downloads, { recursive: true })
  const zip = join(downloads, WHISPER_ENGINE.file)
  await downloadFile({ ...WHISPER_ENGINE, dest: zip, signal, onProgress: onBytes })

  const tmp = `${engineDir()}.tmp`
  await rm(tmp, { recursive: true, force: true })
  await mkdir(tmp, { recursive: true })
  try {
    const unzip = await runTool(tarExe(), ['-xf', zip, '-C', tmp], signal, 120_000)
    if (unzip.code !== 0) throw new Error(`Entpacken fehlgeschlagen: ${unzip.out.trim().slice(-300)}`)
    const exe = join(tmp, ...WHISPER_ENGINE.exe.split('/'))
    if (!existsSync(exe)) throw new Error('whisper-cli.exe fehlt im heruntergeladenen Paket')
    const probe = await runTool(exe, ['--version'], signal)
    if (probe.code !== 0) throw new Error(`whisper.cpp startet nicht (Code ${probe.code}): ${probe.out.trim().slice(-300)}`)
    log('info', `Spracherkennung: whisper.cpp ${WHISPER_ENGINE.version} startet (${probe.out.trim().split('\n')[0]})`)
    await writeFile(join(tmp, OK_MARK), WHISPER_ENGINE.version)
    await rm(engineDir(), { recursive: true, force: true })
    await rename(tmp, engineDir())
  } catch (err) {
    await rm(tmp, { recursive: true, force: true })
    throw err
  }
  await rm(zip, { force: true })
}

function notifyChanged(): void {
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(IPC.speechChanged)
}

/** Lädt alles, was für dieses Modell noch fehlt, als Hintergrund-Job (Fortschritt + Abbrechen oben rechts). */
export function installSpeech(modelId: string): void {
  const model = whisperModel(modelId)
  if (!model) throw new Error(`Unbekanntes Modell: ${modelId}`)
  enqueueJob({
    label: t('Spracherkennung laden ({name})', { name: t(model.name) }),
    kind: 'speech-download',
    key: `speech:${modelId}`,
    lane: 'net',
    start: (onProgress) => {
      const ctrl = new AbortController()
      const done = (async () => {
        const st = await speechStatus()
        const steps = missingDownloads(st, modelId)
        const total = downloadSize(st, modelId)
        const t0 = Date.now()
        log('info', `Spracherkennung: lade ${steps.join(' + ') || 'nichts'} (${formatBytes(total)}) für Modell ${modelId}`)
        let doneBytes = 0
        const progress = (received: number): void => onProgress(total > 0 ? Math.min(1, (doneBytes + received) / total) : 1)
        try {
          for (const step of steps) {
            if (step === 'engine') {
              await installEngine(ctrl.signal, progress)
              doneBytes += WHISPER_ENGINE.size
            } else {
              const file = step === 'vad' ? VAD_MODEL : model
              await mkdir(modelsDir(), { recursive: true })
              await downloadFile({ ...file, dest: modelPath(file), signal: ctrl.signal, onProgress: progress })
              doneBytes += file.size
            }
          }
          log('info', `Spracherkennung: fertig in ${((Date.now() - t0) / 1000).toFixed(1)} s`)
        } finally {
          notifyChanged()
        }
      })()
      return { done, cancel: () => ctrl.abort(new Error('abgebrochen')) }
    }
  })
}

async function removeModel(modelId: string): Promise<void> {
  const m = whisperModel(modelId)
  if (!m) return
  await rm(modelPath(m), { force: true })
  await rm(`${modelPath(m)}.part`, { force: true })
  log('info', `Spracherkennung: Modell ${modelId} entfernt`)
  notifyChanged()
}

export function registerSpeechIpc(): void {
  ipcMain.handle(IPC.speechStatus, () => speechStatus())
  ipcMain.handle(IPC.speechInstall, (_e, modelId: string) => installSpeech(modelId))
  ipcMain.handle(IPC.speechRemoveModel, (_e, modelId: string) => removeModel(modelId))
}
