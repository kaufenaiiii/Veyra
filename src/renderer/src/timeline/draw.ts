import { mediaUrl } from '@shared/media-url'
import { clipGainAt } from '@shared/project/audio'
import { clipSpeed, formatSpeed, isRetimed, rampOf, sourceAt } from '@shared/project/speed'
import { clipEnd } from '@shared/project/timeline'
import type { TimeRange } from '@shared/project/silence'
import { peakToHeight, type WaveformLevels } from '@shared/waveform'
import { getWaveform } from '../editor/waveforms'
import type { Clip, EffectClip, MediaClip, MediaItem, Project, TextClip } from '@shared/project/types'
import { EFFECTS } from '../render/effects'
import { TRANSITIONS } from '../render/transitions'
import { transitionOf } from '@shared/project/transitions'
import type { FilmstripInfo, MediaCacheInfo } from '@shared/ipc'
import { BADGE_PX, cutBadges, KEYFRAME_PX, keyframeMarks, rulerLabel, tickStep, timeToX, xToTime, type CutBadge, type KeyframeMark, type TrackRow, type View } from './geometry'
import type { BeatResult } from '@shared/audio/beats'
import { clipBeats } from '@shared/project/beats'
import { t } from '../i18n'

/** Farben aus den Design-Tokens (CSS-Variablen) lesen, damit der Look zentral bleibt. */
function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888'
}
let colors: Record<string, string> | null = null
function c(): Record<string, string> {
  if (!colors) {
    colors = {
      bg: token('--color-bg'),
      surface: token('--color-surface'),
      surface2: token('--color-surface-2'),
      border: token('--color-border'),
      text: token('--color-text'),
      muted: token('--color-muted'),
      accent: token('--color-accent'),
      video: token('--color-clip-video'),
      videoEnd: token('--color-clip-video-end'),
      audio: token('--color-clip-audio'),
      audioEnd: token('--color-clip-audio-end'),
      dim: token('--color-dim'),
      image: token('--color-clip-image'),
      textClip: token('--color-clip-text'),
      captionClip: token('--color-clip-caption'),
      effectClip: token('--color-clip-effect'),
      snap: token('--color-snap'),
      marker: token('--color-marker'),
      waveform: token('--color-waveform'),
      cut: token('--color-cut'),
      beat: token('--color-beat'),
      font: token('--font-sans')
    }
  }
  return colors
}

// Filmstreifen-Bögen werden einmal geladen und dann wiederverwendet.
const sheetCache = new Map<string, HTMLImageElement>()
let onImageLoaded: () => void = () => {}
export function setImageLoadedCallback(cb: () => void): void {
  onImageLoaded = cb
}
/** fertig entpackte Bilder (decode() läuft im Hintergrund; sonst würde das erste Zeichnen die Oberfläche anhalten) */
const decoded = new WeakSet<HTMLImageElement>()
function image(path: string): HTMLImageElement | null {
  let img = sheetCache.get(path)
  if (!img) {
    const el = new Image()
    el.src = mediaUrl(path)
    el.decode().then(
      () => {
        decoded.add(el)
        onImageLoaded()
      },
      () => {}
    )
    sheetCache.set(path, el)
    img = el
  }
  return decoded.has(img) ? img : null
}

export interface DrawState {
  project: Project
  rows: TrackRow[]
  view: View
  width: number
  selection: string[]
  snapLine: number | null
  ghost: { trackId: string; start: number; duration: number } | null
  mediaCache: Record<string, MediaCacheInfo>
  /** geplante Schnitte (z. B. Stille), rot markiert */
  cuts: readonly TimeRange[] | null
  /** ausgewählter Übergang (linker Clip) */
  transitionSel: string | null
  /** Schnitt unter der Maus (linker Clip): dort erscheint der „+“-Knopf */
  hoverCut: string | null
  /** ausgewählter Keyframe (Clip + Zeitpunkt) */
  keyframeSel: { clipId: string; time: number } | null
  /** erkannte Beats einer Datei (null = keine/noch nicht) */
  beatsOf: (path: string) => BeatResult | null
  /** Animation: Clips, die gerade aufblitzen (0…1) bzw. ausgeblendet werden (Deckkraft 0…1) */
  flash?: ReadonlyMap<string, number>
  fading?: ReadonlyMap<string, number>
}

