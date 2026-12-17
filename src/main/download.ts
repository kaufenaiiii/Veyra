import { createHash, type Hash } from 'node:crypto'
import { createReadStream, createWriteStream, type WriteStream } from 'node:fs'
import { rename, rm, stat } from 'node:fs/promises'
import { once } from 'node:events'
import { t } from '@shared/i18n'

/**
 * Lädt eine Datei herunter – stückweise direkt auf die Platte (nie die ganze Datei im Speicher).
 *
 * - Schreibt erst in `<ziel>.part`, prüft danach die SHA-256-Prüfsumme und benennt erst dann um.
 * - Reißt die Verbindung ab, wird automatisch dort weitergemacht, wo es aufgehört hat (HTTP-Range).
 * - Abbrechen (signal) löscht die halbe Datei.
 *
 * Bewusst ohne Electron-Abhängigkeit → mit Vitest gegen einen lokalen Testserver geprüft.
 */
export interface DownloadOptions {
  url: string
  dest: string
  sha256: string
  /** erwartete Größe (falls der Server keine Länge meldet) */
  size?: number
  onProgress?: (received: number, total: number) => void
  signal?: AbortSignal
  /** so oft nach einem Verbindungsabbruch weitermachen */
  retries?: number
  /** Wartezeit vor dem Weitermachen (ms), steigt pro Versuch */
  retryDelay?: number
}

export class DownloadError extends Error {}

async function fileSize(path: string): Promise<number> {
  try {
    return (await stat(path)).size
  } catch {
    return 0
  }
}

/** Prüfsumme über den schon vorhandenen Teil (beim Weitermachen). */
async function hashExisting(path: string): Promise<Hash> {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk as Buffer)
  return hash
}

async function closeStream(ws: WriteStream): Promise<void> {
  if (ws.closed) return
  ws.end()
  await once(ws, 'close')
}

export async function downloadFile(o: DownloadOptions): Promise<void> {
  const part = `${o.dest}.part`
  const retries = o.retries ?? 5
  let hash: Hash | null = null
  let received = 0
  let total = o.size ?? 0

  for (let attempt = 0; ; attempt++) {
    o.signal?.throwIfAborted()
    received = await fileSize(part)
    hash = received > 0 ? await hashExisting(part) : createHash('sha256')
    let ws: WriteStream | null = null
    try {
      const res = await fetch(o.url, {
        headers: { 'User-Agent': 'Veyra', ...(received > 0 ? { Range: `bytes=${received}-` } : {}) },
        redirect: 'follow',
        signal: o.signal
      })
      if (res.status === 416) {
        // Teil-Datei passt nicht (z. B. schon zu groß) → von vorn
        await res.body?.cancel()
        await rm(part, { force: true })
        if (attempt < retries) continue
      }
      if (!res.ok || !res.body) {
        await res.body?.cancel()
        throw new DownloadError(t('Server antwortet mit Fehler {status}', { status: res.status }))
      }
      if (received > 0 && res.status !== 206) {
        // Server kann nicht weitermachen → ganze Datei neu
        received = 0
        hash = createHash('sha256')
      }
      const len = Number(res.headers.get('content-length'))
      if (Number.isFinite(len) && len > 0) total = received + len
      o.onProgress?.(received, total)

      ws = createWriteStream(part, { flags: received > 0 ? 'a' : 'w' })
      for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
        hash.update(chunk)
        received += chunk.byteLength
        if (!ws.write(chunk)) await once(ws, 'drain')
        o.onProgress?.(received, total)
      }
      await closeStream(ws)
      if (total > 0 && received < total) throw new DownloadError('Verbindung vorzeitig beendet')
      break
    } catch (err) {
      if (ws) await closeStream(ws).catch(() => undefined)
      if (o.signal?.aborted) {
        await rm(part, { force: true })
        throw o.signal.reason ?? err
      }
      const httpError = err instanceof DownloadError && /Fehler 4\d\d/.test(err.message)
      if (httpError || attempt >= retries) throw err
      // kurze Pause, dann dort weitermachen, wo es aufgehört hat
      await new Promise((r) => setTimeout(r, (o.retryDelay ?? 1000) * (attempt + 1)))
    }
  }

  const digest = hash!.digest('hex')
  if (digest !== o.sha256.toLowerCase()) {
    await rm(part, { force: true })
    throw new DownloadError(t('Prüfsumme stimmt nicht – die Datei ist beschädigt. Bitte noch einmal versuchen.'))
  }
  await rename(part, o.dest)
}
