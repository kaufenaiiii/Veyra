import { identityCube, type CubeLut } from '@shared/effects/cube-lut'
import { choiceIndex, effectShaderSource, hexToRgb, type EffectManifest, type EffectParam } from '@shared/effects/effect-plugin'
import type { EffectUse } from './effects'
import { lutFor } from './lut-cache'
import effectVertSrc from './shaders/effect.vert.glsl?raw'

/** Zwischenbild auf der Grafikkarte (Textur + Framebuffer), Inhalt „unten zuerst“ (GL-Richtung). */
export interface Target {
  fb: WebGLFramebuffer
  tex: WebGLTexture
  w: number
  h: number
}

interface EffectProgram {
  program: WebGLProgram
  passes: number
  uniforms: Record<string, WebGLUniformLocation | null>
  params: Array<{ param: EffectParam; id: string; type: EffectParam['type']; loc: WebGLUniformLocation | null; sizeLoc: WebGLUniformLocation | null }>
}

/** Drei gleich große Zwischenbilder: eins hält das Bild, zwei sind Arbeitsfläche. */
export type TargetSet = [Target, Target, Target]

/** So viele LUT-Texturen bleiben auf der Grafikkarte. */
const LUT_TEXTURES = 8

/** Fehler beim Übersetzen von Effekt-Shadern (Effekt-ID → Meldung). Fehlerhafte Effekte werden übersprungen. */
export const effectShaderErrors = new Map<string, string>()

/**
 * Führt Effekt-Shader nacheinander auf einem Zwischenbild aus. Jeder Effekt liest das Bild vor
 * seinem ersten Durchlauf zusätzlich als `uOriginal`; die Durchläufe wechseln zwischen den beiden
 * anderen Zielen (nie in das Bild schreiben, aus dem gerade gelesen wird).
 * Programme werden beim ersten Gebrauch übersetzt und behalten.
 */
export class EffectPipeline {
  private programs = new Map<string, EffectProgram | null>()
  private lutTextures = new Map<CubeLut, WebGLTexture>()
  private identity: { lut: CubeLut; tex: WebGLTexture } | null = null

  constructor(private gl: WebGL2RenderingContext) {}

  /** Programm eines Effekts (null = Shader fehlerhaft, Meldung in `effectShaderErrors`). */
  program(m: EffectManifest): EffectProgram | null {
    const known = this.programs.get(m.id)
    if (known !== undefined) return known
    let prog: EffectProgram | null = null
    try {
      const gl = this.gl
      const program = linkProgram(gl, effectVertSrc, effectShaderSource(m))
      const u = (name: string): WebGLUniformLocation | null => gl.getUniformLocation(program, name)
      prog = {
        program,
        passes: m.passes,
        uniforms: {
          uTex: u('uTex'),
          uOriginal: u('uOriginal'),
          uResolution: u('uResolution'),
          uScale: u('uScale'),
          uTime: u('uTime'),
          uDuration: u('uDuration'),
          uProgress: u('uProgress'),
          uPass: u('uPass')
        },
        params: m.params.map((p) => ({ param: p, id: p.id, type: p.type, loc: u(p.id), sizeLoc: p.type === 'lut' ? u(`${p.id}Size`) : null }))
      }
      effectShaderErrors.delete(m.id)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      effectShaderErrors.set(m.id, msg)
      console.error(`Effekt "${m.id}": ${msg}`)
      try {
        window.veyra?.log('warn', `Effekt "${m.id}" übersprungen – Shader-Fehler: ${msg}`)
      } catch {
        /* Log nicht erreichbar – Fehler steht in der Konsole */
      }
    }
    this.programs.set(m.id, prog)
    return prog
  }

