import { parentPort } from 'node:worker_threads'
import { OnsetBuilder, trackBeats } from '@shared/audio/beats'

/**
 * Rechen-Thread der Beat-Erkennung: bekommt den Ton (Mono, s16le) stückweise vom Hauptprozess,
 * bildet laufend die Einsatz-Stärke und verfolgt am Ende die Beats. So bleibt der Hauptprozess
 * (und damit die Oberfläche) frei.
 */
type Msg = { type: 'data'; bytes: Uint8Array } | { type: 'end' }

const port = parentPort
if (!port) throw new Error('beats-worker muss als Worker laufen')
const builder = new OnsetBuilder()
let onsetMs = 0
port.on('message', (m: Msg) => {
  if (m.type === 'data') {
    const t0 = performance.now()
    builder.pushBytes(m.bytes)
    onsetMs += performance.now() - t0
    port.postMessage({ type: 'ack', bytes: m.bytes.length })
    return
  }
  const t0 = performance.now()
  const result = trackBeats(builder.finish())
  port.postMessage({ type: 'result', result, onsetMs, trackMs: performance.now() - t0 })
})
