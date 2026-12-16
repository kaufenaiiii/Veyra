import { sourceLength } from './project/speed'
import { CUTOUT_BGS, CUTOUT_MODELS, type Clip, type Cutout, type CutoutBg, type CutoutModel, type MediaClip, type MediaItem, type Project } from './project/types'
import { tx } from './i18n'

/**
 * Hintergrund entfernen (Freistellen): KI-Modelle, Format des Zwischenspeichers und Bereichs-Rechnung.
 *
 * - Modelle werden erst beim ersten Gebrauch in der App heruntergeladen – feste Adresse (fester
 *   Versionsstand) und feste SHA-256-Prüfsumme, wie bei der Spracherkennung.
 * - Ergebnis je Datei und Modell: Masken-Videos (Graustufen, weiß = Vordergrund) nur für die Stellen,
 *   die Clips wirklich zeigen (+ kleiner Rand), in Stücken von höchstens einer Minute. Ein Verzeichnis
 *   (`MatteIndex`) sagt, welche Stelle der Datei in welchem Stück liegt.
 * - Masken haben höchstens 30 Bilder pro Sekunde (bei 60-fps-Videos gilt eine Maske für zwei Bilder).
 */

/** Ein KI-Netz (ONNX), fest: Eingabe RGB als [1, 3, h, w] float32, Ausgabe [1, 1, h, w]. */
export interface MatteNet {
  /** Dateiname im Modell-Ordner */
  file: string
  url: string
  sha256: string
  size: number
  w: number
  h: number
  input: string
  output: string
  /** Normalisierung: (Wert/255 − mean) / std je Farbkanal */
  mean: readonly [number, number, number]
  std: readonly [number, number, number]
  /** Ausgabe ist noch keine Deckkraft (0…1), sondern braucht eine Sigmoid-Kurve */
  sigmoid: boolean
}

export interface MatteModel {
  id: CutoutModel
  name: string
  detail: string
  /** Tempo-Angabe für die Auswahl */
  speed: string
  license: string
  /** Querformat (Standard) und – falls vorhanden – eigenes Netz für Hochkant-Videos */
  landscape: MatteNet
  portrait?: MatteNet
}

const LP = 'https://huggingface.co/Longpipe/longpipe/resolve/521aefefe13e238aeb8bab0916e6dfe2456bbdd1/onnx/large'
const BR = 'https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/resolve/de15b22ba131738a16dff04aab8bdf8dc32e3ac1/onnx'
const ZERO = [0, 0, 0] as const
const ONE = [1, 1, 1] as const

export const MATTE_MODELS: readonly MatteModel[] = [
  {
    id: 'person',
    name: tx('Personen'),
    detail: tx('Für Menschen (Facecam, Vlog). Schnell, ruhige Kanten.'),
    speed: tx('1 Minute Video ≈ 15 s'),
    license: 'Longpipe matting „large“ (MIT)',
    landscape: {
      file: 'longpipe-l-landscape-521aefe.onnx',
      url: `${LP}/matting_landscape.onnx`,
      sha256: '2dab0b195cd712477a1549d38465e28dcca4ad05efe407c9406f08caa6c6e4da',
      size: 14_209_298,
      w: 640,
      h: 400,
      input: 'rgb',
      output: 'alpha',
      mean: ZERO,
      std: ONE,
      sigmoid: false
    },
    portrait: {
      file: 'longpipe-l-portrait-521aefe.onnx',
      url: `${LP}/matting_portrait.onnx`,
      sha256: 'c3333f3740bcbfc8054aec5919ee9d2388dea188c13b4a507b4d75e722af347b',
      size: 14_209_298,
      w: 400,
      h: 640,
      input: 'rgb',
      output: 'alpha',
      mean: ZERO,
      std: ONE,
      sigmoid: false
    }
  },
  {
    id: 'all',
    name: tx('Alles'),
    detail: tx('Für alles Auffällige: auch Tiere, Gegenstände, Spielfiguren. Genauer, aber langsam.'),
    speed: tx('1 Minute Video ≈ 6 min'),
    license: 'BiRefNet lite (MIT)',
    landscape: {
      file: 'birefnet-lite-fp16-de15b22.onnx',
      url: `${BR}/model_fp16.onnx`,
      sha256: 'd39b897ceb16ae654c1731f3dba0cf9b368d9cae74b5a57459b455cc8bfec402',
      size: 114_538_221,
      w: 1024,
      h: 1024,
      input: 'input_image',
      output: 'output_image',
      mean: [0.485, 0.456, 0.406],
      std: [0.229, 0.224, 0.225],
      sigmoid: true
    }
  }
]