/** Für den Selbsttest: wie viele Beat-Striche zuletzt gezeichnet wurden */
export const drawStats = { beatLines: 0, beatDownLines: 0 }

function setupCanvas(canvas: HTMLCanvasElement, width: number, height: number): CanvasRenderingContext2D {
  const dpr = window.devicePixelRatio || 1
  const w = Math.max(1, Math.round(width * dpr))
  const h = Math.max(1, Math.round(height * dpr))
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
    canvas.style.width = `${width}px`
    canvas.style.height = `${height}px`
  }
  const ctx = canvas.getContext('2d')!
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
  return ctx
}

/** Zeitleiste oben: Beschriftung, Marker, In/Out-Bereich, Abspielkopf. */
export function drawRuler(canvas: HTMLCanvasElement, s: DrawState, height: number): void {
  const ctx = setupCanvas(canvas, s.width, height)
  const col = c()
  ctx.clearRect(0, 0, s.width, height)
  const { major, minor } = tickStep(s.view.pxPerSec)
  const i0 = Math.floor(s.view.scrollTime / minor)
  const t1 = s.view.scrollTime + s.width / s.view.pxPerSec
  ctx.font = '500 10px ' + c().font
  ctx.textBaseline = 'top'
  // Zeiten aus ganzen Schritten berechnen (nicht aufaddieren – sonst summieren sich Rundungsfehler)
  for (let i = i0; i * minor <= t1; i++) {
    const t = i * minor
    const x = Math.round(timeToX(t, s.view)) + 0.5
    const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6
    ctx.strokeStyle = isMajor ? 'rgba(255,255,255,0.14)' : 'rgba(255,255,255,0.07)'
    ctx.beginPath()
    ctx.moveTo(x, isMajor ? 4 : height - 6)
    ctx.lineTo(x, isMajor ? 18 : height - 2)
    ctx.stroke()
    if (isMajor) {
      ctx.fillStyle = col.dim
      ctx.fillText(rulerLabel(t, major, s.project.settings.fps), x + 4, 6)
    }
  }
  drawInOut(ctx, s, 0, height, 0.35)
  drawCuts(ctx, s, height - 5, 5, false)
  for (const m of s.project.markers) {
    const x = timeToX(m.time, s.view)
    if (x < -10 || x > s.width + 10) continue
    ctx.fillStyle = m.color || col.marker
    ctx.beginPath()
    ctx.moveTo(x - 5, height - 12)
    ctx.lineTo(x + 5, height - 12)
    ctx.lineTo(x, height - 4)
    ctx.closePath()
    ctx.fill()
  }
}

function drawInOut(ctx: CanvasRenderingContext2D, s: DrawState, y: number, h: number, alpha: number): void {
  const { inPoint, outPoint } = s.project
  if (inPoint === null && outPoint === null) return
  const x0 = timeToX(inPoint ?? 0, s.view)
  const x1 = outPoint === null ? s.width : timeToX(outPoint, s.view)
  ctx.globalAlpha = alpha
  ctx.fillStyle = c().accent
  ctx.fillRect(x0, y, x1 - x0, h)
  ctx.globalAlpha = 1
}

/**
 * Geplante Schnitte (Stille): rot schraffiert über alle Spuren. Bei vielen kleinen Schnitten
 * und starkem Herauszoomen wird mindestens 1 Pixel gezeichnet, damit man sie noch sieht.
 */
function drawCuts(ctx: CanvasRenderingContext2D, s: DrawState, y: number, h: number, hatch: boolean): void {
  if (!s.cuts?.length) return
  const col = c().cut
  const t0 = s.view.scrollTime
  const t1 = t0 + s.width / s.view.pxPerSec
  ctx.save()
  for (const r of s.cuts) {
    if (r.end < t0 || r.start > t1) continue
    const x0 = timeToX(r.start, s.view)
    const w = Math.max(1, (r.end - r.start) * s.view.pxPerSec)
    ctx.globalAlpha = hatch ? 0.28 : 0.9
    ctx.fillStyle = col
    ctx.fillRect(x0, y, w, h)
    if (hatch && w > 6) {
      ctx.globalAlpha = 0.5
      ctx.strokeStyle = col
      ctx.beginPath()
      ctx.rect(x0, y, w, h)
      ctx.clip()
      for (let x = x0 - h; x < x0 + w; x += 10) {
        ctx.moveTo(x, y + h)
        ctx.lineTo(x + h, y)
      }
      ctx.stroke()
      ctx.restore()
      ctx.save()
    }
  }
  ctx.restore()
}

