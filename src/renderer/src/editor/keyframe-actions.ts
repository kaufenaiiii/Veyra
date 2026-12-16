import type { Easing } from '@shared/anim/easing'
import {
  adjacentKeyframe,
  applyTransformAt,
  clearKeyframes,
  groupKeyframeState,
  KEYFRAME_GROUP_NAMES,
  removeKeyframe,
  setKeyframeEase,
  toggleGroupKeyframe,
  type KeyframeGroup
} from '@shared/project/keyframes'
import { clipEnd } from '@shared/project/timeline'
import type { PlacedClip, Transform } from '@shared/project/types'
import { setRate, useEditor } from './store'
import { toast } from './toast'
import { tr, tx } from '../i18n'

/**
 * Keyframes bedienen (Eigenschaften, Timeline, Entf). Jede Änderung ist ein Befehl (Rückgängig).
 * Keyframes entstehen immer am Abspielkopf – liegt er nicht auf dem Clip, gibt es einen Hinweis.
 */

/** Liegt der Zeitpunkt auf dem Clip (Anfang bis Ende, beides eingeschlossen)? */
export const onClip = (clip: PlacedClip, t: number): boolean => t >= clip.start - 1e-6 && t <= clipEnd(clip) + 1e-6

/** Zeitpunkt, an dem Regler einen Keyframe setzen: Abspielkopf, auf den Clip begrenzt. */
export const keyframeTimeFor = (clip: PlacedClip, playhead: number): number => Math.min(clipEnd(clip), Math.max(clip.start, playhead))

export const OFF_CLIP_HINT = tx('Erst den Abspielkopf auf den Clip stellen – Keyframes entstehen immer am Abspielkopf.')

/** Raute einer Gruppe (Position, Größe, Drehung, Deckkraft) am Abspielkopf setzen bzw. entfernen. */
export function toggleKeyframe(clip: PlacedClip, group: KeyframeGroup): void {
  const s = useEditor.getState()
  const t = s.playhead
  if (!onClip(clip, t)) return toast(tr(OFF_CLIP_HINT))
  const on = groupKeyframeState(clip, group, t) === 'on'
  s.exec({ label: `${on ? tr('Keyframe entfernen') : tr('Keyframe setzen')} (${tr(KEYFRAME_GROUP_NAMES[group])})`, run: (p) => toggleGroupKeyframe(p, clip.id, group, t) })
}

/** Lage per Regler/Knopf ändern: mit Keyframes → Keyframe am Abspielkopf, sonst feste Lage. */
export function changeTransform(clip: PlacedClip, label: string, field: string, patch: Partial<Transform>): void {
  const s = useEditor.getState()
  const t = keyframeTimeFor(clip, s.playhead)
  // ein Regler-Zug = ein Schritt; an einer anderen Stelle ist es ein neuer Schritt
  s.exec({ label, mergeKey: `${field}:${clip.id}:${t}`, run: (p) => applyTransformAt(p, clip.id, t, patch) })
}

/** Zum vorherigen (−1) / nächsten (1) Keyframe des Clips springen und ihn auswählen. */
export function jumpToKeyframe(clip: PlacedClip, dir: 1 | -1): void {
  const s = useEditor.getState()
  const t = adjacentKeyframe(clip, s.playhead, dir)
  if (t === null) return
  if (s.rate !== 0) setRate(0)
  s.selectKeyframe(clip.id, t)
}

/** Verlauf der Keyframes am Abspielkopf (bis zum nächsten Keyframe). */
export function setEaseAtPlayhead(clip: PlacedClip, easing: Easing): void {
  const s = useEditor.getState()
  const t = s.playhead
  s.exec({ label: tr('Verlauf ändern'), run: (p) => setKeyframeEase(p, clip.id, t, easing) })
}

/** Alle Keyframes des Clips löschen; die Lage bleibt so, wie sie am Abspielkopf aussieht. */
export function clearAllKeyframes(clip: PlacedClip): void {
  const s = useEditor.getState()
  const t = keyframeTimeFor(clip, s.playhead)
  s.exec({ label: tr('Alle Keyframes löschen'), run: (p) => clearKeyframes(p, clip.id, t) })
}

/** Ausgewählten Keyframe (alle Werte an diesem Zeitpunkt) löschen – Entf. */
export function deleteSelectedKeyframe(): void {
  const s = useEditor.getState()
  const sel = s.keyframeSel
  if (!sel) return
  s.exec({ label: tr('Keyframe löschen'), run: (p) => removeKeyframe(p, sel.clipId, sel.time) })
}
