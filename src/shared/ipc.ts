import type { BeatResult } from './audio/beats'
import type { MatteIndex, SourceRange } from './matte'
import type { ExportRequest, ExportResult } from './export'
import type { LoadResult } from './project/serialize'
import type { RecentInfo } from './recent'
import type { NewProjectOptions } from './project/new-project'
import type { AppSettings, CacheClearResult, CacheKind, CacheUsage } from './settings'
import type { CutoutModel, MediaItem, Project } from './project/types'
import type { SpeechStatus, TranscribeRequest } from './speech'
import type { Word } from './transcript'
import type { UpdateState } from './update'

/** Namen der Kanäle zwischen Oberfläche (Renderer) und Hauptprozess. */
export const IPC = {
  getAppInfo: 'app:get-info',
  openLogs: 'app:open-logs',
  log: 'app:log',
  quit: 'app:quit',
  memory: 'app:memory',
  startupTimes: 'app:startup-times',
  setDirty: 'app:set-dirty',
  saveAndClose: 'app:save-and-close',
  closeNow: 'app:close-now',
  /** Hauptprozess → Editor: beim Schließen nachfragen ('unsaved' = ungespeichert, 'export' = Export läuft) */
  closeAsk: 'app:close-ask',
  /** Editor → Hauptprozess: „Export abbrechen und schließen“ bestätigt */
  closeConfirmExport: 'app:close-confirm-export',
  menuCommand: 'menu:command',
  /** Launcher-Fenster → Hauptprozess: Projekt anlegen/öffnen (Antwort: LauncherResult) */
  launcherAct: 'launcher:act',
  /** Hauptprozess → Editor-Fenster: Launcher-Auftrag ausführen (mit Nummer) */
  launcherRun: 'launcher:run',
  /** Editor-Fenster → Hauptprozess: Ergebnis zu einer Nummer */
  launcherResult: 'launcher:result',
  /** Editor → Hauptprozess: zurück zum Launcher */
  launcherShow: 'launcher:show',
  /** Editor-Oberfläche hört zu (Aufträge können kommen) */
  editorReady: 'editor:ready',
  /** Eigene Fenster-Knöpfe (randlose Fenster) */
  windowControl: 'window:control',
  pickFolder: 'dialog:pick-folder',
  projectDefaultDir: 'project:default-dir',
  projectFreePath: 'project:free-path',
  pickVideo: 'dialog:pick-video',
  pickMedia: 'dialog:pick-media',
  defaultExportPath: 'file:default-export-path',
  fileOpenWrite: 'file:open-write',
  fileWrite: 'file:write',
  fileClose: 'file:close',
  proxyPath: 'proxy:path',
  proxyCreate: 'proxy:create',
  ffmpegExportTest: 'techtest:ffmpeg-export',
  autoConfig: 'techtest:auto-config',
  selftestCapture: 'selftest:capture',
  /** Selbsttest: kurzes Video mit Dreh-Angabe + FFmpeg-Vergleichsbild erzeugen */
  selftestRotated: 'selftest:rotated',
  perfProfile: 'perftest:profile',
  jobProgress: 'job:progress',
  jobCancel: 'job:cancel',
  jobsUpdate: 'jobs:update',
  jobsCancel: 'jobs:cancel',
  jobsList: 'jobs:list',
  projectSave: 'project:save',
  projectOpen: 'project:open',
  projectPickSave: 'project:pick-save',
  projectPickOpen: 'project:pick-open',
  recentList: 'recent:list',
  recentManage: 'recent:manage',
  recentRemove: 'recent:remove',
  recentClear: 'recent:clear',
  recentChanged: 'recent:changed',
  /** Menü Datei → Zuletzt geöffnet → Eintrag */
  recentOpen: 'recent:open',
  /** Projektdatei, mit der Veyra gestartet wurde (Doppelklick auf .veyra) – nur einmal abholbar */
  startupFile: 'app:startup-file',
  mediaProbe: 'media:probe',
  mediaPrepare: 'media:prepare',
  mediaCacheInfo: 'media:cache-info',
  mediaCacheChanged: 'media:cache-changed',
  autosave: 'session:autosave',
  recoveryList: 'session:recovery-list',
  recoveryLoad: 'session:recovery-load',
  recoveryDiscard: 'session:recovery-discard',
  exportPickPath: 'export:pick-path',
  exportStart: 'export:start',
  exportFinished: 'export:finished',
  showInFolder: 'file:show-in-folder',
  exportPathExists: 'export:path-exists',
  openExported: 'export:open-file',
  srtPickPath: 'srt:pick-path',
  lutPickPath: 'lut:pick-path',
  srtWrite: 'srt:write',
  speechStatus: 'speech:status',
  speechInstall: 'speech:install',
  speechRemoveModel: 'speech:remove-model',
  speechChanged: 'speech:changed',
  transcribe: 'speech:transcribe',
  transcriptGet: 'speech:transcript-get',
  transcriptReady: 'speech:transcript-ready',
  beatsDetect: 'beats:detect',
  beatsGet: 'beats:get',
  beatsReady: 'beats:ready',
  matteStatus: 'matte:status',
  matteStart: 'matte:start',
  matteGet: 'matte:get',
  matteReady: 'matte:ready',
  matteRemoveNet: 'matte:remove-net',
  settingsGet: 'settings:get',
  settingsSet: 'settings:set',
  settingsChanged: 'settings:changed',
  cacheUsage: 'cache:usage',
  cacheClear: 'cache:clear',
  openAppFolder: 'app:open-folder',
  updateGetState: 'update:get-state',
  updateCheck: 'update:check',
  updateInstall: 'update:install',
  updateState: 'update:state',
  // nur für das unsichtbare Export-Fenster
  exportRequest: 'export:request',
  exportProgress: 'export:progress',
  exportWrite: 'export:write',
  exportReset: 'export:reset',
  exportDone: 'export:done',
  exportFail: 'export:fail'
} as const