  /**
   * Wendet die Effekte der Reihe nach an. Das Bild liegt in `set[0]`, die anderen beiden sind
   * Arbeitsfläche gleicher Größe. `scale` = Pixelmaßstab (1 = 1080p-Bild).
   * Liefert das Ziel mit dem Ergebnis (eins der drei).
   */
  apply(uses: readonly EffectUse[], set: TargetSet, scale: number): Target {
    const gl = this.gl
    let cur = set[0]
    gl.disable(gl.BLEND)
    for (const use of uses) {
      const prog = this.program(use.manifest)
      if (!prog) continue
      gl.useProgram(prog.program)
      const U = prog.uniforms
      gl.uniform1i(U.uTex, 0)
      gl.uniform1i(U.uOriginal, 1)
      gl.uniform1f(U.uScale, scale)
      gl.uniform1f(U.uTime, use.time)
      gl.uniform1f(U.uDuration, use.duration)
      gl.uniform1f(U.uProgress, use.progress)
      let unit = 2
      for (const p of prog.params) {
        const v = use.params[p.id]
        if (p.type === 'color') gl.uniform3f(p.loc, ...hexToRgb(String(v)))
        else if (p.type === 'toggle') gl.uniform1i(p.loc, v ? 1 : 0)
        else if (p.param.type === 'choice') gl.uniform1i(p.loc, choiceIndex(p.param, v))
        else if (p.type === 'lut') {
          const { tex, size } = this.lutTexture(String(v ?? ''))
          gl.activeTexture(gl.TEXTURE0 + unit)
          gl.bindTexture(gl.TEXTURE_3D, tex)
          gl.uniform1i(p.loc, unit)
          gl.uniform1f(p.sizeLoc, size)
          unit++
        } else gl.uniform1f(p.loc, Number(v))
      }
      const original = cur
      const work = set.filter((t) => t !== original)
      gl.activeTexture(gl.TEXTURE1)
      gl.bindTexture(gl.TEXTURE_2D, original.tex)
      let src = original
      for (let pass = 0; pass < prog.passes; pass++) {
        const dst = work[pass % 2]
        gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fb)
        gl.viewport(0, 0, dst.w, dst.h)
        gl.uniform2f(U.uResolution, dst.w, dst.h)
        gl.uniform1i(U.uPass, pass)
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, src.tex)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        src = dst
      }
      cur = src
    }
    // Einheit 1 freigeben, damit das Original später als Ziel benutzt werden darf
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.activeTexture(gl.TEXTURE0)
    return cur
  }

  /** 3D-Textur einer LUT-Datei (noch nicht geladen/fehlerhaft → neutrale LUT). */
  private lutTexture(path: string): { tex: WebGLTexture; size: number } {
    const lut = lutFor(path)
    if (!lut) {
      if (!this.identity) {
        const id = identityCube(2)
        this.identity = { lut: id, tex: this.upload3d(id) }
      }
      return { tex: this.identity.tex, size: 2 }
    }
    let tex = this.lutTextures.get(lut)
    if (tex) this.lutTextures.delete(lut)
    else tex = this.upload3d(lut)
    this.lutTextures.set(lut, tex) // zuletzt benutzt ans Ende
    while (this.lutTextures.size > LUT_TEXTURES) {
      const [old, oldTex] = this.lutTextures.entries().next().value!
      this.lutTextures.delete(old)
      this.gl.deleteTexture(oldTex)
    }
    return { tex, size: lut.size }
  }

  private upload3d(lut: CubeLut): WebGLTexture {
    const gl = this.gl
    const tex = gl.createTexture()!
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_3D, tex)
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE)
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB16F, lut.size, lut.size, lut.size, 0, gl.RGB, gl.FLOAT, lut.data)
    gl.bindTexture(gl.TEXTURE_3D, null)
    return tex
  }
}

export function newTarget(gl: WebGL2RenderingContext, w: number, h: number): Target {
  const tex = newTexture(gl)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
  const fb = gl.createFramebuffer()!
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  return { fb, tex, w, h }
}

export function deleteTarget(gl: WebGL2RenderingContext, t: Target): void {
  gl.deleteFramebuffer(t.fb)
  gl.deleteTexture(t.tex)
}

export function newTexture(gl: WebGL2RenderingContext): WebGLTexture {
  const tex = gl.createTexture()!
  gl.bindTexture(gl.TEXTURE_2D, tex)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  return tex
}

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type)!
  gl.shaderSource(sh, src)
  gl.compileShader(sh)
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh)
    gl.deleteShader(sh)
    throw new Error(`Shader-Fehler: ${log}`)
  }
  return sh
}

export function linkProgram(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram()!
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vs))
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, fs))
  gl.linkProgram(p)
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Programm-Fehler: ${gl.getProgramInfoLog(p)}`)
  return p
}
