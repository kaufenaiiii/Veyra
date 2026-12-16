import {
  AudioLines, ArrowLeftRight, ClipboardPaste, Copy, CopyPlus, Eye, EyeOff, Film, Flag, Gauge, Lock, LockOpen,
  Maximize, Minus, Pencil, Plus, Scissors, Split, SlidersHorizontal, Sparkles, Timer, Trash2, Type, Volume2, VolumeX, WandSparkles
} from 'lucide-react'
import { comboText, SHORTCUTS } from '@shared/shortcuts'
import type { Clip, Track } from '@shared/project/types'
import { addTrack, clipEnd, detachAudio, getMedia, getTrack, removeMarker, removeTrack, setTrackFlag, toggleClipMute } from '@shared/project/timeline'
import { maxTransitionDuration, MIN_TRANSITION_DURATION, transitionOf } from '@shared/project/transitions'
import { snapToFrame } from '@shared/time'
import { contextMenu, menuAt, numberDialog, type Entry } from '../ui/ContextMenu'
import { setSectionOpen } from '../ui/Section'
import { setRate, useEditor } from '../editor/store'
import { hasClipboard, pasteAt, runCommand } from '../editor/shortcuts'
import { setPanel, useLayout, type InspectorTab } from '../editor/layout-store'
import { findBeats, hideBeats } from '../editor/beats-store'
import { closeBeatTool } from '../editor/beat-tool'
import { closeSilenceTool } from '../editor/silence-tool'
import { setEffectEnabled } from '../editor/effect-actions'
import { deleteTransition, setTransitionDuration, switchTransition } from '../editor/transition-actions'
import { TRANSITION_LIST } from '../render/transitions'
import { t } from '../i18n'

const state = useEditor.getState
function command(label: string, icon: Entry['icon'], id: string, options: Partial<Entry> = {}): Entry {
  const key = SHORTCUTS.find((s) => s.command === id)?.keys[0]
  return { label, icon, hint: key && comboText(key), run: () => runCommand(id), ...options }
}

function inspect(tab?: InspectorTab, section?: string, selector?: string): void {
  closeBeatTool()
  closeSilenceTool()
  if (!useLayout.getState().sizes.right) setPanel('right', 300, false)
  if (tab) useLayout.setState({ inspectorTab: tab })
  if (section) setSectionOpen(section, true)
  requestAnimationFrame(() => {
    if (!selector && !section) return
    const target = document.querySelector<HTMLElement>(selector ?? '[data-section="' + section + '"]')
    target?.scrollIntoView({ block: 'nearest' })
    target?.focus({ preventScroll: true })
  })
}

export function clipMenu(e: React.MouseEvent, clip: Clip, time: number): void {
  setRate(0)
  const { project, selection, select, exec } = state()
  const ids = selection.includes(clip.id) ? selection : [clip.id]
  select(ids)
  const selected = new Set(ids)
  const locked = project.clips.some((c) => selected.has(c.id) && getTrack(project, c.trackId)?.locked)
  const at = snapToFrame(time, project.settings.fps)
  const entries: Entry[] = [
    command(t('Hier teilen'), Split, 'split', {
      disabled: locked || at <= clip.start || at >= clipEnd(clip),
      run: () => { state().setPlayhead(at); runCommand('split') }
    }),
    command(t('Kopieren'), Copy, 'copy'),
    command(t('Ausschneiden'), Scissors, 'cut', { disabled: locked }),
    command(t('Duplizieren'), CopyPlus, 'duplicate', { disabled: locked })
  ]
  if (ids.length === 1 && !locked) {
    if (clip.type === 'text') {
      entries.push(
        { label: t('Text bearbeiten'), icon: Type, divider: true, run: () => inspect(undefined, undefined, '#veyra-text-input') },
        { label: t('Animation'), icon: Sparkles, run: () => {
          inspect()
          requestAnimationFrame(() => {
            document.querySelector<HTMLButtonElement>('[data-section="Animation"] button[aria-expanded="false"]')?.click()
            inspect(undefined, undefined, '[data-anim="in"]')
          })
        } }
      )
    } else if (clip.type === 'effect') {
      const fx = clip.effect
      entries.push(
        { label: t('Effekt bearbeiten'), icon: SlidersHorizontal, divider: true, run: () => inspect(undefined, undefined, '[data-effect-clip]') },
        { label: fx.enabled ? t('Effekt deaktivieren') : t('Effekt aktivieren'), icon: fx.enabled ? EyeOff : Eye,
          run: () => setEffectEnabled(clip.id, fx.id, fx.pluginId, !fx.enabled) }
      )
    } else {
      const media = getMedia(project, clip.mediaId)
      if (media && media.kind !== 'image') entries.push({
        label: t('Geschwindigkeit'), icon: Gauge, divider: true, run: () => inspect('tempo', 'speed')
      })
      if (media?.kind !== 'audio') entries.push({
        label: t('Effekte bearbeiten'), icon: WandSparkles, run: () => inspect('effekte', 'effects')
      })
      if (media?.hasAudio) {
        entries.push(
          { label: t('Lautstärke & Blenden'), icon: SlidersHorizontal, run: () => inspect('ton', 'volume', '[data-section="volume"] input') },
          { label: clip.volume ? t('Stummschalten') : t('Ton einschalten'), icon: clip.volume ? VolumeX : Volume2,
            run: () => exec({ label: t('Clip-Ton umschalten'), run: (p) => toggleClipMute(p, clip.id) }) },
          { label: clip.beats ? t('Beats ausblenden') : t('Beats erkennen'), icon: AudioLines,
            run: () => { inspect('ton', 'beats'); if (clip.beats) hideBeats(clip.id); else findBeats(clip.id) } }
        )
        if (media.kind === 'video') entries.push({ label: t('Ton trennen'), icon: AudioLines, disabled: clip.volume === 0,
          run: () => exec({ label: t('Ton trennen'), run: (p) => detachAudio(p, clip.id) }) })
      }
    }
  }
  entries.push(command(ids.length > 1 ? t('{n} Clips löschen', { n: ids.length }) : clip.type === 'effect' ? t('Effekt entfernen') : t('Löschen'), Trash2, 'delete', {
    divider: true, danger: true, disabled: locked
  }))
  contextMenu(e, entries)
}

