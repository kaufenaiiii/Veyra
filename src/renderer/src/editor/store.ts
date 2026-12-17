import { create } from 'zustand'
import type { JobInfo, MediaCacheInfo } from '@shared/ipc'
import { createClip, createEmptyProject, projectDisplayName } from '@shared/project/factory'
import { History, type Command } from '@shared/project/history'
import { addClip, addMedia, mediaKey, clipsOnTrack, clipEnd, getMedia, projectDuration, trackAccepts } from '@shared/project/timeline'
import { keyframeAt } from '@shared/project/keyframes'
import { transitionOf } from '@shared/project/transitions'
import type { MediaItem, Project } from '@shared/project/types'
import { createElement } from 'react'
import { Clapperboard, Save } from 'lucide-react'
import { toast } from './toast'
import { ask, askOpen } from '../ui/AskDialog'
import { showView } from '../app-view'
import { warmUp } from '../preview/media-cache'
import { setFormat, type FormatId } from '@shared/project/format'
import { adoptFirstVideo, createNewProject, createProjectFromMedia, type NewProjectOptions } from '@shared/project/new-project'
import { tr } from '../i18n'

/**
 * Zentraler Zustand des Editors (Zustand-Store).
 * Das Projekt selbst lebt in `history` – jede Änderung läuft über `exec(command)`,
 * damit Rückgängig/Wiederholen immer funktioniert.
 */
const history = new History(createEmptyProject())

export const MIN_PX_PER_SEC = 0.02
export const MAX_PX_PER_SEC = 600

interface EditorState {
  project: Project
  filePath: string | null
  dirty: boolean
  undoLabel: string | null
  redoLabel: string | null
  selection: string[]
  /** Ausgewählter Übergang: ID des linken Clips (der ihn trägt); schließt eine Clip-Auswahl aus */
  transitionSel: string | null
  /** Ausgewählter Keyframe (alle Werte an diesem Timeline-Zeitpunkt des Clips); der Clip ist dabei mit ausgewählt */
  keyframeSel: KeyframeSel | null
  playhead: number
  /** Zoom der Timeline: Pixel pro Sekunde */
  pxPerSec: number
  /** Linker Rand der Timeline in Sekunden */
  scrollTime: number
  mediaCache: Record<string, MediaCacheInfo>
  jobs: JobInfo[]
  /** Proxy-Dateien für die Vorschau benutzen (falls vorhanden) */
  useProxies: boolean
  /** Wiedergabe-Geschwindigkeit: 0 = Pause, 1 = normal, 2/4/8 = schneller, negativ = rückwärts */
  rate: number

  exec(cmd: Command): void
  undo(): void
  redo(): void
  setPlayhead(t: number): void
  select(ids: string[]): void
  selectTransition(clipId: string | null): void
  /** Keyframe auswählen: Clip auswählen und Abspielkopf auf den Keyframe */
  selectKeyframe(clipId: string, time: number): void
  setView(pxPerSec: number, scrollTime: number): void
  setUseProxies(v: boolean): void

  /** false = abgebrochen (z. B. ungespeicherte Änderungen behalten) */
  /** Neues leeres Projekt (Standard 16:9) */
  newProject(format?: FormatId): Promise<boolean>
  /** Neues Projekt aus dem Fenster „Neues Projekt“: wird gleich im Ordner gespeichert */
  createProject(o: NewProjectOptions, dir: string): Promise<boolean>
  /** Neues Projekt mit diesen Dateien (hineingezogen); Form, Auflösung und Bildrate vom ersten Video */
  newProjectFromMedia(paths: string[]): Promise<boolean>
  openProject(file?: string): Promise<boolean>
  save(): Promise<boolean>
  saveAs(): Promise<boolean>
  loadProject(p: Project, filePath: string | null, markDirty?: boolean): void
  importPaths(paths: string[], target?: { trackId?: string; time?: number }): Promise<void>
  addMediaToTimeline(mediaId: string, trackId?: string, time?: number): void
  refreshCache(path: string): Promise<void>
}

