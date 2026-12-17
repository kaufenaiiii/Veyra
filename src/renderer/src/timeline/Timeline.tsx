import { wheelPixels } from './wheel'
import { Range } from '../ui/Range'
import { clipMenu, timelineMenu, trackMenu, transitionMenu } from './context'
import { rangeMenu, contextMenu } from '../ui/ContextMenu'
import { Trash2 } from 'lucide-react'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { timelineStats } from '../perf-stats'
import { PlayheadOverlay } from './PlayheadOverlay'
import { ChevronDown, Eye, EyeOff, Lock, LockOpen, Volume2, VolumeX } from 'lucide-react'
import { Minimap } from './Minimap'
import { runCommand } from '../editor/shortcuts'
import { useLayout } from '../editor/layout-store'
import { diffClips, easeOut, type ClipDiff } from './clip-anim'
import { addEffectClip, addEffectToClip, draggedEffect, EFFECT_DRAG_TYPE, setDraggedEffect } from '../editor/effect-actions'
import { canHaveEffects, freeEffectTrack, MAX_CLIP_EFFECTS } from '@shared/project/effects'
import { EFFECTS } from '../render/effects'
import { EffectPicker } from '../editor/EffectsPanel'
import { TransitionPicker } from '../editor/TransitionPanel'
import { addTransition, draggedTransition, setDraggedTransition, TRANSITION_DRAG_TYPE } from '../editor/transition-actions'
import { TRANSITIONS } from '../render/transitions'
import { maxTransitionDuration } from '@shared/project/transitions'
import { snapCandidates, snapClipStart, snapTime } from '@shared/project/snap'
import { DEFAULT_TEXT_DURATION, freeTextTrack } from '@shared/project/text'
import { getPreset } from '@shared/project/text-presets'
import {
  addTrack,
  clipEnd,
  clipsOnTrack,
  findFreeStart,
  getMedia,
  isTextTrack,
  moveClip,
  setTrackFlag,
  trackAccepts,
  trimClipEnd,
  trimClipStart,
  trackDisplayName
} from '@shared/project/timeline'
import type { Clip, Project } from '@shared/project/types'
import { closeBeatTool, openBeatTool, useBeatTool } from '../editor/beat-tool'
import { closeSilenceTool, openSilenceTool, useSilenceTool } from '../editor/silence-tool'
import { addTextFromPreset, draggedTextPreset, setDraggedTextPreset, TEXT_DRAG_TYPE } from '../editor/text-library'
import { fitView, MAX_PX_PER_SEC, MIN_PX_PER_SEC, setRate, setTimelineWidth, useEditor } from '../editor/store'
import { onWaveformLoaded } from '../editor/waveforms'
import { beatsOf, ensureShownBeats, shownBeatPoints, useBeats } from '../editor/beats-store'
import { drawRuler, drawTracks, setImageLoadedCallback, type DrawState } from './draw'
import { BADGE_PX, badgeAt, cutBadges, cutNear, hitTest, keyframeMarkAt, keyframeMarks, layoutTracks, RULER_HEIGHT, rowAtY, timeToX, totalTracksHeight, xToTime, zoomAround, type CutBadge } from './geometry'
import { keyframeTimes, moveKeyframes } from '@shared/project/keyframes'
import { snapToFrame } from '@shared/time'
import { tr } from '../i18n'

const HEADER_WIDTH = 124
/** Dauer der Timeline-Animationen (gleiten/aufblitzen) und des Ausblendens gelöschter Clips */
const ANIM_MS = 450
const FADE_MS = 300
const SNAP_PX = 8
/** So nah (Pixel) muss die Maus an einem Schnitt sein, damit dort der „+“-Knopf erscheint */
const CUT_HOVER_PX = 14
/** So nah muss ein gezogener Übergang an einem Schnitt sein */
const CUT_DROP_PX = 40
export const MEDIA_DRAG_TYPE = 'application/x-veyra-media'

type Drag =
  | { kind: 'scrub' }
  | { kind: 'move'; clip: Clip; grabOffset: number; startX: number; moved: boolean }
  | { kind: 'trim'; clip: Clip; edge: 'start' | 'end' }
  /** Keyframe-Raute ziehen: bleibt zwischen ihren Nachbarn (lo…hi) */
  | { kind: 'keyframe'; clipId: string; time: number; to: number; lo: number; hi: number; startX: number; moved: boolean }

