import { newId } from '@shared/project/factory'
import { PROJECT_FILE_EXTENSION } from '@shared/app-info'
import { safeFileName } from '@shared/project-file-name'
import { unlink } from 'node:fs/promises'
import type { ProjectFile } from '@shared/project/serialize'
import { app, BrowserWindow, ipcMain, type MenuItemConstructorOptions } from 'electron'
import { automaticTestRun } from './test-mode'
import { existsSync, readFileSync, rmSync, statSync } from 'node:fs'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join, win32 } from 'node:path'
import { IPC } from '@shared/ipc'
import { createPathMapper } from '@shared/project/path-mapper'
import { deserializeProject } from '@shared/project/serialize'
import { projectDuration } from '@shared/project/timeline'
import type { Project } from '@shared/project/types'
import { addRecent, fileTitle, parseRecent, removeRecent, shortPath, type RecentEntry, type RecentInfo } from '@shared/recent'
import { log } from './logger'
import { getCacheInfo, posterFor } from './media'
import { t } from '@shared/i18n'

/**
 * „Zuletzt geöffnet“: Liste in `%APPDATA%\Veyra\recent.json`, ergänzt beim Öffnen und Speichern.
 * Automatische Tests schreiben in eine eigene Liste (im Test-Ordner, bei jedem Start leer),
 * damit die echte Liste des Nutzers sauber bleibt.
 */
const testRun = automaticTestRun
const listFile = (): string =>
  testRun() ? join(process.env['VEYRA_TEST_OUT'] ?? app.getPath('temp'), 'recent-selftest.json') : join(app.getPath('userData'), 'recent.json')

let list: RecentEntry[] | null = null
let writing: Promise<void> = Promise.resolve()
const listeners = new Set<() => void>()

function current(): RecentEntry[] {
  if (!list) {
    try {
      list = existsSync(listFile()) ? parseRecent(JSON.parse(readFileSync(listFile(), 'utf8'))) : []
    } catch (err) {
      log('warn', `Liste „Zuletzt geöffnet“ unlesbar, fange neu an: ${String(err)}`)
      list = []
    }
  }
  return list
}

function update(next: RecentEntry[]): void {
  list = next
  const file = listFile()
  const json = JSON.stringify(next, null, 1)
  writing = writing
    .then(async () => {
      await writeFile(`${file}.tmp`, json, 'utf8')
      await rename(`${file}.tmp`, file)
    })
    .catch((err) => log('error', `Liste „Zuletzt geöffnet“ nicht gespeichert: ${String(err)}`))
  for (const cb of listeners) cb()
  for (const w of BrowserWindow.getAllWindows()) w.webContents.send(IPC.recentChanged)
}

/** Projekt wurde geöffnet oder gespeichert → nach oben in die Liste (Name = Dateiname). */
export function noteRecent(file: string): void {
  update(addRecent(current(), { file, name: fileTitle(file), openedAt: new Date().toISOString() }))
}

export function onRecentChanged(cb: () => void): void {
  listeners.add(cb)
}

// Infos aus den Projektdateien (gemerkt, solange sich die Datei nicht ändert)
const infoCache = new Map<string, { mtime: number; duration: number; clips: number; poster: string | null; video: string | null }>()

/** Erstes Video (für den Filmstreifen beim Drüberfahren) */
function firstVideoOf(p: Project): string | null {
  const byId = new Map(p.media.map((m) => [m.id, m]))
  const clips = p.clips.filter((c) => c.type === 'media').sort((a, b) => a.start - b.start)
  for (const c of clips) {
    const m = c.type === 'media' ? byId.get(c.mediaId) : undefined
    if (m?.kind === 'video') return m.path
  }
  return p.media.find((m) => m.kind === 'video')?.path ?? null
}

function posterOf(p: Project): string | null {
  const kind = new Map(p.media.map((m) => [m.id, m]))
  const clips = p.clips.filter((c) => c.type === 'media').sort((a, b) => a.start - b.start)
  const candidates = [...clips.map((c) => (c.type === 'media' ? kind.get(c.mediaId) : undefined)), ...p.media]
  for (const m of candidates) {
    if (!m || m.kind === 'audio') continue
    const poster = posterFor(m.path)
    if (poster) return poster
  }
  return null
}

