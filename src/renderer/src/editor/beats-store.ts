import { create } from 'zustand'
import type { BeatResult } from '@shared/audio/beats'
import { beatMarks, beatPoints, setClipBeats, type BeatMark } from '@shared/project/beats'
import { getMedia } from '@shared/project/timeline'
import type { Project } from '@shared/project/types'
import { useEditor } from './store'
import { t } from '../i18n'

/**
 * Beats je Datei in der Oberfläche: aus dem Zwischenspeicher geladen oder per Hintergrund-Job erkannt.
 * - checking: wird gerade nachgeschaut · none: noch nie erkannt · running: Erkennung läuft
 * - done: Ergebnis da (evtl. ohne Beats) · error: Fehler oder abgebrochen
 */
export interface BeatEntry {
  status: 'checking' | 'none' | 'running' | 'done' | 'error'
  result?: BeatResult
  error?: string
}

export const useBeats = create<{ byPath: Record<string, BeatEntry> }>(() => ({ byPath: {} }))

const entry = (path: string): BeatEntry | undefined => useBeats.getState().byPath[path]
const put = (path: string, e: BeatEntry): void => useBeats.setState((s) => ({ byPath: { ...s.byPath, [path]: e } }))

/** Fertige Beats einer Datei (sonst null). */
export const beatsOf = (path: string): BeatResult | null => entry(path)?.result ?? null

/** Alle gezeigten Beats als Zeitpunkte (Einrasten, Springen). */
export const shownBeatPoints = (p: Project, exclude: readonly string[] = []): number[] => beatPoints(p, beatsOf, exclude)

/** Alle gezeigten Beats, sortiert, mit Taktanfängen (für „Auf den Beat“). */
export const shownBeatMarks = (p: Project): BeatMark[] => beatMarks(p, beatsOf)

function start(path: string, duration: number): void {
  put(path, { status: 'running' })
  void window.veyra.beatsDetect({ path, duration })
}

/**
 * Beats einer Datei bereitstellen: aus dem Zwischenspeicher laden; fehlen sie, die Erkennung starten
 * (`detect`). Mehrfach aufrufen ist harmlos.
 */
export async function ensureBeats(path: string, duration: number, detect = true): Promise<void> {
  const e = entry(path)
  if (e && (e.status === 'checking' || e.status === 'running' || e.status === 'done')) return
  if (e && !detect) return
  if (!e) {
    put(path, { status: 'checking' })
    const r = await window.veyra.beatsGet(path).catch(() => null)
    if (r) return put(path, { status: 'done', result: r })
    put(path, { status: 'none' })
  }
  if (detect) start(path, duration)
}

window.veyra.onBeatsReady((path, error) => {
  if (error) return put(path, { status: 'error', error })
  void window.veyra.beatsGet(path).then((r) => put(path, r ? { status: 'done', result: r } : { status: 'error', error: t('Ergebnis nicht lesbar') }))
})

/** „Beats finden“: Beats auf dem Clip zeigen (ein Rückgängig-Schritt) und – falls nötig – erkennen. */
export function findBeats(clipId: string): void {
  const s = useEditor.getState()
  const clip = s.project.clips.find((c) => c.id === clipId)
  if (clip?.type !== 'media') return
  const media = getMedia(s.project, clip.mediaId)
  if (!media?.hasAudio) return
  if (!clip.beats) s.exec({ label: t('Beats anzeigen'), run: (p) => setClipBeats(p, clipId, true) })
  const e = entry(media.path)
  // nach Fehler/Abbruch: neuer Versuch
  if (e?.status === 'error') start(media.path, media.duration)
  else void ensureBeats(media.path, media.duration)
}

export function hideBeats(clipId: string): void {
  useEditor.getState().exec({ label: t('Beats ausblenden'), run: (p) => setClipBeats(p, clipId, false) })
}

/** Für alle Clips mit gezeigten Beats die Beats bereitstellen (z. B. nach dem Öffnen eines Projekts). */
export function ensureShownBeats(p: Project): void {
  for (const c of p.clips) {
    if (c.type !== 'media' || !c.beats) continue
    const m = getMedia(p, c.mediaId)
    if (m) void ensureBeats(m.path, m.duration, true)
  }
}
