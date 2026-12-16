import type { EffectManifest } from '@shared/effects/effect-plugin'
import type { TransitionManifest } from '@shared/effects/transition-plugin'
import { fitSize } from '@shared/project/clip-transform'
import type { Transform } from '@shared/project/types'
import { EFFECTS, type EffectUse } from './effects'
import { deleteTarget, EffectPipeline, linkProgram, newTarget, newTexture, type Target, type TargetSet } from './gl-effects'
import { TransitionPipeline } from './gl-transitions'
import type { TransitionUse } from './transitions'
import copyFragSrc from './shaders/copy.frag.glsl?raw'
import cutoutFragSrc from './shaders/cutout.frag.glsl?raw'
import effectVertSrc from './shaders/effect.vert.glsl?raw'
import vertSrc from './shaders/fullscreen.vert.glsl?raw'
import spriteFragSrc from './shaders/sprite.frag.glsl?raw'
import spriteVertSrc from './shaders/sprite.vert.glsl?raw'
import testFragSrc from './shaders/test-effect.frag.glsl?raw'

/**
 * Frei platzierbares Bild (z. B. ein Text) in Ausgabe-Pixeln.
 * `source` wird als Textur zwischengespeichert, solange dasselbe Objekt wiederkommt.
 */
export interface Sprite {
  source: OffscreenCanvas
  width: number
  height: number
  /** Mittelpunkt in Ausgabe-Pixeln */
  cx: number
  cy: number
  /** Grad im Uhrzeigersinn */
  rotation: number
  /** 0…1 */
  opacity: number
  /** Rot/Blau seitlich versetzt um so viele Ausgabe-Pixel (Glitch), 0 = aus */
  rgbSplit?: number
}

/**
 * Videobild/Bild eines Clips mit seiner Lage: bei scale 1 passt es ins Ausgabebild
 * (Seitenverhältnis bleibt), x/y = Mittelpunkt relativ zum Ausgabebild.
 */
export interface MediaLayer {
  frame: VideoFrame
  transform: Transform
  /** Effekte nur auf diesem Bild (vor dem Platzieren angewendet) */
  effects?: readonly EffectUse[]
  /** Hintergrund entfernen: KI-Maske (weiß = bleibt) und was dahinter zu sehen ist */
  cutout?: CutoutLayer
}

export interface CutoutLayer {
  /** Maske passend zum ganzen Bild (Graustufen, beliebige Größe) – gehört der Ebene wie `frame` */
  mask: VideoFrame
  bg: 'none' | 'color' | 'blur' | 'image'
  /** Farbe 0…1 */
  color: [number, number, number]
  /** Unschärfe und weiche Kante in Pixeln eines 1080p-Bilds */
  blurPx: number
  edgePx: number
  /** Hintergrund-Bild (füllt den Clip, Seitenverhältnis bleibt) */
  image?: ImageBitmap
}

/** Effekte auf alles, was bis hierhin gezeichnet ist (Effekt-Clip auf einer Effekt-Spur). */
export interface EffectPass {
  pass: true
  effects: readonly EffectUse[]
}

/** Übergang auf einer Videospur: beide Clips (mit Lage und Effekten) werden gemischt. */
export interface TransitionLayer {
  transition: true
  from: MediaLayer
  to: MediaLayer
  use: TransitionUse
}

/** Eine Bildebene: Video/Bild mit Lage, frei platziertes Sprite (Text), Effekt auf alles darunter oder Übergang. */
export type Layer = MediaLayer | Sprite | EffectPass | TransitionLayer

export const isMediaLayer = (l: Layer): l is MediaLayer => 'frame' in l
export const isEffectPass = (l: Layer): l is EffectPass => 'pass' in l
export const isTransitionLayer = (l: Layer): l is TransitionLayer => 'transition' in l

/** Videobilder einer Ebenen-Liste freigeben (Sprites brauchen das nicht). */
export function closeLayers(layers: readonly Layer[]): void {
  const closeMedia = (m: MediaLayer): void => {
    m.frame.close()
    m.cutout?.mask.close()
  }
  for (const l of layers) {
    if (isMediaLayer(l)) closeMedia(l)
    else if (isTransitionLayer(l)) {
      closeMedia(l.from)
      closeMedia(l.to)
    }
  }
}