export interface AppInfo {
  name: string
  version: string
  electron: string
  chrome: string
  node: string
  logFile: string
}

/** Startzeiten in ms ab Prozessstart (Leistungs-Messung) */
export interface StartupTimes {
  /** Prozessstart als Zeitstempel (Date.now()-Skala) */
  processStart: number
  /** Fenster sichtbar */
  windowShown: number
  /** Seite geladen */
  pageLoaded: number
}

export interface MemoryInfo {
  totalMB: number
  rendererMB: number
  gpuMB: number
  mainMB: number
}

export interface TechTestAutoConfig {
  /** techtest = Messung (VEYRA_TECHTEST_FILE), selftest = Editor-Selbsttest (VEYRA_SELFTEST_MEDIA), perftest = Leistungs-Messung (VEYRA_PERFTEST_MEDIA) */
  mode: 'techtest' | 'selftest' | 'perftest'
  file: string
  outDir: string
  quitWhenDone: boolean
}

export type LogLevel = 'info' | 'warn' | 'error'

export interface JobInfo {
  id: number
  /** verhindert doppelte Jobs, z. B. "proxy:C:\video.mp4" */
  key: string
  kind: string
  label: string
  state: 'queued' | 'running' | 'done' | 'error' | 'cancelled'
  progress: number
  startedAt: number | null
  error?: string
}

export interface FilmstripInfo {
  dir: string
  /** Sekunden zwischen zwei Bildern */
  interval: number
  cols: number
  rows: number
  width: number
  height: number
  count: number
  sheets: number
}

export interface MediaCacheInfo {
  missing: boolean
  poster: string | null
  proxy: string | null
  filmstrip: FilmstripInfo | null
  /** Datei mit Spitzenwerten der Tonwelle (siehe shared/waveform.ts) */
  waveform: string | null
}

export interface RecoveryEntry {
  file: string
  originalFile: string | null
  projectName: string
  savedAt: string
}

/** Auftrag vom Launcher an den Editor */
export type LauncherAction =
  | { kind: 'new'; options: NewProjectOptions; dir: string }
  | { kind: 'open'; file: string }
  | { kind: 'media'; paths: string[] }

/** ok = Editor zeigt jetzt das Projekt; sonst bleibt der Launcher (message = Meldung, leer = abgebrochen) */
export interface LauncherResult {
  ok: boolean
  message?: string
}

export type WindowControl = 'minimize' | 'maximize' | 'close' | 'fullscreen' | 'devtools' | 'reload'

