import { defaultParams, sanitizeParam } from '@shared/effects/effect-plugin'
import { addClipEffect, canHaveEffects, createEffectClip, createEffectRef, insertEffectClip, MAX_CLIP_EFFECTS, moveClipEffect, removeClipEffect, updateEffect } from '@shared/project/effects'
import { getClip } from '@shared/project/timeline'
import type { EffectParamValue } from '@shared/project/types'
import { EFFECTS } from '../render/effects'
import { useEditor } from './store'
import { useLibrary } from './text-library'
import { t } from '../i18n'

/**
 * Effekt-Aktionen der Oberfläche. Jede Änderung ist ein Befehl (Rückgängig/Wiederholen);
 * Regler-Bewegungen werden über mergeKey zu einem Schritt zusammengefasst.
 */

const nameOf = (pluginId: string): string => EFFECTS.get(pluginId)?.name ?? pluginId

export const EFFECT_DRAG_TYPE = 'application/x-veyra-effect'

/** Welcher Effekt gerade aus der Bibliothek gezogen wird (dataTransfer ist während dragover nicht lesbar). */
export let draggedEffect: string | null = null
export function setDraggedEffect(id: string | null): void {
  draggedEffect = id
}

/** Video-/Bild-Clip, der noch einen Effekt aufnehmen kann (für Klick in der Bibliothek). */
export function effectTargetClip(): string | null {
  const s = useEditor.getState()
  if (s.selection.length !== 1) return null
  const clip = getClip(s.project, s.selection[0])
  if (!clip || clip.type !== 'media' || !canHaveEffects(s.project, clip) || clip.effects.length >= MAX_CLIP_EFFECTS) return null
  return clip.id
}

/**
 * Klick auf einen Effekt in der Bibliothek: ist ein Video/Bild ausgewählt, kommt er nur auf diesen Clip,
 * sonst als Effekt-Clip an den Abspielkopf (wirkt auf alle Videos darunter).
 */
export function applyEffectFromLibrary(pluginId: string): void {
  useLibrary.setState({ hoverEffect: null })
  const target = effectTargetClip()
  if (target) addEffectToClip(target, pluginId)
  else addEffectClip(pluginId)
}

/** Effekt an einen Video-/Bild-Clip hängen (mit Standardwerten). Liefert die ID des Effekts oder null. */
export function addEffectToClip(clipId: string, pluginId: string): string | null {
  const m = EFFECTS.get(pluginId)
  if (!m) return null
  const ref = createEffectRef(pluginId, defaultParams(m))
  const s = useEditor.getState()
  const before = s.project
  s.exec({ label: t('Effekt hinzufügen ({name})', { name: t(m.name) }), run: (p) => addClipEffect(p, clipId, ref) })
  return useEditor.getState().project !== before ? ref.id : null
}

/**
 * Effekt-Clip einfügen (wirkt auf alle Videos darunter) – am Abspielkopf auf der obersten freien
 * Effekt-Spur (wird bei Bedarf angelegt) – und auswählen. Liefert die ID des Clips.
 */
export function addEffectClip(pluginId: string, time?: number, trackId = ''): string | null {
  const m = EFFECTS.get(pluginId)
  if (!m) return null
  const s = useEditor.getState()
  const clip = createEffectClip(createEffectRef(pluginId, defaultParams(m)), trackId, time ?? s.playhead, m.duration)
  s.exec({ label: t('Effekt-Clip einfügen ({name})', { name: t(m.name) }), run: (p) => insertEffectClip(p, clip) })
  if (!getClip(useEditor.getState().project, clip.id)) return null
  s.select([clip.id])
  return clip.id
}

/** Einen Parameter ändern (Wert wird mit dem Manifest begrenzt). */
export function setEffectParam(clipId: string, effectId: string, pluginId: string, paramId: string, value: EffectParamValue): void {
  const param = EFFECTS.get(pluginId)?.params.find((p) => p.id === paramId)
  if (!param) return
  const v = sanitizeParam(param, value)
  useEditor.getState().exec({
    label: `${t(nameOf(pluginId))}: ${t(param.name)}`,
    mergeKey: `fx:${clipId}:${effectId}:${paramId}`,
    run: (p) => updateEffect(p, clipId, effectId, { params: { [paramId]: v } })
  })
}

/** Alle Parameter auf Standard. */
export function resetEffectParams(clipId: string, effectId: string, pluginId: string): void {
  const m = EFFECTS.get(pluginId)
  if (!m) return
  useEditor.getState().exec({ label: t('{name}: Standardwerte', { name: t(m.name) }), run: (p) => updateEffect(p, clipId, effectId, { params: defaultParams(m) }) })
}

export function setEffectEnabled(clipId: string, effectId: string, pluginId: string, enabled: boolean): void {
  useEditor.getState().exec({ label: enabled ? t('{name} an', { name: t(nameOf(pluginId)) }) : t('{name} aus', { name: t(nameOf(pluginId)) }), run: (p) => updateEffect(p, clipId, effectId, { enabled }) })
}

export function removeEffect(clipId: string, effectId: string, pluginId: string): void {
  useEditor.getState().exec({ label: t('Effekt entfernen ({name})', { name: t(nameOf(pluginId)) }), run: (p) => removeClipEffect(p, clipId, effectId) })
}

export function moveEffect(clipId: string, effectId: string, dir: -1 | 1): void {
  useEditor.getState().exec({ label: t('Effekt-Reihenfolge ändern'), run: (p) => moveClipEffect(p, clipId, effectId, dir) })
}

/** Anderen Effekt wählen (z. B. beim Effekt-Clip) – mit dessen Standardwerten. */
export function switchEffect(clipId: string, effectId: string, pluginId: string): void {
  const m = EFFECTS.get(pluginId)
  if (!m) return
  useEditor.getState().exec({ label: t('Effekt austauschen ({name})', { name: t(m.name) }), run: (p) => updateEffect(p, clipId, effectId, { pluginId, params: defaultParams(m) }) })
}