/** Spuren mit Clips. Gezeichnet wird nur, was im sichtbaren Bereich liegt. */
export function drawTracks(canvas: HTMLCanvasElement, s: DrawState, height: number): void {
  drawStats.beatLines = 0
  drawStats.beatDownLines = 0
  const ctx = setupCanvas(canvas, s.width, height)
  const col = c()
  ctx.clearRect(0, 0, s.width, height)
  const visibleEnd = s.view.scrollTime + s.width / s.view.pxPerSec
  const media = new Map(s.project.media.map((m) => [m.id, m]))

  for (const row of s.rows) {
    ctx.fillStyle = 'rgba(255,255,255,0.022)'
    roundRect(ctx, 0, row.y, s.width, row.height, 9)
    ctx.fill()
    if (row.track.locked) {
      ctx.fillStyle = 'rgba(255,255,255,0.03)'
      for (let x = -row.height; x < s.width; x += 12) {
        ctx.beginPath()
        ctx.moveTo(x, row.y + row.height)
        ctx.lineTo(x + row.height, row.y)
        ctx.lineTo(x + row.height + 4, row.y)
        ctx.lineTo(x + 4, row.y + row.height)
        ctx.fill()
      }
    }
  }

  const rowOf = new Map(s.rows.map((r) => [r.track.id, r]))
  for (const clip of s.project.clips) {
    if (clipEnd(clip) < s.view.scrollTime || clip.start > visibleEnd) continue
    const row = rowOf.get(clip.trackId)
    if (!row) continue
    const fade = s.fading?.get(clip.id)
    if (fade === 0) continue
    // stark herausgezoomt (Clip schmaler als 3 Pixel): nur ein farbiger Strich – Details wären nicht zu sehen
    const w = clip.duration * s.view.pxPerSec
    if (w < 3) {
      const m = clip.type === 'media' ? media.get(clip.mediaId) : undefined
      ctx.fillStyle = s.selection.includes(clip.id)
        ? '#ffffff'
        : clip.type === 'text'
          ? row.track.kind === 'caption'
            ? col.captionClip
            : col.textClip
          : clip.type === 'effect'
            ? col.effectClip
            : m?.kind === 'audio'
              ? col.audio
              : m?.kind === 'image'
                ? col.image
                : col.video
      const alpha = ctx.globalAlpha
      if (fade !== undefined) ctx.globalAlpha *= fade
      ctx.fillRect(timeToX(clip.start, s.view), row.y + 2, Math.max(1, w - 0.5), row.height - 4)
      ctx.globalAlpha = alpha
      continue
    }
    const flash = s.flash?.get(clip.id) ?? 0
    ctx.save()
    if (fade !== undefined) ctx.globalAlpha = fade
    if (flash > 0) {
      // „Schnapp“: kurz gestaucht und hell, federt zurück
      const cy = row.y + row.height / 2
      const k = 1 - 0.18 * flash
      ctx.translate(0, cy)
      ctx.scale(1, k)
      ctx.translate(0, -cy)
    }
    if (clip.type === 'text') drawTextClip(ctx, s, clip, row)
    else if (clip.type === 'effect') drawEffectClip(ctx, s, clip, row)
    else drawClip(ctx, s, clip, row, media.get(clip.mediaId))
    if (flash > 0) {
      const { x0, y, h, w } = clipBox(s, clip, row)
      ctx.globalAlpha = 0.55 * flash
      ctx.fillStyle = '#ffffff'
      roundRect(ctx, x0, y, w, h, CLIP_R)
      ctx.fill()
    }
    ctx.restore()
  }

  // Keyframes: Rauten unten im Clip (ausgewählter Clip hell, ausgewählter Keyframe in Akzentfarbe)
  for (const m of keyframeMarks(s.project, s.rows, s.view, s.width)) {
    const active = s.keyframeSel?.clipId === m.clipId && Math.abs(s.keyframeSel.time - m.time) < 1e-6
    drawKeyframe(ctx, m, s.selection.includes(m.clipId), active)
  }

  // Übergänge: Band über dem Schnitt + Knopf; an freien Schnitten unter der Maus ein „+“
  for (const b of cutBadges(s.project, s.rows, s.view, s.width)) {
    if (b.has) drawTransition(ctx, s, b)
    else if (b.clipId === s.hoverCut && !b.locked) drawAddBadge(ctx, b)
  }

  if (s.ghost) {
    const row = s.rows.find((r) => r.track.id === s.ghost!.trackId)
    if (row) {
      const x0 = timeToX(s.ghost.start, s.view)
      const w = s.ghost.duration * s.view.pxPerSec
      ctx.globalAlpha = 0.4
      ctx.fillStyle = col.accent
      roundRect(ctx, x0, row.y, w, row.height, CLIP_R)
      ctx.fill()
      ctx.globalAlpha = 1
    }
  }

  drawCuts(ctx, s, 0, height, true)
  drawInOut(ctx, s, 0, height, 0.06)
  for (const m of s.project.markers) {
    const x = Math.round(timeToX(m.time, s.view)) + 0.5
    if (x < 0 || x > s.width) continue
    ctx.strokeStyle = m.color || col.marker
    ctx.globalAlpha = 0.5
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, height)
    ctx.stroke()
    ctx.globalAlpha = 1
  }
  if (s.snapLine !== null) {
    const x = Math.round(timeToX(s.snapLine, s.view)) + 0.5
    ctx.strokeStyle = col.snap
    ctx.setLineDash([4, 3])
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, height)
    ctx.stroke()
    ctx.setLineDash([])
  }
}