/** Was die Oberfläche über window.veyra aufrufen darf. */
export interface VeyraApi {
  getAppInfo(): Promise<AppInfo>
  openLogs(): Promise<void>
  /** Update-Stand (meldet „gerade aktualisiert“ nur beim ersten Aufruf) */
  updateGetState(): Promise<UpdateState>
  /** Jetzt nachsehen (Update-Ordner oder GitHub) */
  updateCheck(): Promise<UpdateState>
  /** Update laden und prüfen, dann Veyra zum Installieren schließen (Version ohne Installation: Download-Seite öffnen) */
  updateInstall(): Promise<{ ok: boolean; error?: string; opened?: boolean }>
  onUpdateState(cb: (s: UpdateState) => void): () => void
  log(level: LogLevel, message: string): void
  quit(): Promise<void>
  memory(): Promise<MemoryInfo>
  /** Startzeiten des Programms (ms ab Prozessstart) */
  startupTimes(): Promise<StartupTimes>
  /** Pfad einer per Drag & Drop abgelegten Datei */
  getPathForFile(file: File): string
  pickVideo(): Promise<string | null>
  pickMedia(): Promise<string[]>
  defaultExportPath(fileName: string): Promise<string>
  fileOpenWrite(path: string): Promise<number>
  fileWrite(handle: number, position: number, data: Uint8Array): Promise<void>
  fileClose(handle: number): Promise<void>
  proxyPath(source: string): Promise<string | null>
  proxyCreate(source: string, durationSec: number): Promise<{ output: string; seconds: number }>
  ffmpegExportTest(source: string, startSec: number, lengthSec: number, output: string): Promise<number>
  autoConfig(): Promise<TechTestAutoConfig | null>
  /** Leistungs-Messung: Rechenzeit-Aufzeichnung starten / beenden und speichern (nur im Messlauf) */
  perfProfile(action: 'start' | 'stop', file?: string): Promise<void>
  /** Screenshot des Fensters als PNG speichern (Selbsttest) */
  selftestCapture(path: string): Promise<void>
  /** Selbsttest: 4-s-Stück mit Dreh-Angabe 90° (ohne Neukodieren) + aufrechtes Bild bei 1 s von FFmpeg (36×64) */
  selftestRotated(source: string, outDir: string): Promise<{ video: string; reference: string }>
  jobCancel(job: string): Promise<void>
  /** Fortschritt der Technik-Test-Jobs (0..1). Gibt eine Abmelde-Funktion zurück. */
  onJobProgress(cb: (job: string, progress: number) => void): () => void

  // Projekt
  projectSave(file: string, project: Project): Promise<void>
  projectOpen(file: string): Promise<LoadResult>
  /** Speichern-Dialog; null = abgebrochen */
  projectPickSave(suggestedName: string): Promise<string | null>
  projectPickOpen(): Promise<string | null>
  setDirty(dirty: boolean): void
  onSaveAndClose(cb: () => void): () => void
  closeNow(): Promise<void>
  onCloseAsk(cb: (kind: 'unsaved' | 'export') => void): () => void
  closeConfirmExport(): Promise<void>
  /** Klick im Menü (z. B. "save", "undo") */
  onMenuCommand(cb: (command: string) => void): () => void
  recentList(): Promise<RecentInfo[]>
  recentManage(file: string, action: 'rename' | 'duplicate', name: string): Promise<string>
  recentRemove(file: string): Promise<void>
  recentClear(): Promise<void>
  onRecentChanged(cb: () => void): () => void
  onRecentOpen(cb: (file: string) => void): () => void
  /** Projektdatei aus der Befehlszeile beim Start (einmalig; danach null) */
  takeStartupFile(): Promise<string | null>

  // Launcher und Fenster
  /** Ordner für neue Projekte (Dokumente\\Veyra; bei Tests der Test-Ordner) */
  projectDefaultDir(): Promise<string>
  /** Freier Dateiname „<Name>.veyra“ (sonst „<Name> (2).veyra“ …) im Ordner; legt den Ordner an */
  projectFreePath(dir: string, name: string): Promise<string>
  pickFolder(title: string, defaultPath?: string): Promise<string | null>
  launcherAct(action: LauncherAction): Promise<LauncherResult>
  onLauncherRun(cb: (action: LauncherAction) => Promise<LauncherResult>): () => void
  /** Editor ausblenden, Launcher zeigen; false = gibt es nicht (automatische Tests) */
  showLauncher(): Promise<boolean>
  editorReady(): void
  windowControl(c: WindowControl): void

  // Autosave & Wiederherstellung
  autosave(project: Project, originalFile: string | null): Promise<void>
  recoveryList(): Promise<RecoveryEntry[]>
  recoveryLoad(file: string): Promise<LoadResult>
  recoveryDiscard(): Promise<void>

  // Medien
  mediaProbe(paths: string[]): Promise<{ items: MediaItem[]; errors: string[] }>
  mediaPrepare(items: MediaItem[]): Promise<void>
  mediaCacheInfo(path: string): Promise<MediaCacheInfo>
  onMediaCacheChanged(cb: (path: string) => void): () => void

  // Hintergrund-Jobs
  jobsList(): Promise<JobInfo[]>
  jobsCancel(id: number): Promise<void>
  onJobsUpdate(cb: (jobs: JobInfo[]) => void): () => void

