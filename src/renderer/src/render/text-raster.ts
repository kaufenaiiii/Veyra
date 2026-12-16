import { charCount, graphemes, NO_ANIM, textAnimState, visibleChars } from '@shared/anim/text-anim'
import { highlightAt, type HighlightState } from '@shared/project/caption-words'
import { hasKeyframes, transformAt } from '@shared/project/keyframes'
import { displayText } from '@shared/project/text'
import { balanceLines } from '@shared/project/caption-lines'
import type { TextClip, TextStyle } from '@shared/project/types'
import { fontInfo } from './fonts'
import type { Sprite } from './gl-renderer'
import { TEXT_ANIMS } from './text-anims'

/**
 * Text → Bild (Canvas 2D): Schrift, Kontur, Schatten, Hintergrundbox, Farbverlauf.
 * Das fertige Bild wird als Textur von der GL-Pipeline gezeichnet (Lage, Drehung, Deckkraft).
 * Vorschau und Export benutzen genau diesen Code → identisches Aussehen.
 *
 * Gezeichnet wird in Ausgabe-Pixeln (Text bleibt scharf); fertige Bilder werden zwischengespeichert,
 * solange sich Text/Stil/Größe nicht ändern.
 */

export interface TextRaster {
  canvas: OffscreenCanvas
  width: number
  height: number
  /** > 1, wenn das Bild wegen Übergröße kleiner gezeichnet wurde und beim Anzeigen vergrößert wird */
  drawScale: number
  /** Größe des eigentlichen Texts (inkl. Box/Kontur, ohne Schattenrand) – mittig im Bild; zum Anklicken */
  contentWidth: number
  contentHeight: number
}

/** Größter Bildausschnitt für einen Text (Grafikkarten-Grenze, Speicher). */
const MAX_SIZE = 4096
const CACHE_SIZE = 64
const cache = new Map<string, TextRaster>()

/** Zeichen-Maßstab für animierte Größe: nächste Stufe darüber (Viertel-Oktaven: 1, 1,19, 1,41, 1,68, 2 …). */
export const rasterStep = (scale: number): number => 2 ** (Math.ceil(Math.log2(Math.max(scale, 0.01)) * 4 - 1e-9) / 4)

/** Textgrößen gelten für 1080 px kürzere Bildseite. */
export const textScale = (width: number, height: number): number => Math.min(width, height) / 1080

let measureCtx: OffscreenCanvasRenderingContext2D | null = null
function measurer(): OffscreenCanvasRenderingContext2D {
  measureCtx ??= new OffscreenCanvas(1, 1).getContext('2d')!
  return measureCtx
}

function fontString(s: TextStyle, px: number): string {
  const info = fontInfo(s.font)
  const weight = Math.min(info.weights[1], Math.max(info.weights[0], s.weight))
  return `${s.italic ? 'italic ' : ''}${weight} ${px}px "${info.family}", "Montserrat", sans-serif`
}

function rgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

/**
 * Zeichnet einen Text mit Stil bei Maßstab k (Ausgabe-Pixel pro Stil-Pixel). Ergebnis wird zwischengespeichert.
 * `visible` = nur so viele Zeichen zeigen (Schreibmaschine); die Lage aller Zeichen bleibt wie beim ganzen Text.
 */
export function rasterizeText(text: string, style: TextStyle, k: number, visible = -1, hl: HighlightState | null = null): TextRaster {
  const key = JSON.stringify([text, style, Math.round(k * 1000), visible, hl])
  const hit = cache.get(key)
  if (hit) {
    cache.delete(key) // ans Ende = zuletzt benutzt
    cache.set(key, hit)
    return hit
  }
  const raster = draw(text, style, k, visible, hl)
  cache.set(key, raster)
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!)
  return raster
}

