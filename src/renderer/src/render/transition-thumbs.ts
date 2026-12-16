import { defaultParams } from '@shared/effects/effect-plugin'
import type { TransitionManifest } from '@shared/effects/transition-plugin'
import { DEFAULT_TRANSFORM } from '@shared/project/types'
import { sampleImage } from './effect-thumbs'
import { GlRenderer } from './gl-renderer'
import { TRANSITION_LIST, TRANSITIONS } from './transitions'

/**
 * Vorschaubilder für den Reiter „Übergänge“: zwei selbst gezeichnete Beispielbilder (Sonnenuntergang →
 * Meer am Tag), gemischt mit dem echten Übergangs-Renderer. Standbild = kurz vor der Mitte, damit man die
 * Form erkennt; beim Drüberfahren läuft der ganze Übergang als kleine Schleife (Bilder werden einmal
 * berechnet und für die letzten Übergänge behalten). Der Grafik-Kontext wird jeweils sofort freigegeben.
 */
const W = 256
const H = 144
/** Fortschritt für das Standbild */
export const THUMB_PROGRESS = 0.38
/** Bilder für die Schleife beim Drüberfahren */
export const LOOP_FRAMES = 24
const LOOP_CACHE = 4

let thumbs: Promise<Map<string, ImageBitmap>> | null = null
const loops = new Map<string, Promise<ImageBitmap[]>>()

export function transitionThumbs(): Promise<Map<string, ImageBitmap>> {
  thumbs ??= withRenderer(async (draw) => {
    const out = new Map<string, ImageBitmap>()
    for (const m of TRANSITION_LIST) out.set(m.id, await draw(m, THUMB_PROGRESS))
    return out
  }).catch((err) => {
    window.veyra.log('warn', `Übergangs-Vorschaubilder: ${String(err)}`)
    return new Map()
  })
  return thumbs
}

/** Alle Bilder des Übergangs von 0 bis 1 (für die Schleife beim Drüberfahren). */
export function transitionLoop(id: string): Promise<ImageBitmap[]> {
  const hit = loops.get(id)
  if (hit) {
    loops.delete(id)
    loops.set(id, hit)
    return hit
  }
  const m = TRANSITIONS.get(id)
  const job = m
    ? withRenderer(async (draw) => {
        const frames: ImageBitmap[] = []
        for (let i = 0; i < LOOP_FRAMES; i++) frames.push(await draw(m, i / (LOOP_FRAMES - 1)))
        return frames
      }).catch(() => [])
    : Promise.resolve([])
  loops.set(id, job)
  while (loops.size > LOOP_CACHE) {
    const [oldId, old] = loops.entries().next().value!
    loops.delete(oldId)
    void old.then((list) => list.forEach((b) => b.close()))
  }
  return job
}

type Draw = (m: TransitionManifest, progress: number) => Promise<ImageBitmap>

async function withRenderer<T>(work: (draw: Draw) => Promise<T>): Promise<T> {
  const canvas = new OffscreenCanvas(W, H)
  const r = new GlRenderer(canvas)
  r.effectScale = 3 // Pixelangaben sonst auf 256 px kaum zu sehen
  const from = new VideoFrame(sampleImage(), { timestamp: 0 })
  const to = new VideoFrame(sampleSea(), { timestamp: 0 })
  try {
    return await work(async (m, progress) => {
      r.drawLayers([
        {
          transition: true,
          from: { frame: from, transform: DEFAULT_TRANSFORM },
          to: { frame: to, transform: DEFAULT_TRANSFORM },
          use: { manifest: m, params: defaultParams(m), progress }
        }
      ])
      return createImageBitmap(canvas)
    })
  } finally {
    from.close()
    to.close()
    r.dispose()
  }
}

/** Zweites Beispielbild: Meer am Tag – hell und blau/grün, damit es sich klar vom Sonnenuntergang abhebt. */
export function sampleSea(): OffscreenCanvas {
  const c = new OffscreenCanvas(W * 2, H * 2)
  const ctx = c.getContext('2d')!
  const w = c.width
  const h = c.height
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.55)
  sky.addColorStop(0, '#3a8ee6')
  sky.addColorStop(1, '#bfe6ff')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = 'rgba(255,255,255,0.9)'
  for (const [x, y, s] of [
    [0.18, 0.16, 1],
    [0.55, 0.1, 0.8],
    [0.8, 0.22, 1.1]
  ]) {
    for (let i = 0; i < 4; i++) {
      ctx.beginPath()
      ctx.ellipse(w * x + i * 18 * s, h * y + (i % 2) * 6, 26 * s, 14 * s, 0, 0, Math.PI * 2)
      ctx.fill()
    }
  }
  const sea = ctx.createLinearGradient(0, h * 0.55, 0, h)
  sea.addColorStop(0, '#1b7fa6')
  sea.addColorStop(1, '#0b3d5c')
  ctx.fillStyle = sea
  ctx.fillRect(0, h * 0.55, w, h * 0.45)
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'
  ctx.lineWidth = 2
  for (let i = 0; i < 9; i++) {
    const y = h * (0.6 + i * 0.045)
    ctx.beginPath()
    ctx.moveTo(((i * 61) % 120) - 20, y)
    ctx.lineTo(((i * 61) % 120) + 60 + i * 12, y)
    ctx.stroke()
  }
  // Insel mit Palme
  ctx.fillStyle = '#e9cf8a'
  ctx.beginPath()
  ctx.ellipse(w * 0.3, h * 0.6, w * 0.16, h * 0.06, 0, Math.PI, 0)
  ctx.fill()
  ctx.strokeStyle = '#6b4a2b'
  ctx.lineWidth = 6
  ctx.beginPath()
  ctx.moveTo(w * 0.3, h * 0.56)
  ctx.quadraticCurveTo(w * 0.32, h * 0.42, w * 0.28, h * 0.32)
  ctx.stroke()
  ctx.fillStyle = '#2f9e44'
  for (let i = 0; i < 5; i++) {
    ctx.beginPath()
    ctx.ellipse(w * 0.28 + Math.cos(i * 1.3) * 22, h * 0.32 + Math.sin(i * 1.3) * 8, 30, 8, i * 1.3, 0, Math.PI * 2)
    ctx.fill()
  }
  return c
}
