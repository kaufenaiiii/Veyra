import { GlRenderer } from '../render/gl-renderer'
import { exportRange, openMedia, Player, showFrameAt, type OpenedMedia } from './media'

export type Report = (line: string) => void

const round = (n: number, d = 1): number => Math.round(n * 10 ** d) / 10 ** d

async function memoryLine(): Promise<string> {
  const m = await window.veyra.memory()
  return `RAM gesamt ${m.totalMB} MB (Oberfläche ${m.rendererMB} MB, GPU-Prozess ${m.gpuMB} MB, Hauptprozess ${m.mainMB} MB)`
}

async function seekTest(media: OpenedMedia, renderer: GlRenderer, report: Report): Promise<void> {
  const times: number[] = []
  for (let i = 0; i < 10; i++) {
    // gleichmäßig über die ganze Länge verteilt, plus etwas Zufall
    const t = ((i + Math.random()) / 10) * (media.duration - 1)
    times.push(await showFrameAt(media, renderer, t, 1))
  }
  times.sort((a, b) => a - b)
  report(
    `Springen (10× quer durchs Video): Median ${round(times[5])} ms, schnellster ${round(times[0])} ms, langsamster ${round(times[9])} ms`
  )
}

async function playTest(media: OpenedMedia, renderer: GlRenderer, report: Report, label: string, strength: number): Promise<void> {
  const player = new Player(media, renderer)
  player.strength = strength
  const from = Math.min(3600, media.duration / 2)
  const stats = await player.play(from, 10)
  report(
    `Abspielen ${label} (10 s ab ${Math.round(from / 60)} min): ${round(stats.fps)} fps, ${stats.dropped} Bilder übersprungen, Zeichnen ${round(stats.avgDrawMs, 2)} ms/Bild`
  )
  report(`  ${await memoryLine()}`)
}

/** Kompletter Technik-Test. Schreibt alle Ergebnisse über `report` (Bildschirm + Logdatei). */
export async function runBenchmark(path: string, canvas: HTMLCanvasElement, report: Report): Promise<void> {
  report(`=== Technik-Test: ${path}`)
  report(await memoryLine())
  const renderer = new GlRenderer(canvas)

  const original = await openMedia(path)
  report(
    `Original: ${original.width}×${original.height}, ${round(original.fps, 2)} fps, ${original.codec}, Länge ${round(original.duration / 3600, 2)} Std.`
  )
  report(`Öffnen bis nutzbar: ${round(original.openMs)} ms`)
  const firstMs = await showFrameAt(original, renderer, 0, 0)
  report(`Erstes Bild sichtbar nach weiteren ${round(firstMs)} ms`)
  await seekTest(original, renderer, report)
  await playTest(original, renderer, report, 'Original ohne Effekt', 0)
  await playTest(original, renderer, report, 'Original MIT Test-Shader', 1)

  const proxyPath = await window.veyra.proxyPath(path)
  if (proxyPath) {
    const proxy = await openMedia(proxyPath)
    report(`Proxy: ${proxy.width}×${proxy.height}, ${round(proxy.fps, 2)} fps`)
    await seekTest(proxy, renderer, report)
    await playTest(proxy, renderer, report, 'Proxy MIT Test-Shader', 1)
    proxy.input.dispose()
  } else {
    report('Proxy: noch nicht vorhanden – übersprungen')
  }

  const start = Math.min(3600, original.duration / 2)
  const out1 = await window.veyra.defaultExportPath('Veyra-Technik-Test-WebCodecs.mp4')
  const exp = await exportRange(original, start, 60, 1, out1, () => {})
  report(
    `Export 1 min MIT Shader (WebCodecs, Hardware: ${exp.hardware === null ? 'unbekannt' : exp.hardware ? 'ja' : 'nein'}): ${round(exp.seconds)} s = ${round(exp.realtimeFactor)}× Echtzeit, ${exp.frames} Bilder → ${exp.path}`
  )
  report(`  ${await memoryLine()}`)

  const out2 = await window.veyra.defaultExportPath('Veyra-Technik-Test-FFmpeg-AMF.mp4')
  const ffSecs = await window.veyra.ffmpegExportTest(path, start, 60, out2)
  report(`Export 1 min ohne Effekt (FFmpeg h264_amf, mit Ton): ${round(ffSecs)} s = ${round(60 / ffSecs)}× Echtzeit → ${out2}`)

  original.input.dispose()
  report('=== Technik-Test fertig')
}
