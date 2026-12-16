import { defaultParams, type EffectManifest } from '@shared/effects/effect-plugin'
import { DEFAULT_TRANSFORM } from '@shared/project/types'
import { EFFECT_LIST } from './effects'
import { GlRenderer } from './gl-renderer'

/**
 * Vorschaubilder für den Reiter „Effekte“: ein selbst gezeichnetes Beispielbild (Sonnenuntergang),
 * mit dem echten Effekt-Renderer bearbeitet – so zeigt die Kachel genau das, was der Effekt macht.
 * Wird einmal erzeugt und behalten; der Grafik-Kontext wird danach sofort freigegeben.
 */
const W = 256
const H = 144
let thumbs: Promise<Map<string, ImageBitmap>> | null = null

export function effectThumbs(): Promise<Map<string, ImageBitmap>> {
  thumbs ??= render().catch((err) => {
    window.veyra.log('warn', `Effekt-Vorschaubilder: ${String(err)}`)
    return new Map()
  })
  return thumbs
}

async function render(): Promise<Map<string, ImageBitmap>> {
  const out = new Map<string, ImageBitmap>()
  const canvas = new OffscreenCanvas(W, H)
  const r = new GlRenderer(canvas)
  r.effectScale = 3 // Pixelangaben sonst auf 256 px kaum zu sehen
  const frame = new VideoFrame(sampleImage(), { timestamp: 0 })
  try {
    for (const m of EFFECT_LIST) {
      r.drawLayers([{ frame, transform: DEFAULT_TRANSFORM }, { pass: true, effects: [thumbUse(m)] }])
      out.set(m.id, await createImageBitmap(canvas))
    }
    r.drawLayers([{ frame, transform: DEFAULT_TRANSFORM }])
    out.set('', await createImageBitmap(canvas)) // ohne Effekt (z. B. für fehlende Effekte)
  } finally {
    frame.close()
    r.dispose()
  }
  return out
}

/** Zeitpunkt für das Vorschaubild: etwas nach dem Anfang, damit z. B. Blitz und Glitch sichtbar sind. */
function thumbUse(m: EffectManifest): { manifest: EffectManifest; params: ReturnType<typeof defaultParams>; time: number; duration: number; progress: number } {
  return { manifest: m, params: defaultParams(m), time: 0.52, duration: m.duration, progress: 0.15 }
}

/** Beispielbild: Himmel mit Verlauf, helle Sonne, Berge, Sterne – Farben, Licht und Kanten für jeden Effekt. */
export function sampleImage(): OffscreenCanvas {
  const c = new OffscreenCanvas(W * 2, H * 2)
  const ctx = c.getContext('2d')!
  const w = c.width
  const h = c.height
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.75)
  sky.addColorStop(0, '#1d2b64')
  sky.addColorStop(0.55, '#c0587e')
  sky.addColorStop(1, '#f8a35c')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, w, h)
  ctx.fillStyle = '#ffffff'
  for (let i = 0; i < 40; i++) {
    const x = (i * 97.3) % w
    const y = ((i * 53.7) % (h * 0.35)) + 4
    ctx.globalAlpha = 0.4 + ((i * 7) % 5) / 10
    ctx.fillRect(x, y, 2, 2)
  }
  ctx.globalAlpha = 1
  const sun = ctx.createRadialGradient(w * 0.62, h * 0.58, 0, w * 0.62, h * 0.58, h * 0.2)
  sun.addColorStop(0, '#fffbe6')
  sun.addColorStop(0.6, '#ffe08a')
  sun.addColorStop(1, 'rgba(255, 200, 120, 0)')
  ctx.fillStyle = sun
  ctx.beginPath()
  ctx.arc(w * 0.62, h * 0.58, h * 0.2, 0, Math.PI * 2)
  ctx.fill()
  const hills = (color: string, base: number, amp: number, freq: number, phase: number): void => {
    ctx.fillStyle = color
    ctx.beginPath()
    ctx.moveTo(0, h)
    for (let x = 0; x <= w; x += 4) ctx.lineTo(x, h * base - Math.sin((x / w) * Math.PI * freq + phase) * h * amp - Math.abs(Math.sin((x / w) * 23 + phase)) * h * 0.02)
    ctx.lineTo(w, h)
    ctx.fill()
  }
  hills('#4a2f6b', 0.72, 0.08, 3, 0.5)
  hills('#2a1b45', 0.82, 0.06, 5, 2)
  hills('#140d26', 0.92, 0.04, 7, 4)
  return c
}
