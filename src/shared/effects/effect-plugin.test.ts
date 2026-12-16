import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildEffectRegistry, choiceIndex, defaultParams, effectShaderSource, hexToRgb, parseEffectManifest, resolveParams, sortedEffects, type ChoiceParam } from './effect-plugin'

const PLUGIN_DIR = resolve(import.meta.dirname, '../../plugins/effects')
const folders = readdirSync(PLUGIN_DIR, { withFileTypes: true }).filter((d) => d.isDirectory())
const manifests = folders.map((d): [string, unknown] => {
  const path = join(PLUGIN_DIR, d.name, 'manifest.json')
  return [path, JSON.parse(readFileSync(path, 'utf8'))]
})
const shaders = new Map(
  folders.filter((d) => existsSync(join(PLUGIN_DIR, d.name, 'effect.glsl'))).map((d) => [d.name, readFileSync(join(PLUGIN_DIR, d.name, 'effect.glsl'), 'utf8')])
)
const { registry: reg, errors } = buildEffectRegistry(manifests, shaders)

const SHADER = 'vec4 effect(vec2 uv) { return getColor(uv); }'
const ok = (over: Record<string, unknown> = {}): Record<string, unknown> => ({ id: 'test', name: 'Test', category: 'farbe', ...over })

describe('Effekt-Plugins', () => {
  it('alle mitgelieferten Effekte sind gültig', () => {
    expect(errors).toEqual([])
    expect(reg.size).toBe(folders.length)
    for (const id of ['grayscale', 'vignette', 'blur']) expect(reg.has(id), id).toBe(true)
    expect(reg.get('blur')!.passes).toBe(2)
    // Standardwerte liegen im erlaubten Bereich
    for (const m of reg.values()) expect(resolveParams(m, {})).toEqual(defaultParams(m))
  })

  it('lehnt kaputte Effekte mit verständlichen Fehlern ab', () => {
    const bad = parseEffectManifest({ id: 'Böse', category: 'quatsch', passes: 9, params: [{ id: 'uTex', type: 'number' }, { id: 'x', name: 'X', type: 'number', min: 5, max: 1, default: 3 }, { id: 'c', name: 'C', type: 'color', default: 'rot' }, { id: 'sample', name: 'S', type: 'toggle' }, { id: 'k', name: 'K', type: 'liste' }] }, undefined, 'boese')
    expect(bad.manifest).toBeNull()
    const msg = bad.errors.join('\n')
    expect(msg).toMatch(/"id"/)
    expect(msg).toMatch(/"name" fehlt/)
    expect(msg).toMatch(/"category"/)
    expect(msg).toMatch(/"passes"/)
    expect(msg).toMatch(/params\[0\].*Kern-Name/)
    expect(msg).toMatch(/params\[1\] \(x\).*"min" < "max"/)
    expect(msg).toMatch(/params\[2\] \(c\).*Farbe/)
    expect(msg).toMatch(/params\[3\].*Kern-Name/)
    expect(msg).toMatch(/params\[4\] \(k\).*"type"/)
    expect(msg).toMatch(/effect\.glsl fehlt/)
    // Ordnername muss zur id passen, Parameter nicht doppelt, Shader braucht effect()
    expect(parseEffectManifest(ok(), SHADER, 'anders').manifest).toBeNull()
    expect(parseEffectManifest(ok({ params: [{ id: 'a', name: 'A', type: 'toggle' }, { id: 'a', name: 'A', type: 'toggle' }] }), SHADER).errors[0]).toMatch(/doppelt/)
    expect(parseEffectManifest(ok(), 'void main() {}').errors[0]).toMatch(/vec4 effect/)
    // doppelte id in zwei Ordnern
    const twice = buildEffectRegistry([['a/test/manifest.json', ok()], ['b/test/manifest.json', ok()]], new Map([['test', SHADER]]))
    expect(twice.registry.size).toBe(1)
    expect(twice.errors[0]).toMatch(/doppelt/)
  })

  it('Parameterwerte: fehlend → Standard, Zahlen begrenzt, Farben geprüft', () => {
    const v = reg.get('vignette')!
    expect(resolveParams(v, { amount: 250, size: 'groß', color: '#FF0000', fremd: 1 })).toEqual({ amount: 100, size: 50, softness: 60, color: '#ff0000' })
    expect(resolveParams(v, { color: 'rot' })['color']).toBe('#000000')
    expect(hexToRgb('#ff8000')).toEqual([1, 128 / 255, 0])
  })

  it('Auswahl-Parameter: Möglichkeiten geprüft, gespeichert wird der Wert, der Shader bekommt die Nummer', () => {
    const dir = { id: 'dir', name: 'Richtung', type: 'choice', default: 'up', options: [{ value: 'left', label: 'Links' }, { value: 'up', label: 'Oben' }] }
    const r = parseEffectManifest(ok({ params: [dir] }), SHADER)
    expect(r.errors).toEqual([])
    const m = r.manifest!
    const p = m.params[0] as ChoiceParam
    expect(defaultParams(m)).toEqual({ dir: 'up' })
    expect(resolveParams(m, { dir: 'left' })).toEqual({ dir: 'left' })
    expect(resolveParams(m, { dir: 'quer' })).toEqual({ dir: 'up' })
    expect(choiceIndex(p, 'left')).toBe(0)
    expect(choiceIndex(p, 'up')).toBe(1)
    expect(choiceIndex(p, 'unbekannt')).toBe(1)
    expect(effectShaderSource(m)).toMatch(/uniform int dir;/)
    const bad = (o: Record<string, unknown>): string => parseEffectManifest(ok({ params: [{ ...dir, ...o }] }), SHADER).errors.join('\n')
    expect(bad({ options: [{ value: 'a', label: 'A' }] })).toMatch(/2 bis 12/)
    expect(bad({ default: 'quer' })).toMatch(/"default"/)
    expect(bad({ options: [{ value: 'a', label: 'A' }, { value: 'a', label: 'B' }], default: 'a' })).toMatch(/doppelt/)
    expect(bad({ options: [{ value: 'A B', label: 'A' }, { value: 'b', label: 'B' }], default: 'b' })).toMatch(/value/)
  })

  it('Shader-Quelltext: Kopf mit Uniforms je Parameter, Zeilennummern ab effect.glsl', () => {
    const src = effectShaderSource(reg.get('vignette')!)
    expect(src.startsWith('#version 300 es')).toBe(true)
    expect(src).toMatch(/uniform float amount;/)
    expect(src).toMatch(/uniform vec3 color;/)
    expect(src).toMatch(/#line 1\n\/\/ Vignette/)
    expect(src).toMatch(/void main\(\)/)
    const toggle = parseEffectManifest(ok({ params: [{ id: 'flip', name: 'Spiegeln', type: 'toggle', default: true }] }), SHADER).manifest!
    expect(effectShaderSource(toggle)).toMatch(/uniform bool flip;/)
    expect(defaultParams(toggle)).toEqual({ flip: true })
  })

  it('Sortierung: nach Kategorie, dann Name', () => {
    const order = sortedEffects(reg).map((m) => m.category)
    expect(order.indexOf('farbe')).toBeLessThan(order.indexOf('unschaerfe'))
    expect(order.indexOf('licht')).toBeLessThan(order.indexOf('unschaerfe'))
  })
})
