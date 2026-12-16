import { protocol } from 'electron'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { MEDIA_SCHEME } from '@shared/media-url'
import { log } from './logger'

/**
 * Eigenes Protokoll "veyra-media://file/<Pfad>", über das die Oberfläche
 * lokale Mediendateien stückweise (HTTP-Range) lesen kann.
 * So wird nie die ganze Datei in den Arbeitsspeicher geladen.
 */
export function registerMediaSchemePrivileges(): void {
  protocol.registerSchemesAsPrivileged([
    {
      scheme: MEDIA_SCHEME,
      privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true }
    }
  ])
}

export function handleMediaProtocol(): void {
  protocol.handle(MEDIA_SCHEME, async (request) => {
    const url = new URL(request.url)
    const filePath = decodeURIComponent(url.pathname.slice(1))
    try {
      const { size } = await stat(filePath)
      const headers: Record<string, string> = {
        'Accept-Ranges': 'bytes',
        'Content-Type': 'application/octet-stream',
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Expose-Headers': 'Content-Range, Content-Length'
      }
      if (request.method === 'HEAD') {
        return new Response(null, { status: 200, headers: { ...headers, 'Content-Length': String(size) } })
      }
      const range = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') ?? '')
      if (range) {
        const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
        const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
        if (start >= size) {
          return new Response(null, { status: 416, headers: { ...headers, 'Content-Range': `bytes */${size}` } })
        }
        const body = Readable.toWeb(createReadStream(filePath, { start, end })) as ReadableStream
        return new Response(body, {
          status: 206,
          headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) }
        })
      }
      const body = Readable.toWeb(createReadStream(filePath)) as ReadableStream
      return new Response(body, { status: 200, headers: { ...headers, 'Content-Length': String(size) } })
    } catch (err) {
      log('error', `Medien-Protokoll: ${filePath}: ${String(err)}`)
      return new Response('Nicht gefunden', { status: 404 })
    }
  })
}