export interface KeyframeSel {
  clipId: string
  time: number
}

/** Gibt es den ausgewählten Keyframe (noch)? */
function keyframeStillThere(p: Project, sel: KeyframeSel | null): KeyframeSel | null {
  if (!sel) return null
  const clip = p.clips.find((c) => c.id === sel.clipId)
  return clip && keyframeAt(clip, sel.time) ? sel : null
}

export const useEditor = create<EditorState>((set, get) => {
  /**
   * Datei vorlesen, damit beim Abspielen kein Ruckler kommt (siehe warmUp) – nur, was auf der Timeline liegt.
   * Bild aus dem Proxy, wenn die Vorschau ihn benutzt; Ton immer aus dem Original (wie die Wiedergabe).
   */
  const warmMedia = (m: MediaItem): void => {
    if (m.kind === 'image') return
    if (m.hasAudio) warmUp(m.path, 'audio')
    const proxy = get().mediaCache[m.path]?.proxy
    if (m.kind === 'video') warmUp(get().useProxies && proxy ? proxy : m.path, 'video')
  }
  /** Übernimmt den Stand aus `history` in den Store (nach jeder Änderung). */
  const sync = (): void => {
    const dirty = history.isDirty
    if (dirty !== get().dirty) window.veyra.setDirty(dirty)
    const project = history.state
    set({
      project,
      dirty,
      undoLabel: history.undoLabel,
      redoLabel: history.redoLabel,
      // gelöschte Clips aus der Auswahl entfernen
      selection: get().selection.filter((id) => project.clips.some((c) => c.id === id)),
      // Übergang, der nicht mehr wirkt (gelöscht, Nachbar weg), nicht mehr auswählen
      transitionSel: get().transitionSel && transitionOf(project, get().transitionSel!) ? get().transitionSel : null,
      keyframeSel: keyframeStillThere(project, get().keyframeSel)
    })
  }

  async function confirmDiscard(): Promise<boolean> {
    if (!history.isDirty) return true
    // eslint-disable-next-line no-alert
    return window.confirm(tr('Das aktuelle Projekt hat ungespeicherte Änderungen. Trotzdem fortfahren?'))
  }

  return {
    project: history.state,
    filePath: null,
    dirty: false,
    undoLabel: null,
    redoLabel: null,
    selection: [],
    transitionSel: null,
    keyframeSel: null,
    playhead: 0,
    pxPerSec: 20,
    scrollTime: 0,
    mediaCache: {},
    jobs: [],
    useProxies: true,
    rate: 0,

    exec(cmd) {
      // „Wie mein erstes Video“: kommt das erste Video auf die Timeline, übernimmt das Projekt
      // Auflösung und Bildrate (im selben Rückgängig-Schritt)
      const waiting = !!history.state.settings.matchFirstVideo
      if (history.execute(waiting ? { ...cmd, run: (p) => adoptFirstVideo(cmd.run(p)) } : cmd)) {
        sync()
        playback?.projectChanged()
        const ps = history.state.settings
        if (waiting && !ps.matchFirstVideo) toast(tr('Wie dein erstes Video: {w}×{h}, {fps} Bilder pro Sekunde', { w: ps.width, h: ps.height, fps: ps.fps }))
      }
    },
    undo() {
      const label = history.undoLabel
      if (history.undo()) {
        sync()
        playback?.projectChanged()
        toast(tr('Rückgängig: {action}', { action: label ?? '' }))
      }
    },
    redo() {
      const label = history.redoLabel
      if (history.redo()) {
        sync()
        playback?.projectChanged()
        toast(tr('Wiederholt: {action}', { action: label ?? '' }))
      }
    },
    setPlayhead(t) {
      const playhead = Math.max(0, t)
      const ks = get().keyframeSel
      // Abspielkopf weg vom ausgewählten Keyframe → Keyframe nicht mehr ausgewählt
      set(ks && Math.abs(ks.time - playhead) > 1e-6 ? { playhead, keyframeSel: null } : { playhead })
      // Springen während der Wiedergabe: an der neuen Stelle weiterspielen
      if (playback?.playing) void playback.play(playhead, playback.rate)
    },
    select(ids) {
      set({ selection: ids, transitionSel: null, keyframeSel: null })
    },
    selectTransition(clipId) {
      set({ transitionSel: clipId, selection: [], keyframeSel: null })
    },
    selectKeyframe(clipId, time) {
      set({ selection: [clipId], transitionSel: null })
      get().setPlayhead(time)
      set({ keyframeSel: { clipId, time } })
    },
    setView(pxPerSec, scrollTime) {
      const s = get()
      if (s.rate !== 0) {
        const x = (s.playhead - Math.max(0, scrollTime)) * pxPerSec
        manualView = x < 0 || x > timelineWidth * 0.92
      }
      set({
        pxPerSec: Math.min(MAX_PX_PER_SEC, Math.max(MIN_PX_PER_SEC, pxPerSec)),
        scrollTime: Math.max(0, scrollTime)
      })
    },
    setUseProxies(v) {
      set({ useProxies: v })
      // bleibt gespeichert (Einstellungen); die Antwort setzt den Wert über settings-store erneut
      void window.veyra.settingsSet({ useProxies: v })
    },

    async newProject(format = '16:9') {
      if (!(await confirmDiscard())) return false
      get().loadProject(setFormat(createEmptyProject(), format), null)
      return true
    },

    async createProject(o, dir) {
      if (!(await confirmDiscard())) return false
      const p = createNewProject(o)
      const file = await window.veyra.projectFreePath(dir, p.name)
      // Dateiname = Projektname (bei gleichem Namen „(2)“)
      const name = file.split('\\').pop()!.replace(/\.veyra$/i, '')
      get().loadProject({ ...p, name }, file)
      return get().save()
    },

    async newProjectFromMedia(paths) {
      if (!(await confirmDiscard())) return false
      get().loadProject(createProjectFromMedia(), null)
      await get().importPaths(paths)
      return true
    },

    async openProject(file) {
      if (!(await confirmDiscard())) return false
      const path = file ?? (await window.veyra.projectPickOpen())
      if (!path) return false
      try {
        const { project, missing } = await window.veyra.projectOpen(path)
        get().loadProject(project, path)
        if (missing.length) toast(tr('{n} Mediendatei(en) nicht gefunden: {names}', { n: missing.length, names: missing.map((m) => m.name).join(', ') }), 'error')
        else toast(tr('Projekt geöffnet: {name}', { name: project.name }))
        return true
      } catch (err) {
        toast(tr('Projekt konnte nicht geöffnet werden: {error}', { error: errorText(err) }), 'error')
        return false
      }
    },

    async save() {
      const { filePath } = get()
      if (!filePath) return get().saveAs()
      try {
        await window.veyra.projectSave(filePath, history.state)
        history.markSaved()
        sync()
        toast(tr('Gespeichert'))
        return true
      } catch (err) {
        toast(tr('Speichern fehlgeschlagen: {error}', { error: errorText(err) }), 'error')
        return false
      }
    },

    async saveAs() {
      const path = await window.veyra.projectPickSave(projectDisplayName(history.state.name))
      if (!path) return false
      const name = path.split('\\').pop()!.replace(/\.veyra$/i, '')
      history.execute({ label: tr('Projekt umbenennen'), run: (p) => (p.name === name ? p : { ...p, name }) })
      set({ filePath: path })
      return get().save()
    },

    loadProject(p, filePath, markDirty = false) {
      playback?.stop()
      set({ rate: 0 })
      history.reset(p)
      set({ filePath, selection: [], transitionSel: null, keyframeSel: null, playhead: 0, scrollTime: 0, dirty: false })
      if (markDirty) history.execute({ label: tr('Wiederhergestellt'), run: (x) => ({ ...x }) })
      sync()
      window.veyra.setDirty(history.isDirty)
      // Zwischenspeicher-Infos laden und fehlende Vorschaubilder/Proxys erzeugen
      void window.veyra.mediaPrepare(p.media)
      for (const m of p.media) void get().refreshCache(m.path)
      fitView()
      showView('editor')
    },

    async importPaths(paths, target) {
      if (!paths.length) return
      const { items, errors } = await window.veyra.mediaProbe(paths)
      for (const e of errors) toast(e, 'error')
      if (!items.length) return
      // schon importierte Dateien nicht doppelt anlegen
      const known = new Map(history.state.media.map((m) => [mediaKey(m), m]))
      const fresh = items.filter((m) => !known.has(mediaKey(m)))
      if (fresh.length) {
        get().exec({ label: tr('Medien importieren'), run: (p) => addMedia(p, fresh) })
        void window.veyra.mediaPrepare(fresh)
        for (const m of fresh) void get().refreshCache(m.path)
        toast(tr('{n} Datei(en) importiert', { n: fresh.length }))
      }
      if (target) {
        let time = target.time
        for (const item of items) {
          const media = known.get(mediaKey(item)) ?? item
          get().addMediaToTimeline(media.id, target.trackId, time)
          const added = history.state.clips[history.state.clips.length - 1]
          if (added?.type === 'media' && added.mediaId === media.id) time = clipEnd(added)
        }
      }
    },

    addMediaToTimeline(mediaId, trackId, time) {
      const p = history.state
      const media = getMedia(p, mediaId)
      if (!media) return
      // passende Spur finden: gewünschte Spur, sonst die unterste passende Videospur / oberste Tonspur
      let track = p.tracks.find((t) => t.id === trackId)
      if (!track || !trackAccepts(track.kind, media) || track.locked) {
        const candidates = p.tracks.filter((t) => trackAccepts(t.kind, media) && !t.locked)
        track = media.kind === 'audio' ? candidates[0] : candidates[candidates.length - 1]
      }
      if (!track) return toast(tr('Keine passende Spur frei (gesperrt?)'), 'error')
      const start = time ?? clipsOnTrack(p, track.id).reduce((end, c) => Math.max(end, clipEnd(c)), 0)
      get().exec({ label: tr('Clip einfügen'), run: (x) => addClip(x, createClip(media, track.id, start)) })
      warmMedia(media)
      if (history.state.clips.length === 1) fitView()
    },

    async refreshCache(path) {
      const info = await window.veyra.mediaCacheInfo(path)
      set({ mediaCache: { ...get().mediaCache, [path]: info } })
      const m = history.state.media.find((x) => x.path === path)
      if (m && history.state.clips.some((c) => c.type === 'media' && c.mediaId === m.id)) warmMedia(m)
    }
  }
})

