import { choiceIndex, hexToRgb, type EffectParam } from '@shared/effects/effect-plugin'
import { transitionShaderSource, type TransitionManifest } from '@shared/effects/transition-plugin'
import { linkProgram, type Target } from './gl-effects'
import type { TransitionUse } from './transitions'
import effectVertSrc from './shaders/effect.vert.glsl?raw'

interface TransitionProgram {
  program: WebGLProgram
  u: Record<'uFrom' | 'uTo' | 'progress' | 'ratio' | 'uResolution' | 'uScale', WebGLUniformLocation | null>
  params: Array<{ param: EffectParam; loc: WebGLUniformLocation | null }>
}

/** Fehler beim Übersetzen von Übergangs-Shadern (ID → Meldung). Fehlerhafte Übergänge werden zum harten Schnitt. */
export const transitionShaderErrors = new Map<string, string>()

/** Führt Übergangs-Shader aus: zwei Bilder (vorher/nachher) → ein Bild. Programme werden behalten. */
export class TransitionPipeline {
  private programs = new Map<string, TransitionProgram | null>()

  constructor(private gl: WebGL2RenderingContext) {}

  program(m: TransitionManifest): TransitionProgram | null {
    const known = this.programs.get(m.id)
    if (known !== undefined) return known
    let prog: TransitionProgram | null = null
    try {
      const gl = this.gl
      const program = linkProgram(gl, effectVertSrc, transitionShaderSource(m))
      const u = (name: string): WebGLUniformLocation | null => gl.getUniformLocation(program, name)
      prog = {
        program,
        u: { uFrom: u('uFrom'), uTo: u('uTo'), progress: u('progress'), ratio: u('ratio'), uResolution: u('uResolution'), uScale: u('uScale') },
        params: m.params.map((p) => ({ param: p, loc: u(p.id) }))
      }
      transitionShaderErrors.delete(m.id)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      transitionShaderErrors.set(m.id, msg)
      console.error(`Übergang "${m.id}": ${msg}`)
      try {
        window.veyra?.log('warn', `Übergang "${m.id}" wird zum harten Schnitt – Shader-Fehler: ${msg}`)
      } catch {
        /* Log nicht erreichbar */
      }
    }
    this.programs.set(m.id, prog)
    return prog
  }

  /** Mischt `from` und `to` nach `out` (alle gleich groß). false = Shader fehlerhaft. */
  apply(use: TransitionUse, from: Target, to: Target, out: Target, scale: number): boolean {
    const prog = this.program(use.manifest)
    if (!prog) return false
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fb)
    gl.viewport(0, 0, out.w, out.h)
    gl.disable(gl.BLEND)
    gl.useProgram(prog.program)
    gl.uniform1i(prog.u.uFrom, 0)
    gl.uniform1i(prog.u.uTo, 1)
    gl.uniform1f(prog.u.progress, use.progress)
    gl.uniform1f(prog.u.ratio, out.w / out.h)
    gl.uniform2f(prog.u.uResolution, out.w, out.h)
    gl.uniform1f(prog.u.uScale, scale)
    for (const { param: p, loc } of prog.params) {
      const v = use.params[p.id]
      if (p.type === 'color') gl.uniform3f(loc, ...hexToRgb(String(v)))
      else if (p.type === 'toggle') gl.uniform1i(loc, v ? 1 : 0)
      else if (p.type === 'choice') gl.uniform1i(loc, choiceIndex(p, v))
      else gl.uniform1f(loc, Number(v))
    }
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, to.tex)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, from.tex)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    // Einheit 1 freigeben, damit `to` später wieder Ziel sein darf
    gl.activeTexture(gl.TEXTURE1)
    gl.bindTexture(gl.TEXTURE_2D, null)
    gl.activeTexture(gl.TEXTURE0)
    return true
  }
}
