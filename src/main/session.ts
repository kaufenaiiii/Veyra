import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join, win32 } from 'node:path'
import { IPC, type RecoveryEntry } from '@shared/ipc'
import { createPathMapper } from '@shared/project/path-mapper'
import { deserializeProject, serializeProject } from '@shared/project/serialize'
import type { Project } from '@shared/project/types'
import { cancelAllJobs, currentJobs } from './jobs'
import { log } from './logger'
import { t } from '@shared/i18n'

/**
 * Automatisches Speichern + Wiederherstellung nach Absturz:
 * - Beim Start wird eine "session.lock" angelegt, beim sauberen Beenden gelöscht.
 *   Liegt sie beim Start noch da, ist Veyra abgestürzt → Wiederherstellung anbieten.
 * - Die Oberfläche schickt alle 30 s (bei Änderungen) eine Sicherung → autosave\<projekt-id>.veyra
 */
const dir = (): string => join(app.getPath('userData'), 'autosave')
const lockFile = (): string => join(app.getPath('userData'), 'session.lock')
let crashedLastTime = false
let dirty = false
let allowClose = false

export function startSession(): void {
  mkdirSync(dir(), { recursive: true })
  crashedLastTime = existsSync(lockFile())
  if (crashedLastTime) log('warn', 'Letzte Sitzung wurde nicht sauber beendet – biete Wiederherstellung an')
  writeFileSync(lockFile(), String(process.pid))
  app.on('will-quit', endSessionCleanly)
}

function endSessionCleanly(): void {
  cancelAllJobs()
  rmSync(dir(), { recursive: true, force: true })
  rmSync(lockFile(), { force: true })
  log('info', 'Sitzung sauber beendet')
}

interface AutosaveMeta {
  originalFile: string | null
  projectName: string
  savedAt: string
}

function listRecovery(): RecoveryEntry[] {
  if (!crashedLastTime || !existsSync(dir())) return []
  const out: RecoveryEntry[] = []
  for (const f of readdirSync(dir()).filter((n) => n.endsWith('.json'))) {
    try {
      const meta = JSON.parse(readFileSync(join(dir(), f), 'utf8')) as AutosaveMeta
      const file = join(dir(), f.replace(/\.json$/, '.veyra'))
      if (!existsSync(file)) continue
      // nur anbieten, wenn die Sicherung neuer ist als die gespeicherte Projektdatei
      if (meta.originalFile && existsSync(meta.originalFile) && statSync(meta.originalFile).mtimeMs >= statSync(file).mtimeMs) continue
      out.push({ file, ...meta })
    } catch {
      /* kaputte Sicherung ignorieren */
    }
  }
  return out.sort((a, b) => b.savedAt.localeCompare(a.savedAt))
}

/** Gibt es nach einem Absturz etwas wiederherzustellen? Dann startet Veyra gleich im Editor. */
export function recoveryPending(): boolean {
  return listRecovery().length > 0
}

export function registerSessionIpc(): void {
  ipcMain.handle(IPC.autosave, async (_e, project: Project, originalFile: string | null) => {
    const file = join(dir(), `${project.id}.veyra`)
    // Pfade absolut speichern (die Sicherung liegt ja woanders als das Projekt)
    const json = serializeProject(project, createPathMapper(file, { ...win32, relative: (_a, b) => b }, existsSync))
    await writeFile(`${file}.tmp`, json, 'utf8')
    await rename(`${file}.tmp`, file)
    const meta: AutosaveMeta = { originalFile, projectName: project.name, savedAt: new Date().toISOString() }
    await writeFile(join(dir(), `${project.id}.json`), JSON.stringify(meta), 'utf8')
  })
  ipcMain.handle(IPC.recoveryList, () => listRecovery())
  ipcMain.handle(IPC.recoveryLoad, async (_e, file: string) => {
    const json = await readFile(file, 'utf8')
    return deserializeProject(json, createPathMapper(file, win32, existsSync))
  })
  ipcMain.handle(IPC.recoveryDiscard, () => {
    rmSync(dir(), { recursive: true, force: true })
    mkdirSync(dir(), { recursive: true })
    crashedLastTime = false
  })
  ipcMain.on(IPC.setDirty, (_e, value: boolean) => (dirty = value))
  ipcMain.handle(IPC.closeNow, (e) => {
    allowClose = true
    BrowserWindow.fromWebContents(e.sender)?.close()
  })
  ipcMain.handle(IPC.closeConfirmExport, (e) => {
    exportCloseConfirmed = true
    BrowserWindow.fromWebContents(e.sender)?.close()
  })
}

let exportCloseConfirmed = false

/** Kann die Oberfläche selbst nachfragen (schöne Veyra-Rückfrage)? Sonst die Windows-Box als Notlösung. */
const uiAlive = (win: BrowserWindow): boolean => !win.webContents.isCrashed() && !win.webContents.isLoading()

/** Beim Schließen mit ungespeicherten Änderungen (oder laufendem Export) nachfragen. */
export function guardWindowClose(win: BrowserWindow): void {
  win.on('close', (e) => {
    // Läuft noch ein Export? Dann erst fragen – Schließen bricht ihn ab.
    const exporting = currentJobs().some((j) => j.kind === 'export' && (j.state === 'running' || j.state === 'queued'))
    if (exporting && !exportCloseConfirmed) {
      if (uiAlive(win)) {
        e.preventDefault()
        win.webContents.send(IPC.closeAsk, 'export')
        return
      }
      const choice = dialog.showMessageBoxSync(win, {
        type: 'warning',
        buttons: [t('Export abbrechen und schließen'), t('Weiter exportieren')],
        defaultId: 1,
        cancelId: 1,
        title: t('Export läuft'),
        message: t('Ein Export läuft noch. Wenn du das Programm jetzt schließt, wird er abgebrochen.')
      })
      if (choice !== 0) {
        e.preventDefault()
        return
      }
      exportCloseConfirmed = true
    }
    if (allowClose || !dirty) return
    e.preventDefault()
    if (uiAlive(win)) {
      win.webContents.send(IPC.closeAsk, 'unsaved')
      return
    }
    const choice = dialog.showMessageBoxSync(win, {
      type: 'question',
      buttons: [t('Speichern'), t('Nicht speichern'), t('Abbrechen')],
      defaultId: 0,
      cancelId: 2,
      title: t('Ungespeicherte Änderungen'),
      message: t('Möchtest du die Änderungen am Projekt speichern?')
    })
    if (choice === 0) win.webContents.send(IPC.saveAndClose)
    else if (choice === 1) {
      allowClose = true
      win.close()
    }
  })
}