/** Version des Masken-Formats – ändert sich etwas an der Berechnung, werden alte Masken nicht mehr benutzt. */
export const MATTE_VERSION = 1
export const MATTE_MAX_FPS = 30
/** Ein Masken-Stück deckt höchstens so viele Sekunden ab (Abbrechen verliert höchstens das laufende Stück). */
export const MATTE_CHUNK = 60
/** So viel Rand wird vor und nach dem genutzten Ausschnitt mitberechnet (kleines Trimmen braucht keinen neuen Job). */
export const MATTE_MARGIN = 0.5

export const matteModel = (id: CutoutModel): MatteModel => MATTE_MODELS.find((m) => m.id === id) ?? MATTE_MODELS[0]

/** Passendes Netz: Hochkant-Videos bekommen das Hochkant-Netz, falls es eins gibt. */
export function netFor(model: CutoutModel, width?: number, height?: number): MatteNet {
  const m = matteModel(model)
  return m.portrait && width && height && height > width ? m.portrait : m.landscape
}

/** Bilder pro Sekunde der Masken (ganzzahlig, höchstens 30). */
export const matteRate = (fps?: number): number => Math.max(1, Math.min(MATTE_MAX_FPS, Math.round(fps && fps > 0 ? fps : MATTE_MAX_FPS)))

/** Kann dieser Clip freigestellt werden? (Video oder Bild) */
export function canCutout(p: Project, clip: Clip): clip is MediaClip {
  if (clip.type !== 'media') return false
  const m = p.media.find((x) => x.id === clip.mediaId)
  return !!m && m.kind !== 'audio' && m.hasVideo !== false
}

/** Freistellen ein (Modell) oder aus (null); beim Modellwechsel bleibt der Hintergrund. Keine Änderung → dasselbe Projekt. */
export function setClipCutout(p: Project, clipId: string, model: CutoutModel | null): Project {
  let changed = false
  const clips = p.clips.map((c) => {
    if (c.id !== clipId || !canCutout(p, c) || (c.cutout?.model ?? null) === model) return c
    changed = true
    if (model) return { ...c, cutout: { ...c.cutout, model } }
    const { cutout: _off, ...rest } = c
    return rest
  })
  return changed ? { ...p, clips } : p
}

// ---------------------------------------------------------------- Hintergrund und weiche Kante

/** Fertige Einstellungen (fehlende Werte = Standard). */
export interface CutoutLook {
  bg: CutoutBg
  color: string
  blur: number
  imageId: string | null
  edge: number
}

export const CUTOUT_DEFAULTS: Omit<CutoutLook, 'imageId'> = { bg: 'none', color: '#ffffff', blur: 50, edge: 0 }

const HEX = /^#[0-9a-f]{6}$/i
const clamp100 = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(0, v)) : undefined)

export function cutoutLook(c: Cutout): CutoutLook {
  return {
    bg: c.bg ?? CUTOUT_DEFAULTS.bg,
    color: c.color ?? CUTOUT_DEFAULTS.color,
    blur: c.blur ?? CUTOUT_DEFAULTS.blur,
    imageId: c.imageId ?? null,
    edge: c.edge ?? CUTOUT_DEFAULTS.edge
  }
}

/** Unschärfe-Radius in Pixeln eines 1080p-Bilds (Stärke 100 = 60 px). */
export const cutoutBlurPx = (blur: number): number => blur * 0.6
/** Radius der weichen Kante in Pixeln eines 1080p-Bilds (100 = 20 px). */
export const cutoutEdgePx = (edge: number): number => edge * 0.2

/** Liest Freistell-Einstellungen aus einer Datei (unbekannte/kaputte Werte fallen weg, null = kein gültiges Modell). */
export function sanitizeCutout(v: unknown): Cutout | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (!CUTOUT_MODELS.includes(o['model'] as CutoutModel)) return null
  const out: Cutout = { model: o['model'] as CutoutModel }
  if (CUTOUT_BGS.includes(o['bg'] as CutoutBg) && o['bg'] !== 'none') out.bg = o['bg'] as CutoutBg
  if (typeof o['color'] === 'string' && HEX.test(o['color'])) out.color = o['color'].toLowerCase()
  const blur = clamp100(o['blur'])
  if (blur !== undefined) out.blur = blur
  if (typeof o['imageId'] === 'string' && o['imageId']) out.imageId = o['imageId']
  const edge = clamp100(o['edge'])
  if (edge !== undefined) out.edge = edge
  return out
}

export type CutoutPatch = Partial<Omit<Cutout, 'model'>>

/** Hintergrund/weiche Kante ändern (nur bei eingeschaltetem Freistellen). Keine Änderung → dasselbe Projekt. */
export function updateCutout(p: Project, clipId: string, patch: CutoutPatch): Project {
  let changed = false
  const clips = p.clips.map((c) => {
    if (c.id !== clipId || c.type !== 'media' || !c.cutout) return c
    const next = sanitizeCutout({ ...c.cutout, ...patch })
    if (!next || JSON.stringify(next) === JSON.stringify(sanitizeCutout(c.cutout))) return c
    changed = true
    return { ...c, cutout: next }
  })
  return changed ? { ...p, clips } : p
}

