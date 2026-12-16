import { app } from 'electron'
import { appendFileSync, mkdirSync, readdirSync, statSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import type { LogLevel } from '@shared/ipc'

/**
 * Einfache Logdatei: %APPDATA%\Veyra\logs\veyra-JJJJ-MM-TT.log
 * Alte Logs (älter als 14 Tage) werden beim Start gelöscht.
 */
let logDir = ''
let logFile = ''

export function initLogger(): void {
  logDir = join(app.getPath('userData'), 'logs')
  mkdirSync(logDir, { recursive: true })
  const day = new Date().toISOString().slice(0, 10)
  logFile = join(logDir, `veyra-${day}.log`)
  cleanupOldLogs()
  log('info', `--- Start ${app.getName()} ${app.getVersion()} (Electron ${process.versions.electron}) ---`)
}

export function getLogDir(): string {
  return logDir
}

export function getLogFile(): string {
  return logFile
}

export function log(level: LogLevel, message: string): void {
  const line = `${new Date().toISOString()} [${level.toUpperCase()}] ${message}\n`
  if (level === 'error') console.error(line.trimEnd())
  else console.log(line.trimEnd())
  if (!logFile) return
  try {
    appendFileSync(logFile, line, 'utf8')
  } catch {
    // Wenn das Log nicht schreibbar ist, darf das Programm trotzdem nicht abstürzen.
  }
}

function cleanupOldLogs(): void {
  const maxAgeMs = 14 * 24 * 60 * 60 * 1000
  try {
    for (const name of readdirSync(logDir)) {
      const full = join(logDir, name)
      if (Date.now() - statSync(full).mtimeMs > maxAgeMs) unlinkSync(full)
    }
  } catch {
    /* egal */
  }
}