function draw(text: string, s: TextStyle, k: number, visible: number, hl: HighlightState | null, drawScale = 1): TextRaster {
  const lines = text.split('\n')
  const size = s.size * k
  const font = fontString(s, size)
  const spacing = s.letterSpacing * k
  // Kasten hinter dem gesprochenen Wort: Rand dafür immer einplanen (Bild springt sonst beim Wortwechsel)
  const wordBox = hl?.mode === 'box' ? { px: size * 0.16, py: size * 0.07, r: size * 0.18 } : null

  // ---- messen
  const m = measurer()
  m.font = font
  m.letterSpacing = `${spacing}px`
  // Buchstabenabstand wird auch hinter dem letzten Zeichen angehängt → abziehen, sonst sitzt Text schief
  const widths = lines.map((l) => (l ? Math.max(0, m.measureText(l).width - spacing) : 0))
  const metrics = m.measureText('ÄÖÜgjpqyH')
  const ascent = metrics.fontBoundingBoxAscent || size * 0.9
  const descent = metrics.fontBoundingBoxDescent || size * 0.25
  const lineH = size * s.lineHeight
  const blockW = Math.max(1, ...widths)
  const blockH = lines.length * lineH

  const sw = s.stroke && s.stroke.width > 0 ? s.stroke.width * k : 0
  const pad = s.box ? s.box.padding * k + sw : 0
  const blur = s.shadow ? s.shadow.blur * k : 0
  const off = s.shadow ? Math.max(Math.abs(s.shadow.x), Math.abs(s.shadow.y)) * k : 0
  // gleich großer Rand auf allen Seiten → Mitte des Bildes = Mitte des Textblocks
  const margin = Math.ceil(sw + pad + blur * 1.5 + off + 4 + (wordBox ? wordBox.px : 0))
  const W = Math.ceil(blockW + 2 * margin)
  const H = Math.ceil(blockH + 2 * margin)
  if (W > MAX_SIZE || H > MAX_SIZE) {
    // zu groß für eine Textur: kleiner zeichnen, beim Anzeigen vergrößern
    const f = (MAX_SIZE / Math.max(W, H)) * 0.98
    return draw(text, s, k * f, visible, hl, drawScale / f)
  }

  const canvas = new OffscreenCanvas(W, H)
  const ctx = canvas.getContext('2d')!
  ctx.font = font
  ctx.letterSpacing = `${spacing}px`
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.lineJoin = 'round'
  ctx.miterLimit = 2

  const setShadow = (on: boolean): void => {
    if (on && s.shadow) {
      ctx.shadowColor = rgba(s.shadow.color, s.shadow.opacity)
      ctx.shadowBlur = blur
      ctx.shadowOffsetX = s.shadow.x * k
      ctx.shadowOffsetY = s.shadow.y * k
    } else {
      ctx.shadowColor = 'transparent'
      ctx.shadowBlur = 0
      ctx.shadowOffsetX = 0
      ctx.shadowOffsetY = 0
    }
  }

  // ---- Hintergrundbox (trägt den Schatten, wenn es eine gibt)
  if (s.box) {
    setShadow(true)
    ctx.fillStyle = rgba(s.box.color, s.box.opacity)
    ctx.beginPath()
    ctx.roundRect(margin - pad, margin - pad, blockW + 2 * pad, blockH + 2 * pad, Math.min(s.box.radius * k, (blockH + 2 * pad) / 2))
    ctx.fill()
    setShadow(false)
  }

  // ---- Füllung: Farbe oder Verlauf über den Textblock
  if (s.gradient) {
    const a = (s.gradient.angle * Math.PI) / 180
    const dx = Math.cos(a)
    const dy = Math.sin(a)
    const half = Math.abs((blockW / 2) * dx) + Math.abs((blockH / 2) * dy)
    const cx = W / 2
    const cy = H / 2
    const g = ctx.createLinearGradient(cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half)
    g.addColorStop(0, s.color)
    g.addColorStop(1, s.gradient.color)
    ctx.fillStyle = g
  } else ctx.fillStyle = s.color

  const pos = lines.map((_, i) => {
    const x = s.align === 'left' ? margin : s.align === 'right' ? margin + blockW - widths[i] : margin + (blockW - widths[i]) / 2
    const y = margin + i * lineH + (lineH - (ascent + descent)) / 2 + ascent
    return { x, y }
  })

  // Schreibmaschine: pro Zeile nur den Anfang zeichnen – an derselben Stelle wie beim ganzen Text
  let left = visible < 0 ? Infinity : visible
  const shown = lines.map((l) => {
    if (left === Infinity) return l
    const chars = graphemes(l)
    const part = chars.slice(0, left).join('')
    left = Math.max(0, left - chars.length)
    return part
  })

  // ---- Kontur (mit Schatten), dann Füllung darüber
  const shadowOnText = !!s.shadow && !s.box
  if (hl) drawWords(ctx, lines, shown, pos, hl, { sw, spacing, stroke: s.stroke, shadowOnText, setShadow, wordBox })
  else {
    if (sw > 0 && s.stroke) {
      setShadow(shadowOnText)
      ctx.strokeStyle = s.stroke.color
      ctx.lineWidth = sw * 2 // halb innen (von der Füllung verdeckt), halb außen
      shown.forEach((l, i) => l && ctx.strokeText(l, pos[i].x, pos[i].y))
      setShadow(false)
    } else setShadow(shadowOnText)
    shown.forEach((l, i) => l && ctx.fillText(l, pos[i].x, pos[i].y))
  }
  setShadow(false)

  const edge = Math.max(pad, sw, wordBox ? wordBox.px : 0)
  return { canvas, width: W, height: H, drawScale, contentWidth: blockW + 2 * edge, contentHeight: blockH + 2 * edge }
}