  // Export (Hauptfenster)
  /** Speichern-Dialog für das Video; `ext` = Endung des gewählten Dateiformats (mp4, mov, mkv, webm) */
  exportPickPath(defaultPath: string, ext: string): Promise<string | null>
  /** Gibt es diese Datei schon? (Vor dem Export: ersetzen?) */
  exportPathExists(path: string): Promise<boolean>
  /** Fertiges Video mit dem Standard-Player von Windows öffnen (nur Videodateien) */
  openExported(path: string): Promise<void>
  exportStart(req: ExportRequest): Promise<void>
  onExportFinished(cb: (info: ExportFinishedInfo) => void): () => void
  showInFolder(path: string): Promise<void>
  /** Speichern-Dialog für eine SRT-Datei (null = abgebrochen) */
  srtPickPath(defaultPath: string): Promise<string | null>
  /** Öffnen-Dialog für eine LUT-Datei (.cube); null = abgebrochen */
  lutPickPath(): Promise<string | null>
  /** SRT-Datei schreiben (nur Endung .srt erlaubt) */
  srtWrite(path: string, content: string): Promise<void>

  // Spracherkennung (Auto-Untertitel)
  speechStatus(): Promise<SpeechStatus>
  /** lädt Programm + fehlende Dateien für das Modell als Hintergrund-Job */
  speechInstall(modelId: string): Promise<void>
  speechRemoveModel(modelId: string): Promise<void>
  onSpeechChanged(cb: () => void): () => void
  /** Erkennung als Hintergrund-Job starten */
  transcribe(req: TranscribeRequest): Promise<void>
  /** schon erkannte Wörter (Datei-Zeit) + Sekunden Ton, die noch nicht erkannt sind */
  transcriptGet(req: TranscribeRequest): Promise<{ words: Word[]; missing: number }>
  /** neue Wörter für diese Datei da (auch Zwischenstände) */
  onTranscriptReady(cb: (path: string) => void): () => void

  // Beat-Erkennung
  /** Erkennung als Hintergrund-Job starten (sofort fertig, wenn schon erkannt) */
  beatsDetect(req: BeatsRequest): Promise<void>
  /** schon erkannte Beats einer Datei (Datei-Zeit), null = noch nicht erkannt */
  beatsGet(path: string): Promise<BeatResult | null>
  /** Erkennung für diese Datei fertig (error = Fehlermeldung oder „abgebrochen“) */
  onBeatsReady(cb: (path: string, error: string | null) => void): () => void

  // Hintergrund entfernen (Freistellen)
  /** welche KI-Netze schon heruntergeladen sind (Dateiname → ja/nein) */
  matteStatus(): Promise<MatteStatus>
  /** null = gelöscht, sonst Grund, warum nicht */
  matteRemoveNet(file: string): Promise<string | null>
  settingsGet(): Promise<AppSettings>
  settingsSet(patch: Partial<AppSettings>): Promise<AppSettings>
  onSettingsChanged(cb: (s: AppSettings) => void): () => void
  cacheUsage(): Promise<CacheUsage[]>
  cacheClear(id: CacheKind): Promise<CacheClearResult>
  openAppFolder(which: 'cache' | 'data'): Promise<void>
  /** fehlende Masken berechnen (lädt das KI-Netz vorher, falls nötig) – als Hintergrund-Job */
  matteStart(req: MatteRequest): Promise<void>
  /** fertige Masken einer Datei (Verzeichnis + Ordner), null = noch keine */
  matteGet(path: string, model: CutoutModel): Promise<MatteFiles | null>
  /** Job für diese Datei/dieses Modell zu Ende (error = Fehlermeldung oder „abgebrochen“) */
  onMatteReady(cb: (path: string, model: CutoutModel, error: string | null) => void): () => void

  // Export (unsichtbares Export-Fenster)
  exportRequest(): Promise<ExportRequest | null>
  exportProgress(p: number): void
  exportWrite(position: number, data: Uint8Array): Promise<void>
  exportReset(): Promise<void>
  exportDone(result: ExportResult): Promise<void>
  exportFail(message: string): Promise<void>
}

export interface MatteStatus {
  nets: Record<string, boolean>
}

export interface MatteRequest {
  path: string
  model: CutoutModel
  /** gebrauchte Stellen der Datei (Datei-Zeit), siehe neededRanges */
  ranges: SourceRange[]
  image: boolean
  width?: number
  height?: number
  fps?: number
}

export interface MatteFiles {
  index: MatteIndex
  /** Ordner der Masken-Dateien */
  dir: string
}

export interface BeatsRequest {
  path: string
  /** Länge in Sekunden (für den Fortschritt) */
  duration: number
}

export interface ExportFinishedInfo {
  outPath: string
  ok: boolean
  cancelled?: boolean
  message?: string
  result?: ExportResult
  /** mitgespeicherte Untertitel-Datei */
  srtPath?: string
  /** Größe der fertigen Datei in Bytes */
  bytes?: number
}
