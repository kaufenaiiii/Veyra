import { defaultParams, sanitizeParam } from '@shared/effects/effect-plugin'
import { getClip, getTrack } from '@shared/project/timeline'
import { canHaveTransition, createTransitionRef, nearestCut, removeTransition, setTransition, transitionOf, updateTransition } from '@shared/project/transitions'
import type { EffectParamValue, Project } from '@shared/project/types'
import { formatTimecode } from '@shared/time'
import { TRANSITIONS } from '../render/transitions'
import { useEditor } from './store'
import { toast } from './toast'
import { tr } from '../i18n'

/**
 * Übergangs-Aktionen der Oberfläche. Jede Änderung ist ein Befehl (Rückgängig/Wiederholen);
 * Regler-Bewegungen werden über mergeKey zu einem Schritt zusammengefasst.
 * `clipId` ist immer der linke Clip – der Übergang hängt an seinem Ende.
 */

const nameOf = (pluginId: string): string => TRANSITIONS.get(pluginId)?.name ?? pluginId

export const TRANSITION_DRAG_TYPE = 'application/x-veyra-transition'

/** Welcher Übergang gerade gezogen wird (dataTransfer ist während dragover nicht lesbar). */
export let draggedTransition: string | null = null
export function setDraggedTransition(id: string | null): void {
  draggedTransition = id
}

/**
 * Übergang an den Schnitt hinter `clipId` setzen und auswählen. Gibt es dort schon einen,
 * wird er ersetzt, behält aber seine Länge.
 */
export function addTransition(clipId: string, pluginId: string): boolean {
  const s = useEditor.getState()
  const m = TRANSITIONS.get(pluginId)
  const clip = getClip(s.project, clipId)
  if (!m || !canHaveTransition(s.project, clip)) return false
  const old = clip.transition
  const ref = createTransitionRef(pluginId, defaultParams(m), old?.duration ?? m.duration)
  s.exec({ label: old ? tr('Übergang: {name}', { name: tr(m.name) }) : tr('Übergang hinzufügen ({name})', { name: tr(m.name) }), run: (p) => setTransition(p, clipId, ref) })
  const ok = !!transitionOf(useEditor.getState().project, clipId)
  if (ok) useEditor.getState().selectTransition(clipId)
  return ok
}

/** Anderen Übergang wählen (Länge bleibt, Einstellungen auf Standard). */
export function switchTransition(clipId: string, pluginId: string): void {
  const m = TRANSITIONS.get(pluginId)
  if (!m) return
  useEditor.getState().exec({ label: tr('Übergang: {name}', { name: tr(m.name) }), run: (p) => updateTransition(p, clipId, { pluginId, params: defaultParams(m) }) })
}

export function setTransitionDuration(clipId: string, seconds: number): void {
  useEditor.getState().exec({ label: tr('Übergangslänge ändern'), mergeKey: `tr:${clipId}:duration`, run: (p) => updateTransition(p, clipId, { duration: seconds }) })
}

export function setTransitionParam(clipId: string, pluginId: string, paramId: string, value: EffectParamValue): void {
  const param = TRANSITIONS.get(pluginId)?.params.find((p) => p.id === paramId)
  if (!param) return
  const v = sanitizeParam(param, value)
  useEditor.getState().exec({
    label: `${tr(nameOf(pluginId))}: ${tr(param.name)}`,
    mergeKey: `tr:${clipId}:${paramId}`,
    run: (p) => updateTransition(p, clipId, { params: { [paramId]: v } })
  })
}

export function resetTransitionParams(clipId: string, pluginId: string): void {
  const m = TRANSITIONS.get(pluginId)
  if (!m) return
  useEditor.getState().exec({ label: tr('{name}: Standardwerte', { name: tr(m.name) }), run: (p) => updateTransition(p, clipId, { params: defaultParams(m) }) })
}

export function deleteTransition(clipId: string): void {
  const clip = getClip(useEditor.getState().project, clipId)
  const name = clip?.type === 'media' && clip.transition ? nameOf(clip.transition.pluginId) : ''
  useEditor.getState().exec({ label: name ? tr('Übergang entfernen ({name})', { name: tr(name) }) : tr('Übergang entfernen'), run: (p) => removeTransition(p, clipId) })
}

/** So nah (Sekunden) muss der Abspielkopf an einem Schnitt sein, damit ein Klick im Reiter ihn trifft */
export const CUT_NEAR_PLAYHEAD = 2

/** Wohin ein Klick im Reiter „Übergänge“ geht. */
export type TransitionTarget =
  | { kind: 'replace'; clipId: string }
  | { kind: 'clip'; clipId: string }
  | { kind: 'cut'; clipId: string; time: number }
  | null

/**
 * Ziel eines Klicks: 1. ausgewählter Übergang (wird ersetzt), 2. ausgewähltes Video/Bild, hinter dem direkt
 * ein weiteres folgt (Übergang an sein Ende), 3. Schnitt nahe am Abspielkopf.
 */
export function transitionTarget(p: Project, selection: readonly string[], transitionSel: string | null, playhead: number): TransitionTarget {
  if (transitionSel && transitionOf(p, transitionSel)) return { kind: 'replace', clipId: transitionSel }
  if (selection.length === 1) {
    const clip = getClip(p, selection[0])
    if (canHaveTransition(p, clip) && !getTrack(p, clip.trackId)?.locked) return { kind: 'clip', clipId: clip.id }
  }
  const cut = nearestCut(p, playhead, CUT_NEAR_PLAYHEAD)
  return cut ? { kind: 'cut', clipId: cut.clipId, time: cut.time } : null
}

/** Hinweis im Reiter, was ein Klick tut (Text ändert sich nur, wenn sich das Ziel ändert). */
export function transitionTargetHint(p: Project, selection: readonly string[], transitionSel: string | null, playhead: number): string {
  const t = transitionTarget(p, selection, transitionSel, playhead)
  if (!t) return ''
  if (t.kind === 'replace') return `replace|${tr('Klick ersetzt den ausgewählten Übergang.')}`
  if (t.kind === 'cut') return `cut|${tr('Klick setzt den Übergang auf den Schnitt bei {time}.', { time: formatTimecode(t.time, p.settings.fps) })}`
  const clip = getClip(p, t.clipId)
  const name = (clip?.type === 'media' && p.media.find((m) => m.id === clip.mediaId)?.name) || tr('Clip')
  return `clip|${tr('Klick setzt den Übergang ans Ende von {name}.', { name: name.length > 32 ? `${name.slice(0, 30)}…` : name })}`
}

/** Klick auf eine Kachel im Reiter „Übergänge“. */
export function applyTransitionFromLibrary(pluginId: string): void {
  const s = useEditor.getState()
  const t = transitionTarget(s.project, s.selection, s.transitionSel, s.playhead)
  if (!t) {
    toast(tr('Erst einen Schnitt wählen: Übergang auf einen Schnitt ziehen oder den Abspielkopf auf einen Schnitt setzen.'))
    return
  }
  if (t.kind === 'replace') {
    switchTransition(t.clipId, pluginId)
    return
  }
  addTransition(t.clipId, pluginId)
}