/** Ungenutzte Sprite-Texturen werden nach so vielen gezeichneten Bildern gelöscht. */
const SPRITE_TEXTURE_TTL = 120
/** So viele Größen von Zwischenbildern für Clip-Effekte werden behalten (z. B. Facecam + Hauptvideo). */
const LOCAL_TARGET_SIZES = 4

/**
 * WebGL2-Render-Pipeline. Dieselbe Klasse zeichnet die Vorschau (sichtbares Canvas)
 * und den Export (OffscreenCanvas) – damit sieht der Export exakt aus wie die Vorschau.
 */
export class GlRenderer {
  private gl: WebGL2RenderingContext
  private program: WebGLProgram
  private texture: WebGLTexture
  private uStrength: WebGLUniformLocation | null
  private uScale: WebGLUniformLocation | null
  private sprite: {
    program: WebGLProgram
    uCanvas: WebGLUniformLocation | null
    uCenter: WebGLUniformLocation | null
    uSize: WebGLUniformLocation | null
    uRot: WebGLUniformLocation | null
    uOpacity: WebGLUniformLocation | null
    uPadX: WebGLUniformLocation | null
    uSplit: WebGLUniformLocation | null
    uFlipY: WebGLUniformLocation | null
  }
  private spriteTextures = new Map<OffscreenCanvas, { tex: WebGLTexture; used: number }>()
  /** Hintergrund-Bilder fürs Freistellen (wie Sprites: gelöscht, wenn länger unbenutzt) */
  private imageTextures = new Map<ImageBitmap, { tex: WebGLTexture; used: number }>()
  private cutoutProgram: WebGLProgram
  private cutoutU: Record<string, WebGLUniformLocation | null>
  private maskTexture: WebGLTexture
  private frameNo = 0
  /** Wohin gerade gezeichnet wird: Bildschirm (fb null) oder ein Zwischenbild. */
  private out: { fb: WebGLFramebuffer | null; w: number; h: number } = { fb: null, w: 0, h: 0 }
  private effects: EffectPipeline
  private copyProgram: WebGLProgram
  /** Drei Zwischenbilder in Ausgabegröße (Ebenen + Effekt-Clips) */
  private canvasTargets: TargetSet | null = null
  /** Drei weitere für Übergänge: altes Bild, neues Bild, Ergebnis */
  private transitionTargets: TargetSet | null = null
  private transitions: TransitionPipeline
  /** Zwischenbilder für Clip-Effekte je Größe „wxh“ (zuletzt benutzt am Ende) */
  private localTargets = new Map<string, TargetSet>()

  /**
   * Zusätzlicher Faktor für Effektgrößen (Pixel-Angaben). Normal 1; die kleinen Vorschaubilder im
   * Reiter „Effekte“ übertreiben, damit man den Effekt auf 256 Pixeln Breite überhaupt erkennt.
   */
  effectScale = 1