/** Sichtbarer Ausschnitt eines Clips in Pixeln (begrenzt – wichtig bei 3-Stunden-Clips und starkem Zoom). */
function clipBox(s: DrawState, clip: Clip, row: TrackRow): { xStart: number; xEnd: number; x0: number; x1: number; y: number; h: number; w: number } {
  const xStart = timeToX(clip.start, s.view)
  const xEnd = timeToX(clipEnd(clip), s.view)
  const x0 = Math.max(xStart, -4)
  const x1 = Math.min(xEnd, s.width + 4)
  // 1 px Luft rechts, damit zwei Clips hintereinander als zwei Kacheln erkennbar sind
  return { xStart, xEnd, x0, x1, y: row.y, h: row.height, w: Math.max(1, x1 - x0 - 1) }
}

/** Ecken-Radius der Clips */
const CLIP_R = 8

/** Rand: ausgewählt = weißer Rand mit blauem Schein, sonst eine feine helle Kante oben */
function strokeClip(ctx: CanvasRenderingContext2D, x0: number, y: number, w: number, h: number, selected: boolean): void {
  ctx.save()
  if (selected) {
    roundRect(ctx, x0 - 1.5, y - 1.5, w + 3, h + 3, CLIP_R + 1.5)
    ctx.strokeStyle = 'rgba(10,132,255,0.55)'
    ctx.lineWidth = 3
    ctx.shadowColor = 'rgba(10,132,255,0.6)'
    ctx.shadowBlur = 10
    ctx.stroke()
    ctx.shadowBlur = 0
    roundRect(ctx, x0 + 1, y + 1, w - 2, h - 2, CLIP_R - 1)
    ctx.strokeStyle = '#ffffff'
    ctx.lineWidth = 2
    ctx.stroke()
  } else {
    roundRect(ctx, x0, y, w, h, CLIP_R)
    ctx.clip()
    ctx.strokeStyle = 'rgba(255,255,255,0.14)'
    ctx.lineWidth = 1
    ctx.beginPath()
    ctx.moveTo(x0, y + 0.5)
    ctx.lineTo(x0 + w, y + 0.5)
    ctx.stroke()
  }
  ctx.restore()
}

