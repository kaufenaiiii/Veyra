/**
 * Effekte als Plugins.
 *
 * Jeder Effekt ist ein Ordner `src/plugins/effects/<id>/` mit
 * - `manifest.json`: Name, Kategorie, Beschreibung, Parameter mit Standardwerten, Anzahl Durchläufe
 * - `effect.glsl`: eine GLSL-Funktion `vec4 effect(vec2 uv)` (GLSL ES 3.00).
 *
 * Der Kern stellt dem Shader zur Verfügung (siehe `effectShaderSource`):
 * - `getColor(uv)`: Farbe des Bilds an der Stelle uv (normale, nicht vormultiplizierte Farben),
 *   `texture(uTex, uv)`: dieselbe Farbe vormultipliziert (besser zum Mitteln, z. B. Weichzeichner);
 *   `getOriginal(uv)` / `uOriginal`: das Bild vor dem ersten Durchlauf dieses Effekts (z. B. Leuchten)
 * - `uResolution` (Bildgröße in Pixeln), `uScale` (Pixelmaßstab: 1 = 1080p-Bild; Pixelgrößen × uScale),
 *   `uTime` (Sekunden, läuft beim Teilen/Trimmen nahtlos weiter), `uDuration`, `uProgress` (0…1),
 *   `uPass` (Nummer des Durchlaufs bei "passes" > 1)
 * - `rand(vec3 p)`: Zufallszahl 0…1, fest für dieselben ganzzahligen Koordinaten (z. B. Pixel, Bildnummer)
 *   → Rauschen und Glitches sehen in Vorschau und Export gleich aus
 * - jeden Parameter als gleichnamige Uniform: Zahl → float (genau der angezeigte Wert),
 *   Farbe → vec3 (0…1), Schalter → bool, Auswahl → int (Nummer der gewählten Möglichkeit, ab 0),
 *   LUT-Datei → sampler3D + float `<id>Size` (Kantenlänge; ohne Datei eine neutrale LUT, die nichts verändert).
 * uv (0,0) = links unten, wie bei Shadertoy und gl-transitions.
 */
import type { EffectParamValue } from '../project/types'
import { tx } from '../i18n'

export const EFFECT_CATEGORIES = {
  farbe: tx('Farbe'),
  licht: tx('Licht'),
  unschaerfe: tx('Unschärfe'),
  stil: tx('Stil'),
  bewegung: tx('Bewegung'),
  verzerrung: tx('Verzerrung')
} as const
export type EffectCategory = keyof typeof EFFECT_CATEGORIES
export const CATEGORY_ORDER = Object.keys(EFFECT_CATEGORIES) as EffectCategory[]

interface ParamBase {
  /** Name der Uniform im Shader */
  id: string
  /** Anzeigename */
  name: string
  /** nur unter „Mehr“ sichtbar */
  advanced: boolean
}
export interface NumberParam extends ParamBase {
  type: 'number'
  min: number
  max: number
  step: number
  default: number
  /** z. B. "%", "px", "°" */
  unit: string
}
export interface ColorParam extends ParamBase {
  type: 'color'
  /** '#rrggbb' */
  default: string
}
export interface ToggleParam extends ParamBase {
  type: 'toggle'
  default: boolean
}
/** Farb-Nachschlagetabelle aus einer .cube-Datei (Wert = Dateipfad, '' = keine). */
export interface LutParam extends ParamBase {
  type: 'lut'
  default: ''
}
/**
 * Auswahl aus festen Möglichkeiten (z. B. Richtung). Gespeichert wird `value` (bleibt gültig, auch wenn
 * sich die Reihenfolge ändert), der Shader bekommt die Nummer der Möglichkeit (int, ab 0).
 */
export interface ChoiceParam extends ParamBase {
  type: 'choice'
  options: Array<{ value: string; label: string }>
  default: string
}
export type EffectParam = NumberParam | ColorParam | ToggleParam | LutParam | ChoiceParam

/** Nummer der gewählten Möglichkeit für den Shader (unbekannter Wert → Standard). */
export function choiceIndex(p: ChoiceParam, v: unknown): number {
  const i = p.options.findIndex((o) => o.value === v)
  return i >= 0 ? i : Math.max(0, p.options.findIndex((o) => o.value === p.default))
}

export interface EffectManifest {
  id: string
  name: string
  category: EffectCategory
  description: string
  /** Wie oft der Shader nacheinander läuft (z. B. 2 = waagrecht + senkrecht weichzeichnen) */
  passes: number
  params: EffectParam[]
  /** Standardlänge als Effekt-Clip in Sekunden */
  duration: number
  /** Inhalt von effect.glsl */
  shader: string
}

