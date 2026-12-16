import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import { IPC, type LauncherAction, type VeyraApi } from '@shared/ipc'

/** Abo auf eine Nachricht vom Hauptprozess; gibt die Abmelde-Funktion zurück. */
function subscribe<A extends unknown[]>(channel: string, cb: (...args: A) => void): () => void {
  const listener = (_e: IpcRendererEvent, ...args: unknown[]): void => cb(...(args as A))
  ipcRenderer.on(channel, listener)
  return () => ipcRenderer.removeListener(channel, listener)
}

const api: VeyraApi = {
  getAppInfo: () => ipcRenderer.invoke(IPC.getAppInfo),
  openLogs: () => ipcRenderer.invoke(IPC.openLogs),
  updateGetState: () => ipcRenderer.invoke(IPC.updateGetState),
  updateCheck: () => ipcRenderer.invoke(IPC.updateCheck),
  updateInstall: () => ipcRenderer.invoke(IPC.updateInstall),
  onUpdateState: (cb) => subscribe(IPC.updateState, cb),
  log: (level, message) => ipcRenderer.send(IPC.log, level, message),
  quit: () => ipcRenderer.invoke(IPC.quit),
  memory: () => ipcRenderer.invoke(IPC.memory),
  startupTimes: () => ipcRenderer.invoke(IPC.startupTimes),
  getPathForFile: (file) => webUtils.getPathForFile(file),
  pickVideo: () => ipcRenderer.invoke(IPC.pickVideo),
  pickMedia: () => ipcRenderer.invoke(IPC.pickMedia),
  defaultExportPath: (name) => ipcRenderer.invoke(IPC.defaultExportPath, name),
  fileOpenWrite: (path) => ipcRenderer.invoke(IPC.fileOpenWrite, path),
  fileWrite: (h, pos, data) => ipcRenderer.invoke(IPC.fileWrite, h, pos, data),
  fileClose: (h) => ipcRenderer.invoke(IPC.fileClose, h),
  proxyPath: (src) => ipcRenderer.invoke(IPC.proxyPath, src),
  proxyCreate: (src, dur) => ipcRenderer.invoke(IPC.proxyCreate, src, dur),
  ffmpegExportTest: (src, start, len, out) => ipcRenderer.invoke(IPC.ffmpegExportTest, src, start, len, out),
  autoConfig: () => ipcRenderer.invoke(IPC.autoConfig),
  selftestCapture: (path) => ipcRenderer.invoke(IPC.selftestCapture, path),
  selftestRotated: (source, outDir) => ipcRenderer.invoke(IPC.selftestRotated, source, outDir),
  perfProfile: (action, file) => ipcRenderer.invoke(IPC.perfProfile, action, file),
  jobCancel: (job) => ipcRenderer.invoke(IPC.jobCancel, job),
  onJobProgress: (cb) => subscribe(IPC.jobProgress, cb),

  projectSave: (file, project) => ipcRenderer.invoke(IPC.projectSave, file, project),
  projectOpen: (file) => ipcRenderer.invoke(IPC.projectOpen, file),
  projectPickSave: (name) => ipcRenderer.invoke(IPC.projectPickSave, name),
  projectPickOpen: () => ipcRenderer.invoke(IPC.projectPickOpen),
  setDirty: (dirty) => ipcRenderer.send(IPC.setDirty, dirty),
  onSaveAndClose: (cb) => subscribe(IPC.saveAndClose, cb),
  closeNow: () => ipcRenderer.invoke(IPC.closeNow),
  onCloseAsk: (cb) => subscribe(IPC.closeAsk, cb),
  closeConfirmExport: () => ipcRenderer.invoke(IPC.closeConfirmExport),
  onMenuCommand: (cb) => subscribe(IPC.menuCommand, cb),
  recentManage: (file, action, name) => ipcRenderer.invoke(IPC.recentManage, file, action, name),
  recentList: () => ipcRenderer.invoke(IPC.recentList),
  recentRemove: (file) => ipcRenderer.invoke(IPC.recentRemove, file),
  recentClear: () => ipcRenderer.invoke(IPC.recentClear),
  onRecentChanged: (cb) => subscribe(IPC.recentChanged, cb),
  onRecentOpen: (cb) => subscribe(IPC.recentOpen, cb),
  takeStartupFile: () => ipcRenderer.invoke(IPC.startupFile),
  projectDefaultDir: () => ipcRenderer.invoke(IPC.projectDefaultDir),
  projectFreePath: (dir, name) => ipcRenderer.invoke(IPC.projectFreePath, dir, name),
  pickFolder: (title, defaultPath) => ipcRenderer.invoke(IPC.pickFolder, title, defaultPath),
  launcherAct: (action) => ipcRenderer.invoke(IPC.launcherAct, action),
  onLauncherRun: (cb) =>
    subscribe(IPC.launcherRun, (id: number, action: LauncherAction) => {
      cb(action).then(
        (r) => ipcRenderer.send(IPC.launcherResult, id, r),
        (err) => ipcRenderer.send(IPC.launcherResult, id, { ok: false, message: String(err) })
      )
    }),
  showLauncher: () => ipcRenderer.invoke(IPC.launcherShow),
  editorReady: () => ipcRenderer.send(IPC.editorReady),
  windowControl: (c) => ipcRenderer.send(IPC.windowControl, c),

  autosave: (project, originalFile) => ipcRenderer.invoke(IPC.autosave, project, originalFile),
  recoveryList: () => ipcRenderer.invoke(IPC.recoveryList),
  recoveryLoad: (file) => ipcRenderer.invoke(IPC.recoveryLoad, file),
  recoveryDiscard: () => ipcRenderer.invoke(IPC.recoveryDiscard),

  mediaProbe: (paths) => ipcRenderer.invoke(IPC.mediaProbe, paths),
  mediaPrepare: (items) => ipcRenderer.invoke(IPC.mediaPrepare, items),
  mediaCacheInfo: (path) => ipcRenderer.invoke(IPC.mediaCacheInfo, path),
  onMediaCacheChanged: (cb) => subscribe(IPC.mediaCacheChanged, cb),

  jobsList: () => ipcRenderer.invoke(IPC.jobsList),
  jobsCancel: (id) => ipcRenderer.invoke(IPC.jobsCancel, id),
  onJobsUpdate: (cb) => subscribe(IPC.jobsUpdate, cb),

  exportPickPath: (p, ext) => ipcRenderer.invoke(IPC.exportPickPath, p, ext),
  exportPathExists: (p) => ipcRenderer.invoke(IPC.exportPathExists, p),
  openExported: (p) => ipcRenderer.invoke(IPC.openExported, p),
  exportStart: (req) => ipcRenderer.invoke(IPC.exportStart, req),
  onExportFinished: (cb) => subscribe(IPC.exportFinished, cb),
  srtPickPath: (p) => ipcRenderer.invoke(IPC.srtPickPath, p),
  lutPickPath: () => ipcRenderer.invoke(IPC.lutPickPath),
  srtWrite: (path, content) => ipcRenderer.invoke(IPC.srtWrite, path, content),
  showInFolder: (p) => ipcRenderer.invoke(IPC.showInFolder, p),
  speechStatus: () => ipcRenderer.invoke(IPC.speechStatus),
  speechInstall: (id) => ipcRenderer.invoke(IPC.speechInstall, id),
  speechRemoveModel: (id) => ipcRenderer.invoke(IPC.speechRemoveModel, id),
  onSpeechChanged: (cb) => subscribe(IPC.speechChanged, cb),
  transcribe: (req) => ipcRenderer.invoke(IPC.transcribe, req),
  transcriptGet: (req) => ipcRenderer.invoke(IPC.transcriptGet, req),
  onTranscriptReady: (cb) => subscribe(IPC.transcriptReady, cb),
  beatsDetect: (req) => ipcRenderer.invoke(IPC.beatsDetect, req),
  beatsGet: (path) => ipcRenderer.invoke(IPC.beatsGet, path),
  onBeatsReady: (cb) => subscribe(IPC.beatsReady, cb),
  matteStatus: () => ipcRenderer.invoke(IPC.matteStatus),
  matteRemoveNet: (file) => ipcRenderer.invoke(IPC.matteRemoveNet, file),
  settingsGet: () => ipcRenderer.invoke(IPC.settingsGet),
  settingsSet: (patch) => ipcRenderer.invoke(IPC.settingsSet, patch),
  onSettingsChanged: (cb) => subscribe(IPC.settingsChanged, cb),
  cacheUsage: () => ipcRenderer.invoke(IPC.cacheUsage),
  cacheClear: (id) => ipcRenderer.invoke(IPC.cacheClear, id),
  openAppFolder: (which) => ipcRenderer.invoke(IPC.openAppFolder, which),
  matteStart: (req) => ipcRenderer.invoke(IPC.matteStart, req),
  matteGet: (path, model) => ipcRenderer.invoke(IPC.matteGet, path, model),
  onMatteReady: (cb) => subscribe(IPC.matteReady, cb),
  exportRequest: () => ipcRenderer.invoke(IPC.exportRequest),
  exportProgress: (p) => ipcRenderer.send(IPC.exportProgress, p),
  exportWrite: (pos, data) => ipcRenderer.invoke(IPC.exportWrite, pos, data),
  exportReset: () => ipcRenderer.invoke(IPC.exportReset),
  exportDone: (r) => ipcRenderer.invoke(IPC.exportDone, r),
  exportFail: (m) => ipcRenderer.invoke(IPC.exportFail, m)
}

contextBridge.exposeInMainWorld('veyra', api)
