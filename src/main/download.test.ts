import { createHash, randomBytes } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { downloadFile } from './download'

/** Lokaler Testserver: liefert 2 MB Zufallsdaten, kann Range, Abbrüche und Langsamkeit simulieren. */
const DATA = randomBytes(2 * 1024 * 1024)
const SHA = createHash('sha256').update(DATA).digest('hex')
let mode: { dropAfter?: number; ignoreRange?: boolean; slow?: boolean; status?: number } = {}
let requests: string[] = []
let server: Server
let base = ''
let dir = ''

beforeAll(async () => {
  server = createServer((req, res) => {
    const range = /bytes=(\d+)-/.exec(req.headers.range ?? '')
    requests.push(range ? `range:${range[1]}` : 'full')
    if (mode.status) {
      res.writeHead(mode.status).end()
      return
    }
    const from = range && !mode.ignoreRange ? Number(range[1]) : 0
    const body = DATA.subarray(from)
    res.writeHead(from ? 206 : 200, { 'Content-Length': body.length, ...(from ? { 'Content-Range': `bytes ${from}-${DATA.length - 1}/${DATA.length}` } : {}) })
    const drop = mode.dropAfter
    if (drop !== undefined && requests.length === 1) {
      // erste Anfrage: mittendrin abbrechen
      res.write(body.subarray(0, drop), () => res.destroy())
      return
    }
    if (mode.slow) {
      let pos = 0
      const tick = setInterval(() => {
        if (res.destroyed || pos >= body.length) {
          clearInterval(tick)
          res.end()
          return
        }
        res.write(body.subarray(pos, pos + 16384))
        pos += 16384
      }, 5)
      return
    }
    res.end(body)
  })
  server.listen(0, '127.0.0.1')
  await new Promise((r) => server.once('listening', r))
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/datei.bin`
})
afterAll(() => {
  server.close()
  // letzten Testordner auch wegräumen (sonst bleibt pro Testlauf ein leerer Ordner im Temp liegen)
  if (dir) rmSync(dir, { recursive: true, force: true })
})
beforeEach(() => {
  mode = {}
  requests = []
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = mkdtempSync(join(tmpdir(), 'veyra-dl-'))
})

describe('Herunterladen (Modelle, whisper.cpp)', () => {
  it('lädt die Datei, meldet Fortschritt bis 100 % und prüft die Prüfsumme', async () => {
    const dest = join(dir, 'a.bin')
    const seen: number[] = []
    await downloadFile({ url: base, dest, sha256: SHA, onProgress: (r, t) => seen.push(r / t) })
    expect(readFileSync(dest).equals(DATA)).toBe(true)
    expect(existsSync(`${dest}.part`)).toBe(false)
    expect(seen.at(-1)).toBe(1)
    expect(seen.every((v, i) => i === 0 || v >= seen[i - 1])).toBe(true)
  })

  it('falsche Prüfsumme → Fehler, keine Datei bleibt liegen', async () => {
    const dest = join(dir, 'b.bin')
    await expect(downloadFile({ url: base, dest, sha256: '00'.repeat(32) })).rejects.toThrow(/Prüfsumme/)
    expect(existsSync(dest) || existsSync(`${dest}.part`)).toBe(false)
  })

  it('Verbindungsabbruch → macht mit Range an derselben Stelle weiter', async () => {
    mode.dropAfter = 700_000
    const dest = join(dir, 'c.bin')
    await downloadFile({ url: base, dest, sha256: SHA, retryDelay: 10 })
    expect(readFileSync(dest).equals(DATA)).toBe(true)
    expect(requests[0]).toBe('full')
    expect(requests[1]).toMatch(/^range:\d+$/)
    expect(Number(requests[1].slice(6))).toBeGreaterThan(0)
  })

  it('Server kann nicht weitermachen → lädt die ganze Datei neu und ist trotzdem korrekt', async () => {
    const dest = join(dir, 'd.bin')
    writeFileSync(`${dest}.part`, DATA.subarray(0, 500_000))
    mode.ignoreRange = true
    await downloadFile({ url: base, dest, sha256: SHA })
    expect(readFileSync(dest).equals(DATA)).toBe(true)
  })

  it('angefangene Datei vom letzten Mal wird fortgesetzt', async () => {
    const dest = join(dir, 'e.bin')
    writeFileSync(`${dest}.part`, DATA.subarray(0, 1_000_000))
    await downloadFile({ url: base, dest, sha256: SHA })
    expect(requests).toEqual(['range:1000000'])
    expect(readFileSync(dest).equals(DATA)).toBe(true)
  })

  it('Abbrechen → Fehler und die halbe Datei wird gelöscht', async () => {
    mode.slow = true
    const dest = join(dir, 'f.bin')
    const ctrl = new AbortController()
    const p = downloadFile({ url: base, dest, sha256: SHA, signal: ctrl.signal, onProgress: (r) => r > 200_000 && ctrl.abort() })
    await expect(p).rejects.toThrow()
    expect(existsSync(dest) || existsSync(`${dest}.part`)).toBe(false)
  })

  it('Datei nicht gefunden (404) → verständlicher Fehler ohne endloses Wiederholen', async () => {
    mode.status = 404
    await expect(downloadFile({ url: base, dest: join(dir, 'g.bin'), sha256: SHA, retryDelay: 10 })).rejects.toThrow(/Fehler 404/)
    expect(requests.length).toBe(1)
  })
})