/** senkrechter Farbverlauf für Video- und Ton-Clips */
function clipFill(ctx: CanvasRenderingContext2D, top: string, bottom: string, y: number, h: number): CanvasGradient {
  const g = ctx.createLinearGradient(0, y, 0, y + h)
  g.addColorStop(0, top)
  g.addColorStop(1, bottom)
  return g
}

/** Text-Clip: farbiger Block mit dem Text (einzeilig) und Markierungen für Ein-/Aus-Animation. */
function drawTextClip(ctx: CanvasRenderingContext2D, s: DrawState, clip: TextClip, row: TrackRow): void {
  const col = c()
  const { xStart, xEnd, x0, y, h, w } = clipBox(s, clip, row)
  ctx.save()
  roundRect(ctx, x0, y, w, h, CLIP_R)
  ctx.fillStyle = row.track.kind === 'caption' ? col.captionClip : col.textClip
  ctx.fill()
  ctx.clip()
  ctx.fillStyle = 'rgba(255,255,255,0.18)'
  if (clip.animIn) ctx.fillRect(xStart, y + h - 3, clip.animIn.duration * s.view.pxPerSec, 3)
  if (clip.animOut) ctx.fillRect(xEnd - clip.animOut.duration * s.view.pxPerSec, y + h - 3, clip.animOut.duration * s.view.pxPerSec, 3)
  ctx.fillStyle = 'rgba(255,255,255,0.94)'
  ctx.font = '500 11px ' + c().font
  ctx.textBaseline = 'middle'
  const label = clip.text.replace(/\s*\n\s*/g, ' ⏎ ') || '(leer)'
  if (w > 16) ctx.fillText(`T  ${label}`, Math.max(x0, 0) + 6, y + h / 2)
  ctx.restore()
  strokeClip(ctx, x0, y, w, h, s.selection.includes(clip.id))
}

/** Effekt-Clip: eigene Farbe, Name des Effekts; ausgeschaltet = blass. */
function drawEffectClip(ctx: CanvasRenderingContext2D, s: DrawState, clip: EffectClip, row: TrackRow): void {
  const col = c()
  const { x0, y, h, w } = clipBox(s, clip, row)
  const m = EFFECTS.get(clip.effect.pluginId)
  ctx.save()
  if (!clip.effect.enabled) ctx.globalAlpha *= 0.45
  roundRect(ctx, x0, y, w, h, CLIP_R)
  ctx.fillStyle = m ? col.effectClip : '#5a2530'
  ctx.fill()
  ctx.clip()
  ctx.fillStyle = 'rgba(255,255,255,0.94)'
  ctx.font = '500 11px ' + c().font
  ctx.textBaseline = 'middle'
  const label = m ? `✦  ${t(m.name)}${clip.effect.enabled ? '' : `  (${t('aus')})`}` : `⚠ ${t('Effekt fehlt: {id}', { id: clip.effect.pluginId })}`
  if (w > 16) ctx.fillText(label, Math.max(x0, 0) + 6, y + h / 2)
  ctx.restore()
  strokeClip(ctx, x0, y, w, h, s.selection.includes(clip.id))
}

