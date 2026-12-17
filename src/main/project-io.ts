import { app, dialog, ipcMain } from 'electron'
import { existsSync, mkdirSync } from 'node:fs'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join, win32 } from 'node:path'
import { APP_NAME, PROJECT_FILE_EXTENSION } from '@shared/app-info'
import { IPC } from '@shared/ipc'
import { createPathMapper } from '@shared/project/path-mapper'
import { deserializeProject, serializeProject, type LoadResult } from '@shared/project/serialize'
import type { Project } from '@shared/project/types'
import { log } from './logger'
import { noteRecent } from './recent'
import { fixRotatedSizes } from './media'
import { automaticTestRun } from './test-mode'
import { freeProjectPath } from '@shared/project-file-name'
import { t } from '@shared/i18n'

const filters = (): Electron.FileFilter[] => [{ name: t('{app}-Projekt', { app: APP_NAME }), extensions: [PROJECT_FILE_EXTENSION] }]

/**
 * Sicheres Speichern: erst in "<datei>.tmp" schreiben, dann umbenennen.
 * Stürzt der PC mitten im Speichern ab, bleibt die alte Datei heil.
 */
export async function writeProjectFile(file: string, project: Project): Promise<void> {
  const json = serializeProject(project, createPathMapper(file, win32, existsSync))
  const tmp = `${file}.tmp`
  await writeFile(tmp, json, 'utf8')
  await rename(tmp, file)
}

export async function readProjectFile(file: string): Promise<LoadResult> {
  const json = await readFile(file, 'utf8')
  return deserializeProject(json, createPathMapper(file, win32, existsSync))
}

export function registerProjectIpc(): void {
  ipcMain.handle(IPC.projectDefaultDir, () =>
    automaticTestRun() ? join(process.env['VEYRA_TEST_OUT'] ?? app.getPath('temp'), 'Projekte') : join(app.getPath('documents'), APP_NAME)
  )
  ipcMain.handle(IPC.projectFreePath, (_e, dir: string, name: string) => {
    mkdirSync(dir, { recursive: true })
    return freeProjectPath(dir, name, existsSync)
  })

  ipcMain.handle(IPC.projectSave, async (_e, file: string, project: Project) => {
    await writeProjectFile(file, project)
    log('info', `Projekt gespeichert: ${file}`)
    noteRecent(file)
  })
  ipcMain.handle(IPC.projectOpen, async (_e, file: string) => {
    const res = await readProjectFile(file)
    res.project = { ...res.project, media: await fixRotatedSizes(res.project.media) }
    log('info', `Projekt geöffnet: ${file} (${res.missing.length} Medien fehlen)`)
    noteRecent(file)
    return res
  })
  ipcMain.handle(IPC.projectPickSave, async (_e, suggestedName: string) => {
    const r = await dialog.showSaveDialog({
      title: t('Projekt speichern'),
      defaultPath: `${suggestedName}.${PROJECT_FILE_EXTENSION}`,
      filters: filters()
    })
    return r.canceled || !r.filePath ? null : r.filePath
  })
  ipcMain.handle(IPC.projectPickOpen, async () => {
    const r = await dialog.showOpenDialog({ title: t('Projekt öffnen'), properties: ['openFile'], filters: filters() })
    return r.canceled ? null : r.filePaths[0]
  })
}
