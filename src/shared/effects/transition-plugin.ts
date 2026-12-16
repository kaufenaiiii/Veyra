/**
 * Übergänge als Plugins.
 *
 * Jeder Übergang ist ein Ordner `src/plugins/transitions/<id>/` mit
 * - `manifest.json`: Name, Kategorie, Beschreibung, Standardlänge (`duration`, Sekunden), Parameter
 *   (wie bei Effekten: number/color/toggle)
 * - `transition.glsl`: eine GLSL-Funktion `vec4 transition(vec2 uv)` (GLSL ES 3.00).
 *
 * Der Kopf ist bewusst wie bei gl-transitions (MIT) aufgebaut, damit sich solche Übergänge leicht
 * übernehmen lassen: `getFromColor(uv)` (Bild vor dem Schnitt), `getToColor(uv)` (Bild danach),
 * `progress` (0…1), `ratio` (Breite/Höhe). Dazu wie bei Effekten `uResolution`, `uScale`, `rand(vec3)`
 * und eine Uniform je Parameter. Farben sind normal (nicht vormultipliziert); an durchsichtigen Stellen
 * liefert die eine Seite die Farbe der anderen mit Deckkraft 0 → Mischen ergibt keine dunklen Ränder.
 * uv (0,0) = links unten.
 */
import type { EffectParam } from './effect-plugin'
import { paramUniforms, readParamList, SHADER_RAND } from './effect-plugin'
import { tx } from '../i18n'

export const TRANSITION_CATEGORIES = {
  einfach: tx('Einfach'),
  wischen: tx('Wischen & Schieben'),
  zoom: tx('Zoom & Drehen'),
  form: tx('Formen'),
  effekt: tx('Effekte')
} as const
export type TransitionCategory = keyof typeof TRANSITION_CATEGORIES
export const TRANSITION_CATEGORY_ORDER = Object.keys(TRANSITION_CATEGORIES) as TransitionCategory[]

export interface TransitionManifest {
  id: string
  name: string
  category: TransitionCategory
  description: string
  params: EffectParam[]
  /** Standardlänge in Sekunden */
  duration: number
  /** Inhalt von transition.glsl */
  shader: string
}

export type TransitionRegistry = ReadonlyMap<string, TransitionManifest>

/** Namen aus dem Kopf des Übergangs-Shaders – Parameter dürfen nicht so heißen. */
const TRANSITION_RESERVED = new Set(['uFrom', 'uTo', 'progress', 'ratio', 'getFromColor', 'getToColor', 'transition'])

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

export function parseTransitionManifest(raw: unknown, shader: string | undefined, folder?: string): { manifest: TransitionManifest | null; errors: string[] } {
  const errors: string[] = []
  if (!isObj(raw)) return { manifest: null, errors: ['manifest.json ist kein Objekt'] }
  const id = raw['id']
  const name = raw['name']
  const category = raw['category']
  if (typeof id !== 'string' || !/^[a-z0-9-]+$/.test(id)) errors.push('"id" fehlt oder enthält mehr als a–z, 0–9 und -')
  else if (folder !== undefined && folder !== id) errors.push(`"id" (${id}) muss wie der Ordner heißen (${folder})`)
  if (typeof name !== 'string' || !name.trim()) errors.push('"name" fehlt')
  if (typeof category !== 'string' || !(category in TRANSITION_CATEGORIES)) errors.push(`"category" muss eine von ${TRANSITION_CATEGORY_ORDER.join(', ')} sein`)
  const params = readParamList(raw['params'], errors, TRANSITION_RESERVED, false)
  if (typeof shader !== 'string' || !/vec4\s+transition\s*\(\s*vec2\s+\w+\s*\)/.test(shader)) errors.push('transition.glsl fehlt oder enthält keine Funktion "vec4 transition(vec2 uv)"')
  const d = raw['duration']
  if (errors.length) return { manifest: null, errors }
  return {
    manifest: {
      id: id as string,
      name: (name as string).trim(),
      category: category as TransitionCategory,
      description: typeof raw['description'] === 'string' ? raw['description'] : '',
      params,
      duration: typeof d === 'number' && d >= 0.1 && d <= 5 ? d : 0.5,
      shader: shader as string
    },
    errors
  }
}

/** Verzeichnis aller Übergänge aus [Pfad, Inhalt]-Paaren der Manifeste und den Shadern je Ordner. */
export function buildTransitionRegistry(
  manifests: readonly [string, unknown][],
  shaders: ReadonlyMap<string, string>,
  folderOf: (path: string) => string
): { registry: Map<string, TransitionManifest>; errors: string[] } {
  const registry = new Map<string, TransitionManifest>()
  const errors: string[] = []
  for (const [path, raw] of [...manifests].sort(([a], [b]) => a.localeCompare(b))) {
    const folder = folderOf(path)
    const { manifest, errors: errs } = parseTransitionManifest(raw, shaders.get(folder), folder)
    for (const e of errs) errors.push(`Übergang "${folder}": ${e}`)
    if (manifest) registry.set(manifest.id, manifest)
  }
  return { registry, errors }
}

/** Nach Kategorie (feste Reihenfolge) und Name sortiert. */
export function sortedTransitions(reg: TransitionRegistry): TransitionManifest[] {
  return [...reg.values()].sort(
    (a, b) => TRANSITION_CATEGORY_ORDER.indexOf(a.category) - TRANSITION_CATEGORY_ORDER.indexOf(b.category) || a.name.localeCompare(b.name, 'de')
  )
}

/** Kompletter Fragment-Shader eines Übergangs: Kopf + transition.glsl + main(). */
export function transitionShaderSource(m: TransitionManifest): string {
  return `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uFrom;
uniform sampler2D uTo;
uniform float progress;
uniform float ratio;
uniform vec2 uResolution;
uniform float uScale;
${paramUniforms(m.params)}
vec4 getFromColor(vec2 uv) {
  vec4 a = texture(uFrom, uv);
  if (a.a > 0.0) return vec4(a.rgb / a.a, a.a);
  vec4 b = texture(uTo, uv);
  return vec4(b.a > 0.0 ? b.rgb / b.a : vec3(0.0), 0.0);
}
vec4 getToColor(vec2 uv) {
  vec4 b = texture(uTo, uv);
  if (b.a > 0.0) return vec4(b.rgb / b.a, b.a);
  vec4 a = texture(uFrom, uv);
  return vec4(a.a > 0.0 ? a.rgb / a.a : vec3(0.0), 0.0);
}
${SHADER_RAND}
#line 1
${m.shader}
void main() {
  vec4 c = clamp(transition(vUv), 0.0, 1.0);
  outColor = vec4(c.rgb * c.a, c.a);
}
`
}