/** Wirksamer Übergang: abgedunkeltes Band mit gekreuzten Linien (zwei Bilder mischen sich), Knopf in der Mitte. */
function drawTransition(ctx: CanvasRenderingContext2D, s: DrawState, b: CutBadge): void {
  const tr = transitionOf(s.project, b.clipId)
  if (!tr) return
  const col = c()
  const row = s.rows.find((r) => r.track.id === b.trackId)!
  const selected = s.transitionSel === b.clipId
  const known = TRANSITIONS.has(tr.ref.pluginId)
  const x0 = timeToX(tr.cut - tr.half, s.view)
  const x1 = timeToX(tr.cut + tr.half, s.view)
  const y = row.y + 2 + 15
  const h = row.height - 4 - 15
  ctx.save()
  ctx.fillStyle = known ? 'rgba(0,0,0,0.45)' : 'rgba(90,37,48,0.75)'
  ctx.fillRect(x0, y, x1 - x0, h)
  if (x1 - x0 > 6) {
    ctx.strokeStyle = selected ? col.accent : 'rgba(255,255,255,0.55)'
    ctx.lineWidth = selected ? 1.5 : 1
    ctx.beginPath()
    ctx.moveTo(x0, y + h)
    ctx.lineTo(x1, y)
    ctx.moveTo(x0, y)
    ctx.lineTo(x1, y + h)
    ctx.stroke()
  }
  if (selected) {
    ctx.strokeStyle = col.accent
    ctx.lineWidth = 2
    ctx.strokeRect(x0 + 1, y + 1, x1 - x0 - 2, h - 2)
  }
  // Knopf: Sanduhr-Form (zwei Dreiecke)
  const r = BADGE_PX / 2
  roundRect(ctx, b.x - r, b.y - r, BADGE_PX, BADGE_PX, 4)
  ctx.fillStyle = selected ? col.accent : col.surface2
  ctx.fill()
  ctx.strokeStyle = selected ? '#ffffff' : col.border
  ctx.lineWidth = 1
  ctx.stroke()
  ctx.fillStyle = selected ? '#ffffff' : known ? col.text : '#ff8a8a'
  ctx.beginPath()
  ctx.moveTo(b.x - 4.5, b.y - 4)
  ctx.lineTo(b.x + 4.5, b.y + 4)
  ctx.lineTo(b.x + 4.5, b.y - 4)
  ctx.lineTo(b.x - 4.5, b.y + 4)
  ctx.closePath()
  ctx.fill()
  ctx.restore()
}

/** Keyframe-Raute. */
function drawKeyframe(ctx: CanvasRenderingContext2D, m: KeyframeMark, clipSelected: boolean, active: boolean): void {
  const r = KEYFRAME_PX / 2 + (active ? 1 : 0)
  ctx.save()
  ctx.beginPath()
  ctx.moveTo(m.x, m.y - r)
  ctx.lineTo(m.x + r, m.y)
  ctx.lineTo(m.x, m.y + r)
  ctx.lineTo(m.x - r, m.y)
  ctx.closePath()
  ctx.fillStyle = active ? c().accent : clipSelected ? '#ffffff' : 'rgba(255,255,255,0.6)'
  ctx.fill()
  ctx.strokeStyle = active ? '#ffffff' : 'rgba(0,0,0,0.7)'
  ctx.lineWidth = active ? 1.5 : 1
  ctx.stroke()
  ctx.restore()
}

/** „+“-Knopf an einem freien Schnitt (erscheint beim Überfahren). */
function drawAddBadge(ctx: CanvasRenderingContext2D, b: CutBadge): void {
  const col = c()
  const r = BADGE_PX / 2
  ctx.save()
  roundRect(ctx, b.x - r, b.y - r, BADGE_PX, BADGE_PX, BADGE_PX / 2)
  ctx.fillStyle = col.accent
  ctx.fill()
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = 1.5
  ctx.beginPath()
  ctx.moveTo(b.x - 4, b.y)
  ctx.lineTo(b.x + 4, b.y)
  ctx.moveTo(b.x, b.y - 4)
  ctx.lineTo(b.x, b.y + 4)
  ctx.stroke()
  ctx.restore()
}