async function infoOf(e: RecentEntry): Promise<RecentInfo> {
  if (!existsSync(e.file)) return { ...e, exists: false, poster: null, strip: null, duration: null, clips: 0 }
  try {
    const mtime = statSync(e.file).mtimeMs
    let known = infoCache.get(e.file)
    if (!known || known.mtime !== mtime) {
      const { project } = deserializeProject(await readFile(e.file, 'utf8'), createPathMapper(e.file, win32, existsSync))
      known = { mtime, duration: projectDuration(project), clips: project.clips.length, poster: posterOf(project), video: firstVideoOf(project) }
      infoCache.set(e.file, known)
    }
    // Vorschaubild kann inzwischen entstanden oder gelöscht worden sein
    if (known.poster && !existsSync(known.poster)) known.poster = null
    const strip = known.video ? getCacheInfo(known.video).filmstrip : null
    return { ...e, exists: true, poster: known.poster, strip, duration: known.duration, clips: known.clips }
  } catch (err) {
    log('warn', `Zuletzt geöffnet: ${e.file} nicht lesbar (${String(err)})`)
    return { ...e, exists: true, poster: null, strip: null, duration: null, clips: 0 }
  }
}

/** Untermenü Datei → Zuletzt geöffnet. */
export function recentMenu(open: (file: string) => void): MenuItemConstructorOptions {
  const entries = current()
  const short = (file: string): string => shortPath(win32.dirname(file), 48)
  return {
    label: 'Zuletzt geöffnet',
    submenu: entries.length
      ? [
          ...entries.map(
            (e, i): MenuItemConstructorOptions => ({
              // „&“ zeigt Windows sonst als Unterstrich-Kürzel
              label: `${i < 9 ? `&${i + 1}  ` : '    '}${e.name.replace(/&/g, '&&')}   (${short(e.file).replace(/&/g, '&&')})`,
              click: () => open(e.file)
            })
          ),
          { type: 'separator' },
          { label: 'Liste leeren', click: () => update([]) }
        ]
      : [{ label: 'Noch keine Projekte', enabled: false }]
  }
}

/** Gleicher Ordner: relative Medienpfade und unbekannte Projektfelder bleiben erhalten. */
async function manageRecent(file: string, action: 'rename' | 'duplicate', name: string): Promise<string> {
  const ext = '.' + PROJECT_FILE_EXTENSION
  if (!current().some((it) => it.file === file) || win32.extname(file).toLowerCase() !== ext ||
      !win32.isAbsolute(file) || (action !== 'rename' && action !== 'duplicate')) throw new Error(t('Unbekanntes Projekt.'))
  if (!name || safeFileName(name) !== name || win32.basename(name) !== name) throw new Error(t('Ungültiger Projektname.'))
  const target = win32.join(win32.dirname(file), name + ext)
  if (existsSync(target)) throw new Error(t('Ein Projekt mit diesem Namen existiert bereits.'))
  const json = await readFile(file, 'utf8')
  deserializeProject(json, createPathMapper(file, win32, existsSync))
  const data = JSON.parse(json) as ProjectFile
  data.project.name = name
  if (action === 'duplicate') data.project.id = newId()
  // Exklusiv anlegen, auch wenn zwischen Prüfung und Schreiben eine Datei hinzukommt.
  await writeFile(target, JSON.stringify(data, null, 2), { flag: 'wx', flush: true })
  if (action === 'rename') {
    if (await readFile(file, 'utf8') !== json) throw new Error(t('Projekt wurde inzwischen geändert. Beide Dateien bleiben erhalten.'))
    await unlink(file)
    infoCache.delete(file)
  }
  update(addRecent(action === 'rename' ? removeRecent(current(), file) : current(), {
    file: target, name, openedAt: new Date().toISOString()
  }))
  return target
}

export function registerRecentIpc(): void {
  if (testRun()) {
    rmSync(listFile(), { force: true })
    list = null
  }
  ipcMain.handle(IPC.recentManage, (_e, file, action, name) => manageRecent(file, action, name))
  ipcMain.handle(IPC.recentList, () => Promise.all(current().map(infoOf)))
  ipcMain.handle(IPC.recentRemove, (_e, file: string) => update(removeRecent(current(), file)))
  ipcMain.handle(IPC.recentClear, () => update([]))
}