export type EffectRegistry = ReadonlyMap<string, EffectManifest>

/**
 * Diese Namen benutzt der Kern selbst oder GLSL – Parameter dürfen nicht so heißen
 * (häufige Fallen; alles Weitere meldet der Shader-Übersetzer beim Start im Log).
 */
export const RESERVED = new Set([
  'uTex', 'uOriginal', 'uResolution', 'uScale', 'uTime', 'uDuration', 'uProgress', 'uPass', 'vUv', 'outColor', 'effect', 'getColor', 'getOriginal', 'main',
  'rand', 'pcgHash',
  'in', 'out', 'inout', 'uniform', 'const', 'float', 'int', 'bool', 'vec2', 'vec3', 'vec4', 'mat2', 'mat3', 'mat4', 'if', 'else',
  'for', 'while', 'do', 'return', 'break', 'continue', 'discard', 'struct', 'true', 'false', 'void', 'precision', 'highp',
  'mediump', 'lowp', 'layout', 'flat', 'smooth', 'invariant', 'switch', 'case', 'default', 'input', 'output', 'filter',
  'sample', 'common', 'partition', 'active', 'sizeof', 'cast', 'namespace', 'using', 'half', 'fixed', 'long', 'short',
  'double', 'unsigned', 'enum', 'union', 'class', 'template', 'this', 'goto', 'inline', 'public', 'static', 'extern',
  'interface', 'external', 'attribute', 'varying', 'superp', 'uint', 'uvec2', 'uvec3', 'uvec4', 'ivec2', 'ivec3', 'ivec4', 'texture', 'mix', 'step', 'smoothstep',
  'length', 'distance', 'min', 'max', 'clamp', 'abs', 'sign', 'floor', 'ceil', 'fract', 'mod', 'pow', 'exp', 'log', 'sqrt',
  'sin', 'cos', 'tan', 'atan', 'dot', 'cross', 'normalize', 'reflect'
])
const MAX_PARAMS = 12
const COLOR_RE = /^#[0-9a-f]{6}$/i

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)

function readParam(raw: unknown, i: number, errors: string[], extraReserved: ReadonlySet<string>, allowLut: boolean): EffectParam | null {
  const at = `params[${i}]`
  if (!isObj(raw)) {
    errors.push(`${at}: kein Objekt`)
    return null
  }
  const id = raw['id']
  const name = raw['name']
  if (typeof id !== 'string' || !/^[a-z][a-zA-Z0-9]{0,30}$/.test(id) || RESERVED.has(id) || extraReserved.has(id)) {
    errors.push(`${at}: "id" muss mit a–z beginnen, nur Buchstaben/Ziffern enthalten und darf kein Kern-Name sein`)
    return null
  }
  if (typeof name !== 'string' || !name.trim()) errors.push(`${at} (${id}): "name" fehlt`)
  const base = { id, name: typeof name === 'string' ? name.trim() : id, advanced: raw['advanced'] === true }
  switch (raw['type']) {
    case 'number': {
      const min = num(raw['min'])
      const max = num(raw['max'])
      const def = num(raw['default'])
      if (min === null || max === null || def === null || !(min < max) || def < min || def > max) {
        errors.push(`${at} (${id}): "min" < "max" und "default" dazwischen nötig`)
        return null
      }
      const step = num(raw['step'])
      return { ...base, type: 'number', min, max, default: def, step: step && step > 0 ? step : (max - min) / 100, unit: typeof raw['unit'] === 'string' ? raw['unit'] : '' }
    }
    case 'color': {
      const def = raw['default']
      if (typeof def !== 'string' || !COLOR_RE.test(def)) {
        errors.push(`${at} (${id}): "default" muss eine Farbe wie "#ff0000" sein`)
        return null
      }
      return { ...base, type: 'color', default: def.toLowerCase() }
    }
    case 'toggle':
      return { ...base, type: 'toggle', default: raw['default'] === true }
    case 'lut':
      if (allowLut) return { ...base, type: 'lut', default: '' }
      errors.push(`${at} (${id}): "lut" gibt es hier nicht`)
      return null
    case 'choice': {
      const raw0 = raw['options']
      const options: Array<{ value: string; label: string }> = []
      if (Array.isArray(raw0)) {
        for (const o of raw0) {
          if (!isObj(o) || typeof o['value'] !== 'string' || !/^[a-z0-9-]{1,30}$/.test(o['value']) || typeof o['label'] !== 'string' || !o['label'].trim()) {
            errors.push(`${at} (${id}): jede Möglichkeit braucht "value" (a–z, 0–9, -) und "label"`)
            return null
          }
          if (options.some((x) => x.value === o['value'])) {
            errors.push(`${at} (${id}): Möglichkeit "${o['value']}" doppelt`)
            return null
          }
          options.push({ value: o['value'], label: o['label'].trim() })
        }
      }
      if (options.length < 2 || options.length > 12) {
        errors.push(`${at} (${id}): "options" braucht 2 bis 12 Möglichkeiten`)
        return null
      }
      const def = raw['default']
      if (typeof def !== 'string' || !options.some((o) => o.value === def)) {
        errors.push(`${at} (${id}): "default" muss einer der Werte aus "options" sein`)
        return null
      }
      return { ...base, type: 'choice', options, default: def }
    }
    default:
      errors.push(`${at} (${id}): "type" muss "number", "color", "toggle", "choice" oder "lut" sein`)
      return null
  }
}