// ---------------------------------------------------------------- Bereiche (Datei-Zeit in Sekunden)

export interface SourceRange {
  from: number
  to: number
}

/** Sortiert und fasst überlappende bzw. bis auf `gap` aneinanderstoßende Bereiche zusammen. */
export function mergeRanges(list: readonly SourceRange[], gap = 0): SourceRange[] {
  const sorted = list.filter((r) => r.to >= r.from).sort((a, b) => a.from - b.from)
  const out: SourceRange[] = []
  for (const r of sorted) {
    const last = out[out.length - 1]
    if (last && r.from <= last.to + gap) last.to = Math.max(last.to, r.to)
    else out.push({ from: r.from, to: r.to })
  }
  return out
}

/** Was von `want` in `have` noch fehlt. Reste unter `minLen` Sekunden zählen nicht (Rundung an Bildgrenzen). */
export function missingRanges(want: readonly SourceRange[], have: readonly SourceRange[], minLen = 0.05): SourceRange[] {
  const covered = mergeRanges(have, 1e-6)
  const out: SourceRange[] = []
  for (const w of mergeRanges(want)) {
    let cur = w.from
    for (const c of covered) {
      if (c.to <= cur || c.from >= w.to) continue
      if (c.from > cur) out.push({ from: cur, to: Math.min(c.from, w.to) })
      cur = Math.max(cur, c.to)
      if (cur >= w.to) break
    }
    if (cur < w.to) out.push({ from: cur, to: w.to })
  }
  return out.filter((r) => r.to - r.from >= minLen)
}

/** Bereiche in Stücke von höchstens `max` Sekunden teilen (gleich lang). */
export function chunkRanges(list: readonly SourceRange[], max = MATTE_CHUNK): SourceRange[] {
  const out: SourceRange[] = []
  for (const r of list) {
    const n = Math.max(1, Math.ceil((r.to - r.from) / max - 1e-9))
    const step = (r.to - r.from) / n
    for (let i = 0; i < n; i++) out.push({ from: r.from + i * step, to: i === n - 1 ? r.to : r.from + (i + 1) * step })
  }
  return out
}

/** Stellen einer Datei, die Clips mit Freistellen (dieses Modell) zeigen – mit Rand, innerhalb der Datei. */
export function neededRanges(p: Project, media: MediaItem, model: CutoutModel, margin = MATTE_MARGIN): SourceRange[] {
  const list: SourceRange[] = []
  for (const c of p.clips) {
    if (c.type !== 'media' || c.mediaId !== media.id || c.cutout?.model !== model) continue
    if (media.kind === 'image') return [{ from: 0, to: 0 }]
    const end = media.duration > 0 ? media.duration : Infinity
    list.push({ from: Math.max(0, c.sourceIn - margin), to: Math.min(end, c.sourceIn + sourceLength(c) + margin) })
  }
  return mergeRanges(list, margin)
}

// ---------------------------------------------------------------- Verzeichnis der Masken-Stücke

export interface MatteSegment {
  /** Datei-Zeit des ersten Masken-Bildes; Bild k gehört zur Zeit from + k / rate */
  from: number
  to: number
  /** 0 = an dieser Stelle hat die Datei kein Bild (z. B. hinter dem Video-Ende) – gilt trotzdem als erledigt */
  frames: number
  /** Dateiname im Masken-Ordner (Bilder: PNG, sonst MP4) */
  file: string
}

export interface MatteIndex {
  v: number
  model: CutoutModel
  /** Netz, mit dem gerechnet wurde (Dateiname) */
  net: string
  rate: number
  /** Größe der Masken-Bilder */
  w: number
  h: number
  segments: MatteSegment[]
}

/** Welches Masken-Bild gehört zur Datei-Zeit t? (null = dort keine Maske) */
export function maskFrameAt(index: MatteIndex, t: number): { segment: MatteSegment; frame: number } | null {
  for (const s of index.segments) {
    if (s.frames <= 0) continue
    if (t < s.from - 0.5 / index.rate || t > s.to + 0.5 / index.rate) continue
    return { segment: s, frame: Math.min(s.frames - 1, Math.max(0, Math.round((t - s.from) * index.rate))) }
  }
  return null
}

/** Fehlende Bereiche einer Anfrage nach dem, was im Verzeichnis schon liegt (Bilder: ein einziges Masken-Bild). */
export function missingForIndex(index: MatteIndex | null, want: readonly SourceRange[], image: boolean): SourceRange[] {
  if (image) return index?.segments.length ? [] : [{ from: 0, to: 0 }]
  return missingRanges(want, index?.segments ?? [])
}

export const formatMB = (bytes: number): string => `${Math.max(1, Math.round(bytes / 1_000_000))} MB`
