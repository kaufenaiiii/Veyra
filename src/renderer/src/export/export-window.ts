import { runExport } from './exporter'

/**
 * Einstieg des unsichtbaren Export-Fensters: Auftrag holen, exportieren, Ergebnis melden.
 * Erst mit der Grafikkarte (außer „Prozessor“ ist gewählt); klappt das nicht, automatisch noch einmal mit Software.
 */
export async function exportWindowMain(): Promise<void> {
  const api = window.veyra
  const req = await api.exportRequest()
  if (!req) return
  const io = {
    write: (pos: number, data: Uint8Array) => api.exportWrite(pos, data),
    progress: (p: number) => api.exportProgress(p),
    cancelled: () => false // Abbrechen schließt dieses Fenster einfach
  }
  try {
    let result
    try {
      if (req.encoder === 'cpu') throw new Error('Prozessor gewählt')
      result = await runExport(req, io, true)
    } catch (hwErr) {
      api.log('warn', `Hardware-Export fehlgeschlagen, versuche Software: ${String(hwErr)}`)
      await api.exportReset()
      io.progress(0)
      result = await runExport(req, io, false)
    }
    await api.exportDone(result)
  } catch (err) {
    await api.exportFail(err instanceof Error ? err.message : String(err))
  }
}
