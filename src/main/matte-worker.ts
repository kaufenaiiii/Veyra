import { parentPort, workerData } from 'node:worker_threads'
import * as ort from 'onnxruntime-node'
import type { MatteNet } from '@shared/matte'

/**
 * Rechen-Thread fürs Freistellen: lädt das KI-Netz (Grafikkarte über DirectML, sonst Prozessor) und
 * macht aus jedem Bild (RGB, schon auf Netzgröße verkleinert) eine Maske (Graustufen, 0 = Hintergrund).
 * Bilder werden streng der Reihe nach bearbeitet.
 */
interface Init {
  modelPath: string
  net: MatteNet
  /** zum Testen: nur Prozessor */
  cpuOnly?: boolean
}
type In = { type: 'frame'; id: number; rgb: Uint8Array } | { type: 'stop' }
export type MatteWorkerOut =
  | { type: 'ready'; ep: 'dml' | 'cpu'; loadMs: number }
  | { type: 'mask'; id: number; gray: Uint8Array; ms: number }
  | { type: 'error'; message: string }

ort.env.logLevel = 'error'
const { modelPath, net, cpuOnly } = workerData as Init
const port = parentPort!
let session: ort.InferenceSession | null = null

async function open(): Promise<void> {
  const t0 = performance.now()
  let ep: 'dml' | 'cpu' = 'cpu'
  if (!cpuOnly) {
    try {
      session = await ort.InferenceSession.create(modelPath, { executionProviders: [{ name: 'dml', deviceId: 0 }], graphOptimizationLevel: 'all' })
      ep = 'dml'
    } catch {
      session = null
    }
  }
  session ??= await ort.InferenceSession.create(modelPath, { executionProviders: ['cpu'], graphOptimizationLevel: 'all' })
  port.postMessage({ type: 'ready', ep, loadMs: Math.round(performance.now() - t0) } satisfies MatteWorkerOut)
}

async function mask(rgb: Uint8Array): Promise<Uint8Array> {
  const n = net.w * net.h
  const x = new Float32Array(3 * n)
  for (let c = 0; c < 3; c++) {
    const m = net.mean[c]
    const s = net.std[c] * 255
    const off = c * n
    for (let i = 0; i < n; i++) x[off + i] = (rgb[i * 3 + c] - m * 255) / s
  }
  const out = await session!.run({ [net.input]: new ort.Tensor('float32', x, [1, 3, net.h, net.w]) })
  const a = out[net.output].data as Float32Array
  const gray = new Uint8Array(n)
  for (let i = 0; i < n; i++) {
    const v = net.sigmoid ? 1 / (1 + Math.exp(-a[i])) : a[i]
    gray[i] = v <= 0 ? 0 : v >= 1 ? 255 : Math.round(v * 255)
  }
  return gray
}

let chain = open().catch((err: unknown) => port.postMessage({ type: 'error', message: `KI-Modell lässt sich nicht laden: ${String(err)}` } satisfies MatteWorkerOut))

/** nach „stop“: wartende Bilder verwerfen, laufendes fertig rechnen, Netz freigeben, Thread beenden */
let stopping = false

port.on('message', (m: In) => {
  if (m.type === 'stop') {
    stopping = true
    chain = chain.then(async () => {
      try {
        await session?.release()
      } catch {
        /* egal, der Thread endet ohnehin */
      }
      session = null
      process.exit(0)
    })
    return
  }
  if (m.type !== 'frame' || stopping) return
  chain = chain.then(async () => {
    if (!session || stopping) return
    try {
      const t0 = performance.now()
      const gray = await mask(m.rgb)
      port.postMessage({ type: 'mask', id: m.id, gray, ms: performance.now() - t0 } satisfies MatteWorkerOut, [gray.buffer as ArrayBuffer])
    } catch (err) {
      port.postMessage({ type: 'error', message: `KI-Rechnung fehlgeschlagen: ${String(err)}` } satisfies MatteWorkerOut)
    }
  })
})