// ---------------------------------------------------------------- Wiedergabe

/** Schnittstelle zur Wiedergabe-Engine (wird von der Vorschau angemeldet). */
export interface PlaybackControl {
  readonly meterSource: GainNode | null
  readonly playing: boolean
  readonly rate: number
  play(from: number, rate?: number): Promise<void>
  stop(): void
  projectChanged(): void
}
let playback: PlaybackControl | null = null
export const meterSource = (): GainNode | null => playback?.meterSource ?? null
export function registerPlayback(p: PlaybackControl | null): void {
  playback = p
}

// Beim manuellen Wegscrollen erst wieder folgen, wenn der Kopf zurück im Bild ist
// oder die Wiedergabe erneut gestartet wird.
let manualView = false

/** Abspielen/Pause mit Geschwindigkeit. rate 0 = Pause. */
export function setRate(rate: number): void {
  manualView = false
  const s = useEditor.getState()
  if (!playback) return
  if (rate === 0) {
    playback.stop()
    useEditor.setState({ rate: 0 })
    return
  }
  let from = s.playhead
  const end = projectDuration(s.project)
  if (end <= 0) return
  if (rate > 0 && from >= end - 1 / s.project.settings.fps) from = 0 // am Ende → von vorn
  useEditor.setState({ rate })
  void playback.play(from, rate)
}