interface WordDrawOptions {
  sw: number
  spacing: number
  stroke: TextStyle['stroke']
  shadowOnText: boolean
  setShadow: (on: boolean) => void
  wordBox: { px: number; py: number; r: number } | null
}

/**
 * Untertitel mit Hervorhebung: jedes Wort einzeln zeichnen – an genau der Stelle, die es im ganzen
 * Text hat (Breite des Zeilenanfangs davor), damit beim Wortwechsel nichts verrutscht.
 * Wort i = i-tes durch Leerraum getrenntes Stück des Texts (wie `TextClip.words`).
 */
function drawWords(
  ctx: OffscreenCanvasRenderingContext2D,
  lines: readonly string[],
  shown: readonly string[],
  pos: ReadonlyArray<{ x: number; y: number }>,
  hl: HighlightState,
  o: WordDrawOptions
): void {
  const baseFill = ctx.fillStyle
  const parts: Array<{ i: number; text: string; x: number; y: number; colored: boolean }> = []
  let i = 0
  lines.forEach((line, li) => {
    const vis = shown[li].length // Schreibmaschine: nur der Anfang der Zeile
    for (const m of line.matchAll(/\S+/g)) {
      const idx = i++
      const start = m.index ?? 0
      if (start >= vis) continue
      if (hl.mode === 'reveal' && idx > hl.index) continue
      const colored = hl.mode === 'color' ? idx === hl.index : hl.mode === 'karaoke' ? idx <= hl.index : false
      const x = pos[li].x + (start > 0 ? ctx.measureText(line.slice(0, start)).width : 0)
      parts.push({ i: idx, text: line.slice(start, Math.min(start + m[0].length, vis)), x, y: pos[li].y, colored })
    }
  })

  // farbiger Kasten hinter dem gesprochenen Wort
  const cur = o.wordBox ? parts.find((p) => p.i === hl.index) : undefined
  if (cur && o.wordBox) {
    const ink = ctx.measureText('ÄHgjpqy')
    const w = Math.max(0, ctx.measureText(cur.text).width - o.spacing)
    const top = cur.y - ink.actualBoundingBoxAscent - o.wordBox.py
    const h = ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent + 2 * o.wordBox.py
    o.setShadow(false)
    ctx.fillStyle = hl.color
    ctx.beginPath()
    ctx.roundRect(cur.x - o.wordBox.px, top, w + 2 * o.wordBox.px, h, Math.min(o.wordBox.r, h / 2))
    ctx.fill()
  }

  if (o.sw > 0 && o.stroke) {
    o.setShadow(o.shadowOnText)
    ctx.strokeStyle = o.stroke.color
    ctx.lineWidth = o.sw * 2
    for (const p of parts) ctx.strokeText(p.text, p.x, p.y)
    o.setShadow(false)
  } else o.setShadow(o.shadowOnText)
  for (const p of parts) {
    ctx.fillStyle = p.colored ? hl.color : baseFill
    ctx.fillText(p.text, p.x, p.y)
  }
}

/**
 * Anklickbare Fläche eines Texts im Ausgabebild (Mittelpunkt, Größe, Drehung in Grad).
 * Bewusst ohne Animation (Ein/Aus/Dauer): Rahmen und Verschieben beziehen sich auf die Ruhelage des Texts –
 * aber mit Keyframes zum Zeitpunkt t (die Lage selbst ändert sich ja).
 */
/**
 * Untertitel werden höchstens so breit gezeichnet (Anteil der Bildbreite). Zu lange Zeilen – vor
 * allem im schmalen Hochkant-Format – werden auf 2–3 Zeilen umgebrochen; erst wenn das nicht
 * reicht, wird kleiner gezeichnet. Texte nicht: deren Größe hat man selbst gewählt.
 */
export const CAPTION_MAX_WIDTH = 0.92
const MAX_CAPTION_LINES = 3

const wrapCache = new Map<string, string>()