/**
 * Liest die Parameterliste eines Plugin-Manifests (auch für Übergänge). Fehler landen in `errors`.
 * `extraReserved`: weitere Namen, die das Plugin-System selbst benutzt.
 */
export function readParamList(rawParams: unknown, errors: string[], extraReserved: ReadonlySet<string>, allowLut: boolean): EffectParam[] {
  const params: EffectParam[] = []
  const list = rawParams ?? []
  if (!Array.isArray(list)) {
    errors.push('"params" muss eine Liste sein')
    return params
  }
  if (list.length > MAX_PARAMS) errors.push(`höchstens ${MAX_PARAMS} Parameter`)
  list.forEach((p, i) => {
    const param = readParam(p, i, errors, extraReserved, allowLut)
    if (!param) return
    if (params.some((q) => q.id === param.id)) errors.push(`Parameter "${param.id}" doppelt`)
    else params.push(param)
  })
  // LUT-Parameter bekommen zusätzlich die Uniform „<id>Size“
  for (const p of params) {
    if (p.type === 'lut' && params.some((q) => q.id === `${p.id}Size`)) errors.push(`Parameter "${p.id}Size" ist für die LUT „${p.id}“ reserviert`)
  }
  return params
}

/** GLSL-Uniforms für die Parameter eines Plugins. */
export function paramUniforms(params: readonly EffectParam[]): string {
  return params
    .map((p) =>
      p.type === 'lut'
        ? `uniform highp sampler3D ${p.id};\nuniform float ${p.id}Size;`
        : `uniform ${p.type === 'number' ? 'float' : p.type === 'color' ? 'vec3' : p.type === 'choice' ? 'int' : 'bool'} ${p.id};`
    )
    .join('\n')
}

/** Zufallszahl für Shader (PCG-Hash nach Jarzynski & Olano 2020): fest für dieselben ganzzahligen Koordinaten. */
export const SHADER_RAND = `uint pcgHash(uint v) {
  uint s = v * 747796405u + 2891336453u;
  uint w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
float rand(vec3 p) {
  uvec3 q = uvec3(ivec3(floor(p)));
  return float(pcgHash(q.x + pcgHash(q.y + pcgHash(q.z)))) / 4294967295.0;
}`

/**
 * Liest eine manifest.json samt Shader. Fehlerhafte Effekte werden abgelehnt (manifest = null) –
 * die Fehler stehen in `errors` und landen im Log.
 */
export function parseEffectManifest(raw: unknown, shader: string | undefined, folder?: string): { manifest: EffectManifest | null; errors: string[] } {
  const errors: string[] = []
  if (!isObj(raw)) return { manifest: null, errors: ['manifest.json ist kein Objekt'] }
  const id = raw['id']
  const name = raw['name']
  const category = raw['category']
  if (typeof id !== 'string' || !/^[a-z0-9-]+$/.test(id)) errors.push('"id" fehlt oder enthält mehr als a–z, 0–9 und -')
  else if (folder !== undefined && folder !== id) errors.push(`"id" (${id}) muss wie der Ordner heißen (${folder})`)
  if (typeof name !== 'string' || !name.trim()) errors.push('"name" fehlt')
  if (typeof category !== 'string' || !(category in EFFECT_CATEGORIES)) errors.push(`"category" muss eine von ${CATEGORY_ORDER.join(', ')} sein`)
  const params = readParamList(raw['params'], errors, new Set(), true)
  const passes = raw['passes'] ?? 1
  if (!Number.isInteger(passes) || (passes as number) < 1 || (passes as number) > 4) errors.push('"passes" muss 1 bis 4 sein')
  if (typeof shader !== 'string' || !/vec4\s+effect\s*\(\s*vec2\s+\w+\s*\)/.test(shader)) errors.push('effect.glsl fehlt oder enthält keine Funktion "vec4 effect(vec2 uv)"')
  const d = num(raw['duration'])
  if (errors.length) return { manifest: null, errors }
  return {
    manifest: {
      id: id as string,
      name: (name as string).trim(),
      category: category as EffectCategory,
      description: typeof raw['description'] === 'string' ? raw['description'] : '',
      passes: passes as number,
      params,
      duration: d !== null && d >= 0.1 && d <= 600 ? d : 3,
      shader: shader as string
    },
    errors
  }
}