function drawClip(ctx: CanvasRenderingContext2D, s: DrawState, clip: MediaClip, row: TrackRow, m: MediaItem | undefined): void {
  const col = c()
  const { xStart, xEnd, x0, x1, y, h, w } = clipBox(s, clip, row)
  const selected = s.selection.includes(clip.id)
  const base = m?.kind === 'audio' ? clipFill(ctx, col.audio, col.audioEnd, y, h) : m?.kind === 'image' ? col.image : clipFill(ctx, col.video, col.videoEnd, y, h)
  const missing = m ? s.mediaCache[m.path]?.missing : true

  ctx.save()
  roundRect(ctx, x0, y, w, h, CLIP_R)
  ctx.fillStyle = missing ? '#5a2530' : base
  ctx.fill()
  ctx.clip()

  // Filmstreifen
  const cache = m ? s.mediaCache[m.path] : undefined
  if (m?.kind === 'video' && cache?.filmstrip && w > 30) drawFilmstrip(ctx, s, clip, cache.filmstrip, xStart, x0, x1, y + 16, h - 16)
  else if (m?.kind === 'image' && cache?.poster) {
    const img = image(cache.poster)
    if (img) {
      const th = h - 16
      const tw = (th * img.naturalWidth) / img.naturalHeight
      for (let x = xStart; x < x1; x += tw) if (x + tw > x0) ctx.drawImage(img, x, y + 16, tw, th)
    }
  }

  // Tonwelle: bei Ton-Clips über die ganze Höhe, bei Videos als Streifen unten
  const wave = m?.hasAudio && cache?.waveform ? getWaveform(cache.waveform) : null
  if (wave && w > 4) {
    if (m?.kind === 'audio') drawWaveform(ctx, s, clip, wave, xStart, x0, x1, y + 16, h - 16, true)
    else {
      const sh = Math.min(16, Math.round(h * 0.3))
      ctx.fillStyle = 'rgba(0,0,0,0.55)'
      ctx.fillRect(x0, y + h - sh, w, sh)
      drawWaveform(ctx, s, clip, wave, xStart, x0, x1, y + h - sh, sh, false)
    }
  }

  // Ein-/Ausblenden als Schräge
  ctx.fillStyle = 'rgba(0,0,0,0.35)'
  if (clip.fadeIn > 0) {
    const fx = xStart + clip.fadeIn * s.view.pxPerSec
    ctx.beginPath()
    ctx.moveTo(xStart, y)
    ctx.lineTo(fx, y)
    ctx.lineTo(xStart, y + h)
    ctx.fill()
  }
  if (clip.fadeOut > 0) {
    const fx = xEnd - clip.fadeOut * s.view.pxPerSec
    ctx.beginPath()
    ctx.moveTo(fx, y)
    ctx.lineTo(xEnd, y)
    ctx.lineTo(xEnd, y + h)
    ctx.fill()
  }

  // Beats: kurze Striche, Taktanfänge lang
  const beats = clip.beats && m ? s.beatsOf(m.path) : null
  if (beats) drawBeats(ctx, s, clip, beats, x0, x1, y, h)

  // Name (auf dem farbigen Streifen über dem Filmstreifen)
  ctx.fillStyle = 'rgba(255,255,255,0.94)'
  ctx.font = '500 11px ' + c().font
  ctx.textBaseline = 'top'
  const bpm = beats?.tempo ? `  ♪ ${Math.round(beats.tempo)} BPM` : ''
  const label = `${missing ? '⚠ ' : ''}${m?.name ?? '?'}${clip.volume !== 1 ? `  ${Math.round(clip.volume * 100)} %` : ''}${bpm}`
  let lx = Math.max(x0, 0) + 8
  // Geschwindigkeit ≠ 1 vorne sichtbar (z. B. „2×“ oder „Kurve“)
  if (isRetimed(clip) && w > 40) {
    ctx.fillStyle = col.accent
    ctx.font = 'bold 11px ' + c().font
    const sp = rampOf(clip) ? 'Kurve' : formatSpeed(clipSpeed(clip))
    ctx.fillText(sp, lx, y + 2)
    lx += ctx.measureText(sp).width + 6
    ctx.fillStyle = 'rgba(255,255,255,0.94)'
    ctx.font = '500 11px ' + c().font
  }
  // „fx“ = dieser Clip hat eigene Effekte
  if (clip.effects.length && w > 40) {
    ctx.fillStyle = col.accent
    ctx.font = 'bold 11px ' + c().font
    ctx.fillText('fx', lx, y + 2)
    lx += ctx.measureText('fx').width + 5
    ctx.fillStyle = 'rgba(255,255,255,0.94)'
    ctx.font = '500 11px ' + c().font
  }
  // Ohne maxWidth: zu langer Text wird durch ctx.clip() abgeschnitten statt zusammengequetscht.
  if (w > 24) ctx.fillText(label, lx, y + 2)
  ctx.restore()
  strokeClip(ctx, x0, y, w, h, selected)
}