/** Die Timeline: Spurköpfe links, darunter/daneben zwei Canvas (Zeitleiste + Spuren). */
export function Timeline(): React.JSX.Element {
  const project = useEditor((s) => s.project)
  const selection = useEditor((s) => s.selection)
  const transitionSel = useEditor((s) => s.transitionSel)
  const keyframeSel = useEditor((s) => s.keyframeSel)
  const pxPerSec = useEditor((s) => s.pxPerSec)
  const scrollTime = useEditor((s) => s.scrollTime)
  const mediaCache = useEditor((s) => s.mediaCache)
  const silenceOpen = useSilenceTool((s) => s.open)
  const beatToolOpen = useBeatTool((s) => s.open)
  const cuts = useSilenceTool((s) => (s.open ? s.ranges : null))
  const gapFlash = useLayout((s) => s.gapFlash)

  const timelineRef = useRef<HTMLDivElement>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const areaRef = useRef<HTMLDivElement>(null)
  const rulerRef = useRef<HTMLCanvasElement>(null)
  const tracksRef = useRef<HTMLCanvasElement>(null)
  const [width, setWidth] = useState(800)
  const [preview, setPreview] = useState<Project | null>(null) // Projekt während des Ziehens
  const [snapLine, setSnapLine] = useState<number | null>(null)
  const [ghost, setGhost] = useState<DrawState['ghost']>(null)
  const [pickEffect, setPickEffect] = useState(false)
  /** Schnitt unter der Maus (linker Clip) → „+“-Knopf */
  const [hoverCut, setHoverCut] = useState<string | null>(null)
  /** offene Übergangs-Auswahl am Schnitt */
  const [pickCut, setPickCut] = useState<{ clipId: string; x: number; y: number } | null>(null) // Bildschirm-Pixel
  const [cursor, setCursor] = useState('default')
  const [redrawTick, setRedrawTick] = useState(0)
  const drag = useRef<Drag | null>(null)

  // Beats: neu zeichnen, sobald welche ankommen; nach dem Öffnen fehlende nachladen/erkennen
  useBeats((s) => s.byPath)
  useEffect(() => ensureShownBeats(project), [project.clips, project.media]) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = preview ?? project
  const rows = layoutTracks(shown.tracks)
  const tracksHeight = Math.max(totalTracksHeight(rows), 60)
  const view = { pxPerSec, scrollTime }

  // Breite beobachten
  useLayoutEffect(() => {
    const el = areaRef.current!
    const ro = new ResizeObserver(() => {
      setWidth(el.clientWidth)
      setTimelineWidth(el.clientWidth)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    setImageLoadedCallback(() => setRedrawTick((n) => n + 1))
    return onWaveformLoaded(() => setRedrawTick((n) => n + 1))
  }, [])

  // Zeichnen: höchstens einmal pro Bild, immer mit dem neuesten Stand. (Früher wurde das geplante Zeichnen
  // bei jeder neuen Darstellung abgebrochen und neu geplant – bei Änderungen in jedem Bild kam es dann nie dran.)
  // Der Abspielkopf ist eine eigene Ebene (PlayheadOverlay) und braucht kein Neuzeichnen.
  const drawLatest = useRef<() => void>(() => {})
  const drawPending = useRef(0)
  // Animationen: letzter gezeichneter Stand der Clips und die laufende Animation (gleiten, aufblitzen, ausblenden)
  const lastProjectId = useRef(shown.id)
  const lastClips = useRef<readonly Clip[] | null>(null)
  const anim = useRef<{ diff: ClipDiff; t0: number } | null>(null)
  const animFrame = useRef(0)
  useEffect(
    () => () => {
      cancelAnimationFrame(drawPending.current)
      cancelAnimationFrame(animFrame.current)
    },
    []
  )
  useEffect(() => {
    // Neuer Stand nach einem Befehl (nicht während des Ziehens – dort folgt die Timeline der Maus)
    if (lastProjectId.current !== shown.id || preview) anim.current = null
    else if (lastClips.current && lastClips.current !== shown.clips && useLayout.getState().animations) {
      const d = diffClips(lastClips.current, shown.clips)
      anim.current = d ? { diff: d, t0: performance.now() } : null
    }
    lastProjectId.current = shown.id
    lastClips.current = shown.clips
    drawLatest.current = () => {
      const d = drag.current
      const kfSel = d?.kind === 'keyframe' ? { clipId: d.clipId, time: d.to } : keyframeSel
      let drawn = shown
      let flash: Map<string, number> | undefined
      let fading: Map<string, number> | undefined
      const a = anim.current
      if (a) {
        const t = performance.now() - a.t0
        if (t > ANIM_MS) anim.current = null
        else {
          const e = easeOut(t / ANIM_MS)
          const clips = shown.clips.map((c) => {
            const from = a.diff.moved.get(c.id)
            return from === undefined ? c : { ...c, start: from + (c.start - from) * e }
          })
          const tracks = new Set(shown.tracks.map((tr) => tr.id))
          fading = new Map()
          for (const r of a.diff.removed) {
            if (!tracks.has(r.trackId)) continue
            clips.push(r)
            fading.set(r.id, Math.max(0, 1 - t / FADE_MS))
          }
          flash = new Map(a.diff.flash.map((id) => [id, 1 - easeOut(t / ANIM_MS)]))
          drawn = { ...shown, clips }
          if (!animFrame.current)
            animFrame.current = requestAnimationFrame(() => {
              animFrame.current = 0
              drawLatest.current()
            })
        }
      }
      const s: DrawState = {
        project: drawn,
        rows,
        view,
        width,
        selection,
        snapLine,
        ghost,
        mediaCache,
        cuts,
        transitionSel,
        hoverCut: preview ? null : hoverCut,
        keyframeSel: kfSel,
        beatsOf,
        flash,
        fading
      }
      const t0 = performance.now()
      if (rulerRef.current) drawRuler(rulerRef.current, s, RULER_HEIGHT)
      if (tracksRef.current) drawTracks(tracksRef.current, s, tracksHeight)
      const ms = performance.now() - t0
      timelineStats.draws++
      timelineStats.drawMs += ms
      if (ms > timelineStats.maxDrawMs) timelineStats.maxDrawMs = ms
    }
    if (!drawPending.current)
      drawPending.current = requestAnimationFrame(() => {
        drawPending.current = 0
        drawLatest.current()
      })
  })

  const ed = useEditor.getState
  const localX = (e: { clientX: number }): number => e.clientX - areaRef.current!.getBoundingClientRect().left
  const localY = (e: { clientY: number }, el: HTMLElement): number => e.clientY - el.getBoundingClientRect().top
  const snapOn = (e: { altKey: boolean }): boolean => project.settings.snapping && !e.altKey
  const threshold = SNAP_PX / pxPerSec

  // ------------------------------------------------------------ Zeitleiste: Abspielkopf ziehen
  function onRulerDown(e: React.PointerEvent): void {
    if (e.button !== 0) return
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    if (ed().rate !== 0) setRate(0)
    drag.current = { kind: 'scrub' }
    scrubTo(e)
  }
  function scrubTo(e: React.PointerEvent): void {
    let t = Math.max(0, xToTime(localX(e), view))
    if (snapOn(e)) t = snapTime(t, snapCandidates(project, -1, [], shownBeatPoints(project)), threshold).time
    ed().setPlayhead(t)
  }
  function onRulerContext(e: React.MouseEvent): void {
    const x = localX(e)
    const m = project.markers.find((mk) => Math.abs(timeToX(mk.time, view) - x) < 6)
    timelineMenu(e, m?.time ?? xToTime(x, view), m?.id)
  }

  function onTracksContext(e: React.MouseEvent<HTMLCanvasElement>): void {
    const x = localX(e)
    const y = localY(e, e.currentTarget)
    const key = keyframeMarkAt(keyframeMarks(project, rows, view, width), x, y)
    if (key) {
      ed().selectKeyframe(key.clipId, key.time)
      return contextMenu(e, [{ label: tr('Keyframe entfernen'), icon: Trash2, danger: true, disabled: key.locked, run: () => runCommand('delete') }])
    }
    const badge = clickableBadge(x, y)
    if (badge?.has && !badge.locked) return transitionMenu(e, badge.clipId)
    const hit = hitTest(project, rows, view, x, y)
    if (hit.type === 'clip') clipMenu(e, hit.clip, xToTime(x, view))
    else timelineMenu(e, hit.time, undefined, hit.row?.track)
  }

  // ------------------------------------------------------------ Übergänge: Knöpfe auf Schnitten
  /** Klickbare Knöpfe: alle vorhandenen Übergänge + das „+“ am Schnitt unter der Maus. */
  function clickableBadge(x: number, y: number): CutBadge | null {
    const shownBadges = cutBadges(project, rows, view, width).filter((b) => b.has || (b.clipId === hoverCut && !b.locked))
    return badgeAt(shownBadges, x, y)
  }

  // ------------------------------------------------------------ Spuren: Clips anklicken, verschieben, trimmen
  function onTracksDown(e: React.PointerEvent<HTMLCanvasElement>): void {
    if (e.button !== 0) return
    const x = localX(e)
    const y = localY(e, e.currentTarget)
    // Keyframe-Raute: auswählen (Abspielkopf springt hin) und ggf. ziehen
    const mark = keyframeMarkAt(keyframeMarks(project, rows, view, width), x, y)
    if (mark) {
      if (ed().rate !== 0) setRate(0)
      ed().selectKeyframe(mark.clipId, mark.time)
      const clip = project.clips.find((c) => c.id === mark.clipId)
      if (clip && !mark.locked) {
        const times = keyframeTimes(clip)
        const i = times.findIndex((t) => Math.abs(t - mark.time) < 1e-6)
        const f = 1 / project.settings.fps
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {
          // nachgestellte Ereignisse (Selbsttest) haben keinen echten Zeiger
        }
        drag.current = {
          kind: 'keyframe',
          clipId: clip.id,
          time: mark.time,
          to: mark.time,
          lo: i > 0 ? times[i - 1] + f : clip.start,
          hi: i >= 0 && i < times.length - 1 ? times[i + 1] - f : clipEnd(clip),
          startX: x,
          moved: false
        }
      }
      return
    }
    const badge = clickableBadge(x, y)
    if (badge) {
      if (badge.has) ed().selectTransition(badge.clipId)
      else {
        // Auswahl als Fenster-Overlay (die Spurfläche ist oft niedriger als die Liste): unter dem Knopf,
        // bei wenig Platz darüber
        const r = e.currentTarget.getBoundingClientRect()
        setPickCut({ clipId: badge.clipId, x: r.left + badge.x, y: r.top + badge.y })
      }
      return
    }
    const hit = hitTest(project, rows, view, x, y)
    e.currentTarget.setPointerCapture(e.pointerId)
    if (hit.type === 'empty') {
      ed().select([])
      if (ed().rate !== 0) setRate(0)
      drag.current = { kind: 'scrub' }
      ed().setPlayhead(Math.max(0, hit.time))
      return
    }
    const { clip } = hit
    const multi = e.ctrlKey || e.shiftKey
    if (multi) ed().select(selection.includes(clip.id) ? selection.filter((i) => i !== clip.id) : [...selection, clip.id])
    else if (!selection.includes(clip.id)) ed().select([clip.id])
    if (hit.row.track.locked) return
    drag.current = hit.edge
      ? { kind: 'trim', clip, edge: hit.edge }
      : { kind: 'move', clip, grabOffset: xToTime(x, view) - clip.start, startX: x, moved: false }
  }

  function onTracksMove(e: React.PointerEvent<HTMLCanvasElement>): void {
    const x = localX(e)
    const y = localY(e, e.currentTarget)
    const d = drag.current
    if (!d) {
      const near = cutNear(cutBadges(project, rows, view, width), rows, x, y, CUT_HOVER_PX)
      const cut = near && !near.has && !near.locked ? near.clipId : null
      if (cut !== hoverCut) setHoverCut(cut)
      if (clickableBadge(x, y) || keyframeMarkAt(keyframeMarks(project, rows, view, width), x, y)) return setCursor('pointer')
      const hit = hitTest(project, rows, view, x, y)
      setCursor(hit.type === 'clip' ? (hit.row.track.locked ? 'not-allowed' : hit.edge ? 'ew-resize' : 'grab') : 'default')
      return
    }
    if (d.kind === 'scrub') return scrubTo(e)
    if (d.kind === 'keyframe') {
      if (!d.moved && Math.abs(x - d.startX) < 3) return // kleiner Wackler = nur Klick
      d.moved = true
      setCursor('grabbing')
      d.to = Math.min(d.hi, Math.max(d.lo, snapToFrame(xToTime(x, view), project.settings.fps)))
      setPreview(moveKeyframes(project, d.clipId, d.time, d.to))
      return
    }
    const t = xToTime(x, view)
    const candidates = snapCandidates(project, ed().playhead, [d.clip.id], shownBeatPoints(project, [d.clip.id]))
    if (d.kind === 'move') {
      if (!d.moved && Math.abs(x - d.startX) < 3) return // kleiner Wackler = nur Klick
      d.moved = true
      setCursor('grabbing')
      let start = t - d.grabOffset
      let snapped: number | null = null
      if (snapOn(e)) {
        const r = snapClipStart(start, d.clip.duration, candidates, threshold)
        start = r.time
        snapped = r.snappedTo
      }
      const row = rowAtY(rows, y)
      const next = moveClip(project, d.clip.id, start, row?.track.id)
      setPreview(next)
      setSnapLine(snapped)
    } else {
      let edge = t
      let snapped: number | null = null
      if (snapOn(e)) {
        const r = snapTime(t, candidates, threshold)
        edge = r.time
        snapped = r.snappedTo
      }
      setPreview(d.edge === 'start' ? trimClipStart(project, d.clip.id, edge) : trimClipEnd(project, d.clip.id, edge))
      setSnapLine(snapped)
    }
  }

  function onTracksUp(): void {
    const d = drag.current
    drag.current = null
    if (d?.kind === 'keyframe') {
      if (d.moved && Math.abs(d.to - d.time) > 1e-9) {
        const { clipId, time, to } = d
        ed().exec({ label: tr('Keyframe verschieben'), run: (p) => moveKeyframes(p, clipId, time, to) })
        ed().selectKeyframe(clipId, to)
      }
      setPreview(null)
      setCursor('default')
      return
    }
    if (preview && d && d.kind !== 'scrub') {
      const after = preview.clips.find((c) => c.id === d.clip.id)
      if (after) {
        const id = d.clip.id
        if (d.kind === 'move') {
          ed().exec({ label: tr('Clip verschieben'), run: (p) => moveClip(p, id, after.start, after.trackId) })
        } else if (d.edge === 'start') {
          ed().exec({ label: tr('Clip trimmen'), run: (p) => trimClipStart(p, id, after.start) })
        } else {
          ed().exec({ label: tr('Clip trimmen'), run: (p) => trimClipEnd(p, id, clipEnd(after)) })
        }
      }
    }
    setPreview(null)
    setSnapLine(null)
    setCursor('default')
  }

  // ------------------------------------------------------------ Mausrad: scrollen / zoomen
  useLayoutEffect(() => {
    const timeline = timelineRef.current!
    const ruler = areaRef.current!
    const tracks = scrollRef.current!
    // Reacts passiver Handler kann das zusätzliche native Scrollen der Spuren nicht verhindern.
    const wheel = (e: WheelEvent): void => {
      if (e.target instanceof Element && e.target.closest('[data-transition-picker], [data-timeline-toolbar]')) return
      e.preventDefault()
      const delta = wheelPixels(e, tracks.clientHeight)
      if (!delta) return
      setHoverCut(null)
      if (!e.ctrlKey) {
        tracks.scrollTop += delta
        return
      }
      const state = useEditor.getState()
      const anchor = Math.max(0, e.clientX - ruler.getBoundingClientRect().left)
      const factor = 1.25 ** Math.max(-3, Math.min(3, -delta / 100))
      const next = zoomAround(state, anchor, factor, MIN_PX_PER_SEC, MAX_PX_PER_SEC)
      state.setView(next.pxPerSec, next.scrollTime)
    }
    timeline.addEventListener('wheel', wheel, { passive: false })
    return () => timeline.removeEventListener('wheel', wheel)
  }, [])

  // ------------------------------------------------------------ Drag & Drop aus der Medienbibliothek / dem Explorer
  function dropTarget(e: React.DragEvent<HTMLCanvasElement>): { trackId: string; time: number } | null {
    const row = rowAtY(rows, localY(e, e.currentTarget))
    let time = Math.max(0, xToTime(localX(e), view))
    if (project.settings.snapping) time = snapTime(time, snapCandidates(project, ed().playhead, [], shownBeatPoints(project)), threshold).time
    return row ? { trackId: row.track.id, time } : null
  }
  /** Text-Vorlage: auf die überfahrene Textspur, sonst auf die oberste freie (oder eine neue). */
  function textDrop(e: React.DragEvent<HTMLCanvasElement>): { trackId: string | null; time: number } {
    const row = rowAtY(rows, localY(e, e.currentTarget))
    let time = Math.max(0, xToTime(localX(e), view))
    if (project.settings.snapping) time = snapTime(time, snapCandidates(project, ed().playhead, [], shownBeatPoints(project)), threshold).time
    if (row && isTextTrack(row.track.kind) && !row.track.locked) return { trackId: row.track.id, time }
    return { trackId: freeTextTrack(project, time, DEFAULT_TEXT_DURATION), time }
  }
  /** Übergang: auf den nächsten Schnitt der überfahrenen Videospur (nicht gesperrt). */
  function transitionDrop(e: React.DragEvent<HTMLCanvasElement>): CutBadge | null {
    const badges = cutBadges(project, rows, view, width).filter((b) => !b.locked)
    return cutNear(badges, rows, localX(e), localY(e, e.currentTarget), CUT_DROP_PX)
  }

  /**
   * Effekt aus der Bibliothek: auf einen Video-/Bild-Clip → nur dieser Clip; sonst Effekt-Clip
   * (auf die überfahrene Effekt-Spur, falls frei, sonst die oberste freie oder eine neue).
   */
  function effectDrop(e: React.DragEvent<HTMLCanvasElement>, pluginId: string): { clipId: string } | { trackId: string | null; time: number; duration: number } {
    const y = localY(e, e.currentTarget)
    const hit = hitTest(project, rows, view, localX(e), y)
    if (hit.type === 'clip' && hit.clip.type === 'media' && canHaveEffects(project, hit.clip) && !hit.row.track.locked && hit.clip.effects.length < MAX_CLIP_EFFECTS) {
      return { clipId: hit.clip.id }
    }
    const duration = EFFECTS.get(pluginId)?.duration ?? 3
    let time = Math.max(0, xToTime(localX(e), view))
    if (project.settings.snapping) time = snapTime(time, snapCandidates(project, ed().playhead, [], shownBeatPoints(project)), threshold).time
    const row = rowAtY(rows, y)
    const fits = (id: string): boolean => clipsOnTrack(project, id).every((c) => clipEnd(c) <= time + 1e-6 || c.start >= time + duration - 1e-6)
    const trackId = row && row.track.kind === 'effect' && !row.track.locked && fits(row.track.id) ? row.track.id : freeEffectTrack(project, time, duration)
    return { trackId, time, duration }
  }
  function onDragOver(e: React.DragEvent<HTMLCanvasElement>): void {
    e.preventDefault()
    if (draggedTransition) {
      // Bereich zeigen, den der Übergang einnehmen würde (mittig auf dem Schnitt)
      const cut = transitionDrop(e)
      const clip = cut && project.clips.find((c) => c.id === cut.clipId)
      if (cut && clip?.type === 'media') {
        const d = Math.min(clip.transition?.duration ?? TRANSITIONS.get(draggedTransition)?.duration ?? 0.5, maxTransitionDuration(project, clip))
        setGhost({ trackId: cut.trackId, start: cut.time - d / 2, duration: d })
      } else setGhost(null)
      return
    }
    if (draggedEffect) {
      const d = effectDrop(e, draggedEffect)
      if ('clipId' in d) {
        // Clip hervorheben, der den Effekt bekommt
        const c = project.clips.find((x) => x.id === d.clipId)!
        setGhost({ trackId: c.trackId, start: c.start, duration: c.duration })
      } else setGhost(d.trackId ? { trackId: d.trackId, start: d.time, duration: d.duration } : null) // neue Spur → kein Geist
      return
    }
    if (draggedTextPreset) {
      const { trackId, time } = textDrop(e)
      // ohne passende Spur entsteht beim Loslassen eine neue Textspur → kein Geist
      setGhost(trackId ? { trackId, start: findFreeStart(clipsOnTrack(project, trackId), time, DEFAULT_TEXT_DURATION), duration: DEFAULT_TEXT_DURATION } : null)
      return
    }
    const target = dropTarget(e)
    const id = draggedMediaId
    const media = id ? getMedia(project, id) : null
    if (target && media) {
      let row = rows.find((r) => r.track.id === target.trackId)!
      if (!trackAccepts(row.track.kind, media)) row = rows.find((r) => trackAccepts(r.track.kind, media)) ?? row
      setGhost({ trackId: row.track.id, start: target.time, duration: media.kind === 'image' || !media.duration ? 5 : media.duration })
    }
  }
  function onDrop(e: React.DragEvent<HTMLCanvasElement>): void {
    e.preventDefault()
    setGhost(null)
    const transitionId = e.dataTransfer.getData(TRANSITION_DRAG_TYPE)
    if (transitionId) {
      const cut = transitionDrop(e)
      if (cut) addTransition(cut.clipId, transitionId)
      setDraggedTransition(null)
      return
    }
    const effectId = e.dataTransfer.getData(EFFECT_DRAG_TYPE)
    if (effectId) {
      const d = effectDrop(e, effectId)
      if ('clipId' in d) {
        addEffectToClip(d.clipId, effectId)
        ed().select([d.clipId]) // Eigenschaften zeigen gleich den neuen Effekt
      } else addEffectClip(effectId, d.time, d.trackId ?? '')
      setDraggedEffect(null)
      return
    }
    const presetId = e.dataTransfer.getData(TEXT_DRAG_TYPE)
    if (presetId) {
      const { trackId, time } = textDrop(e)
      addTextFromPreset(getPreset(presetId), trackId ?? '', time)
      setDraggedTextPreset(null)
      return
    }
    const target = dropTarget(e) ?? undefined
    const id = e.dataTransfer.getData(MEDIA_DRAG_TYPE)
    if (id) ed().addMediaToTimeline(id, target?.trackId, target?.time)
    else if (e.dataTransfer.files.length) {
      const paths = [...e.dataTransfer.files].map((f) => window.veyra.getPathForFile(f)).filter(Boolean)
      void ed().importPaths(paths, target ?? {})
    }
  }

  // ------------------------------------------------------------ Darstellung
  const toggleSetting = (key: 'snapping' | 'autoCloseGaps'): void =>
    ed().exec({ label: key === 'snapping' ? tr('Magnet umschalten') : tr('Lücken schließen umschalten'), run: (p) => ({ ...p, settings: { ...p.settings, [key]: !p.settings[key] } }) })
  const flag = (trackId: string, f: 'muted' | 'locked' | 'hidden', v: boolean): void =>
    ed().exec({ label: tr('Spur ändern'), run: (p) => setTrackFlag(p, trackId, f, v) })

  // Werkzeugleiste: Knöpfe mit Text (keine Rätsel-Symbole); Schalter zeigen ihren Zustand im Namen
  const tool =
    'flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-xs font-medium whitespace-nowrap text-[#c9cfdc] transition-colors duration-200 hover:bg-white/6 hover:text-white'
  const sw = (onState: boolean): string =>
    `flex h-9 shrink-0 items-center rounded-full px-3.5 text-xs font-medium whitespace-nowrap transition-[background-color,color,box-shadow] duration-300 ${
      onState ? 'bg-accent/16 text-accent-hover' : 'bg-white/5 text-muted hover:text-white'
    }`
  const sep = <span aria-hidden className="mx-0.5 h-5 w-px shrink-0 bg-white/8" />
  const moreItem = 'flex w-full items-center rounded-control px-3 py-2 text-left text-[13px] hover:bg-white/8 focus-visible:bg-white/8'
  const canDelete = selection.length > 0 || !!transitionSel || !!keyframeSel

  return (
    <div ref={timelineRef} className="flex h-full min-h-0 flex-col gap-[var(--timeline-gap)]">
      <div data-timeline-toolbar className="no-scrollbar flex h-11 shrink-0 items-center gap-1.5 overflow-x-auto">
        <button className={tool} onClick={() => runCommand('split')} title={tr('Clip am Abspielkopf teilen (S)')} data-action="split">
          {tr('Teilen')}
        </button>
        <button disabled={!canDelete} className={`${tool} text-[#ff8a9b] hover:text-[#ffb0bc] disabled:pointer-events-none disabled:text-dim`} onClick={() => runCommand('delete')} title={tr('Auswahl löschen (Entf)')} data-action="delete-selection">
          {tr('Löschen')}
        </button>
        {sep}
        <button
          className={sw(project.settings.snapping)}
          aria-pressed={project.settings.snapping}
          onClick={() => toggleSetting('snapping')}
          title={tr('Magnet: Clips rasten an Kanten, Abspielkopf und Markern ein (N). Alt gedrückt halten = aus')}
        >
          {project.settings.snapping ? tr('Magnet an') : tr('Magnet aus')}
        </button>
        <button
          key={gapFlash}
          className={`${sw(project.settings.autoCloseGaps)} ${gapFlash ? 'animate-[veyra-glow_0.8s_var(--ease-veyra)]' : ''}`}
          aria-pressed={project.settings.autoCloseGaps}
          onClick={() => toggleSetting('autoCloseGaps')}
          title={tr('Beim Löschen rücken nachfolgende Clips nach')}
          data-action="auto-close-gaps"
        >
          {project.settings.autoCloseGaps ? tr('Lücken schließen an') : tr('Lücken schließen aus')}
        </button>
        {sep}
        <div className="relative shrink-0">
          <button data-action="add-effect-clip" className={`${tool} ${pickEffect ? 'bg-accent/16 text-accent-hover' : ''}`} onClick={() => setPickEffect(!pickEffect)} title={tr('Effekt-Clip am Abspielkopf einfügen: wirkt auf alle Videos darunter')}>
            {tr('+ Effekt')}
          </button>
          {pickEffect && <EffectPicker className="fixed z-40 mt-1" onPick={(id) => addEffectClip(id)} onClose={() => setPickEffect(false)} />}
        </div>
        <button
          type="button"
          className={`${tool} [anchor-name:--timeline-more] ${silenceOpen || beatToolOpen ? 'bg-accent/16 text-accent-hover' : ''}`}
          popoverTarget="timeline-more"
          data-action="timeline-more"
        >
          {tr('Mehr')} <ChevronDown size={14} />
        </button>
        <div
          id="timeline-more"
          popover="auto"
          className="glass animate-pop fixed inset-auto top-[anchor(bottom)] left-[anchor(left)] z-40 mt-1 w-56 rounded-panel border border-white/10 p-1.5 text-text [position-anchor:--timeline-more] [position-try-fallbacks:flip-block]"
          onClick={(event) => {
            if ((event.target as Element).closest('button')) event.currentTarget.hidePopover()
          }}
        >
          <button
            className={`${moreItem} ${silenceOpen ? 'bg-accent/16 text-accent-hover' : ''}`}
            onClick={() => {
              if (silenceOpen) return closeSilenceTool()
              closeBeatTool()
              openSilenceTool()
            }}
            title={tr('Pausen finden und herausschneiden')}
          >
            {tr('Stille entfernen')}
          </button>
          <button
            data-action="beat-tool"
            className={`${moreItem} ${beatToolOpen ? 'bg-accent/16 text-accent-hover' : ''}`}
            onClick={() => (beatToolOpen ? closeBeatTool() : openBeatTool())}
            title={tr('Schnitte und Clips automatisch auf die Beats der Musik legen')}
          >
            {tr('Auf den Beat schneiden')}
          </button>
          <div className="my-1 border-t border-white/10" />
          <button className={moreItem} onClick={() => ed().exec({ label: tr('Videospur hinzufügen'), run: (p) => addTrack(p, 'video') })} title={tr('Videospur hinzufügen')}>
            {tr('Videospur hinzufügen')}
          </button>
          <button className={moreItem} onClick={() => ed().exec({ label: tr('Tonspur hinzufügen'), run: (p) => addTrack(p, 'audio') })} title={tr('Tonspur hinzufügen')}>
            {tr('Tonspur hinzufügen')}
          </button>
        </div>
        <div className="min-w-4 flex-1" />
        <label className="flex shrink-0 items-center gap-2.5 text-xs text-muted" title={tr('Zoom (Strg + Mausrad, + und -)')}>
          {tr('Zoom')}
          <Range
            className="w-[140px]"
            min={Math.log(MIN_PX_PER_SEC)}
            max={Math.log(MAX_PX_PER_SEC)}
            step={0.01}
            value={Math.log(pxPerSec)}
            onContextMenu={(e) => rangeMenu(e, tr('Zoom (Pixel pro Sekunde)'), pxPerSec, MIN_PX_PER_SEC, MAX_PX_PER_SEC, 0.01, 100, (v) => {
              const next = zoomAround(view, timeToX(ed().playhead, view), v / pxPerSec, MIN_PX_PER_SEC, MAX_PX_PER_SEC)
              ed().setView(next.pxPerSec, next.scrollTime)
            })}
            onChange={(e) => {
              const v = zoomAround(view, timeToX(ed().playhead, view), Math.exp(Number(e.target.value)) / pxPerSec, MIN_PX_PER_SEC, MAX_PX_PER_SEC)
              ed().setView(v.pxPerSec, v.scrollTime)
            }}
          />
        </label>
        <button className={tool} onClick={() => fitView()} title={tr('Ganzes Projekt zeigen (Z)')}>
          {tr('Alles zeigen')}
        </button>
      </div>

      <Minimap headerWidth={HEADER_WIDTH} timelineWidth={width} />

      <div className="flex shrink-0">
        <div style={{ width: HEADER_WIDTH, height: RULER_HEIGHT }} className="shrink-0" />
        <div ref={areaRef} className="relative min-w-0 flex-1">
          <canvas
            ref={rulerRef}
            id="veyra-ruler"
            className="block cursor-pointer"
            onPointerDown={onRulerDown}
            onPointerMove={(e) => drag.current?.kind === 'scrub' && scrubTo(e)}
            onPointerUp={() => (drag.current = null)}
            onContextMenu={onRulerContext}
          />
          <PlayheadOverlay height={RULER_HEIGHT} width={width} withHandle />
        </div>
      </div>

      {/* nur senkrecht blättern (viele Spuren); waagerecht geht es über die Übersichtsleiste und den Zoom –
          eine zweite Leiste ganz unten wäre doppelt */}
      <div ref={scrollRef} className="flex min-h-0 flex-1 overflow-x-hidden overflow-y-auto">
        <div style={{ width: HEADER_WIDTH }} className="relative shrink-0">
          {rows.map((r) => (
            <div key={r.track.id} onContextMenu={(e) => trackMenu(e, r.track)} style={{ top: r.y, height: r.height }} className="group absolute inset-x-0 flex items-center gap-0.5 pr-2.5 pl-1 text-xs">
              <span className="flex-1 truncate text-muted group-hover:text-text">{trackDisplayName(r.track.name)}</span>
              {r.track.kind !== 'audio' && (
                <IconToggle active={r.track.hidden} onClick={() => flag(r.track.id, 'hidden', !r.track.hidden)} title={tr('Ausblenden')} on={<EyeOff size={14} />} off={<Eye size={14} />} />
              )}
              {(r.track.kind === 'video' || r.track.kind === 'audio') && (
                <IconToggle active={r.track.muted} onClick={() => flag(r.track.id, 'muted', !r.track.muted)} title={tr('Stumm')} on={<VolumeX size={14} />} off={<Volume2 size={14} />} />
              )}
              <IconToggle active={r.track.locked} onClick={() => flag(r.track.id, 'locked', !r.track.locked)} title={tr('Sperren')} on={<Lock size={14} />} off={<LockOpen size={14} />} />
            </div>
          ))}
          <div style={{ height: tracksHeight }} />
        </div>
        <div className="relative min-w-0 flex-1">
          <canvas
            ref={tracksRef}
            id="veyra-tracks"
            className="block"
            style={{ cursor }}
            onContextMenu={onTracksContext}
            onPointerDown={onTracksDown}
            onPointerMove={onTracksMove}
            onPointerUp={onTracksUp}
            onPointerCancel={onTracksUp}
            onPointerLeave={() => !drag.current && setHoverCut(null)}
            onDragOver={onDragOver}
            onDragLeave={() => setGhost(null)}
            onDrop={onDrop}
          />
          <PlayheadOverlay height={tracksHeight} width={width} />
          {pickCut && (
            <TransitionPicker
              style={{
                position: 'fixed',
                left: Math.max(4, Math.min(pickCut.x - 20, window.innerWidth - 214)),
                ...(pickCut.y + 300 < window.innerHeight ? { top: pickCut.y + BADGE_PX / 2 + 4 } : { bottom: window.innerHeight - pickCut.y + BADGE_PX / 2 + 4 })
              }}
              onPick={(id) => addTransition(pickCut.clipId, id)}
              onClose={() => setPickCut(null)}
            />
          )}
        </div>
      </div>
      {/* versteckter Zähler, damit nachgeladene Filmstreifen ein Neuzeichnen auslösen */}
      <span hidden>{redrawTick}</span>
    </div>
  )
}

/** Welches Medium gerade aus der Bibliothek gezogen wird (dataTransfer ist während dragover nicht lesbar). */
export let draggedMediaId: string | null = null
export function setDraggedMedia(id: string | null): void {
  draggedMediaId = id
}

/** Spur-Schalter: nur sichtbar beim Drüberfahren – außer, er ist an (dann rot und immer zu sehen) */
function IconToggle(props: { active: boolean; onClick: () => void; title: string; on: React.ReactNode; off: React.ReactNode }): React.JSX.Element {
  return (
    <button
      onClick={props.onClick}
      title={props.title}
      aria-pressed={props.active}
      className={`shrink-0 rounded-md p-1 hover:bg-white/8 ${props.active ? 'text-[#ff8a9b]' : 'hidden text-muted group-hover:block focus-visible:block'}`}
    >
      {props.active ? props.on : props.off}
    </button>
  )
}
