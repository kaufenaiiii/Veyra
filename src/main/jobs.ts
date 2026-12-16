import { BrowserWindow } from 'electron'
import { IPC, type JobInfo } from '@shared/ipc'
import { log } from './logger'

/**
 * Warteschlange für Hintergrund-Jobs (Proxys, Vorschaubilder, später Untertitel, Export …).
 * "heavy" = eine Aufgabe gleichzeitig (lastet die Grafikkarte/CPU voll aus),
 * "light" = bis zu zwei gleichzeitig (kurze Aufgaben wie Vorschaubilder).
 * Jede Änderung wird an die Oberfläche gemeldet (Fortschritt, Restzeit, Abbrechen).
 */
export interface JobHandle {
  done: Promise<unknown>
  cancel(): void
}

type Lane = 'heavy' | 'light' | 'export' | 'net' | 'ai'

interface JobEntry {
  info: JobInfo
  lane: Lane
  start: (onProgress: (p: number) => void) => JobHandle
  handle?: JobHandle
  onDone?: () => void
}

// "export" = eigene Spur, damit ein Export nicht hinter einem langen Proxy warten muss;
// "net" = Downloads (belasten nur die Internetleitung, nicht CPU/Grafikkarte);
// "ai" = Spracherkennung (eigene Bahn: man wartet aktiv darauf, sie soll nicht hinter einem Proxy hängen)
const limits = { heavy: 1, light: 2, export: 1, net: 1, ai: 1 }
const jobs: JobEntry[] = []
let nextId = 1
let broadcastTimer: NodeJS.Timeout | null = null

function broadcast(): void {
  // höchstens ~5× pro Sekunde melden, damit die Oberfläche nicht geflutet wird
  if (broadcastTimer) return
  broadcastTimer = setTimeout(() => {
    broadcastTimer = null
    const list = jobs.map((j) => j.info)
    for (const w of BrowserWindow.getAllWindows()) w.webContents.send(IPC.jobsUpdate, list)
  }, 200)
}

function pump(): void {
  for (const lane of ['heavy', 'light', 'export', 'net', 'ai'] as const) {
    const running = jobs.filter((j) => j.lane === lane && j.info.state === 'running').length
    let free = limits[lane] - running
    for (const j of jobs) {
      if (free <= 0) break
      if (j.lane !== lane || j.info.state !== 'queued') continue
      free--
      run(j)
    }
  }
  broadcast()
}

function run(j: JobEntry): void {
  j.info = { ...j.info, state: 'running', startedAt: Date.now() }
  j.handle = j.start((p) => {
    j.info = { ...j.info, progress: p }
    broadcast()
  })
  j.handle.done.then(
    () => {
      j.info = { ...j.info, state: 'done', progress: 1 }
      j.onDone?.()
    },
    (err: unknown) => {
      const cancelled = j.info.state === 'cancelled'
      if (!cancelled) {
        j.info = { ...j.info, state: 'error', error: String(err instanceof Error ? err.message : err) }
        log('error', `Job "${j.info.label}" fehlgeschlagen: ${j.info.error}`)
      }
    }
  ).finally(() => {
    // fertige Jobs nach kurzer Zeit aus der Liste nehmen
    setTimeout(() => {
      const i = jobs.indexOf(j)
      if (i >= 0) jobs.splice(i, 1)
      broadcast()
    }, j.info.state === 'error' ? 15000 : 3000)
    pump()
  })
}

export function enqueueJob(opts: {
  label: string
  kind: string
  key: string
  lane: Lane
  start: (onProgress: (p: number) => void) => JobHandle
  onDone?: () => void
}): void {
  // denselben Job nicht doppelt einreihen
  if (jobs.some((j) => j.info.key === opts.key && (j.info.state === 'queued' || j.info.state === 'running'))) return
  jobs.push({
    info: { id: nextId++, key: opts.key, kind: opts.kind, label: opts.label, state: 'queued', progress: 0, startedAt: null },
    lane: opts.lane,
    start: opts.start,
    onDone: opts.onDone
  })
  pump()
}

export function cancelJob(id: number): void {
  const j = jobs.find((x) => x.info.id === id)
  if (!j) return
  if (j.info.state === 'queued') {
    jobs.splice(jobs.indexOf(j), 1)
  } else if (j.info.state === 'running') {
    j.info = { ...j.info, state: 'cancelled' }
    j.handle?.cancel()
  }
  broadcast()
}

export function cancelAllJobs(): void {
  for (const j of [...jobs]) cancelJob(j.info.id)
}

export function currentJobs(): JobInfo[] {
  return jobs.map((j) => j.info)
}