/** Beat-Striche im sichtbaren Teil eines Clips; zu dicht (< 5 px) → nur Taktanfänge bzw. gar nichts. */
function drawBeats(ctx: CanvasRenderingContext2D, s: DrawState, clip: MediaClip, r: BeatResult, x0: number, x1: number, y: number, h: number): void {
  const marks = clipBeats(clip, r, xToTime(x0 - 2, s.view), xToTime(x1 + 2, s.view))
  if (!marks.length) return
  const span = marks.length > 1 ? (marks[marks.length - 1].time - marks[0].time) / (marks.length - 1) : Infinity
  const px = span * s.view.pxPerSec
  if (px * 4 < 5) return
  ctx.save()
  ctx.strokeStyle = c().beat
  const alpha = ctx.globalAlpha
  for (const mk of marks) {
    if (!mk.down && px < 5) continue
    const x = Math.round(timeToX(mk.time, s.view)) + 0.5
    ctx.globalAlpha = alpha * (mk.down ? 0.9 : 0.5)
    ctx.lineWidth = mk.down ? 1.5 : 1
    ctx.beginPath()
    ctx.moveTo(x, mk.down ? y + 15 : y + h * 0.62)
    ctx.lineTo(x, y + h)
    ctx.stroke()
    drawStats.beatLines++
    if (mk.down) drawStats.beatDownLines++
  }
  ctx.restore()
}

function drawFilmstrip(
  ctx: CanvasRenderingContext2D,
  s: DrawState,
  clip: MediaClip,
  fs: FilmstripInfo,
  xStart: number,
  x0: number,
  x1: number,
  y: number,
  h: number
): void {
  const tw = (h * fs.width) / fs.height
  const perSheet = fs.cols * fs.rows
  // Kacheln am Clip-Anfang ausrichten, damit sie beim Scrollen nicht "wandern"
  const first = Math.floor((x0 - xStart) / tw)
  for (let i = first, x = xStart + first * tw; x < x1; i++, x += tw) {
    const sourceTime = sourceAt(clip, clip.start + (x + tw / 2 - xStart) / s.view.pxPerSec)
    const idx = Math.min(fs.count - 1, Math.max(0, Math.floor(sourceTime / fs.interval)))
    const sheet = Math.floor(idx / perSheet)
    const cell = idx % perSheet
    const img = image(`${fs.dir}\\sheet_${String(sheet + 1).padStart(3, '0')}.jpg`)
    if (!img) continue
    ctx.drawImage(img, (cell % fs.cols) * fs.width, Math.floor(cell / fs.cols) * fs.height, fs.width, fs.height, x, y, tw, h)
  }
}

/**
 * Tonwelle zeichnen – eine Säule pro Bildschirm-Pixel, nur im sichtbaren Bereich.
 * Lautstärke und Blenden des Clips werden eingerechnet: man sieht, was man hört.
 */
function drawWaveform(
  ctx: CanvasRenderingContext2D,
  s: DrawState,
  clip: MediaClip,
  wave: WaveformLevels,
  xStart: number,
  x0: number,
  x1: number,
  y: number,
  h: number,
  centered: boolean
): void {
  const pps = s.view.pxPerSec
  const from = Math.max(Math.floor(x0), 0)
  const to = Math.min(Math.ceil(x1), s.width)
  ctx.fillStyle = c().waveform
  const alpha = ctx.globalAlpha
  ctx.globalAlpha *= 0.85
  for (let x = from; x < to; x++) {
    const tl0 = clip.start + (x - xStart) / pps
    const src = sourceAt(clip, tl0)
    const gain = clipGainAt(clip, tl0 + 0.5 / pps)
    const v = peakToHeight(Math.min(1, wave.max(src, sourceAt(clip, tl0 + 1 / pps)) * gain))
    if (v <= 0) continue
    if (centered) {
      const hh = Math.max(0.5, (v * h) / 2)
      ctx.fillRect(x, y + h / 2 - hh, 1, hh * 2)
    } else {
      const hh = Math.max(1, v * (h - 2))
      ctx.fillRect(x, y + h - 1 - hh, 1, hh)
    }
  }
  ctx.globalAlpha = alpha
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), Math.min(r, w / 2, h / 2))
}
