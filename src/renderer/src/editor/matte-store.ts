import { create } from 'zustand'
import type { MatteFiles } from '@shared/ipc'
import { missingForIndex, neededRanges, setClipCutout, updateCutout, type CutoutPatch } from '@shared/matte'
import { getMedia } from '@shared/project/timeline'
import type { CutoutModel, MediaItem, Project } from '@shared/project/types'
import { useEditor } from './store'
import { toast } from './toast'
import { t } from '../i18n'

/**
 * Masken fürs Freistellen in der Oberfläche: je Datei und Modell das Verzeichnis der fertigen Masken.
 * Fehlt etwas (Freistellen eingeschaltet, Clip verlängert, Projekt geöffnet), wird der Hintergrund-Job
 * automatisch gestartet – nach Abbruch oder Fehler aber erst wieder auf Knopfdruck.
 *
 * - checking: wird nachgeschaut · running: Job läuft (oder wartet) · ready: Stand bekannt · error: Fehler/abgebrochen
 */
export interface MatteEntry {
  status: 'checking' | 'running' | 'ready' | 'error'
  files: MatteFiles | null
  error?: string
}

export const useMatte = create<{ byKey: Record<string, MatteEntry>; nets: Record<string, boolean> }>(() => ({ byKey: {}, nets: {} }))

export const matteKey = (path: string, model: CutoutModel): string => `${model}|${path}`
const entry = (key: string): MatteEntry | undefined => useMatte.getState().byKey[key]
const put = (key: string, e: MatteEntry): void => useMatte.setState((s) => ({ byKey: { ...s.byKey, [key]: e } }))

/** Sekunden (Bilder: 1), die für diese Datei/dieses Modell noch fehlen. */
export function matteMissing(p: Project, media: MediaItem, model: CutoutModel, e: MatteEntry | undefined): number {
  const want = neededRanges(p, media, model)
  if (!want.length) return 0
  const miss = missingForIndex(e?.files?.index ?? null, want, media.kind === 'image')
  return media.kind === 'image' ? miss.length : miss.reduce((s, r) => s + (r.to - r.from), 0)
}

async function refresh(path: string, model: CutoutModel): Promise<MatteFiles | null> {
  return window.veyra.matteGet(path, model).catch(() => null)
}

export async function refreshNets(): Promise<void> {
  const st = await window.veyra.matteStatus().catch(() => null)
  if (st) useMatte.setState({ nets: st.nets })
}

function start(p: Project, media: MediaItem, model: CutoutModel): void {
  const key = matteKey(media.path, model)
  put(key, { status: 'running', files: entry(key)?.files ?? null })
  void window.veyra.matteStart({
    path: media.path,
    model,
    ranges: neededRanges(p, media, model),
    image: media.kind === 'image',
    width: media.width,
    height: media.height,
    fps: media.fps
  })
}

/** Für alle Clips mit Freistellen fehlende Masken anstoßen (mehrfach aufrufen ist harmlos). */
export async function syncMattes(): Promise<void> {
  const pairs = new Map<string, { media: MediaItem; model: CutoutModel }>()
  const p0 = useEditor.getState().project
  for (const c of p0.clips) {
    if (c.type !== 'media' || !c.cutout) continue
    const media = getMedia(p0, c.mediaId)
    if (media) pairs.set(matteKey(media.path, c.cutout.model), { media, model: c.cutout.model })
  }
  for (const [key, { media, model }] of pairs) {
    let e = entry(key)
    if (!e) {
      put(key, { status: 'checking', files: null })
      e = { status: 'ready', files: await refresh(media.path, model) }
      put(key, e)
    }
    if (e.status !== 'ready') continue
    const p = useEditor.getState().project
    if (matteMissing(p, media, model, e) > 0) start(p, media, model)
  }
}

/** Masken-Zwischenspeicher geleert → Stand vergessen; fehlende Masken werden neu berechnet. */
export function resetMattes(): void {
  useMatte.setState({ byKey: {} })
  void refreshNets()
  scheduleMatteSync(0)
}

let timer: ReturnType<typeof setTimeout> | null = null
/** Kurz warten (z. B. während man einen Clip zieht), dann nachsehen. */
export function scheduleMatteSync(ms = 700): void {
  if (timer) clearTimeout(timer)
  timer = setTimeout(() => {
    timer = null
    void syncMattes()
  }, ms)
}

useEditor.subscribe((s, prev) => {
  if (s.project !== prev.project && s.project.clips.some((c) => c.type === 'media' && c.cutout)) scheduleMatteSync()
})

window.veyra.onMatteReady((path, model, error) => {
  const key = matteKey(path, model)
  void refresh(path, model).then((files) => {
    put(key, error ? { status: 'error', files, error } : { status: 'ready', files })
    void refreshNets()
    // während des Jobs kann mehr dazugekommen sein (Clip verlängert)
    if (!error) scheduleMatteSync(100)
  })
})

/** Freistellen am Clip ein-, um- oder ausschalten (ein Rückgängig-Schritt); startet fehlende Masken. */
export function setCutout(clipId: string, model: CutoutModel | null): void {
  const s = useEditor.getState()
  const clip = s.project.clips.find((c) => c.id === clipId)
  if (clip?.type !== 'media') return
  const label = !model ? t('Hintergrund behalten') : clip.cutout ? t('Freistell-Modell ändern') : t('Hintergrund entfernen')
  s.exec({ label, run: (p) => setClipCutout(p, clipId, model) })
  scheduleMatteSync(0)
}

/** Nach Abbruch/Fehler: noch einmal versuchen. */
export function retryMatte(path: string, model: CutoutModel): void {
  const key = matteKey(path, model)
  const e = entry(key)
  if (e?.status === 'error') put(key, { status: 'ready', files: e.files })
  void syncMattes()
}

/** Hintergrund/weiche Kante ändern (Regler: gleiche mergeKey → ein Rückgängig-Schritt pro Zug). */
export function setCutoutLook(clipId: string, patch: CutoutPatch, label = t('Hintergrund ändern'), mergeKey?: string): void {
  useEditor.getState().exec({ label, mergeKey, run: (p) => updateCutout(p, clipId, patch) })
}

/** Bild-Datei wählen, in die Bibliothek holen und als Hintergrund setzen. */
export async function pickCutoutImage(clipId: string): Promise<void> {
  const [path] = await window.veyra.pickMedia()
  if (!path) return
  await useEditor.getState().importPaths([path])
  const m = useEditor.getState().project.media.find((x) => x.path.toLowerCase() === path.toLowerCase())
  if (!m) return
  if (m.kind !== 'image') return toast(t('Bitte ein Bild wählen (z. B. JPG oder PNG).'), 'error')
  setCutoutLook(clipId, { bg: 'image', imageId: m.id }, t('Hintergrund-Bild wählen'))
}