export function transitionMenu(e: React.MouseEvent, id: string): void {
  const { project, selectTransition } = state()
  const tr = transitionOf(project, id)
  if (!tr || getTrack(project, tr.from.trackId)?.locked) return
  const max = Math.max(MIN_TRANSITION_DURATION, maxTransitionDuration(project, tr.from))
  selectTransition(id)
  const { clientX, clientY } = e
  contextMenu(e, [
    { label: t('Übergang bearbeiten'), icon: Pencil, run: () => inspect(undefined, undefined, '[data-transition-switch]') },
    { label: t('Ersetzen …'), icon: ArrowLeftRight, run: () => {
      // Das zweite Menü bleibt auch am unteren Fensterrand erreichbar.
      menuAt(clientX, clientY, TRANSITION_LIST.map((m) => ({
        label: m.name, icon: ArrowLeftRight, disabled: m.id === tr.ref.pluginId, run: () => switchTransition(id, m.id)
      })))
    } },
    { label: t('Dauer ändern …'), icon: Timer, run: () => numberDialog(t('Übergangsdauer (s)'), Math.min(tr.ref.duration, max), MIN_TRANSITION_DURATION, max, 0.01, (v) => setTransitionDuration(id, v)) },
    { label: t('Übergang entfernen'), icon: Trash2, danger: true, divider: true, run: () => deleteTransition(id) }
  ])
}

export function timelineMenu(e: React.MouseEvent, time: number, markerId?: string, track?: Track): void {
  setRate(0)
  const { project, exec } = state()
  const at = Math.max(0, snapToFrame(time, project.settings.fps))
  const marker = project.markers.find((m) => markerId ? m.id === markerId : Math.abs(m.time - at) < 0.5 / project.settings.fps)
  const here = (id: string): void => { state().setPlayhead(at); runCommand(id) }
  contextMenu(e, [
    command(t('Hier einfügen'), ClipboardPaste, 'paste', { disabled: !hasClipboard() || track?.locked, run: () => { state().setPlayhead(at); pasteAt(at, track?.id) } }),
    marker ? { label: t('Marker entfernen'), icon: Flag, run: () => exec({ label: t('Marker entfernen'), run: (p) => removeMarker(p, marker.id) }) }
      : command(t('Marker setzen'), Flag, 'marker', { run: () => here('marker') }),
    command(t('In-Punkt setzen'), ArrowLeftRight, 'in', { run: () => here('in') }),
    command(t('Out-Punkt setzen'), ArrowLeftRight, 'out', { run: () => here('out') }),
    { label: t('Videospur hinzufügen'), icon: Film, divider: true, run: () => exec({ label: t('Videospur hinzufügen'), run: (p) => addTrack(p, 'video') }) },
    { label: t('Tonspur hinzufügen'), icon: AudioLines, run: () => exec({ label: t('Tonspur hinzufügen'), run: (p) => addTrack(p, 'audio') }) },
    command(t('Vergrößern'), Plus, 'zoomIn', { divider: true }),
    command(t('Verkleinern'), Minus, 'zoomOut'),
    command(t('Alles zeigen'), Maximize, 'fit')
  ])
}

export function trackMenu(e: React.MouseEvent, track: Track): void {
  const { exec, project } = state()
  const entries: Entry[] = []
  const toggle = (flag: 'muted' | 'hidden' | 'locked', label: string, icon: Entry['icon']): void => {
    entries.push({ label, icon, run: () => exec({ label, run: (p) => setTrackFlag(p, track.id, flag, !track[flag]) }) })
  }
  if (track.kind !== 'audio') toggle('hidden', track.hidden ? t('Spur einblenden') : t('Spur ausblenden'), track.hidden ? Eye : EyeOff)
  if (track.kind === 'video' || track.kind === 'audio') toggle('muted', track.muted ? t('Ton einschalten') : t('Spur stummschalten'), track.muted ? Volume2 : VolumeX)
  toggle('locked', track.locked ? t('Spur entsperren') : t('Spur sperren'), track.locked ? LockOpen : Lock)
  entries.push({ label: t('Gleiche Spur hinzufügen'), icon: Plus, run: () => exec({ label: t('Spur hinzufügen'), run: (p) => addTrack(p, track.kind) }) },
    { label: t('Leere Spur entfernen'), danger: true, icon: Trash2, disabled: track.locked || removeTrack(project, track.id) === project,
      run: () => exec({ label: t('Spur entfernen'), run: (p) => removeTrack(p, track.id) }) })
  contextMenu(e, entries)
}