/** Wird von der Engine ~60× pro Sekunde aufgerufen. Die Timeline scrollt mit. */
export function playbackTime(t: number): void {
  const s = useEditor.getState()
  if (s.keyframeSel) useEditor.setState({ keyframeSel: null }) // beim Abspielen läuft der Kopf vom Keyframe weg
  const x = (t - s.scrollTime) * s.pxPerSec
  if (x >= 0 && x <= timelineWidth * 0.92) manualView = false
  if (!manualView && (x > timelineWidth * 0.92 || x < 0)) {
    useEditor.setState({ playhead: t, scrollTime: Math.max(0, t - (timelineWidth * 0.1) / s.pxPerSec) })
  } else useEditor.setState({ playhead: t })
}

/** Ganze Timeline ins Bild zoomen. */
export function fitView(widthPx = timelineWidth): void {
  const dur = Math.max(10, projectDuration(useEditor.getState().project))
  useEditor.getState().setView((widthPx * 0.95) / dur, 0)
}
let timelineWidth = 1200
export function setTimelineWidth(px: number): void {
  timelineWidth = px
}

export function mediaById(id: string): MediaItem | undefined {
  return getMedia(useEditor.getState().project, id)
}

function errorText(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err)
  // Electron hängt "Error invoking remote method '…': Error: " davor
  return msg.replace(/^Error invoking remote method '[^']+': (\w*Error: )?/, '')
}