  constructor(readonly canvas: HTMLCanvasElement | OffscreenCanvas) {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: true, // nötig, damit der Export das fertige Bild abgreifen kann
      powerPreference: 'high-performance'
    }) as WebGL2RenderingContext | null
    if (!gl) throw new Error('WebGL2 wird nicht unterstützt')
    this.gl = gl
    this.effects = new EffectPipeline(gl)
    this.transitions = new TransitionPipeline(gl)
    this.copyProgram = linkProgram(gl, effectVertSrc, copyFragSrc)
    this.cutoutProgram = linkProgram(gl, effectVertSrc, cutoutFragSrc)
    this.cutoutU = Object.fromEntries(['uFg', 'uMask', 'uBg', 'uMode', 'uColor', 'uEdge', 'uBgRect'].map((n) => [n, gl.getUniformLocation(this.cutoutProgram, n)]))
    this.maskTexture = newTexture(gl)
    this.program = linkProgram(gl, vertSrc, testFragSrc)
    this.uStrength = gl.getUniformLocation(this.program, 'uStrength')
    this.uScale = gl.getUniformLocation(this.program, 'uScale')
    this.texture = newTexture(gl)
    const sp = linkProgram(gl, spriteVertSrc, spriteFragSrc)
    this.sprite = {
      program: sp,
      uCanvas: gl.getUniformLocation(sp, 'uCanvas'),
      uCenter: gl.getUniformLocation(sp, 'uCenter'),
      uSize: gl.getUniformLocation(sp, 'uSize'),
      uRot: gl.getUniformLocation(sp, 'uRot'),
      uOpacity: gl.getUniformLocation(sp, 'uOpacity'),
      uPadX: gl.getUniformLocation(sp, 'uPadX'),
      uSplit: gl.getUniformLocation(sp, 'uSplit'),
      uFlipY: gl.getUniformLocation(sp, 'uFlipY')
    }
  }

  /** Übersetzt alle Übergangs-Shader vorab (Selbsttest); liefert die IDs der fehlerhaften. */
  compileTransitions(list: Iterable<TransitionManifest>): string[] {
    const errors: string[] = []
    for (const m of list) if (!this.transitions.program(m)) errors.push(m.id)
    return errors
  }

  /** Übersetzt alle Effekt-Shader vorab (Selbsttest/Start); liefert Fehlermeldungen je Effekt. */
  compileEffects(list: Iterable<EffectManifest>): string[] {
    const errors: string[] = []
    for (const m of list) if (!this.effects.program(m)) errors.push(m.id)
    return errors
  }

  /** Schwarzes Bild (z. B. wenn am Abspielkopf kein Clip liegt). */
  clear(): void {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
  }

  /**
   * Zeichnet ein Videobild mit Effekt, ins Bild eingepasst (Seitenverhältnis bleibt, Rest schwarz).
   * Das Bild wird nicht geschlossen – das macht der Aufrufer.
   */
  draw(frame: VideoFrame, effectStrength: number): void {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.disable(gl.BLEND)
    gl.useProgram(this.program)
    const canvasAspect = this.canvas.width / this.canvas.height
    const frameAspect = frame.displayWidth / frame.displayHeight || canvasAspect
    gl.uniform2f(
      this.uScale,
      frameAspect > canvasAspect ? 1 : frameAspect / canvasAspect,
      frameAspect > canvasAspect ? canvasAspect / frameAspect : 1
    )
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    // Lädt das (hardware-dekodierte) Bild direkt als Textur hoch.
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame as unknown as TexImageSource)
    gl.uniform1f(this.uStrength, effectStrength)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  /** Frei platziertes Bild (Text) mit Deckkraft und Drehung darüberblenden. */
  drawSprite(s: Sprite): void {
    if (s.opacity <= 0 || s.width <= 0 || s.height <= 0) return
    const gl = this.gl
    let entry = this.spriteTextures.get(s.source)
    if (!entry) {
      const tex = newTexture(gl)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, s.source)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      entry = { tex, used: this.frameNo }
      this.spriteTextures.set(s.source, entry)
    }
    entry.used = this.frameNo
    this.drawQuad(entry.tex, s.cx, s.cy, s.width, s.height, s.rotation, s.opacity, Math.max(0, s.rgbSplit ?? 0), false)
  }

  /** Video/Bild eines Clips an seiner Lage zeichnen (Standard: ins Bild eingepasst, Rest schwarz). */
  drawMedia(l: MediaLayer): void {
    const t = l.transform
    if (t.opacity <= 0 || t.scale <= 0) return
    const W = this.canvas.width
    const H = this.canvas.height
    const fit = fitSize(l.frame.displayWidth, l.frame.displayHeight, W, H)
    this.uploadFrame(l.frame)
    if (l.cutout) {
      this.drawMediaCutout(l, fit)
      return
    }
    if (l.effects?.length) {
      this.drawMediaWithEffects(l, fit)
      return
    }
    this.drawQuad(this.texture, t.x * W, t.y * H, fit.w * t.scale, fit.h * t.scale, t.rotation, t.opacity, 0, false)
  }

  /** Lädt das (hardware-dekodierte) Bild direkt als Textur hoch. */
  private uploadFrame(frame: VideoFrame): void {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, frame as unknown as TexImageSource)
  }

  /**
   * Clip mit eigenen Effekten: Bild in Anzeigegröße in ein Zwischenbild zeichnen, Effekte darauf
   * anwenden (so wirken sie nur auf diesen Clip, z. B. Vignette am Rand der Facecam), dann platzieren.
   */
  private drawMediaWithEffects(l: MediaLayer, fit: { w: number; h: number }): void {
    const gl = this.gl
    const t = l.transform
    const W = this.canvas.width
    const H = this.canvas.height
    // Zwischenbild so groß wie der Clip im Bild – höchstens doppelte Ausgabegröße (starkes Hineinzoomen)
    const k = Math.min(1, (2 * W) / (fit.w * t.scale), (2 * H) / (fit.h * t.scale))
    const w = Math.max(1, Math.round(fit.w * t.scale * k))
    const h = Math.max(1, Math.round(fit.h * t.scale * k))
    const set = this.localSet(w, h)
    const a = set[0]
    const target = this.out
    this.out = { fb: a.fb, w, h }
    gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb)
    gl.viewport(0, 0, w, h)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    this.drawQuad(this.texture, w / 2, h / 2, w, h, 0, 1, 0, false)
    // Pixelmaßstab: 1080p-Bild = 1; Clip auf 50 % verkleinert → Effektgrößen auch halb so groß
    const scale = (Math.min(W, H) / 1080) * (w / fit.w) * this.effectScale
    const result = this.effects.apply(l.effects!, set, scale)
    this.out = target
    this.drawQuad(result.tex, t.x * W, t.y * H, fit.w * t.scale, fit.h * t.scale, t.rotation, t.opacity, 0, true)
  }

  /**
   * Clip mit „Hintergrund entfernen“: wie bei Clip-Effekten erst in ein Zwischenbild in Anzeigegröße
   * (Effekte wirken auf den ganzen Clip), dann mit der Maske mischen – davor je nach Einstellung nichts
   * (Ebenen darunter scheinen durch), eine Farbe, das eigene Bild weichgezeichnet oder ein Bild.
   */
  private drawMediaCutout(l: MediaLayer, fit: { w: number; h: number }): void {
    const gl = this.gl
    const t = l.transform
    const c = l.cutout!
    const W = this.canvas.width
    const H = this.canvas.height
    const k = Math.min(1, (2 * W) / (fit.w * t.scale), (2 * H) / (fit.h * t.scale))
    const w = Math.max(1, Math.round(fit.w * t.scale * k))
    const h = Math.max(1, Math.round(fit.h * t.scale * k))
    const set = this.localSet(w, h)
    const target = this.out
    this.out = { fb: set[0].fb, w, h }
    gl.bindFramebuffer(gl.FRAMEBUFFER, set[0].fb)
    gl.viewport(0, 0, w, h)
    gl.clearColor(0, 0, 0, 0)
    gl.clear(gl.COLOR_BUFFER_BIT)
    this.drawQuad(this.texture, w / 2, h / 2, w, h, 0, 1, 0, false)
    const scale = (Math.min(W, H) / 1080) * (w / fit.w) * this.effectScale
    const fg = l.effects?.length ? this.effects.apply(l.effects, set, scale) : set[0]
    // Unschärfe: Kopie des Clips weichzeichnen (der Weichzeichner-Effekt, zwei Durchläufe)
    let blurred: Target | null = null
    const blur = EFFECTS.get('blur')
    if (c.bg === 'blur' && blur) {
      const [o0, o1] = set.filter((x) => x !== fg)
      const use: EffectUse = { manifest: blur, params: { radius: Math.min(100, c.blurPx) }, time: 0, duration: 1, progress: 0 }
      blurred = this.effects.apply([use], [fg, o0, o1], scale)
    }
    const dst = set.find((x) => x !== fg && x !== blurred)!
    const img = c.bg === 'image' && c.image ? this.imageTexture(c.image) : null

    this.out = { fb: dst.fb, w, h }
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb)
    gl.viewport(0, 0, w, h)
    gl.disable(gl.BLEND)
    gl.useProgram(this.cutoutProgram)
    const U = this.cutoutU
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, this.maskTexture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c.mask as unknown as TexImageSource)
    gl.activeTexture(gl.TEXTURE2)
    gl.bindTexture(gl.TEXTURE_2D, blurred ? blurred.tex : img ? img : fg.tex)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, fg.tex)
    gl.uniform1i(U.uFg, 0)
    gl.uniform1i(U.uMask, 1)
    gl.uniform1i(U.uBg, 2)
    gl.uniform1i(U.uMode, c.bg === 'color' ? 1 : blurred ? 2 : img ? 3 : 0)
    gl.uniform3f(U.uColor, ...c.color)
    const edge = c.edgePx * scale
    gl.uniform2f(U.uEdge, edge / w, edge / h)
    // Bild füllt den Clip (wie „Füllen“): überstehender Teil wird mittig abgeschnitten
    let rect: [number, number, number, number] = [0, 0, 1, 1]
    if (c.image) {
      const ia = c.image.width / Math.max(1, c.image.height)
      const ca = w / h
      rect = ia > ca ? [(1 - ca / ia) / 2, 0, ca / ia, 1] : [0, (1 - ia / ca) / 2, 1, ia / ca]
    }
    gl.uniform4f(U.uBgRect, ...rect)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    // Einheiten freigeben (die Zwischenbilder werden gleich wieder Ziel)
    for (const unit of [2, 1, 0]) {
      gl.activeTexture(gl.TEXTURE0 + unit)
      gl.bindTexture(gl.TEXTURE_2D, null)
    }
    this.out = target
    this.drawQuad(dst.tex, t.x * W, t.y * H, fit.w * t.scale, fit.h * t.scale, t.rotation, t.opacity, 0, true)
  }

  /** Textur eines Hintergrund-Bilds (vormultipliert, bleibt, solange das Bild benutzt wird). */
  private imageTexture(bmp: ImageBitmap): WebGLTexture {
    const gl = this.gl
    let entry = this.imageTextures.get(bmp)
    if (!entry) {
      const tex = newTexture(gl)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bmp)
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
      entry = { tex, used: this.frameNo }
      this.imageTextures.set(bmp, entry)
    }
    entry.used = this.frameNo
    return entry.tex
  }

  /** Drei Zwischenbilder einer Größe (werden wiederverwendet, die ältesten Größen freigegeben). */
  private localSet(w: number, h: number): TargetSet {
    const key = `${w}x${h}`
    let set = this.localTargets.get(key)
    if (set) this.localTargets.delete(key)
    else set = [newTarget(this.gl, w, h), newTarget(this.gl, w, h), newTarget(this.gl, w, h)]
    this.localTargets.set(key, set)
    while (this.localTargets.size > LOCAL_TARGET_SIZES) {
      const [oldKey, old] = this.localTargets.entries().next().value!
      this.localTargets.delete(oldKey)
      for (const x of old) deleteTarget(this.gl, x)
    }
    return set
  }

  /** Drei Zwischenbilder in Ausgabegröße (neu bei geänderter Größe). */
  private canvasSet(): TargetSet {
    this.canvasTargets = this.sizedSet(this.canvasTargets)
    return this.canvasTargets
  }
  private sizedSet(set: TargetSet | null): TargetSet {
    const W = this.canvas.width
    const H = this.canvas.height
    if (set && set[0].w === W && set[0].h === H) return set
    for (const x of set ?? []) deleteTarget(this.gl, x)
    return [newTarget(this.gl, W, H), newTarget(this.gl, W, H), newTarget(this.gl, W, H)]
  }

  /**
   * Übergang: altes und neues Bild (je mit Lage und eigenen Effekten) in eigene Zwischenbilder
   * in Ausgabegröße zeichnen, im Übergangs-Shader mischen und das Ergebnis darüberblenden.
   * Shader fehlerhaft → harter Schnitt in der Mitte.
   */
  private drawTransition(l: TransitionLayer): void {
    const gl = this.gl
    const W = this.canvas.width
    const H = this.canvas.height
    this.transitionTargets = this.sizedSet(this.transitionTargets)
    const [ta, tb, tr] = this.transitionTargets
    const target = this.out
    for (const [layer, t] of [[l.from, ta], [l.to, tb]] as const) {
      this.out = { fb: t.fb, w: W, h: H }
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb)
      gl.viewport(0, 0, W, H)
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
      this.drawMedia(layer)
    }
    const ok = this.transitions.apply(l.use, ta, tb, tr, (Math.min(W, H) / 1080) * this.effectScale)
    this.out = target
    const result = ok ? tr : l.use.progress < 0.5 ? ta : tb
    this.drawQuad(result.tex, W / 2, H / 2, W, H, 0, 1, 0, true)
  }

  /** Rechteck mit Textur (vormultipliertes Alpha) an Mittelpunkt/Größe/Drehung in Pixeln des aktuellen Ziels. */
  private drawQuad(tex: WebGLTexture, cx: number, cy: number, w: number, h: number, rotation: number, opacity: number, split: number, flipY: boolean): void {
    const gl = this.gl
    const p = this.sprite
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.out.fb)
    gl.viewport(0, 0, this.out.w, this.out.h)
    gl.useProgram(p.program)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.uniform1f(p.uFlipY, flipY ? 1 : 0)
    gl.uniform2f(p.uCanvas, this.out.w, this.out.h)
    gl.uniform2f(p.uCenter, cx, cy)
    gl.uniform2f(p.uSize, w, h)
    gl.uniform1f(p.uRot, (rotation * Math.PI) / 180)
    gl.uniform1f(p.uOpacity, Math.min(1, opacity))
    gl.uniform1f(p.uPadX, split)
    gl.uniform1f(p.uSplit, split / w)
    gl.drawArrays(gl.TRIANGLES, 0, 6)
    gl.disable(gl.BLEND)
  }

  /**
   * Mehrere Ebenen übereinander: schwarzer Hintergrund, dann von unten nach oben.
   * Ohne Effekte wird direkt aufs Bild gezeichnet; mit Effekt-Clips in ein Zwischenbild,
   * auf das die Effekte wirken, und am Ende aufs Bild kopiert.
   */
  drawLayers(layers: readonly Layer[]): void {
    this.frameNo++
    const W = this.canvas.width
    const H = this.canvas.height
    const passes = layers.some((l) => isEffectPass(l) && l.effects.length > 0)
    if (!passes) {
      this.out = { fb: null, w: W, h: H }
      this.clear()
      for (const l of layers) {
        if (isMediaLayer(l)) this.drawMedia(l)
        else if (isTransitionLayer(l)) this.drawTransition(l)
        else if (!isEffectPass(l)) this.drawSprite(l)
      }
    } else {
      const gl = this.gl
      const set = this.canvasSet()
      let cur = set[0]
      this.out = { fb: cur.fb, w: W, h: H }
      gl.bindFramebuffer(gl.FRAMEBUFFER, cur.fb)
      gl.viewport(0, 0, W, H)
      gl.clearColor(0, 0, 0, 1)
      gl.clear(gl.COLOR_BUFFER_BIT)
      for (const l of layers) {
        if (isEffectPass(l)) {
          // aktuelles Bild nach vorn, die anderen beiden sind Arbeitsfläche
          cur = this.effects.apply(l.effects, [cur, ...(set.filter((t) => t !== cur) as [typeof cur, typeof cur])], (Math.min(W, H) / 1080) * this.effectScale)
          this.out = { fb: cur.fb, w: W, h: H }
        } else if (isMediaLayer(l)) this.drawMedia(l)
        else if (isTransitionLayer(l)) this.drawTransition(l)
        else this.drawSprite(l)
      }
      // fertiges Zwischenbild aufs sichtbare Bild kopieren
      this.out = { fb: null, w: W, h: H }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, W, H)
      gl.disable(gl.BLEND)
      gl.useProgram(this.copyProgram)
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, cur.tex)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    }
    // Texturen von Texten, die länger nicht mehr gezeichnet wurden, freigeben
    if (this.frameNo % 30 === 0) {
      for (const [src, e] of this.spriteTextures) {
        if (this.frameNo - e.used > SPRITE_TEXTURE_TTL) {
          this.gl.deleteTexture(e.tex)
          this.spriteTextures.delete(src)
        }
      }
      for (const [src, e] of this.imageTextures) {
        if (this.frameNo - e.used > SPRITE_TEXTURE_TTL) {
          this.gl.deleteTexture(e.tex)
          this.imageTextures.delete(src)
        }
      }
    }
  }

  /**
   * Wartet, bis die Grafikkarte wirklich fertig ist (für ehrliche Zeitmessungen).
   * gl.finish() allein wartet in Chromium nicht immer – das Auslesen eines Pixels schon.
   */
  finish(): void {
    const gl = this.gl
    gl.finish()
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.syncPixel)
  }
  private syncPixel = new Uint8Array(4)

  /** Grafikkarten-Kontext sofort freigeben (Browser erlauben nur wenige gleichzeitig). */
  dispose(): void {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