/**
 * Baut das Verzeichnis aller Effekte aus [Pfad, Inhalt]-Paaren der Manifeste
 * (Pfad …/<ordner>/manifest.json) und den Shadern je Ordner.
 */
export function buildEffectRegistry(
  manifests: readonly [string, unknown][],
  shaders: ReadonlyMap<string, string>
): { registry: Map<string, EffectManifest>; errors: string[] } {
  const registry = new Map<string, EffectManifest>()
  const errors: string[] = []
  for (const [path, raw] of [...manifests].sort(([a], [b]) => a.localeCompare(b))) {
    const folder = folderOf(path)
    const { manifest, errors: errs } = parseEffectManifest(raw, shaders.get(folder), folder)
    for (const e of errs) errors.push(`Effekt "${folder}": ${e}`)
    if (!manifest) continue
    if (registry.has(manifest.id)) errors.push(`Effekt "${manifest.id}" doppelt`)
    else registry.set(manifest.id, manifest)
  }
  return { registry, errors }
}

/** Ordnername aus einem Pfad …/<ordner>/<datei> */
export function folderOf(path: string): string {
  return path.replace(/\\/g, '/').split('/').slice(-2)[0]
}

// ---------------------------------------------------------------- Werte

/** Alle Parameter mit gültigen Werten: fehlende/kaputte → Standard, Zahlen begrenzt. */
export function resolveParams(m: { readonly params: readonly EffectParam[] }, values: Readonly<Record<string, EffectParamValue>>): Record<string, EffectParamValue> {
  const out: Record<string, EffectParamValue> = {}
  for (const p of m.params) out[p.id] = sanitizeParam(p, values[p.id])
  return out
}

export function sanitizeParam(p: EffectParam, v: unknown): EffectParamValue {
  switch (p.type) {
    case 'number':
      return typeof v === 'number' && Number.isFinite(v) ? Math.min(p.max, Math.max(p.min, v)) : p.default
    case 'color':
      return typeof v === 'string' && COLOR_RE.test(v) ? v.toLowerCase() : p.default
    case 'toggle':
      return typeof v === 'boolean' ? v : p.default
    case 'lut':
      return typeof v === 'string' && v.length <= 1000 ? v : ''
    case 'choice':
      return typeof v === 'string' && p.options.some((o) => o.value === v) ? v : p.default
  }
}

/** Standardwerte eines Effekts. */
export function defaultParams(m: { readonly params: readonly EffectParam[] }): Record<string, EffectParamValue> {
  return resolveParams(m, {})
}

/** '#rrggbb' → [r, g, b] als 0…1 */
export function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

/** Effekte nach Kategorie (feste Reihenfolge) und Name sortiert. */
export function sortedEffects(reg: EffectRegistry): EffectManifest[] {
  return [...reg.values()].sort(
    (a, b) => CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) || a.name.localeCompare(b.name, 'de')
  )
}

// ---------------------------------------------------------------- Shader

/**
 * Kompletter Fragment-Shader eines Effekts: Kopf vom Kern + effect.glsl + main().
 * `#line 1` sorgt dafür, dass Fehlermeldungen die Zeile in effect.glsl nennen.
 */
export function effectShaderSource(m: EffectManifest): string {
  const uniforms = paramUniforms(m.params)
  return `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform sampler2D uOriginal;
uniform vec2 uResolution;
uniform float uScale;
uniform float uTime;
uniform float uDuration;
uniform float uProgress;
uniform int uPass;
${uniforms}
vec4 getColor(vec2 uv) {
  vec4 c = texture(uTex, uv);
  return c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : vec4(0.0);
}
vec4 getOriginal(vec2 uv) {
  vec4 c = texture(uOriginal, uv);
  return c.a > 0.0 ? vec4(c.rgb / c.a, c.a) : vec4(0.0);
}
${SHADER_RAND}
#line 1
${m.shader}
void main() {
  vec4 c = clamp(effect(vUv), 0.0, 1.0);
  outColor = vec4(c.rgb * c.a, c.a);
}
`
}