/** Untertitel-Text für die Breite `maxW` (Ausgabe-Pixel bei Maßstab k): einzeilig, wenn er passt, sonst umgebrochen. */
function captionText(text: string, style: TextStyle, k: number, maxW: number): string {
  if (text.includes('\n')) return text // eigene Zeilenumbrüche bleiben
  const key = JSON.stringify([text, style, Math.round(k * 1000), Math.round(maxW)])
  const hit = wrapCache.get(key)
  if (hit !== undefined) return hit
  const width = (x: string): number => {
    const r = rasterizeText(x, style, k)
    return r.contentWidth * r.drawScale
  }
  const words = text.split(/\s+/).filter(Boolean)
  let out = text
  if (width(text) > maxW) {
    for (let n = 2; n <= Math.min(MAX_CAPTION_LINES, words.length); n++) {
      out = balanceLines(words, n)
      if (width(out) <= maxW) break
    }
  }
  wrapCache.set(key, out)
  if (wrapCache.size > 400) wrapCache.delete(wrapCache.keys().next().value!)
  return out
}

/** Verkleinerung, damit ein Untertitel (Breite w in Ausgabe-Pixeln) ins Bild passt; 1 = passt schon */
function captionFit(w: number, width: number, caption: boolean): number {
  return caption && w > width * CAPTION_MAX_WIDTH ? (width * CAPTION_MAX_WIDTH) / w : 1
}

/** Text so, wie er gezeichnet wird (Großbuchstaben; Untertitel ggf. umgebrochen). rasterK = Zeichenmaßstab, outK = Ausgabe-Pixel je Raster-Pixel */
function shownText(clip: TextClip, width: number, rasterK: number, outK: number, caption: boolean): string {
  const text = displayText(clip)
  return caption ? captionText(text, clip.style, rasterK, (width * CAPTION_MAX_WIDTH) / outK) : text
}

export function textBounds(clip: TextClip, width: number, height: number, t?: number, caption = false): { cx: number; cy: number; w: number; h: number; rotation: number } {
  const tf = t === undefined ? clip.transform : transformAt(clip, t)
  const k0 = textScale(width, height) * tf.scale
  const r = rasterizeText(shownText(clip, width, k0, 1, caption), clip.style, k0)
  const k = captionFit(r.contentWidth * r.drawScale, width, caption)
  return { cx: tf.x * width, cy: tf.y * height, w: r.contentWidth * r.drawScale * k, h: r.contentHeight * r.drawScale * k, rotation: tf.rotation }
}

/**
 * Ebene für einen Text-Clip in einem Ausgabebild der Größe width × height (`caption`: Untertitel → höchstens CAPTION_MAX_WIDTH breit).
 * `t` = Zeitpunkt auf der Timeline → Animationen werden angewendet; ohne `t` ruhender Text.
 * Animationen bewegen/skalieren nur das fertige Textbild (kein Neuzeichnen) – außer Schreibmaschine.
 */
export function textSprite(clip: TextClip, width: number, height: number, t?: number, caption = false): Sprite {
  const tf = t === undefined ? clip.transform : transformAt(clip, t)
  // Größe per Keyframe: in Stufen zeichnen (≤ 19 % größer als nötig) und das Bild skalieren –
  // sonst müsste der Text in jedem Bild neu gezeichnet werden
  const rs = t !== undefined && hasKeyframes(clip, 'scale') ? rasterStep(tf.scale) : tf.scale
  const a = t === undefined ? NO_ANIM : textAnimState(clip, t - clip.start, TEXT_ANIMS)
  const ks = textScale(width, height)
  const text = shownText(clip, width, ks * rs, tf.scale / rs, caption)
  const visible = a.reveal >= 1 ? -1 : visibleChars(charCount(text), a.reveal)
  // Untertitel: gerade gesprochenes Wort hervorheben (nur mit Zeitpunkt – ruhend ohne)
  const hl = t === undefined ? null : highlightAt(clip, t)
  const r = rasterizeText(text, clip.style, ks * rs, visible, hl)
  const fit = (tf.scale / rs) * captionFit(r.contentWidth * r.drawScale * (tf.scale / rs), width, caption)
  return {
    source: r.canvas,
    width: r.width * r.drawScale * a.scaleX * fit,
    height: r.height * r.drawScale * a.scaleY * fit,
    cx: tf.x * width + a.x * ks,
    cy: tf.y * height + a.y * ks,
    rotation: tf.rotation + a.rotation,
    opacity: tf.opacity * a.opacity,
    rgbSplit: a.rgbSplit * ks
  }
}