// ---------------------------------------------------------------- Hintergrund-Verbindungen

window.veyra.onJobsUpdate((jobs) => useEditor.setState({ jobs }))
void window.veyra.jobsList().then((jobs) => useEditor.setState({ jobs }))
window.veyra.onMediaCacheChanged((path) => void useEditor.getState().refreshCache(path))
window.veyra.onSaveAndClose(async () => {
  if (await useEditor.getState().save()) await window.veyra.closeNow()
})
// Schließen-Rückfragen im Veyra-Look (statt der grauen Windows-Box)
window.veyra.onCloseAsk(async (kind) => {
  if (askOpen()) return
  if (kind === 'export') {
    const i = await ask(tr('Export läuft noch'), tr('Wenn du Veyra jetzt schließt, wird der Export abgebrochen.'), [{ label: tr('Abbrechen und schließen'), variant: 'danger', left: true }, { label: tr('Weiter exportieren'), variant: 'primary' }], createElement(Clapperboard, { size: 22 }), 1)
    if (i === 0) await window.veyra.closeConfirmExport()
    return
  }
  const name = useEditor.getState().project.name
  const i = await ask(
    tr('Änderungen an „{name}“ speichern?', { name }),
    tr('Wenn du nicht speicherst, gehen deine letzten Änderungen verloren.'),
    [{ label: tr('Nicht speichern'), variant: 'danger', left: true }, { label: tr('Abbrechen') }, { label: tr('Speichern'), variant: 'primary' }],
    createElement(Save, { size: 22 }),
    1
  )
  if (i === 0) await window.veyra.closeNow()
  else if (i === 2 && (await useEditor.getState().save())) await window.veyra.closeNow()
})

// Automatisch sichern (gegen Absturz): im eingestellten Abstand, wenn sich seit der letzten Sicherung etwas geändert hat.
let autosaveEvery = 30_000
let lastAutosaved: Project | null = null
let lastAutosaveAt = Date.now()
/** Abstand der Sicherung (Einstellungen). */
export function setAutosaveInterval(seconds: number): void {
  autosaveEvery = seconds * 1000
}
setInterval(() => {
  const s = useEditor.getState()
  if (!s.dirty || s.project === lastAutosaved || Date.now() - lastAutosaveAt < autosaveEvery) return
  lastAutosaved = s.project
  lastAutosaveAt = Date.now()
  window.veyra.autosave(s.project, s.filePath).catch((err) => window.veyra.log('error', `Autosave: ${String(err)}`))
}, 5_000)
