import { ALL_FORMATS, AudioBufferSink, Input, UrlSource, VideoSampleSink } from 'mediabunny'
import type { ExportFinishedInfo, JobInfo } from '@shared/ipc'
import { DEFAULT_TRANSFORM, type EffectClip, type EffectParamValue, type EffectRef, type MediaClip, type Project, type TextClip, type Transform } from '@shared/project/types'
import { updateEffect } from '@shared/project/effects'
import { EFFECT_ERRORS, EFFECT_LIST, EFFECTS, type EffectUse } from '../render/effects'
import { addEffectClip, addEffectToClip, EFFECT_DRAG_TYPE, setDraggedEffect, setEffectParam, switchEffect } from './effect-actions'
import { defaultParams, resolveParams } from '@shared/effects/effect-plugin'
import { forgetLut, loadLut, lutStatus } from '../render/lut-cache'
import { effectThumbs } from '../render/effect-thumbs'
import { boundsCorners, mediaBounds, updateClipTransform } from '@shared/project/clip-transform'
import { mediaUrl } from '@shared/media-url'
import { totalLength } from '@shared/project/silence'
import { createTextClip, insertTextClip, updateTextClip, type TextPatch } from '@shared/project/text'
import {
  addClip,
  clipEnd,
  clipsAt,
  clipsOnTrack,
  deleteClips,
  getTrack,
  isTextTrack,
  moveClip,
  projectDuration,
  removeTimeRanges,
  setInPoint,
  setTrackFlag,
  setOutPoint,
  splitAt,
  splitClip,
  updateClipAudio
} from '@shared/project/timeline'
import { keyframeTimes, setKeyframe, transformAt } from '@shared/project/keyframes'
import { framesAt } from '../preview/frame-source'
import { playbackStats } from '../preview/playback'
import { closeLayers, GlRenderer, type CutoutLayer, type Layer } from '../render/gl-renderer'
import { TEXT_ANIMS } from '../render/text-anims'
import { openExportDialog, startExport, useExportDialog } from './ExportDialog'

/** Untertitel beim Export: einbrennen / als .srt daneben */
interface CaptionExportOptions {
  burn: boolean
  srt: boolean
}
import { saveSrt } from './srt-save'
import { srtTime } from '@shared/srt'
import { MOUSE_HINTS, SHORTCUTS } from '@shared/shortcuts'
import { getPreset } from '@shared/project/text-presets'
import { cutBadges, keyframeMarks, layoutTracks, timeToX } from '../timeline/geometry'
import { TRANSITION_ERRORS, TRANSITION_LIST, TRANSITIONS } from '../render/transitions'
import { transitionAt, updateTransition } from '@shared/project/transitions'
import { sampleImage } from '../render/effect-thumbs'
import { sampleSea } from '../render/transition-thumbs'
import { setDraggedTransition, TRANSITION_DRAG_TYPE } from './transition-actions'
import { closeSilenceTool, openSilenceTool, useSilenceTool } from './silence-tool'
import { addTextFromPreset, setDraggedTextPreset, TEXT_DRAG_TYPE, useLibrary } from './text-library'
import { loadWaveform, waveformLoaded } from './waveforms'
import { missingDownloads } from '@shared/speech'
import { createClip } from '@shared/project/factory'
import { allCaptions, placeCaptions } from '@shared/project/captions'
import { CAPTION_PRESETS, lookOf, presetOf } from '@shared/project/caption-styles'
import { CAPTION_MAX_WIDTH, rasterizeText, textBounds, textSprite } from '../render/text-raster'
import { clipsNotFilling, coverScale } from '@shared/project/format'
import { nearestFps, resolutionFor, shortSideOf, sizeFor } from '@shared/project/new-project'
import { defaultExportSettings, exportSize, type ExportSettings } from '@shared/export'
import { exportCaps } from '../export/export-caps'
import { wordsOnTimeline } from '@shared/transcript'
import { chooseCaptionLength, chooseCaptionPreset, chooseLanguage, chooseModel, installModel, refreshSpeech, speechJobKey, useSpeech } from './speech-store'
import { runCommand } from './shortcuts'
import { changeSpeed } from './SpeedControl'
import { setClipSpeed } from '@shared/project/speed-change'
import { stretchStats } from '../render/clip-audio'
import { frameOfSample, loadImage, newAudioSink, openHandle } from '../preview/media-cache'
import { formatSpeed, rampOf, sourceAt, sourceLength, speedAt, timelineAt } from '@shared/project/speed'
import { RAMP_PRESETS } from '@shared/project/ramp-presets'
import type { BeatResult } from '@shared/audio/beats'
import { clipBeats } from '@shared/project/beats'
import { findBeats, shownBeatMarks, useBeats } from './beats-store'
import { matteRate, missingForIndex, neededRanges, setClipCutout, type MatteIndex, type MatteSegment, type SourceRange } from '@shared/matte'
import { matteKey, setCutoutLook, useMatte } from './matte-store'
import { drawStats } from '../timeline/draw'
import { fitView, setRate, useEditor } from './store'
import { showView, useView } from '../app-view'
import { CACHE_AREAS, formatSize } from '@shared/settings'
import { setSetting } from '../settings/settings-store'

/**
 * Automatischer Selbsttest des Editors (nur für die Entwicklung, gestartet über
 * VEYRA_SELFTEST_MEDIA). Spielt typische Bedienschritte durch, prüft die Ergebnisse,
 * schreibt alles ins Log und macht am Ende einen Screenshot.
 */
export async function runSelftest(media: string, outDir: string): Promise<void> {
  const log = (m: string): void => window.veyra.log('info', `SELFTEST ${m}`)
  const fail: string[] = []
  const check = (ok: boolean, what: string): void => {
    log(`${ok ? 'OK  ' : 'FEHLER'} ${what}`)
    if (!ok) fail.push(what)
  }
  const s = useEditor.getState
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  /** Ein/Aus-Kachel oder Haken-Knopf eingeschaltet? */
  const isOn = (el: Element | null): boolean => el?.getAttribute('aria-pressed') === 'true'

  await s().importPaths([media])
  check(s().project.media.length === 1, 'Import: 1 Medium in der Bibliothek')
  const m = s().project.media[0]
  check(m?.duration > 60, `Import: Länge erkannt (${m?.duration.toFixed(1)} s)`)

  s().addMediaToTimeline(m.id)
  const v1 = s().project.tracks.find((t) => t.name === 'Video 1')!.id
  check(clipsOnTrack(s().project, v1).length === 1, 'Doppelklick-Aktion: Clip auf Video 1')

  {
    const before = s()
    const tracks = document.querySelector('#veyra-tracks')!
    const ruler = document.querySelector('#veyra-ruler')!
    const pane = tracks.parentElement!.parentElement!
    const wheel = (el: Element, opts: WheelEventInit = {}): boolean =>
      !el.dispatchEvent(new WheelEvent('wheel', {
        bubbles: true, cancelable: true, deltaY: 100,
        clientX: ruler.getBoundingClientRect().left + 200, ...opts
      }))
    const height = pane.style.maxHeight
    const top = pane.scrollTop
    pane.style.maxHeight = '60px'
    pane.scrollTop = 0
    s().setView(100, 3)
    const consumed = [wheel(tracks), wheel(tracks), wheel(ruler)]
    check(consumed.every(Boolean) && s().scrollTime === 3 && pane.scrollTop > 0, 'Mausrad bewegt nur die Spuren nach unten')
    wheel(tracks, { deltaY: -10000 })
    check(pane.scrollTop === 0 && s().scrollTime === 3, 'Mausrad scrollt bis ganz oben ohne seitliche Bewegung')
    wheel(document.querySelector('[data-minimap]')!)
    check(pane.scrollTop > 0 && s().scrollTime === 3, 'Mausrad über der Übersicht scrollt nur vertikal')
    wheel(ruler, { deltaY: -10000 })
    check(pane.scrollTop === 0 && s().scrollTime === 3, 'Mausrad über Lineal bewegt nur die Spuren')
    const y = pane.scrollTop
    wheel(tracks, { ctrlKey: true, deltaY: -100 })
    check(s().pxPerSec === 125 && Math.abs(s().scrollTime + 200 / 125 - 5) < 0.01 && pane.scrollTop === y, 'Strg+Mausrad hält die Zeit unter der Maus fest')
    pane.style.maxHeight = height
    pane.scrollTop = top
    s().setView(before.pxPerSec, before.scrollTime)
  }

  s().setPlayhead(60)
  s().exec({ label: 'Clip teilen', run: (p) => splitAt(p, 60, []) })
  const parts = clipsOnTrack(s().project, v1)
  check(parts.length === 2 && Math.abs(parts[1].start - 60) < 1e-6, 'Teilen bei 60 s')

  s().exec({ label: 'Clip löschen', run: (p) => deleteClips(p, [parts[0].id]) })
  const afterDel = clipsOnTrack(s().project, v1)
  check(afterDel.length === 1 && afterDel[0].start === 0, 'Löschen mit Lücken schließen → Rest rückt auf 0')

  s().undo()
  check(clipsOnTrack(s().project, v1).length === 2, 'Rückgängig stellt den gelöschten Clip wieder her')
  s().redo()
  s().undo()

  s().exec({ label: 'Clip verschieben', run: (p) => moveClip(p, parts[1].id, 30) })
  check(clipsOnTrack(s().project, v1)[1].start === 60, 'Verschieben in belegte Stelle wird verhindert (bleibt bei 60)')

  const file = `${outDir}\\selftest.veyra`
  await window.veyra.projectSave(file, s().project)
  const { project, missing } = await window.veyra.projectOpen(file)
  check(project.clips.length === s().project.clips.length && missing.length === 0, 'Speichern + Öffnen: gleiche Clips, keine fehlenden Medien')

  // ---- Wiedergabe mit zwei Ebenen + Ton
  const v2 = s().project.tracks.find((t) => t.name === 'Video 2')!.id
  s().addMediaToTimeline(m.id, v2, 50)
  check(clipsOnTrack(s().project, v2).length === 1, 'Zweite Ebene auf Video 2 ab 50 s')
  s().setPlayhead(58)
  await sleep(500)
  const before = { ...playbackStats }
  const t0 = performance.now()
  setRate(1)
  await sleep(5000)
  const elapsed = (performance.now() - t0) / 1000
  const pos = s().playhead
  setRate(0)
  const frames = playbackStats.newFrames - before.newFrames
  const fps = frames / 2 / elapsed // zwei Ebenen
  log(`Wiedergabe: ${elapsed.toFixed(2)} s, Abspielkopf 58 → ${pos.toFixed(2)}, ${frames} neue Bilder (≈ ${fps.toFixed(1)} fps je Ebene), ${playbackStats.audioBuffers - before.audioBuffers} Ton-Puffer`)
  check(pos > 61.5 && pos < 63.5, 'Abspielkopf läuft in Echtzeit mit')
  check(fps >= 30, `Mindestens 30 fps mit zwei Ebenen (${fps.toFixed(1)})`)
  check(playbackStats.audioBuffers > before.audioBuffers, 'Ton wird abgespielt')
  check(playbackStats.blankDraws - before.blankDraws <= 3, `Sauberer Start ohne Schwarzbild (${playbackStats.blankDraws - before.blankDraws} gehaltene Bilder)`)

  // ---- Lautstärke während der Wiedergabe verstellen: kein Neustart, kein Flackern
  s().setPlayhead(58)
  setRate(1)
  await sleep(1500)
  const mid = { ...playbackStats }
  const volClip = s().project.clips.find((c) => c.trackId === v2)!
  for (let i = 0; i < 20; i++) {
    const v = 1 - i * 0.03
    s().exec({ label: 'Lautstärke ändern', mergeKey: `vol:${volClip.id}`, run: (p) => updateClipAudio(p, volClip.id, { volume: v }) })
    await sleep(50)
  }
  await sleep(500)
  setRate(0)
  check(playbackStats.restarts === mid.restarts, 'Lautstärke ändern startet die Wiedergabe nicht neu')
  check(playbackStats.blankDraws - mid.blankDraws === 0, `Kein Flackern beim Lautstärke-Ändern (${playbackStats.blankDraws - mid.blankDraws})`)
  check(playbackStats.newFrames - mid.newFrames > 150, `Bild läuft beim Lautstärke-Ändern weiter (${playbackStats.newFrames - mid.newFrames} Bilder)`)

  s().setPlayhead(100)
  setRate(4)
  await sleep(1000)
  setRate(0)
  const fast = s().playhead
  check(fast > 102 && fast < 106, `Schnellvorlauf 4× (100 → ${fast.toFixed(1)})`)
  runCommand('frameFwd')
  const stepped = s().playhead
  check(Math.abs(stepped * 60 - Math.round(stepped * 60)) < 1e-6, 'Bild für Bild landet genau auf einem Bild')

  // auf Vorschaubild + Filmstreifen + Tonwelle warten (max. 4 Minuten)
  const waitStart = performance.now()
  for (let i = 0; i < 240; i++) {
    const c = s().mediaCache[m.path]
    if (c?.poster && c.filmstrip && c.waveform) break
    await sleep(1000)
  }
  const c = s().mediaCache[m.path]
  log(`Zwischenspeicher fertig nach ${((performance.now() - waitStart) / 1000).toFixed(1)} s`)
  check(!!c?.poster, 'Vorschaubild erzeugt')
  check(!!c?.filmstrip, `Filmstreifen erzeugt (${c?.filmstrip?.sheets ?? 0} Bögen)`)
  check(!!c?.waveform, 'Tonwelle erzeugt')

  // ---- Export "Nur Bereich" mit zwei Ebenen + Ton, danach die Datei prüfen
  async function testExport(
    from: number,
    to: number,
    file: string,
    software: boolean,
    captions?: CaptionExportOptions,
    extra: Partial<ExportSettings> = {}
  ): Promise<ExportFinishedInfo | null> {
    const len = to - from
    const what = software ? 'Software-Export' : 'Export'
    s().exec({ label: 'In/Out', run: (p) => setOutPoint(setInPoint(p, from), to) })
    const path = `${outDir}\\${file}`
    const finished = new Promise<ExportFinishedInfo | null>((resolve) => {
      const off = window.veyra.onExportFinished((info) => {
        off()
        resolve(info)
      })
      setTimeout(() => resolve(null), 300_000)
    })
    const t0 = performance.now()
    const set: ExportSettings = {
      ...defaultExportSettings(s().project.settings.fps),
      encoder: software ? 'cpu' : 'gpu',
      burn: captions?.burn ?? true,
      srt: captions?.srt ?? false,
      ...extra
    }
    await startExport(set, true, path)
    const info = await finished
    const secs = (performance.now() - t0) / 1000
    check(!!info?.ok, `${what} fertig (${info?.message ?? 'ok'})`)
    if (!info?.ok || !info.result) return info
    log(`${what}: ${len} s in ${secs.toFixed(1)} s (${(len / secs).toFixed(1)}× Echtzeit), ${info.result.hardware ? 'Hardware' : 'Software'}, Ton ${info.result.audioCodec}`)
    check(info.result.hardware === !software, software ? 'Software-Ersatzweg funktioniert' : 'Export mit Grafikkarte (AMD)')
    const input = new Input({ source: new UrlSource(mediaUrl(path)), formats: ALL_FORMATS })
    const vt = await input.getPrimaryVideoTrack()
    const at = await input.getPrimaryAudioTrack()
    const dur = await input.computeDuration()
    const stats = vt ? await vt.computePacketStats() : null
    log(`${what}-Datei: ${vt?.displayWidth}×${vt?.displayHeight}, ${dur.toFixed(3)} s, ${stats?.packetCount} Bilder, Ton: ${at ? `${at.numberOfChannels} Kanäle, ${at.sampleRate} Hz` : 'keiner'}`)
    const want = exportSize(s().project, set.res)
    check(vt?.displayWidth === want.width && vt?.displayHeight === want.height, `${what}: ${want.width}×${want.height}`)
    check(Math.abs(dur - len) < 0.1, `${what}: ${len} s lang (${dur.toFixed(3)})`)
    check(stats?.packetCount === Math.round(len * set.fps), `${what}: genau ${Math.round(len * set.fps)} Bilder (${stats?.packetCount})`)
    check(!!at, `${what}: hat eine Tonspur`)
    if (extra.codec) check((await vt?.getCodec()) === { h264: 'avc', h265: 'hevc', av1: 'av1', vp9: 'vp9' }[extra.codec], `${what}: Codec ${await vt?.getCodec()}`)
    if (extra.channels || extra.sampleRate)
      check(at?.numberOfChannels === set.channels && at?.sampleRate === set.sampleRate, `${what}: Ton ${at?.numberOfChannels} Kanal/Kanäle, ${at?.sampleRate} Hz`)
    if (extra.normalize) check(!!info.result.loudness && Number.isFinite(info.result.loudness.lufs), `${what}: Lautstärke gemessen (${info.result.loudness?.lufs.toFixed(1)} LUFS, ${info.result.loudness?.gainDb.toFixed(1)} dB)`)
    input.dispose?.()
    return info
  }
  s().exec({ label: 'In/Out', run: (p) => setOutPoint(setInPoint(p, 60), 80) })
  openExportDialog()
  await sleep(800)
  await window.veyra.selftestCapture(`${outDir}\\export-dialog.png`)
  useExportDialog.setState({ open: false })
  await testExport(60, 80, 'export-test.mp4', false)
  await testExport(60, 63, 'export-software.mp4', true)
  // 7.8: anderes Dateiformat, Codec und Ton (H.265 nur, wenn die Grafikkarte es kann; sonst H.264)
  {
    const caps = await exportCaps()
    const hevc = caps.video.h265.gpu
    await testExport(60, 62, `export-format.${hevc ? 'mov' : 'mkv'}`, false, undefined, {
      container: hevc ? 'mov' : 'mkv',
      codec: hevc ? 'h265' : 'h264',
      res: '720p',
      fps: 30,
      channels: 1,
      sampleRate: 44100,
      audioKbps: 128,
      normalize: true
    })
    if (caps.video.vp9.cpu) await testExport(60, 61, 'export-webm.webm', true, undefined, { container: 'webm', codec: 'vp9', res: '720p', fps: 30 })
  }
  s().exec({ label: 'In/Out', run: (p) => setOutPoint(setInPoint(p, null), null) })

  // ---- Stille entfernen: finden, markieren, anwenden, synchron?, rückgängig
  openSilenceTool()
  s().setView(1500 / 600, 0) // die ersten 10 Minuten zeigen
  const silenceT0 = performance.now()
  for (let i = 0; i < 50 && useSilenceTool.getState().ranges.length === 0; i++) await sleep(100)
  const cuts = useSilenceTool.getState().ranges
  log(`Stille: ${cuts.length} Pausen, zusammen ${totalLength(cuts).toFixed(1)} s (gefunden nach ${((performance.now() - silenceT0) / 1000).toFixed(2)} s)`)
  check(cuts.length > 0, 'Stille gefunden und markiert')
  await sleep(500)
  await window.veyra.selftestCapture(`${outDir}\\silence.png`)
  const durBefore = projectDuration(s().project)
  /** Quellzeit-Abstand zwischen Video 1 und Video 2 an Zeitpunkt t (muss überall gleich bleiben). */
  const offsetAt = (t: number): number | null => {
    const under = clipsAt(s().project, t)
    const a = under.find((x) => x.trackId === v1)
    const b = under.find((x) => x.trackId === v2)
    return a && b ? a.sourceIn + (t - a.start) - (b.sourceIn + (t - b.start)) : null
  }
  const offBefore = offsetAt(70)
  s().exec({ label: 'Stille entfernen', run: (p) => removeTimeRanges(p, cuts) })
  const durAfter = projectDuration(s().project)
  const expected = durBefore - totalLength(cuts)
  log(`Stille entfernt: ${durBefore.toFixed(2)} s → ${durAfter.toFixed(2)} s (erwartet ≈ ${expected.toFixed(2)})`)
  check(Math.abs(durAfter - expected) < cuts.length / 60 + 0.05, 'Neue Länge = alte Länge − Pausen')
  const offsets = [60, 300, 1200, 3000, 6000].map(offsetAt).filter((o): o is number => o !== null)
  check(offsets.length >= 3 && offsets.every((o) => Math.abs(o - (offBefore ?? 0)) < 1e-6), `Spuren bleiben synchron (Abstand überall ${offBefore?.toFixed(2)} s)`)
  s().undo()
  check(Math.abs(projectDuration(s().project) - durBefore) < 1e-6, 'Rückgängig stellt die Pausen wieder her')
  closeSilenceTool()

  // ---- Text: Datenmodell + Darstellung (Vorschau = Export)
  const title = createTextClip('', 68, 'Hallo Veyra', { color: '#ffcc00', size: 150, weight: 900, stroke: { color: '#000000', width: 8 } }, 4)
  const sub = createTextClip('', 68, 'Untertitel mit Box\nund Farbverlauf', {
    size: 60,
    shadow: null,
    box: { color: '#000000', opacity: 0.6, padding: 18, radius: 14 },
    gradient: { color: '#9d7bff', angle: 90 }
  }, 4)
  s().exec({ label: 'Text einfügen', run: (p) => insertTextClip(p, title) })
  s().exec({ label: 'Untertitel einfügen', run: (p) => insertTextClip(p, { ...sub, transform: { ...sub.transform, y: 0.85 } }, 'caption') })
  const kinds = s().project.tracks.map((x) => x.kind)
  check(kinds[0] === 'caption' && kinds[1] === 'text', `Untertitel- und Textspur ganz oben (${kinds.join(', ')})`)
  await window.veyra.projectSave(file, s().project)
  const reopened = (await window.veyra.projectOpen(file)).project.clips.find((x) => x.id === title.id)
  check(reopened?.type === 'text' && reopened.text === 'Hallo Veyra' && reopened.style.color === '#ffcc00', 'Text-Clip übersteht Speichern + Öffnen')

  const YELLOW: [number, number, number] = [255, 204, 0]
  const W = s().project.settings.width
  const H = s().project.settings.height
  /** Zählt Pixel nahe einer Farbe (für "ist der gelbe Text im Bild?"). */
  const countNear = (src: CanvasImageSource, [r, g, b]: [number, number, number], tol = 50): number => {
    const cv = new OffscreenCanvas(W, H)
    const cx = cv.getContext('2d')!
    cx.drawImage(src, 0, 0, W, H)
    const d = cx.getImageData(0, 0, W, H).data
    let n = 0
    for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - r) < tol && Math.abs(d[i + 1] - g) < tol && Math.abs(d[i + 2] - b) < tol) n++
    return n
  }
  const renderAt = async (proj: Project, t: number): Promise<ImageBitmap> => {
    const cv = new OffscreenCanvas(W, H)
    const r = new GlRenderer(cv)
    const layers = await framesAt(proj, t, () => null)
    r.drawLayers(layers)
    closeLayers(layers)
    return cv.transferToImageBitmap()
  }
  // ---- Lage im Bild (3.1): Video 2 als „Facecam“ verkleinern, im Vorschaubild verschieben und an der Ecke ziehen
  {
    const cam = s().project.clips.find((x) => x.trackId === v2)!
    const T = 75
    const BLACK: [number, number, number] = [0, 0, 0]
    const camT = (): Transform => (s().project.clips.find((x) => x.id === cam.id) as MediaClip).transform
    const onlyCam = (proj: Project): Project => ({ ...proj, tracks: proj.tracks.map((x) => (x.id === v1 || isTextTrack(x.kind) ? { ...x, hidden: true } : x)) })
    const blackFull = countNear(await renderAt(onlyCam(s().project), T), BLACK, 12)
    s().exec({ label: 'Clip skalieren', run: (p) => updateClipTransform(p, cam.id, { scale: 0.5 }) })
    const blackHalf = countNear(await renderAt(onlyCam(s().project), T), BLACK, 12)
    check(blackHalf - blackFull > W * H * 0.6, `Video auf 50 % verkleinert: Rest des Bilds schwarz (${blackFull} → ${blackHalf} schwarze Pixel)`)
    // Export sieht aus wie die Vorschau (Video 1 dafür ausgeblendet)
    s().exec({ label: 'Spur ausblenden', run: (p) => setTrackFlag(p, v1, 'hidden', true) })
    const prevBlack = countNear(await renderAt(s().project, T + 0.5), BLACK, 12)
    await testExport(T, T + 1, 'export-lage.mp4', false)
    s().undo() // In/Out
    s().undo() // Spur ausblenden
    const lIn = new Input({ source: new UrlSource(mediaUrl(`${outDir}\\export-lage.mp4`)), formats: ALL_FORMATS })
    const lTrack = await lIn.getPrimaryVideoTrack()
    const lSample = lTrack ? await new VideoSampleSink(lTrack).getSample(0.5) : null
    if (lSample) {
      const vf = lSample.toVideoFrame()
      lSample.close()
      const expBlack = countNear(vf, BLACK, 12)
      vf.close()
      check(Math.abs(expBlack - prevBlack) < W * H * 0.03, `Export zeigt das verkleinerte Video wie die Vorschau (${expBlack} ≈ ${prevBlack} schwarze Pixel)`)
    } else check(false, 'Exportiertes Bild mit verkleinertem Video lesbar')
    lIn.dispose?.()

    // im Vorschaubild: anklicken, verschieben, an der Ecke größer ziehen
    s().exec({ label: 'Facecam', run: (p) => updateClipTransform(p, cam.id, { x: 0.8, y: 0.25, scale: 0.3 }) })
    s().select([])
    s().setPlayhead(T)
    await sleep(600)
    const pv = document.getElementById('veyra-preview') as HTMLCanvasElement
    const rect = pv.getBoundingClientRect()
    const kk = rect.width / W
    const ptr = (type: string, x: number, y: number): void => {
      pv.dispatchEvent(
        new PointerEvent(type, { bubbles: true, cancelable: true, clientX: rect.left + x * kk, clientY: rect.top + y * kk, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, isPrimary: true, pointerType: 'mouse' })
      )
    }
    ptr('pointerdown', 0.2 * W, 0.7 * H)
    ptr('pointerup', 0.2 * W, 0.7 * H)
    check(s().selection.length === 0, 'Klick aufs bildfüllende Hauptvideo wählt nichts aus (bleibt Abspielen/Pause)')
    ptr('pointerdown', 0.8 * W, 0.25 * H)
    ptr('pointerup', 0.8 * W, 0.25 * H)
    check(s().selection[0] === cam.id, 'Klick auf die verkleinerte „Facecam“ wählt sie aus')
    await sleep(300)
    check(document.querySelectorAll('[data-handle]').length === 4 && !!document.querySelector('[data-transform-fields]'), 'Auswahlrahmen mit 4 Ecken im Bild, Lage-Regler rechts in den Eigenschaften')
    ptr('pointerdown', 0.8 * W, 0.25 * H)
    for (let i = 1; i <= 10; i++) {
      ptr('pointermove', 0.8 * W - i * 30, 0.25 * H + i * 10)
      await sleep(16)
    }
    ptr('pointerup', 0.8 * W - 300, 0.25 * H + 100)
    await sleep(50)
    check(Math.abs(camT().x - (0.8 - 300 / W)) < 0.002 && Math.abs(camT().y - (0.25 + 100 / H)) < 0.002, `Facecam im Vorschaubild verschoben (x ${(camT().x * 100).toFixed(1)} %, y ${(camT().y * 100).toFixed(1)} %)`)
    const cb = mediaBounds(camT(), m.width ?? W, m.height ?? H, W, H)
    const corner = boundsCorners(cb)[2]
    ptr('pointerdown', corner.x, corner.y)
    for (let i = 1; i <= 10; i++) {
      ptr('pointermove', corner.x + ((corner.x - cb.cx) * i) / 10, corner.y + ((corner.y - cb.cy) * i) / 10)
      await sleep(16)
    }
    ptr('pointerup', 2 * corner.x - cb.cx, 2 * corner.y - cb.cy)
    await sleep(50)
    check(Math.abs(camT().scale - 0.6) < 0.02 && Math.abs(camT().x - cb.cx / W) < 1e-9, `Ecke nach außen gezogen: doppelt so groß (${(camT().scale * 100).toFixed(1)} %), Mitte bleibt`)
    // Standbild beim Ziehen: Videobild kommt aus dem Zwischenspeicher → schnelles Neuzeichnen
    closeLayers(await framesAt(s().project, T, () => null)) // erstes Bild: dekodieren
    const tz = performance.now()
    closeLayers(await framesAt(s().project, T, () => null))
    const stillMs = performance.now() - tz
    check(stillMs < 40, `Neuzeichnen beim Verschieben ohne neues Dekodieren: ${stillMs.toFixed(1)} ms`)
    await sleep(500)
    await window.veyra.selftestCapture(`${outDir}\\facecam.png`)
    s().undo()
    check(Math.abs(camT().scale - 0.3) < 1e-9, 'Ein Rückgängig nimmt das Größer-Ziehen zurück')
    s().undo() // Verschieben
    s().undo() // Facecam
    s().undo() // 50 %
    check(JSON.stringify(camT()) === JSON.stringify(DEFAULT_TRANSFORM), 'Rückgängig: Video wieder bildfüllend')
    s().select([])
  }

  // ---- Effekte (3.2): am Clip (nur dieser Clip) und als Effekt-Clip über alle Videos darunter
  {
    const T = 75
    const startFx = JSON.stringify(s().project)
    const fails = new GlRenderer(new OffscreenCanvas(64, 36)).compileEffects(EFFECT_LIST)
    check(EFFECTS.size >= 3 && EFFECT_ERRORS.length === 0 && fails.length === 0, `Alle ${EFFECTS.size} Effekte gültig, Shader übersetzt${fails.length ? ` (Fehler: ${fails.join(', ')})` : ''}`)
    const fxCanvas = new OffscreenCanvas(W, H)
    const fxR = new GlRenderer(fxCanvas)
    const render = async (proj: Project, t = T): Promise<ImageBitmap> => {
      const layers = await framesAt(proj, t, () => null)
      fxR.drawLayers(layers)
      closeLayers(layers)
      return fxCanvas.transferToImageBitmap()
    }
    type Box = [number, number, number, number]
    /** Mittelwerte im Bereich: Sättigung (max−min), Helligkeit, Kanten (Helligkeitssprung zum rechten Nachbarn). */
    const stats = (src: CanvasImageSource, [x0, y0, x1, y1]: Box): { sat: number; lum: number; edge: number } => {
      const cv = new OffscreenCanvas(W, H)
      const cx = cv.getContext('2d')!
      cx.drawImage(src, 0, 0, W, H)
      const w = x1 - x0
      const d = cx.getImageData(x0, y0, w, y1 - y0).data
      let sat = 0
      let lum = 0
      let edge = 0
      const L = (i: number): number => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
      for (let i = 0; i < d.length; i += 4) {
        sat += Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2])
        lum += L(i)
        if ((i / 4) % w !== w - 1) edge += Math.abs(L(i) - L(i + 4))
      }
      const n = d.length / 4
      return { sat: sat / n, lum: lum / n, edge: edge / n }
    }
    const click = (sel: string): void => (document.querySelector(sel) as HTMLElement | null)?.click()
    const under = clipsAt(s().project, T)
    const main = under.find((c) => c.trackId === v1)!
    const cam = under.find((c) => c.trackId === v2)!
    s().exec({ label: 'Facecam', run: (p) => updateClipTransform(p, cam.id, { x: 0.8, y: 0.25, scale: 0.3 }) })
    const cb = mediaBounds((s().project.clips.find((c) => c.id === cam.id) as MediaClip).transform, m.width ?? W, m.height ?? H, W, H)
    const camBox: Box = [Math.round(cb.cx - cb.w / 2 + 8), Math.round(cb.cy - cb.h / 2 + 8), Math.round(cb.cx + cb.w / 2 - 8), Math.round(cb.cy + cb.h / 2 - 8)]
    const mainBox: Box = [40, Math.round(H * 0.55), Math.round(W * 0.6), H - 40]
    const base = await render(s().project)
    const cam0 = stats(base, camBox)
    const main0 = stats(base, mainBox)

    // a) Schwarz-Weiß nur auf der Facecam – über die Eigenschaften
    s().select([cam.id])
    await sleep(300)
    click('[data-action="add-effect"]')
    await sleep(150)
    check(!!document.querySelector('[data-effect-picker] [data-effect-pick="grayscale"]'), 'Eigenschaften: „+ Effekt“ öffnet die Effekt-Auswahl')
    click('[data-effect-picker] [data-effect-pick="grayscale"]')
    await sleep(150)
    const camFx = (): EffectRef[] => (s().project.clips.find((c) => c.id === cam.id) as MediaClip).effects
    check(camFx().length === 1 && camFx()[0].pluginId === 'grayscale' && !!document.querySelector('[data-effect="grayscale"]'), 'Schwarz-Weiß liegt auf der Facecam und steht in der Effekt-Liste')
    const grayImg = await render(s().project)
    const cam1 = stats(grayImg, camBox)
    const main1 = stats(grayImg, mainBox)
    check(cam0.sat > 5 && cam1.sat < 1.5 && Math.abs(main1.sat - main0.sat) < 0.5, `Nur die Facecam wird schwarz-weiß (Sättigung Facecam ${cam0.sat.toFixed(1)} → ${cam1.sat.toFixed(1)}, Hauptvideo ${main0.sat.toFixed(1)} → ${main1.sat.toFixed(1)})`)
    setEffectParam(cam.id, camFx()[0].id, 'grayscale', 'amount', 50)
    const half = stats(await render(s().project), camBox)
    check(half.sat > cam0.sat * 0.35 && half.sat < cam0.sat * 0.65, `Stärke 50 %: halbe Farbe (${half.sat.toFixed(1)})`)
    click('[data-effect-toggle]')
    await sleep(100)
    const offStats = stats(await render(s().project), camBox)
    check(!camFx()[0].enabled && Math.abs(offStats.sat - cam0.sat) < 0.5, 'Auge aus: Effekt wird übersprungen (zum Vergleichen)')
    click('[data-effect-toggle]')
    await sleep(100)

    // b) Effekt-Clip „Weichzeichner“ über alle Videos – über die Timeline-Leiste
    s().setPlayhead(T - 1)
    click('[data-action="add-effect-clip"]')
    await sleep(150)
    click('[data-effect-picker] [data-effect-pick="blur"]')
    await sleep(300)
    const fxClip = s().project.clips.find((c): c is EffectClip => c.type === 'effect')
    check(
      !!fxClip && getTrack(s().project, fxClip.trackId)?.kind === 'effect' && s().selection[0] === fxClip.id && Math.abs(fxClip.start - (T - 1)) < 0.02,
      'Timeline „Effekt“: Effekt-Clip am Abspielkopf auf neuer Effekt-Spur, ausgewählt'
    )
    check(!!document.querySelector('[data-effect-clip] [data-effect-params="blur"]'), 'Eigenschaften zeigen den Effekt-Clip mit seinen Reglern')
    if (fxClip) {
      s().exec({ label: 'Text', run: (p) => insertTextClip(p, { ...createTextClip('', T - 2, 'SCHARF'), duration: 5 }) })
      const proj = s().project
      const offProj = updateEffect(proj, fxClip.id, fxClip.effect.id, { enabled: false })
      const blurred = stats(await render(proj), mainBox)
      const plain = stats(await render(offProj), mainBox)
      check(blurred.edge < plain.edge * 0.6, `Weichzeichner-Clip macht das Video darunter unscharf (Kanten ${plain.edge.toFixed(2)} → ${blurred.edge.toFixed(2)})`)
      const camBlur = stats(await render(proj), camBox).edge
      const camPlain = stats(await render(offProj), camBox).edge
      check(camBlur < camPlain * 0.7, `… und die Facecam auch (Kanten ${camPlain.toFixed(2)} → ${camBlur.toFixed(2)})`)
      const onlyText = (x: Project): Project => ({ ...x, tracks: x.tracks.map((tr) => (tr.kind === 'video' ? { ...tr, hidden: true } : tr)) })
      const WHITE: [number, number, number] = [255, 255, 255]
      const wOn = countNear(await render(onlyText(proj)), WHITE, 30)
      const wOff = countNear(await render(onlyText(offProj)), WHITE, 30)
      check(wOn > 500 && Math.abs(wOn - wOff) <= wOff * 0.02, `Text über dem Effekt bleibt scharf (${wOn} ≈ ${wOff} weiße Pixel)`)
      const hiddenFx = { ...proj, tracks: proj.tracks.map((tr) => (tr.id === fxClip.trackId ? { ...tr, hidden: true } : tr)) }
      check(Math.abs(stats(await render(hiddenFx), mainBox).edge - plain.edge) < plain.edge * 0.02, 'Effekt-Spur ausgeblendet: kein Effekt')

      // Effekt austauschen über die Auswahl → Vignette: Ecken dunkel, Mitte gleich
      const sel = document.querySelector('[data-effect-switch]') as HTMLSelectElement
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(sel, 'vignette')
      sel.dispatchEvent(new Event('change', { bubbles: true }))
      await sleep(150)
      const now = s().project.clips.find((c): c is EffectClip => c.id === fxClip.id)
      check(now?.effect.pluginId === 'vignette', 'Effekt des Effekt-Clips ausgetauscht (Weichzeichner → Vignette)')
      const corner: Box = [0, Math.round(H * 0.85), 160, H]
      const center: Box = [Math.round(W * 0.4), Math.round(H * 0.45), Math.round(W * 0.5), Math.round(H * 0.55)]
      const vig = await render(s().project)
      const noVig = await render(offProj)
      const cV = stats(vig, corner).lum
      const cN = stats(noVig, corner).lum
      const mV = stats(vig, center).lum
      const mN = stats(noVig, center).lum
      check(cV < cN * 0.5 && Math.abs(mV - mN) < 3, `Vignette: Ecke dunkel (${cN.toFixed(0)} → ${cV.toFixed(0)}), Mitte bleibt (${mN.toFixed(0)} ≈ ${mV.toFixed(0)})`)

      // Export = Vorschau (Vignette über alles + halbes Schwarz-Weiß auf der Facecam)
      const prev = await render(s().project, T + 0.5)
      const pCorner = stats(prev, corner).lum
      const pCam = stats(prev, camBox).sat
      await testExport(T, T + 1, 'export-effekte.mp4', false)
      s().undo() // In/Out
      const eIn = new Input({ source: new UrlSource(mediaUrl(`${outDir}\\export-effekte.mp4`)), formats: ALL_FORMATS })
      const eTrack = await eIn.getPrimaryVideoTrack()
      const eSample = eTrack ? await new VideoSampleSink(eTrack).getSample(0.5) : null
      if (eSample) {
        const vf = eSample.toVideoFrame()
        eSample.close()
        const eCorner = stats(vf, corner).lum
        const eCam = stats(vf, camBox).sat
        vf.close()
        check(Math.abs(eCorner - pCorner) < 4 && Math.abs(eCam - pCam) < 2, `Export sieht aus wie die Vorschau (Ecke ${eCorner.toFixed(1)} ≈ ${pCorner.toFixed(1)}, Facecam-Sättigung ${eCam.toFixed(1)} ≈ ${pCam.toFixed(1)})`)
      } else check(false, 'Exportiertes Bild mit Effekten lesbar')
      eIn.dispose?.()

      // Tempo: Effekt-Clip Weichzeichner + Weichzeichner aufs Hauptvideo + Schwarz-Weiß auf der Facecam
      switchEffect(fxClip.id, fxClip.effect.id, 'blur')
      addEffectToClip(main.id, 'blur')
      const layers = await framesAt(s().project, T, () => null)
      fxR.drawLayers(layers)
      fxR.finish()
      const t0 = performance.now()
      for (let i = 0; i < 30; i++) fxR.drawLayers(layers)
      fxR.finish()
      const ms = (performance.now() - t0) / 30
      closeLayers(layers)
      check(ms < 12, `Zeichnen mit 3 Effekten (2× Weichzeichner, Schwarz-Weiß) in ${W}×${H}: ${ms.toFixed(2)} ms pro Bild`)

      // Speichern + Öffnen
      const fxFile = `${outDir}\\effekte.veyra`
      await window.veyra.projectSave(fxFile, s().project)
      const reopened = (await window.veyra.projectOpen(fxFile)).project
      // Vergleich unabhängig von der Reihenfolge der Felder
      const canon = (x: unknown): string =>
        JSON.stringify(x, (_k, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a.localeCompare(b))) : v))
      check(canon(reopened.clips) === canon(s().project.clips) && reopened.tracks.some((tr) => tr.kind === 'effect'), 'Speichern + Öffnen: Effekte und Effekt-Spur bleiben erhalten')
      s().select([fxClip.id])
      s().setPlayhead(T)
      await sleep(800)
      await window.veyra.selftestCapture(`${outDir}\\effekte.png`)
    }
    // alles zurück
    for (let i = 0; i < 40 && JSON.stringify(s().project) !== startFx; i++) s().undo()
    check(JSON.stringify(s().project) === startFx, 'Rückgängig nimmt alle Effekt-Schritte zurück')
    s().select([])
  }

  // ---- Effekte (3.3): alle Effekte wirken, LUT-Dateien, Reiter „Effekte“ (Kacheln, Drüberfahren, Klick, Ziehen)
  {
    const T = 75
    const startLib = JSON.stringify(s().project)
    const cv = new OffscreenCanvas(W, H)
    const r = new GlRenderer(cv)
    const SW = 320
    const SH = 180
    const pixels = (src: CanvasImageSource): Uint8ClampedArray => {
      const c = new OffscreenCanvas(SW, SH)
      const x = c.getContext('2d')!
      x.drawImage(src, 0, 0, SW, SH)
      return x.getImageData(0, 0, SW, SH).data
    }
    const drawBitmap = async (uses: EffectUse[], t = T): Promise<ImageBitmap> => {
      const layers = await framesAt(s().project, t, () => null)
      if (uses.length) layers.push({ pass: true, effects: uses })
      r.drawLayers(layers)
      closeLayers(layers)
      return cv.transferToImageBitmap()
    }
    const drawWith = async (uses: EffectUse[], t = T): Promise<Uint8ClampedArray> => pixels(await drawBitmap(uses, t))
    /** Kantenstärke in voller Auflösung (Bildmitte) – für Effekte, die nur feine Details ändern. */
    const fineEdges = (src: ImageBitmap): number => {
      const c = new OffscreenCanvas(W, H)
      const x = c.getContext('2d')!
      x.drawImage(src, 0, 0)
      const w = Math.round(W / 3)
      const d = x.getImageData(w, Math.round(H / 3), w, Math.round(H / 3)).data
      const L = (i: number): number => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
      let e = 0
      for (let i = 0; i < d.length - 4; i += 4) if ((i / 4) % w !== w - 1) e += Math.abs(L(i) - L(i + 4))
      return e / (d.length / 4)
    }
    const meanDiff = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
      let d = 0
      for (let i = 0; i < a.length; i += 4) d += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
      return d / (a.length / 4) / 3
    }
    const channel = (a: Uint8ClampedArray, c: number): number => {
      let sum = 0
      for (let i = c; i < a.length; i += 4) sum += a[i]
      return sum / (a.length / 4)
    }
    const sat = (a: Uint8ClampedArray): number => {
      let sum = 0
      for (let i = 0; i < a.length; i += 4) sum += Math.max(a[i], a[i + 1], a[i + 2]) - Math.min(a[i], a[i + 1], a[i + 2])
      return sum / (a.length / 4)
    }
    const lum = (a: Uint8ClampedArray): number => 0.2126 * channel(a, 0) + 0.7152 * channel(a, 1) + 0.0722 * channel(a, 2)
    const use = (id: string, params: Record<string, EffectParamValue> = {}): EffectUse => {
      const m = EFFECTS.get(id)!
      return { manifest: m, params: resolveParams(m, { ...defaultParams(m), ...params }), time: 0.52, duration: m.duration, progress: 0.15 }
    }
    const click = (sel: string): void => (document.querySelector(sel) as HTMLElement | null)?.click()

    // a) jeder Effekt verändert das Bild (bis auf die mit neutralen Standardwerten)
    const fails = new GlRenderer(new OffscreenCanvas(64, 36)).compileEffects(EFFECT_LIST)
    check(EFFECTS.size >= 15 && EFFECT_ERRORS.length === 0 && fails.length === 0, `${EFFECTS.size} Effekte gültig, alle Shader übersetzt${fails.length ? ` (Fehler: ${fails.join(', ')})` : ''}`)
    const base = await drawWith([])
    const neutral = new Set(['adjust', 'lut'])
    const fine = new Set(['sharpen']) // ändert nur feine Details → unten in voller Auflösung gemessen
    const odd: string[] = []
    const amounts: string[] = []
    for (const m of EFFECT_LIST) {
      const d = meanDiff(base, await drawWith([use(m.id)]))
      amounts.push(`${m.id} ${d.toFixed(1)}`)
      if (neutral.has(m.id) ? d > 0.3 : !fine.has(m.id) && d < 0.8) odd.push(`${m.name} ${d.toFixed(2)}`)
    }
    log(`Abweichung je Effekt (Standardwerte): ${amounts.join(', ')}`)
    check(odd.length === 0, `Jeder Effekt verändert das Bild; „Farbe anpassen“ und „LUT-Datei“ ohne Datei lassen es unverändert${odd.length ? ` – auffällig: ${odd.join(', ')}` : ''}`)

    // b) einzelne Effekte nachgemessen
    const e0 = fineEdges(await drawBitmap([]))
    const e1 = fineEdges(await drawBitmap([use('sharpen')]))
    check(e1 > e0 * 1.15, `Schärfen verstärkt feine Kanten (${e0.toFixed(2)} → ${e1.toFixed(2)})`)
    const gray = await drawWith([use('adjust', { saturation: -100 })])
    check(sat(base) > 5 && sat(gray) < 1.5, `Farbe anpassen: Sättigung −100 → grau (${sat(base).toFixed(1)} → ${sat(gray).toFixed(1)})`)
    const warm = await drawWith([use('adjust', { temperature: 60 })])
    check(channel(warm, 0) - channel(warm, 2) > channel(base, 0) - channel(base, 2) + 5, 'Farbe anpassen: Temperatur + macht wärmer (mehr Rot, weniger Blau)')
    const glowPx = await drawWith([use('glow', { threshold: 30 })])
    check(lum(glowPx) > lum(base) + 1, `Leuchten macht helle Stellen heller (${lum(base).toFixed(1)} → ${lum(glowPx).toFixed(1)})`)
    const mir = await drawWith([use('mirror')])
    let md = 0
    for (let y = 0; y < SH; y++) {
      for (let x = 0; x < SW; x++) {
        for (let c = 0; c < 3; c++) md += Math.abs(mir[(y * SW + x) * 4 + c] - base[(y * SW + (SW - 1 - x)) * 4 + c])
      }
    }
    md /= SW * SH * 3
    check(md < 3, `Spiegeln: Bild genau links ↔ rechts gedreht (Abweichung ${md.toFixed(2)})`)

    // c) LUT-Dateien: Test-LUT tauscht Rot und Blau; kaputte Datei → Meldung, Bild unverändert
    const writeText = async (path: string, text: string): Promise<void> => {
      const h = await window.veyra.fileOpenWrite(path)
      await window.veyra.fileWrite(h, 0, new TextEncoder().encode(text))
      await window.veyra.fileClose(h)
    }
    const n = 5
    const cube = ['# Selbsttest', 'TITLE "Rot-Blau"', `LUT_3D_SIZE ${n}`]
    for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let rr = 0; rr < n; rr++) cube.push(`${b / (n - 1)} ${g / (n - 1)} ${rr / (n - 1)}`)
    const lutPath = `${outDir}\\rot-blau.cube`
    await writeText(lutPath, cube.join('\r\n'))
    forgetLut(lutPath)
    const loaded = await loadLut(lutPath)
    check(loaded?.size === n && lutStatus(lutPath) === 'ok', 'LUT-Datei (.cube) gelesen')
    const swapped = await drawWith([use('lut', { lut: lutPath })])
    check(
      Math.abs(channel(swapped, 0) - channel(base, 2)) < 2 && Math.abs(channel(swapped, 2) - channel(base, 0)) < 2,
      `LUT wirkt: Rot und Blau vertauscht (Rot ${channel(base, 0).toFixed(1)} → ${channel(swapped, 0).toFixed(1)}, Blau ${channel(base, 2).toFixed(1)} → ${channel(swapped, 2).toFixed(1)})`
    )
    const halfLut = await drawWith([use('lut', { lut: lutPath, amount: 50 })])
    check(Math.abs(channel(halfLut, 0) - (channel(base, 0) + channel(base, 2)) / 2) < 2, 'LUT mit Stärke 50 %: halb gemischt')
    const badPath = `${outDir}\\kaputt.cube`
    await writeText(badPath, 'LUT_1D_SIZE 4\n0 0 0\n')
    forgetLut(badPath)
    await loadLut(badPath)
    const bad = await drawWith([use('lut', { lut: badPath })])
    check(/1D-LUTs/.test(lutStatus(badPath)) && meanDiff(bad, base) < 0.3, `Kaputte LUT-Datei: Meldung „${lutStatus(badPath)}“, Bild bleibt unverändert`)

    // LUT im Export (eigenes Fenster lädt die Datei selbst)
    const lutClipId = addEffectClip('lut', T - 0.5)
    const lutClip = s().project.clips.find((c): c is EffectClip => c.id === lutClipId)
    if (lutClip) {
      setEffectParam(lutClip.id, lutClip.effect.id, 'lut', 'lut', lutPath)
      await sleep(400)
      check(document.querySelector('[data-effect-clip] [data-lut-field]')?.textContent?.includes('rot-blau.cube') === true, 'Eigenschaften zeigen den Namen der LUT-Datei')
      const prevLut = await drawWith([], T + 0.5)
      const plainLut = pixels(await renderAt({ ...s().project, clips: s().project.clips.filter((c) => c.id !== lutClip.id) }, T + 0.5))
      await testExport(T, T + 1, 'export-lut.mp4', false)
      s().undo() // In/Out
      const eIn = new Input({ source: new UrlSource(mediaUrl(`${outDir}\\export-lut.mp4`)), formats: ALL_FORMATS })
      const eTrack = await eIn.getPrimaryVideoTrack()
      const eSample = eTrack ? await new VideoSampleSink(eTrack).getSample(0.5) : null
      if (eSample) {
        const vf = eSample.toVideoFrame()
        eSample.close()
        const ex = pixels(vf)
        vf.close()
        check(
          Math.abs(channel(ex, 0) - channel(prevLut, 0)) < 3 && Math.abs(channel(ex, 2) - channel(prevLut, 2)) < 3 && Math.abs(channel(ex, 0) - channel(plainLut, 2)) < 4,
          `Export mit LUT = Vorschau (Rot ${channel(ex, 0).toFixed(1)} ≈ ${channel(prevLut, 0).toFixed(1)}, Blau ${channel(ex, 2).toFixed(1)} ≈ ${channel(prevLut, 2).toFixed(1)})`
        )
      } else check(false, 'Exportiertes Bild mit LUT lesbar')
      eIn.dispose?.()
      s().undo() // LUT-Datei
      s().undo() // LUT-Clip
    } else check(false, 'LUT-Effekt-Clip eingefügt')
    check(JSON.stringify(s().project) === startLib, 'LUT-Test vollständig zurückgenommen')

    // d) Reiter „Effekte“: Kacheln mit echten Vorschaubildern
    s().select([])
    s().setPlayhead(T)
    useLibrary.setState({ tab: 'effects' })
    await effectThumbs()
    await sleep(500)
    check(document.querySelectorAll('[data-effect-tile]').length === EFFECTS.size, `Reiter „Effekte“ zeigt alle ${EFFECTS.size} Effekte als Kacheln`)
    const tileSat = (id: string): number => {
      const c = document.querySelector(`[data-effect-tile="${id}"] canvas`) as HTMLCanvasElement | null
      return c && c.width === 256 ? sat(pixels(c)) : -1
    }
    check(tileSat('grayscale') >= 0 && tileSat('grayscale') < 1.5 && tileSat('color-filter') > 10, `Kacheln zeigen den echten Effekt (Schwarz-Weiß ${tileSat('grayscale').toFixed(1)}, Farbfilter ${tileSat('color-filter').toFixed(1)})`)

    // Drüberfahren: Vorschau zeigt den Effekt, Projekt bleibt unverändert
    const prevCv = document.getElementById('veyra-preview') as HTMLCanvasElement
    await sleep(300)
    const satBefore = sat(pixels(prevCv))
    useLibrary.setState({ hoverEffect: 'grayscale' })
    await sleep(700)
    const satHover = sat(pixels(prevCv))
    useLibrary.setState({ hoverEffect: null })
    await sleep(600)
    const satAfter = sat(pixels(prevCv))
    check(
      satBefore > 5 && satHover < satBefore * 0.3 && Math.abs(satAfter - satBefore) < 1 && JSON.stringify(s().project) === startLib,
      `Drüberfahren: Vorschau zeigt den Effekt (Sättigung ${satBefore.toFixed(1)} → ${satHover.toFixed(1)} → ${satAfter.toFixed(1)}), Projekt unverändert`
    )

    // Klick ohne Auswahl → Effekt-Clip am Abspielkopf; mit ausgewähltem Video → nur auf diesen Clip
    click('[data-effect-tile="glitch"]')
    await sleep(200)
    const glitch = s().project.clips.find((c): c is EffectClip => c.type === 'effect' && c.effect.pluginId === 'glitch')
    check(!!glitch && Math.abs(glitch.start - T) < 0.02 && s().selection[0] === glitch.id, 'Klick ohne Auswahl: Effekt-Clip „Glitch“ am Abspielkopf (ausgewählt)')
    const under = clipsAt(s().project, T)
    const main = under.find((c): c is MediaClip => c.trackId === v1 && c.type === 'media')!
    const cam = under.find((c): c is MediaClip => c.trackId === v2 && c.type === 'media')
    const fxOf = (id: string): string[] => (s().project.clips.find((c) => c.id === id) as MediaClip).effects.map((e) => e.pluginId)
    s().select([main.id])
    await sleep(200)
    check(document.querySelector('[data-effect-library] [data-effect-target]')?.textContent?.includes('nur auf') === true, 'Hinweis im Reiter: Klick wirkt nur auf das ausgewählte Video')
    click('[data-effect-tile="rgb-split"]')
    await sleep(200)
    check(fxOf(main.id).includes('rgb-split') && !!document.querySelector('[data-clip-effects] [data-effect="rgb-split"]'), 'Klick mit ausgewähltem Video: RGB-Split nur auf diesem Clip')

    // Ziehen: auf einen Clip → nur dieser Clip; auf freie Fläche → Effekt-Clip
    s().setView(40, T - 10)
    await sleep(400)
    const tracksCv = document.getElementById('veyra-tracks') as HTMLCanvasElement
    const dropAt = (trackId: string, time: number, pluginId: string): void => {
      const row = layoutTracks(s().project.tracks).find((x) => x.track.id === trackId)!
      const rect = tracksCv.getBoundingClientRect()
      const x = rect.left + timeToX(time, { pxPerSec: s().pxPerSec, scrollTime: s().scrollTime })
      const y = rect.top + row.y + row.height / 2
      const dt = new DataTransfer()
      dt.setData(EFFECT_DRAG_TYPE, pluginId)
      setDraggedEffect(pluginId)
      tracksCv.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }))
      tracksCv.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }))
    }
    if (cam) {
      dropAt(v2, T, 'vignette')
      await sleep(200)
      check(fxOf(cam.id).includes('vignette') && fxOf(main.id).length === 1 && s().selection[0] === cam.id, 'Ziehen auf die Facecam: Vignette nur auf diesem Clip (ausgewählt)')
    } else check(false, 'Facecam-Clip für den Ziehen-Test gefunden')
    if (glitch) {
      dropAt(glitch.trackId, T + 8, 'flash')
      await sleep(200)
      const flash = s().project.clips.find((c): c is EffectClip => c.type === 'effect' && c.effect.pluginId === 'flash')
      check(
        !!flash && flash.trackId === glitch.trackId && Math.abs(flash.start - (T + 8)) < 0.5 && Math.abs(flash.duration - (EFFECTS.get('flash')?.duration ?? 0)) < 1e-6,
        `Ziehen auf freie Fläche der Effekt-Spur: Effekt-Clip „Blitz“ (Start ${flash?.start.toFixed(2)} s, Länge ${flash?.duration} s)`
      )
    }
    s().setPlayhead(T + 0.2)
    s().select([main.id])
    await sleep(900)
    await window.veyra.selftestCapture(`${outDir}\\effekte-reiter.png`)

    for (let i = 0; i < 40 && JSON.stringify(s().project) !== startLib; i++) s().undo()
    check(JSON.stringify(s().project) === startLib, 'Rückgängig nimmt alle Schritte aus dem Reiter „Effekte“ zurück')
    s().select([])
    useLibrary.setState({ tab: 'media' })
    r.dispose()
  }

  // ---- Übergänge (3.4): am Schnitt mit Bildsprung, über „+“ in der Timeline, Länge bleibt gleich, Export = Vorschau
  {
    const startTr = JSON.stringify(s().project)
    const durBefore = projectDuration(s().project)
    const trFails = new GlRenderer(new OffscreenCanvas(64, 36)).compileTransitions(TRANSITION_LIST)
    check(TRANSITIONS.size >= 3 && TRANSITION_ERRORS.length === 0 && trFails.length === 0, `${TRANSITIONS.size} Übergänge gültig, Shader übersetzt${trFails.length ? ` (Fehler: ${trFails.join(', ')})` : ''}`)
    // Video 2 (liegt bildfüllend darüber) ausblenden; hinter dem Schnitt bei 60 s 30 s Material überspringen → Bildsprung
    const CUT = 60
    s().exec({ label: 'Video 2 aus', run: (p) => setTrackFlag(p, v2, 'hidden', true) })
    const A = clipsOnTrack(s().project, v1).find((c) => Math.abs(clipEnd(c) - CUT) < 1e-6) as MediaClip | undefined
    const B = clipsOnTrack(s().project, v1).find((c) => Math.abs(c.start - CUT) < 1e-6) as MediaClip | undefined
    if (!A || !B) check(false, 'Schnitt bei 60 s auf Video 1 gefunden')
    else {
      s().exec({ label: 'Testaufbau: Sprung', run: (p) => ({ ...p, clips: p.clips.map((c) => (c.id === B.id ? { ...c, sourceIn: c.sourceIn + 30, duration: c.duration - 30 } : c)) }) })
      const otherClips = (p: Project): string => JSON.stringify(p.clips.filter((c) => c.trackId !== v1))
      const others0 = otherClips(s().project)
      const dur0 = projectDuration(s().project)
      const trCv = new OffscreenCanvas(W, H)
      const trR = new GlRenderer(trCv)
      /** Bild als kleine Pixelliste (160×90) für Vergleiche */
      const small = async (src: CanvasImageSource | Project, t = CUT): Promise<Uint8ClampedArray> => {
        let img: CanvasImageSource
        if ('clips' in (src as object)) {
          const layers = await framesAt(src as Project, t, () => null)
          trR.drawLayers(layers)
          closeLayers(layers)
          img = trCv.transferToImageBitmap()
        } else img = src as CanvasImageSource
        const cv = new OffscreenCanvas(160, 90)
        const cx = cv.getContext('2d')!
        cx.drawImage(img, 0, 0, 160, 90)
        return cx.getImageData(0, 0, 160, 90).data
      }
      /** mittlere Abweichung je Farbwert, optional nur Spalten x0…x1 (von 160) */
      const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray, x0 = 0, x1 = 160): number => {
        let sum = 0
        let n = 0
        for (let i = 0; i < a.length; i += 4) {
          const x = (i / 4) % 160
          if (x < x0 || x >= x1) continue
          sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
          n += 3
        }
        return sum / n
      }
      const meanLum = (a: Uint8ClampedArray): number => {
        let sum = 0
        for (let i = 0; i < a.length; i += 4) sum += 0.2126 * a[i] + 0.7152 * a[i + 1] + 0.0722 * a[i + 2]
        return sum / (a.length / 4)
      }
      // Bezug ohne Übergang: altes Bild kurz vor dem Schnitt, neues Bild am Schnitt
      const hardA = await small(s().project, CUT - 0.005)
      const hardB = await small(s().project, CUT)
      const jump = diff(hardA, hardB)
      check(jump > 12, `Testaufbau: Bildsprung am Schnitt (Abweichung ${jump.toFixed(1)})`)

      // a) Mit der Maus auf den Schnitt → „+“ → Auswahl → „Überblenden“
      s().select([])
      s().setView(40, CUT - 8)
      await sleep(400)
      const tracksCv = document.getElementById('veyra-tracks') as HTMLCanvasElement
      const badgePos = (): { x: number; y: number } | null => {
        const rows = layoutTracks(s().project.tracks)
        const b = cutBadges(s().project, rows, { pxPerSec: s().pxPerSec, scrollTime: s().scrollTime }, tracksCv.clientWidth).find((x) => x.clipId === A.id)
        const rect = tracksCv.getBoundingClientRect()
        return b ? { x: rect.left + b.x, y: rect.top + b.y } : null
      }
      const pointer = (type: string, at: { x: number; y: number }): void => {
        tracksCv.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: at.x, clientY: at.y, pointerId: 1, button: 0, isPrimary: true }))
      }
      const pos = badgePos()
      if (!pos) check(false, 'Knopf am Schnitt gefunden')
      else {
        pointer('pointermove', { x: pos.x + 6, y: pos.y })
        await sleep(150)
        pointer('pointerdown', pos)
        pointer('pointerup', pos)
        await sleep(200)
        check(!!document.querySelector('[data-transition-picker] [data-transition-pick="fade"]'), 'Maus auf den Schnitt + Klick auf „+“ öffnet die Übergangs-Auswahl')
        ;(document.querySelector('[data-transition-picker] [data-transition-pick="fade"]') as HTMLElement | null)?.click()
        await sleep(250)
      }
      const trOf = (): MediaClip['transition'] => (s().project.clips.find((c) => c.id === A.id) as MediaClip).transition
      check(trOf()?.pluginId === 'fade' && s().transitionSel === A.id && !!document.querySelector('[data-transition-inspector="fade"]'), 'Überblenden liegt am Schnitt, ist ausgewählt, Eigenschaften zeigen ihn')
      check(
        projectDuration(s().project) === dur0 && otherClips(s().project) === others0 && clipEnd(s().project.clips.find((c) => c.id === A.id)!) === CUT,
        `Gesamtlänge bleibt gleich (${dur0.toFixed(2)} s), Ton/andere Spuren unverändert, Schnitt bleibt bei ${CUT} s`
      )
      const fadeMid = await small(s().project, CUT)
      const avg = hardA.map((v, i) => (v + hardB[i]) / 2)
      check(
        diff(fadeMid, avg) < Math.max(4, jump * 0.2) && diff(fadeMid, hardA) > jump * 0.3 && diff(fadeMid, hardB) > jump * 0.3,
        `Überblenden: am Schnitt halb altes, halb neues Bild (Abweichung zur Mischung ${diff(fadeMid, avg).toFixed(1)}, zu alt ${diff(fadeMid, hardA).toFixed(1)}, zu neu ${diff(fadeMid, hardB).toFixed(1)})`
      )
      const early = await small(s().project, CUT - 0.24)
      check(diff(early, hardA) < diff(early, hardB) && transitionAt(s().project, v1, CUT - 0.26) === null, 'Vor dem Übergang altes Bild, Übergang beginnt 0,25 s vor dem Schnitt (Standardlänge 0,5 s)')

      // b) Art wechseln (Eigenschaften) → Schwarzblende: am Schnitt schwarz
      const pick = (sel: string, value: string): void => {
        const el = document.querySelector(sel) as HTMLSelectElement | null
        if (!el) return
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, value)
        el.dispatchEvent(new Event('change', { bubbles: true }))
      }
      pick('[data-transition-switch]', 'dip')
      await sleep(150)
      const dipMid = meanLum(await small(s().project, CUT))
      const dipQuarter = meanLum(await small(s().project, CUT - 0.125))
      check(trOf()?.pluginId === 'dip' && dipMid < 3 && dipQuarter > dipMid + 5, `Schwarzblende: am Schnitt schwarz (Helligkeit ${dipMid.toFixed(1)}), davor halb (${dipQuarter.toFixed(1)})`)

      // c) Länge über den Regler: 1 s
      const range = document.querySelector('[data-transition-duration] input[type="range"]') as HTMLInputElement | null
      if (range) {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(range, '1')
        range.dispatchEvent(new Event('input', { bubbles: true }))
        await sleep(150)
      }
      check(Math.abs((trOf()?.duration ?? 0) - 1) < 1e-6 && transitionAt(s().project, v1, CUT - 0.45)?.from.id === A.id && projectDuration(s().project) === dur0, 'Länge 1 s über den Regler: wirkt 0,5 s vor bis 0,5 s nach dem Schnitt, Gesamtlänge gleich')

      // d) Wischen (von links nach rechts): links schon neues, rechts noch altes Bild
      pick('[data-transition-switch]', 'wipe')
      await sleep(150)
      const wipeMid = await small(s().project, CUT)
      const leftNew = diff(wipeMid, hardB, 0, 64)
      const rightOld = diff(wipeMid, hardA, 96, 160)
      check(trOf()?.pluginId === 'wipe' && leftNew < jump * 0.35 && rightOld < jump * 0.35, `Wischen: links das neue Bild (Abweichung ${leftNew.toFixed(1)}), rechts das alte (${rightOld.toFixed(1)})`)

      // e) Abspielen über den Schnitt: flüssig, ohne gehaltene Bilder
      s().setPlayhead(CUT - 1.5)
      await sleep(600)
      const pb0 = { ...playbackStats }
      setRate(1)
      await sleep(3000)
      setRate(0)
      const pbFrames = playbackStats.newFrames - pb0.newFrames
      check(pbFrames > 60 && playbackStats.blankDraws - pb0.blankDraws <= 3, `Abspielen über den Übergang: ${pbFrames} neue Bilder (beide Clips gleichzeitig), ${playbackStats.blankDraws - pb0.blankDraws} gehaltene Bilder`)

      // f) Export = Vorschau (Wischen, 1 s um den Schnitt)
      await testExport(CUT - 0.5, CUT + 0.5, 'export-uebergang.mp4', false)
      s().undo() // In/Out
      const eIn = new Input({ source: new UrlSource(mediaUrl(`${outDir}\\export-uebergang.mp4`)), formats: ALL_FORMATS })
      const eTrack = await eIn.getPrimaryVideoTrack()
      const eSample = eTrack ? await new VideoSampleSink(eTrack).getSample(0.5) : null
      if (eSample) {
        const vf = eSample.toVideoFrame()
        const at = CUT - 0.5 + eSample.timestamp
        eSample.close()
        const exp = await small(vf)
        vf.close()
        const prev = await small(s().project, at)
        const d = diff(exp, prev)
        check(d < 6, `Export mit Übergang sieht aus wie die Vorschau (Abweichung ${d.toFixed(1)} bei ${at.toFixed(3)} s)`)
      } else check(false, 'Exportiertes Bild mit Übergang lesbar')
      eIn.dispose?.()

      // g) Auswahl per Klick auf den Knopf, Entf löscht, Rückgängig holt zurück; Speichern + Öffnen
      s().select([A.id])
      await sleep(150)
      const pos2 = badgePos()
      if (pos2) {
        pointer('pointerdown', pos2)
        pointer('pointerup', pos2)
        await sleep(150)
      }
      check(s().transitionSel === A.id && s().selection.length === 0, 'Klick auf den Übergangs-Knopf wählt den Übergang aus')
      s().setPlayhead(CUT)
      await sleep(900)
      await window.veyra.selftestCapture(`${outDir}\\uebergang.png`)
      const trFile = `${outDir}\\uebergang.veyra`
      await window.veyra.projectSave(trFile, s().project)
      const reopened = (await window.veyra.projectOpen(trFile)).project
      const back = reopened.clips.find((c) => c.id === A.id) as MediaClip | undefined
      check(back?.transition?.pluginId === 'wipe' && Math.abs((back.transition.duration ?? 0) - 1) < 1e-6, 'Speichern + Öffnen: Übergang bleibt erhalten')
      runCommand('delete')
      await sleep(100)
      check(!trOf() && s().transitionSel === null && s().project.clips.some((c) => c.id === B.id), 'Entf entfernt nur den Übergang (beide Clips bleiben)')
      s().undo()
      check(trOf()?.pluginId === 'wipe', 'Rückgängig holt den Übergang zurück')
      trR.dispose()
    }
    for (let i = 0; i < 40 && JSON.stringify(s().project) !== startTr; i++) s().undo()
    check(JSON.stringify(s().project) === startTr && projectDuration(s().project) === durBefore, 'Rückgängig nimmt alle Übergangs-Schritte zurück')
    s().select([])
  }

  // ---- Übergänge (3.5): alle Übergänge (Anfang = altes, Ende = neues Bild), Richtungen, Tempo, Reiter „Übergänge“
  {
    const startLib = JSON.stringify(s().project)
    const trFails = new GlRenderer(new OffscreenCanvas(64, 36)).compileTransitions(TRANSITION_LIST)
    check(TRANSITIONS.size >= 15 && TRANSITION_ERRORS.length === 0 && trFails.length === 0, `${TRANSITIONS.size} Übergänge gültig, alle Shader übersetzt${trFails.length ? ` (Fehler: ${trFails.join(', ')})` : ''}`)
    const SW = 640
    const SH = 360
    const cv = new OffscreenCanvas(SW, SH)
    const rr = new GlRenderer(cv)
    const fa = new VideoFrame(sampleImage(), { timestamp: 0 })
    const fb = new VideoFrame(sampleSea(), { timestamp: 0 })
    /** Bild als 160×90-Pixelliste */
    const grab = (): Uint8ClampedArray => {
      const img = cv.transferToImageBitmap()
      const c2 = new OffscreenCanvas(160, 90)
      const cx = c2.getContext('2d')!
      cx.drawImage(img, 0, 0, 160, 90)
      img.close()
      return cx.getImageData(0, 0, 160, 90).data
    }
    const plain = (f: VideoFrame): Uint8ClampedArray => {
      rr.drawLayers([{ frame: f, transform: DEFAULT_TRANSFORM }])
      return grab()
    }
    const at = (id: string, progress: number, params: Record<string, EffectParamValue> = {}): Uint8ClampedArray => {
      const m = TRANSITIONS.get(id)!
      rr.drawLayers([{ transition: true, from: { frame: fa, transform: DEFAULT_TRANSFORM }, to: { frame: fb, transform: DEFAULT_TRANSFORM }, use: { manifest: m, params: resolveParams(m, params), progress } }])
      return grab()
    }
    /** mittlere Abweichung je Farbwert im Bereich [x0,x1)×[y0,y1) (Pixel von 160×90, y nach unten) */
    const diffR = (a: Uint8ClampedArray, b: Uint8ClampedArray, x0 = 0, y0 = 0, x1 = 160, y1 = 90): number => {
      let sum = 0
      let n = 0
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const i = (y * 160 + x) * 4
          sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
          n += 3
        }
      }
      return sum / n
    }
    const A0 = plain(fa)
    const B0 = plain(fb)
    const bad: string[] = []
    const detail: string[] = []
    for (const m of TRANSITION_LIST) {
      const d0 = diffR(at(m.id, 0), A0)
      const d1 = diffR(at(m.id, 1), B0)
      const mid = at(m.id, 0.5)
      const dm = Math.min(diffR(mid, A0), diffR(mid, B0))
      detail.push(`${m.id} ${d0.toFixed(1)}/${dm.toFixed(1)}/${d1.toFixed(1)}`)
      if (d0 > 1 || d1 > 1 || dm < 2) bad.push(m.id)
    }
    log(`Übergänge (Anfang/Mitte/Ende): ${detail.join(', ')}`)
    check(bad.length === 0, `Jeder Übergang beginnt exakt mit dem alten und endet exakt mit dem neuen Bild, dazwischen passiert etwas${bad.length ? ` (falsch: ${bad.join(', ')})` : ''}`)

    // Richtungen: „Schieben nach oben“ → unten kommt das neue Bild herein (dessen obere Hälfte)
    const up = at('push', 0.5, { direction: 'up' })
    const upNew = diffR(up, B0, 0, 47, 160, 90) // untere Bildhälfte …
    const shiftedB = new Uint8ClampedArray(B0.length)
    for (let y = 0; y < 45; y++) shiftedB.set(B0.subarray(y * 640, (y + 1) * 640), (y + 45) * 640) // … zeigt die obere Hälfte von B
    const upOk = diffR(up, shiftedB, 0, 47, 160, 88) < 4 && upNew > 4
    check(upOk, `Schieben „Nach oben“: unten erscheint das neue Bild (Abweichung zur oberen Hälfte des neuen Bilds ${diffR(up, shiftedB, 0, 47, 160, 88).toFixed(1)})`)
    // Uhr bei einem Viertel: oben rechts schon neu, oben links noch alt (im Uhrzeigersinn ab 12 Uhr)
    const clock = at('clock', 0.25)
    const tr = diffR(clock, B0, 90, 5, 155, 40)
    const tl = diffR(clock, A0, 5, 5, 70, 40)
    check(tr < 2 && tl < 2, `Uhr im Uhrzeigersinn: oben rechts neu (${tr.toFixed(1)}), oben links alt (${tl.toFixed(1)})`)

    // Tempo der aufwendigsten Übergänge in voller Größe
    {
      const bigCv = new OffscreenCanvas(W, H)
      const big = new GlRenderer(bigCv)
      const times: string[] = []
      let worst = 0
      for (const id of ['blur', 'zoom', 'glitch']) {
        const m = TRANSITIONS.get(id)!
        const layers: Layer[] = [{ transition: true, from: { frame: fa, transform: DEFAULT_TRANSFORM }, to: { frame: fb, transform: DEFAULT_TRANSFORM }, use: { manifest: m, params: defaultParams(m), progress: 0.5 } }]
        big.drawLayers(layers)
        big.finish()
        const t0 = performance.now()
        for (let i = 0; i < 20; i++) big.drawLayers(layers)
        big.finish()
        const ms = (performance.now() - t0) / 20
        worst = Math.max(worst, ms)
        times.push(`${id} ${ms.toFixed(2)} ms`)
      }
      big.dispose()
      check(worst < 12, `Übergänge in ${W}×${H} schnell genug (${times.join(', ')})`)
    }
    fa.close()
    fb.close()
    rr.dispose()

    // ---- Reiter „Übergänge“
    const click = (sel: string): void => (document.querySelector(sel) as HTMLElement | null)?.click()
    const CUT = 60
    s().exec({ label: 'Video 2 aus', run: (p) => setTrackFlag(p, v2, 'hidden', true) })
    const A = clipsOnTrack(s().project, v1).find((c) => Math.abs(clipEnd(c) - CUT) < 1e-6) as MediaClip | undefined
    click('[data-tab="transitions"]')
    await sleep(300)
    const tiles = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-transition-library] [data-transition-tile]')]
    let drawn = 0
    for (let i = 0; i < 40 && drawn < TRANSITIONS.size; i++) {
      await sleep(100)
      drawn = tiles().filter((t) => {
        const c = t.querySelector('canvas')!
        if (c.width !== 256) return false
        const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data
        let lo = 255
        let hi = 0
        for (let k = 0; k < d.length; k += 4 * 97) {
          lo = Math.min(lo, d[k + 2])
          hi = Math.max(hi, d[k + 2])
        }
        return hi - lo > 30
      }).length
    }
    check(tiles().length === TRANSITIONS.size && drawn === TRANSITIONS.size, `Reiter „Übergänge“: ${tiles().length} Kacheln, ${drawn} mit Vorschaubild`)
    // Drüberfahren: Kachel spielt den Übergang als Schleife ab
    const fadeTile = document.querySelector<HTMLElement>('[data-transition-tile="circle"]')
    const cvTile = fadeTile?.querySelector('canvas')
    fadeTile?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }))
    await sleep(500)
    const f1 = cvTile?.dataset['frame']
    await sleep(400)
    const f2 = cvTile?.dataset['frame']
    fadeTile?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }))
    await sleep(100)
    check(f1 !== undefined && f2 !== undefined && f1 !== f2 && cvTile?.dataset['frame'] === undefined, `Drüberfahren: Kachel spielt den Übergang ab (Bild ${f1} → ${f2}), danach wieder Standbild`)

    if (!A) check(false, 'Schnitt bei 60 s auf Video 1 gefunden')
    else {
      const trOf = (): MediaClip['transition'] => (s().project.clips.find((c) => c.id === A.id) as MediaClip).transition
      const hintKind = (): string | undefined => document.querySelector<HTMLElement>('[data-transition-target]')?.dataset['transitionTarget']
      // kein Schnitt in der Nähe → nichts passiert
      s().select([])
      s().setPlayhead(30)
      await sleep(150)
      const before = JSON.stringify(s().project)
      click('[data-transition-tile="push"]')
      await sleep(150)
      check(hintKind() === '' && JSON.stringify(s().project) === before, 'Klick ohne Schnitt in der Nähe: Hinweis, Projekt unverändert')
      // Abspielkopf am Schnitt → Klick setzt den Übergang dorthin
      s().setPlayhead(CUT + 0.5)
      await sleep(150)
      const kCut = hintKind()
      click('[data-transition-tile="push"]')
      await sleep(200)
      check(kCut === 'cut' && trOf()?.pluginId === 'push' && s().transitionSel === A.id, 'Abspielkopf am Schnitt: Klick setzt „Schieben“ auf den Schnitt (ausgewählt)')
      // Auswahl-Parameter in den Eigenschaften: Richtung
      const sel = document.querySelector('[data-transition-params="push"] [data-param-choice="direction"]') as HTMLSelectElement | null
      if (sel) {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(sel, 'up')
        sel.dispatchEvent(new Event('change', { bubbles: true }))
        await sleep(150)
      }
      check(trOf()?.params['direction'] === 'up', 'Eigenschaften: Richtung „Nach oben“ als Auswahl einstellbar')
      // ausgewählter Übergang → Klick ersetzt ihn (Länge bleibt)
      s().exec({ label: 'Länge', run: (p) => updateTransition(p, A.id, { duration: 1.2 }) })
      await sleep(100)
      const kRep = hintKind()
      click('[data-transition-tile="circle"]')
      await sleep(200)
      check(kRep === 'replace' && trOf()?.pluginId === 'circle' && Math.abs((trOf()?.duration ?? 0) - 1.2) < 1e-6, 'Übergang ausgewählt: Klick ersetzt ihn durch „Kreis“, Länge bleibt 1,2 s')
      // ausgewählter Clip → Übergang an sein Ende
      s().select([A.id])
      await sleep(150)
      const kClip = hintKind()
      click('[data-transition-tile="zoom"]')
      await sleep(200)
      check(kClip === 'clip' && trOf()?.pluginId === 'zoom', 'Clip ausgewählt: Klick setzt „Zoom“ an sein Ende')
      // Ziehen: neben den Schnitt (innerhalb 40 Pixel) → dort; weit weg → nichts
      s().selectTransition(A.id)
      runCommand('delete')
      await sleep(100)
      s().setView(40, CUT - 8)
      await sleep(300)
      const tracksCv = document.getElementById('veyra-tracks') as HTMLCanvasElement
      const dropAt = (dx: number, id: string): void => {
        const row = layoutTracks(s().project.tracks).find((x) => x.track.id === v1)!
        const rect = tracksCv.getBoundingClientRect()
        const x = rect.left + timeToX(CUT, { pxPerSec: s().pxPerSec, scrollTime: s().scrollTime }) + dx
        const y = rect.top + row.y + row.height / 2
        const dt = new DataTransfer()
        dt.setData(TRANSITION_DRAG_TYPE, id)
        setDraggedTransition(id)
        tracksCv.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }))
        tracksCv.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt }))
      }
      dropAt(200, 'blinds')
      await sleep(150)
      const far = trOf()
      dropAt(25, 'blinds')
      await sleep(200)
      check(!far && trOf()?.pluginId === 'blinds' && s().transitionSel === A.id, 'Ziehen: weit weg vom Schnitt → nichts; neben den Schnitt → „Jalousie“ sitzt dort (ausgewählt)')
      s().setPlayhead(CUT - 0.1)
      await sleep(300)
      document.querySelector<HTMLElement>('[data-transition-tile="spin"]')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true, relatedTarget: document.body }))
      await sleep(900)
      await window.veyra.selftestCapture(`${outDir}\\uebergaenge-reiter.png`)
      document.querySelector<HTMLElement>('[data-transition-tile="spin"]')?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }))
    }
    for (let i = 0; i < 40 && JSON.stringify(s().project) !== startLib; i++) s().undo()
    check(JSON.stringify(s().project) === startLib, 'Rückgängig nimmt alle Schritte aus dem Reiter „Übergänge“ zurück')
    s().select([])
    useLibrary.setState({ tab: 'media' })
  }

  // ---- Keyframes (3.6): Lage ändert sich über die Zeit – Vorschau, Ziehen, Text, Abspielen, Export, Teilen, Speichern
  {
    const startKf = JSON.stringify(s().project)
    s().exec({ label: 'Video 2 aus', run: (p) => setTrackFlag(p, v2, 'hidden', true) })
    const KT = 40
    const K = clipsOnTrack(s().project, v1).find((c) => c.start < KT - 2 && clipEnd(c) > KT + 2) as MediaClip | undefined
    if (!K) check(false, 'Video-Clip um 40 s auf Video 1 gefunden')
    else {
      const kCv = new OffscreenCanvas(W, H)
      const kR = new GlRenderer(kCv)
      /** Bild als kleine Pixelliste (160×90) */
      const smallK = async (src: Project | CanvasImageSource, t: number): Promise<Uint8ClampedArray> => {
        let img: CanvasImageSource
        if ('clips' in (src as object)) {
          const layers = await framesAt(src as Project, t, () => null)
          kR.drawLayers(layers)
          closeLayers(layers)
          img = kCv.transferToImageBitmap()
        } else img = src as CanvasImageSource
        const cv = new OffscreenCanvas(160, 90)
        const cx = cv.getContext('2d')!
        cx.drawImage(img, 0, 0, 160, 90)
        return cx.getImageData(0, 0, 160, 90).data
      }
      const diffK = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
        let sum = 0
        for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
        return sum / ((a.length / 4) * 3)
      }
      /** dasselbe Projekt, aber der Clip mit fester Lage statt Keyframes */
      const fixedAt = (p: Project, id: string, patch: Partial<Transform>): Project => ({
        ...p,
        clips: p.clips.map((c) => (c.id === id && c.type === 'media' ? { ...c, keyframes: undefined, transform: { ...c.transform, ...patch } } : c))
      })
      // Zoom heraus + nach links: 100 % → 50 %, Mitte → 30 % (Verlauf „Sanft“), von 39 s bis 41 s
      s().exec({
        label: 'Keyframes',
        run: (p) => {
          let q = setKeyframe(p, K.id, 'scale', KT - 1, 1, 'inOut')
          q = setKeyframe(q, K.id, 'scale', KT + 1, 0.5)
          q = setKeyframe(q, K.id, 'x', KT - 1, 0.5, 'inOut')
          return setKeyframe(q, K.id, 'x', KT + 1, 0.3)
        }
      })
      const p0 = s().project
      const e25 = 0.0625 // „Sanft“ bei einem Viertel
      const cases: Array<[number, Partial<Transform>]> = [
        [KT - 1.5, { scale: 1, x: 0.5 }],
        [KT - 0.5, { scale: 1 - 0.5 * e25, x: 0.5 - 0.2 * e25 }],
        [KT, { scale: 0.75, x: 0.4 }],
        [KT + 1.5, { scale: 0.5, x: 0.3 }]
      ]
      const devs: string[] = []
      let worst = 0
      for (const [t, patch] of cases) {
        const d = diffK(await smallK(p0, t), await smallK(fixedAt(p0, K.id, patch), t))
        worst = Math.max(worst, d)
        devs.push(`${t} s: ${d.toFixed(1)}`)
      }
      const visible = diffK(await smallK(p0, KT), await smallK(fixedAt(p0, K.id, { scale: 1, x: 0.5 }), KT))
      check(worst < 1.5 && visible > 5, `Keyframes in der Vorschau: Zoom + Bewegung genau nach Kurve (${devs.join(', ')}; ohne Keyframes ${visible.toFixed(1)})`)

      // Ziehen im Vorschaubild am Keyframe ändert den Keyframe, nicht die feste Lage
      s().setPlayhead(KT + 1)
      s().select([K.id])
      await sleep(600)
      const pv = document.getElementById('veyra-preview') as HTMLCanvasElement
      const rect = pv.getBoundingClientRect()
      const kk = rect.width / W
      const ptrK = (type: string, x: number, y: number): void => {
        pv.dispatchEvent(
          new PointerEvent(type, { bubbles: true, cancelable: true, clientX: rect.left + x * kk, clientY: rect.top + y * kk, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, isPrimary: true, pointerType: 'mouse' })
        )
      }
      ptrK('pointerdown', 0.3 * W, 0.5 * H)
      for (let i = 1; i <= 10; i++) {
        ptrK('pointermove', 0.3 * W + i * 10, 0.5 * H)
        await sleep(16)
      }
      ptrK('pointerup', 0.3 * W + 100, 0.5 * H)
      await sleep(50)
      const kc = s().project.clips.find((c) => c.id === K.id) as MediaClip
      const xs = kc.keyframes?.x ?? []
      check(xs.length === 2 && Math.abs(xs[1].value - (0.3 + 100 / W)) < 0.002 && kc.transform.x === 0.5, `Ziehen am Keyframe ändert den Keyframe (x ${(xs[1]?.value * 100).toFixed(1)} %), feste Lage bleibt`)
      if (JSON.stringify(s().project) !== JSON.stringify(p0)) s().undo()

      // Text mit Keyframes: Position und Größe (Größe wird in Stufen gezeichnet und passend skaliert)
      const txt = createTextClip('', KT - 2, 'Keyframe')
      s().exec({
        label: 'Text',
        run: (p) => {
          let q = insertTextClip(p, { ...txt, duration: 4 })
          q = setKeyframe(q, txt.id, 'y', KT - 1, 0.8)
          q = setKeyframe(q, txt.id, 'y', KT + 1, 0.2)
          q = setKeyframe(q, txt.id, 'scale', KT - 1, 1)
          return setKeyframe(q, txt.id, 'scale', KT + 1, 2)
        }
      })
      const tc = s().project.clips.find((c) => c.id === txt.id) as TextClip | undefined
      if (tc) {
        const a = textSprite(tc, W, H, KT - 1)
        const b = textSprite(tc, W, H, KT)
        const c = textSprite(tc, W, H, KT + 1)
        const okPos = Math.abs(a.cy - 0.8 * H) < 0.5 && Math.abs(b.cy - 0.5 * H) < 0.5 && Math.abs(c.cy - 0.2 * H) < 0.5
        const r15 = b.width / a.width
        const r2 = c.width / a.width
        check(okPos && Math.abs(r15 - 1.5) < 0.03 && Math.abs(r2 - 2) < 0.03, `Text mit Keyframes: wandert nach oben, wird größer (×${r15.toFixed(2)} in der Mitte, ×${r2.toFixed(2)} am Ende)`)
      } else check(false, 'Text-Clip für Keyframes eingefügt')

      // Abspielen über die Keyframes: flüssig, ohne gehaltene Bilder
      s().select([])
      s().setPlayhead(KT - 1.5)
      await sleep(600)
      const pb0 = { ...playbackStats }
      setRate(1)
      await sleep(3000)
      setRate(0)
      const pbFrames = playbackStats.newFrames - pb0.newFrames
      check(pbFrames > 60 && playbackStats.blankDraws - pb0.blankDraws <= 3, `Abspielen mit Keyframes: ${pbFrames} neue Bilder, ${playbackStats.blankDraws - pb0.blankDraws} gehaltene Bilder`)

      // Export = Vorschau
      await testExport(KT - 0.5, KT + 0.5, 'export-keyframes.mp4', false)
      s().undo() // In/Out
      const eIn = new Input({ source: new UrlSource(mediaUrl(`${outDir}\\export-keyframes.mp4`)), formats: ALL_FORMATS })
      const eTrack = await eIn.getPrimaryVideoTrack()
      const eSample = eTrack ? await new VideoSampleSink(eTrack).getSample(0.3) : null
      if (eSample) {
        const vf = eSample.toVideoFrame()
        const at = KT - 0.5 + eSample.timestamp
        eSample.close()
        const exp = await smallK(vf, at)
        vf.close()
        const d = diffK(exp, await smallK(s().project, at))
        check(d < 6, `Export mit Keyframes sieht aus wie die Vorschau (Abweichung ${d.toFixed(1)} bei ${at.toFixed(3)} s)`)
      } else check(false, 'Exportiertes Bild mit Keyframes lesbar')
      eIn.dispose?.()

      // Teilen mitten in der Bewegung: beide Stücke sehen genau aus wie vorher
      const before = [await smallK(s().project, KT - 0.25), await smallK(s().project, KT + 0.25)]
      s().exec({ label: 'Teilen', run: (p) => splitClip(p, K.id, KT) })
      const after = [await smallK(s().project, KT - 0.25), await smallK(s().project, KT + 0.25)]
      const pieces = clipsOnTrack(s().project, v1).filter((c) => c.start < KT + 2 && clipEnd(c) > KT - 2)
      check(pieces.length === 2 && diffK(before[0], after[0]) < 0.5 && diffK(before[1], after[1]) < 0.5, `Teilen mitten im Zoom: beide Stücke unverändert (${diffK(before[0], after[0]).toFixed(1)} / ${diffK(before[1], after[1]).toFixed(1)})`)

      // Speichern + Öffnen
      const kfFile = `${outDir}\\keyframes.veyra`
      await window.veyra.projectSave(kfFile, s().project)
      const reopened = (await window.veyra.projectOpen(kfFile)).project
      const kfOf = (p: Project): string => JSON.stringify(p.clips.map((c) => (c.type === 'effect' ? null : (c.keyframes ?? null))))
      check(kfOf(reopened) === kfOf(s().project) && reopened.clips.some((c) => c.type !== 'effect' && c.keyframes), 'Speichern + Öffnen: Keyframes bleiben erhalten')

      s().setPlayhead(KT)
      await sleep(900)
      await window.veyra.selftestCapture(`${outDir}\\keyframes.png`)
      kR.dispose()
    }
    for (let i = 0; i < 40 && JSON.stringify(s().project) !== startKf; i++) s().undo()
    check(JSON.stringify(s().project) === startKf, 'Rückgängig nimmt alle Keyframe-Schritte zurück')
    s().select([])
  }

  // ---- Keyframes bedienen (3.7): Rauten in den Eigenschaften, Regler, Verlauf, Springen, Rauten auf dem Clip, Ziehen, Entf
  {
    const startUi = JSON.stringify(s().project)
    s().exec({ label: 'Video 2 aus', run: (p) => setTrackFlag(p, v2, 'hidden', true) })
    const KT = 40
    const K = clipsOnTrack(s().project, v1).find((c) => c.start < KT - 2 && clipEnd(c) > KT + 2) as MediaClip | undefined
    if (!K) check(false, 'Video-Clip um 40 s auf Video 1 gefunden')
    else {
      const q = <T extends Element = HTMLElement>(sel: string): T | null => document.querySelector<T>(sel)
      const kc = (): MediaClip => s().project.clips.find((c) => c.id === K.id) as MediaClip
      const state = (g: string): string | undefined => q(`[data-kf-toggle="${g}"]`)?.dataset['kfState']
      const range = (field: string): HTMLInputElement | null => q<HTMLInputElement>(`[data-tf-row="${field}"] input[type="range"]`)
      const setRange = async (field: string, v: number): Promise<void> => {
        const el = range(field)
        if (!el) return
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, String(v))
        el.dispatchEvent(new Event('input', { bubbles: true }))
        await sleep(120)
      }
      const at = async (t: number): Promise<void> => {
        s().setPlayhead(t)
        await sleep(150)
      }
      s().select([K.id])
      await at(KT - 1)
      const emptyBar = !!q('[data-kf-bar="empty"]') && state('scale') === 'none'
      q('[data-kf-toggle="scale"]')?.click()
      await sleep(150)
      check(emptyBar && state('scale') === 'on' && kc().keyframes?.scale?.length === 1 && !!q('[data-kf-bar="active"]'), 'Raute „Größe“ setzt einen Keyframe am Abspielkopf (gefüllte Raute)')
      // woanders: Raute zeigt „Keyframes woanders“; Regler ändern setzt dort automatisch einen Keyframe
      await at(KT + 1)
      const offState = state('scale')
      await setRange('scale', 50)
      check(offState === 'off' && state('scale') === 'on' && JSON.stringify(kc().keyframes?.scale?.map((k) => k.value)) === '[1,0.5]' && kc().transform.scale === 1, 'Regler bei vorhandenen Keyframes: neuer Keyframe am Abspielkopf (100 % → 50 %)')
      // Position: eine Raute setzt waagrecht + senkrecht
      q('[data-kf-toggle="position"]')?.click()
      await sleep(150)
      const posStates = [...document.querySelectorAll<HTMLElement>('[data-kf-toggle="position"]')].map((b) => b.dataset['kfState'])
      check(posStates.length === 2 && posStates.every((x) => x === 'on') && kc().keyframes?.x?.length === 1 && kc().keyframes?.y?.length === 1, 'Raute „Position“ setzt waagrecht und senkrecht zusammen')
      // Regler zeigen den Wert am Abspielkopf
      await at(KT)
      const mid = range('scale')?.value
      check(mid === '75', `Regler folgen dem Abspielkopf (Größe in der Mitte ${mid} %)`)
      // Verlauf am Keyframe
      await at(KT - 1)
      const ease = q<HTMLSelectElement>('[data-kf-ease]')
      if (ease) {
        Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(ease, 'inOut')
        ease.dispatchEvent(new Event('change', { bubbles: true }))
        await sleep(150)
      }
      await at(KT - 0.5)
      const soft = range('scale')?.value
      check(kc().keyframes?.scale?.[0].ease === 'inOut' && soft === '97', `Verlauf „Sanft“ am Keyframe einstellbar (Größe bei einem Viertel ${soft} % statt 88 %)`)
      // Springen
      await at(KT)
      q('[data-kf-jump="next"]')?.click()
      await sleep(150)
      const nextAt = s().playhead
      q('[data-kf-jump="prev"]')?.click()
      await sleep(150)
      check(Math.abs(nextAt - (KT + 1)) < 1e-6 && Math.abs(s().playhead - (KT - 1)) < 1e-6 && s().keyframeSel?.clipId === K.id, 'Pfeile springen zum nächsten/vorherigen Keyframe (und wählen ihn aus)')

      // Rauten auf dem Clip: anklicken = auswählen + hinspringen, ziehen = verschieben (nicht über Nachbarn hinaus)
      s().select([])
      s().setView(40, KT - 8)
      await at(KT + 3)
      const tracksCv = document.getElementById('veyra-tracks') as HTMLCanvasElement
      const marks = (): ReturnType<typeof keyframeMarks> =>
        keyframeMarks(s().project, layoutTracks(s().project.tracks), { pxPerSec: s().pxPerSec, scrollTime: s().scrollTime }, tracksCv.clientWidth).filter((m) => m.clipId === K.id)
      const ptrT = (type: string, x: number, y: number): void => {
        const r = tracksCv.getBoundingClientRect()
        tracksCv.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: r.left + x, clientY: r.top + y, pointerId: 1, button: 0, buttons: type === 'pointerup' ? 0 : 1, isPrimary: true }))
      }
      const dragMark = async (m: { x: number; y: number }, dx: number): Promise<void> => {
        ptrT('pointerdown', m.x, m.y)
        for (let i = 1; i <= 8; i++) {
          ptrT('pointermove', m.x + (dx * i) / 8, m.y)
          await sleep(16)
        }
        ptrT('pointerup', m.x + dx, m.y)
        await sleep(150)
      }
      const m0 = marks()
      const right = m0.find((m) => Math.abs(m.time - (KT + 1)) < 1e-6)
      if (right) {
        ptrT('pointerdown', right.x, right.y + 2)
        ptrT('pointerup', right.x, right.y + 2)
        await sleep(150)
      }
      check(m0.length === 2 && !!right && s().keyframeSel?.time === KT + 1 && Math.abs(s().playhead - (KT + 1)) < 1e-6 && s().selection[0] === K.id, 'Raute auf dem Clip anklicken: Keyframe ausgewählt, Abspielkopf springt hin')
      if (right) await dragMark(right, 20) // 40 px/s → +0,5 s
      const t1 = keyframeTimes(kc())
      check(JSON.stringify(t1) === JSON.stringify([KT - 1, KT + 1.5]) && s().keyframeSel?.time === KT + 1.5, `Raute ziehen verschiebt den Keyframe (jetzt bei ${t1.map((t) => t.toFixed(2)).join(' / ')} s)`)
      const left = marks().find((m) => Math.abs(m.time - (KT - 1)) < 1e-6)
      if (left) await dragMark(left, 400) // weit über den Nachbarn hinaus
      const t2 = keyframeTimes(kc())
      check(t2.length === 2 && Math.abs(t2[0] - (KT + 1.5 - 1 / s().project.settings.fps)) < 1e-6, 'Ziehen über den Nachbarn hinaus: bleibt ein Bild davor stehen')
      s().undo()
      await sleep(100)
      // Entf löscht den ausgewählten Keyframe (alle Werte an der Stelle), der Clip bleibt
      s().selectKeyframe(K.id, KT + 1.5)
      await sleep(100)
      runCommand('delete')
      await sleep(150)
      const afterDel = kc()
      check(!!afterDel && JSON.stringify(keyframeTimes(afterDel)) === JSON.stringify([KT - 1]) && s().keyframeSel === null, 'Entf löscht den ausgewählten Keyframe, der Clip bleibt')
      s().undo()
      await sleep(100)
      // Abspielkopf nicht auf dem Clip → Hinweis statt Keyframe
      s().select([K.id])
      await at(clipEnd(K) + 0.5)
      const before = JSON.stringify(s().project)
      q('[data-kf-toggle="rotation"]')?.click()
      await sleep(150)
      check(JSON.stringify(s().project) === before, 'Abspielkopf neben dem Clip: Raute setzt nichts (Hinweis)')
      // Bild für die Doku: Keyframe ausgewählt, Eigenschaften mit Verlauf
      s().selectKeyframe(K.id, KT - 1)
      await sleep(900)
      await window.veyra.selftestCapture(`${outDir}\\keyframes-bedienen.png`)
      // Alle löschen: Lage bleibt wie gerade zu sehen
      await at(KT)
      const look = transformAt(kc(), KT)
      q('[data-action="clear-keyframes"]')?.click()
      await sleep(150)
      check(!kc().keyframes && Math.abs(kc().transform.scale - look.scale) < 1e-9 && !!q('[data-kf-bar="empty"]'), `„Alle löschen“: keine Keyframes mehr, Lage bleibt (Größe ${(look.scale * 100).toFixed(0)} %)`)
    }
    for (let i = 0; i < 60 && JSON.stringify(s().project) !== startUi; i++) s().undo()
    check(JSON.stringify(s().project) === startUi, 'Rückgängig nimmt alle Keyframe-Bedienschritte zurück')
    s().select([])
  }

  // ---- Zoom-Vorlagen (3.8): ein Klick erzeugt Keyframes – Punch-in, Stärke, Ken Burns ohne schwarzen Rand, Zoom-Shake
  {
    const startZoom = JSON.stringify(s().project)
    s().exec({ label: 'Video 2 aus', run: (p) => setTrackFlag(p, v2, 'hidden', true) })
    const KT = 40
    const K = clipsOnTrack(s().project, v1).find((c) => c.start < KT - 2 && clipEnd(c) > KT + 5) as MediaClip | undefined
    if (!K) check(false, 'Video-Clip um 40 s auf Video 1 gefunden')
    else {
      const zCv = new OffscreenCanvas(W, H)
      const zR = new GlRenderer(zCv)
      const smallZ = async (p: Project, t: number): Promise<Uint8ClampedArray> => {
        const layers = await framesAt(p, t, () => null)
        zR.drawLayers(layers)
        closeLayers(layers)
        const img = zCv.transferToImageBitmap()
        const cv = new OffscreenCanvas(160, 90)
        const cx = cv.getContext('2d')!
        cx.drawImage(img, 0, 0, 160, 90)
        img.close()
        return cx.getImageData(0, 0, 160, 90).data
      }
      const diffZ = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
        let sum = 0
        for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
        return sum / ((a.length / 4) * 3)
      }
      /** Helligkeit des Bildrands (je 1 Pixel breit) – schwarz = Rand sichtbar */
      const edges = (d: Uint8ClampedArray): number => {
        const lum = (x: number, y: number): number => {
          const i = (y * 160 + x) * 4
          return (d[i] + d[i + 1] + d[i + 2]) / 3
        }
        let mn = 255
        let sum = 0
        for (let y = 0; y < 90; y++) sum += lum(0, y)
        mn = Math.min(mn, sum / 90)
        sum = 0
        for (let y = 0; y < 90; y++) sum += lum(159, y)
        mn = Math.min(mn, sum / 90)
        sum = 0
        for (let x = 0; x < 160; x++) sum += lum(x, 0)
        mn = Math.min(mn, sum / 160)
        sum = 0
        for (let x = 0; x < 160; x++) sum += lum(x, 89)
        return Math.min(mn, sum / 160)
      }
      const zc = (): MediaClip => s().project.clips.find((c) => c.id === K.id) as MediaClip
      const btn = (id: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-zoom-preset="${id}"]`)
      s().select([K.id])
      s().setPlayhead(KT)
      await sleep(300)
      document.querySelector('[data-zoom-presets]')?.scrollIntoView({ block: 'center' })
      const p0 = s().project
      check(document.querySelectorAll('[data-zoom-preset]').length >= 5, `Eigenschaften zeigen ${document.querySelectorAll('[data-zoom-preset]').length} Zoom-Vorlagen`)
      // Punch-in am Abspielkopf
      btn('punch-in')?.click()
      await sleep(200)
      const pTimes = keyframeTimes(zc())
      const same0 = diffZ(await smallZ(s().project, KT - 0.1), await smallZ(p0, KT - 0.1))
      const same1 = diffZ(await smallZ(s().project, KT + 1.3), await smallZ(p0, KT + 1.3))
      const peak = diffZ(await smallZ(s().project, KT + 0.6), await smallZ(p0, KT + 0.6))
      check(
        pTimes.length === 4 && [0, 0.12, 1.08, 1.2].every((d, i) => Math.abs(pTimes[i] - (KT + d)) < 1e-6) && Math.abs(transformAt(zc(), KT + 0.6).scale - 1.25) < 1e-9 && same0 < 0.5 && same1 < 0.5 && peak > 5,
        `Punch-in: 4 Keyframes ab dem Abspielkopf, 125 % auf dem Höhepunkt (Unterschied ${peak.toFixed(1)}), davor/danach unverändert (${same0.toFixed(1)} / ${same1.toFixed(1)})`
      )
      // Stärke „stark“ + nochmal an derselben Stelle → ersetzt
      document.querySelector<HTMLElement>('[data-zoom-strength="stark"]')?.click()
      await sleep(100)
      s().setPlayhead(KT)
      btn('punch-in')?.click()
      await sleep(200)
      check(keyframeTimes(zc()).length === 4 && Math.abs(transformAt(zc(), KT + 0.6).scale - 1.4) < 1e-9, 'Stärke „Stark“: Punch-in an derselben Stelle ersetzt den alten (140 %, keine doppelten Keyframes)')
      document.querySelector<HTMLElement>('[data-zoom-strength="mittel"]')?.click()
      // Abspielkopf neben dem Clip → Hinweis, nichts passiert
      s().setPlayhead(clipEnd(K) + 0.5)
      await sleep(100)
      const beforeOff = JSON.stringify(s().project)
      btn('zoom-shake')?.click()
      await sleep(150)
      check(JSON.stringify(s().project) === beforeOff, 'Abspielkopf neben dem Clip: Zoom-Shake setzt nichts (Hinweis)')
      // Zoom-Shake am Abspielkopf: wackelt, endet wie vorher
      s().setPlayhead(KT + 3)
      await sleep(100)
      btn('zoom-shake')?.click()
      await sleep(200)
      const kf = zc().keyframes ?? {}
      const shake = transformAt(zc(), KT + 3.06)
      const backAfter = diffZ(await smallZ(s().project, KT + 3.7), await smallZ(p0, KT + 3.7))
      check(['scale', 'x', 'y', 'rotation'].every((k) => (kf[k as keyof typeof kf]?.length ?? 0) > 0) && shake.scale > 1.1 && shake.x !== 0.5 && backAfter < 0.5, `Zoom-Shake: Zoom + Wackeln (${(shake.scale * 100).toFixed(0)} %), danach wie vorher (${backAfter.toFixed(1)})`)
      // Ken Burns über den ganzen Clip: kein schwarzer Rand
      btn('ken-burns')?.click()
      await sleep(200)
      const kb = keyframeTimes(zc())
      const samples = [K.start + 0.05, (K.start + clipEnd(K)) / 2, clipEnd(K) - 0.05]
      const edgeVals: number[] = []
      for (const t of samples) edgeVals.push(edges(await smallZ(s().project, t)))
      const plainEdge = edges(await smallZ(p0, samples[1]))
      check(
        Math.abs(kb[0] - K.start) < 1e-6 && Math.abs(kb[kb.length - 1] - clipEnd(K)) < 1e-6 && edgeVals.every((e) => e > 8),
        `Ken Burns über den ganzen Clip, nirgends schwarzer Rand (Randhelligkeit ${edgeVals.map((e) => e.toFixed(0)).join(' / ')}, ohne Zoom ${plainEdge.toFixed(0)})`
      )
      s().setPlayhead(KT + 0.6)
      await sleep(900)
      await window.veyra.selftestCapture(`${outDir}\\zoom-vorlagen.png`)
      zR.dispose()
    }
    for (let i = 0; i < 40 && JSON.stringify(s().project) !== startZoom; i++) s().undo()
    check(JSON.stringify(s().project) === startZoom, 'Rückgängig nimmt alle Zoom-Vorlagen zurück')
    s().select([])
  }

  // ---- Geschwindigkeit (3.9): Regler/Knöpfe/Eingabe, Bild + Ton + Untertitel laufen mit, Wiedergabe, Export
  {
    const startSpeed = JSON.stringify(s().project)
    s().exec({ label: 'Video 2 aus', run: (p) => setTrackFlag(p, v2, 'hidden', true) })
    const K = clipsOnTrack(s().project, v1).find((c) => c.start < 20 && clipEnd(c) > 50) as MediaClip | undefined
    if (!K) check(false, 'Video-Clip 20–50 s auf Video 1 gefunden')
    else {
      const sCv = new OffscreenCanvas(W, H)
      const sR = new GlRenderer(sCv)
      const smallS = async (p: Project, t: number): Promise<Uint8ClampedArray> => {
        const layers = await framesAt(p, t, () => null)
        sR.drawLayers(layers)
        closeLayers(layers)
        const img = sCv.transferToImageBitmap()
        const cv = new OffscreenCanvas(160, 90)
        const cx = cv.getContext('2d')!
        cx.drawImage(img, 0, 0, 160, 90)
        img.close()
        return cx.getImageData(0, 0, 160, 90).data
      }
      const smallF = (vf: VideoFrame): Uint8ClampedArray => {
        const cv = new OffscreenCanvas(160, 90)
        const cx = cv.getContext('2d')!
        cx.drawImage(vf, 0, 0, 160, 90)
        return cx.getImageData(0, 0, 160, 90).data
      }
      const diffS = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
        let sum = 0
        for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
        return sum / ((a.length / 4) * 3)
      }
      const kc = (): MediaClip => s().project.clips.find((c) => c.id === K.id) as MediaClip
      const next = (): MediaClip | undefined => clipsOnTrack(s().project, v1).find((c) => c.start >= clipEnd(kc()) - 1e-6) as MediaClip | undefined
      const gapAfter = (): number => (next()?.start ?? NaN) - clipEnd(kc())
      const q = <T extends Element = HTMLElement>(sel: string): T | null => document.querySelector<T>(sel)
      const p0 = s().project
      // Untertitel über dem Clip (mit Wörtern) + einer dahinter
      const capA = { ...createTextClip('', K.start + 20, 'Eins Zwei'), duration: 2, words: [{ text: 'Eins', start: 0, end: 0.8 }, { text: 'Zwei', start: 1, end: 2 }] }
      const capB = { ...createTextClip('', clipEnd(K) + 2, 'Danach'), duration: 2 }
      s().exec({ label: 'Untertitel', run: (p) => insertTextClip(insertTextClip(p, capA, 'caption'), capB, 'caption') })
      const capOf = (id: string): TextClip | undefined => s().project.clips.find((c) => c.id === id) as TextClip | undefined
      const gap0 = gapAfter()
      s().select([K.id])
      await sleep(300)
      q('[data-speed-slider]')?.scrollIntoView({ block: 'center' })
      check(!!q('[data-speed-slider]') && document.querySelectorAll('[data-speed-preset]').length === 6, 'Eigenschaften zeigen Regler + 6 Knöpfe für die Geschwindigkeit')

      // Knopf 2×
      q('[data-speed-preset="2"]')?.click()
      await sleep(200)
      const d2 = kc().duration
      check(kc().speed === 2 && Math.abs(d2 - K.duration / 2) < 1 / 60 + 1e-6 && kc().sourceIn === K.sourceIn && Math.abs(gapAfter() - gap0) < 1e-6, `Knopf 2×: Clip halb so lang (${K.duration.toFixed(2)} → ${d2.toFixed(2)} s), gleicher Inhalt, Clip dahinter rückt nach`)
      // Bild: bei 2× zeigt Timeline-Sekunde 10 den Inhalt von Sekunde 20
      const tA = K.start + 10
      const noCap = (p: Project): Project => ({ ...p, tracks: p.tracks.map((x) => (isTextTrack(x.kind) ? { ...x, hidden: true } : x)) })
      const same = diffS(await smallS(noCap(s().project), tA), await smallS(p0, K.start + 20))
      const other = diffS(await smallS(noCap(s().project), tA), await smallS(p0, tA))
      check(same < 1.5, `Vorschau bei 2×: richtiges Bild (Abweichung ${same.toFixed(1)}; zum alten Bild an derselben Stelle ${other.toFixed(1)})`)
      // Untertitel: Wörter bleiben beim Ton
      const a2 = capOf(capA.id)
      const b2 = capOf(capB.id)
      const zwei = a2 ? a2.start + (a2.words![1].start - a2.sourceIn) : NaN
      check(!!a2 && Math.abs(a2.start - (K.start + 10)) < 1e-6 && Math.abs(a2.duration - 1) < 1e-6 && Math.abs(zwei - (K.start + 10.5)) < 1e-6, `Untertitel über dem Clip laufen mit (Start ${a2?.start.toFixed(2)} s, Wort „Zwei“ bei ${zwei.toFixed(2)} s)`)
      check(!!b2 && Math.abs(b2.start - (clipEnd(kc()) + 2)) < 1e-6, `Untertitel hinter dem Clip rücken mit (${b2?.start.toFixed(2)} s)`)

      // Abspielen bei 2×: flüssig, Ton läuft, Bild hinkt nicht hinterher
      s().select([])
      const playTest = async (label: string, from: number): Promise<void> => {
        s().setPlayhead(from)
        await sleep(700)
        const b = { ...playbackStats }
        playbackStats.maxLag = 0
        const t0 = performance.now()
        setRate(1)
        await sleep(3000)
        const pos = s().playhead
        setRate(0)
        const secs = (performance.now() - t0) / 1000
        const nf = playbackStats.newFrames - b.newFrames
        const ab = playbackStats.audioBuffers - b.audioBuffers
        const held = playbackStats.blankDraws - b.blankDraws
        log(`Wiedergabe ${label}: ${nf} neue Bilder in ${secs.toFixed(1)} s, ${ab} Ton-Puffer, ${held} gehaltene Bilder, Bild hinkt höchstens ${(playbackStats.maxLag * 1000).toFixed(0)} ms hinterher, Abspielkopf ${from.toFixed(1)} → ${pos.toFixed(1)}`)
        check(ab > 0 && held <= 3 && pos - from > 2.5, `Abspielen bei ${label}: Ton läuft, sauberer Start (${held} gehaltene Bilder)`)
        check(playbackStats.maxLag < 0.25, `Abspielen bei ${label}: Bild bleibt beim Ton (hinkt höchstens ${(playbackStats.maxLag * 1000).toFixed(0)} ms hinterher)`)
      }
      await playTest('2×', K.start + 2)

      // Export bei 2× = Vorschau, mit Ton
      await testExport(K.start + 4, K.start + 5, 'export-speed.mp4', false)
      s().undo() // In/Out
      const eIn = new Input({ source: new UrlSource(mediaUrl(`${outDir}\\export-speed.mp4`)), formats: ALL_FORMATS })
      const eTrack = await eIn.getPrimaryVideoTrack()
      const eSample = eTrack ? await new VideoSampleSink(eTrack).getSample(0.5) : null
      if (eSample) {
        const vf = eSample.toVideoFrame()
        const at = K.start + 4 + eSample.timestamp
        eSample.close()
        const exp = smallF(vf)
        vf.close()
        const d = diffS(exp, await smallS(s().project, at))
        check(d < 6, `Export bei 2× sieht aus wie die Vorschau (Abweichung ${d.toFixed(1)} bei ${at.toFixed(3)} s)`)
      } else check(false, 'Exportiertes Bild bei 2× lesbar')
      eIn.dispose?.()

      // Eingabefeld: „0,5“ + Enter
      s().select([K.id])
      await sleep(250)
      const field = q<HTMLInputElement>('[data-speed-input]')
      if (field) {
        // Fokus-Ereignisse direkt auslösen: klappt auch, wenn das Fenster gerade keinen Fokus hat
        field.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
        await sleep(50)
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, '0,5')
        field.dispatchEvent(new Event('input', { bubbles: true }))
        await sleep(50)
        field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
        await sleep(200)
      }
      check(kc().speed === 0.5 && Math.abs(kc().duration - K.duration * 2) < 1 / 60 + 1e-6 && Math.abs(gapAfter() - gap0) < 1e-6, `Eingabe „0,5“: Clip doppelt so lang (${kc().duration.toFixed(2)} s), Clip dahinter weicht aus`)
      s().select([])
      await playTest('0,5×', K.start + 2)

      // Regler: Ziehen zeigt nur an, Loslassen übernimmt (ein Rückgängig-Schritt)
      s().select([K.id])
      await sleep(250)
      const slider = q<HTMLInputElement>('[data-speed-slider]')
      const undoBefore = s().undoLabel
      if (slider) {
        for (const u of [0.1, 0.3, Math.log10(4)]) {
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(slider, String(u))
          slider.dispatchEvent(new Event('input', { bubbles: true }))
          await sleep(60)
        }
        const during = kc().speed
        slider.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))
        await sleep(200)
        check(during === 0.5 && kc().speed === 4 && s().undoLabel === 'Geschwindigkeit 4×' && undoBefore !== s().undoLabel, `Regler: beim Ziehen nur Anzeige, beim Loslassen 4× (ein Rückgängig-Schritt)`)
      }
      s().select([])
      await playTest('4×', K.start + 1)
      changeSpeed(K.id, 10)
      await sleep(100)
      s().select([])
      await playTest('10×', K.start + 0.5)

      // Speichern + Öffnen
      s().select([K.id])
      changeSpeed(K.id, 2)
      const spFile = `${outDir}\\speed.veyra`
      await window.veyra.projectSave(spFile, s().project)
      const reopened = (await window.veyra.projectOpen(spFile)).project.clips.find((c) => c.id === K.id) as MediaClip | undefined
      check(reopened?.speed === 2 && Math.abs(reopened.duration - kc().duration) < 1e-9, 'Speichern + Öffnen: Geschwindigkeit bleibt erhalten')
      // Bild für die Doku: 2×-Clip ausgewählt (Anzeige „2×“ auf dem Clip)
      s().setView(20, 0)
      s().setPlayhead(K.start + 10)
      await sleep(900)
      await window.veyra.selftestCapture(`${outDir}\\geschwindigkeit.png`)
      sR.dispose()
    }
    for (let i = 0; i < 40 && JSON.stringify(s().project) !== startSpeed; i++) s().undo()
    check(JSON.stringify(s().project) === startSpeed, 'Rückgängig nimmt alle Geschwindigkeits-Schritte zurück')
    s().select([])
  }

  // ---- Ton ohne Mickey-Mouse-Effekt (3.10): Tonhöhe im Export bleibt, Rechenzeit bei der Wiedergabe
  {
    const startPitch = JSON.stringify(s().project)
    s().exec({ label: 'Video 2 aus', run: (p) => setTrackFlag(p, v2, 'hidden', true) })
    // Stelle mit durchgehendem Ton suchen (Tonwelle; am Anfang des Testvideos ist es still): 4 s lang
    const waveFile = s().mediaCache[m.path]?.waveform
    const wave = waveFile ? await loadWaveform(waveFile) : null
    let S = 20
    let level = -1
    if (wave) {
      for (let t = 60; t + 4 < Math.min(m.duration, 1200); t += 2) {
        let lo = Infinity
        for (let u = t; u < t + 4 - 1e-9; u += 0.5) lo = Math.min(lo, wave.max(u, u + 0.5))
        if (lo > level) {
          level = lo
          S = t
        }
      }
    }
    log(`Ton-Test an Quellstelle ${S} s (leisester halbe Sekunde dort: Pegel ${level.toFixed(3)})`)
    const K = clipsOnTrack(s().project, v1).find((c) => c.type === 'media' && c.sourceIn <= S && S + 4 <= c.sourceIn + c.duration) as MediaClip | undefined
    if (!K) check(false, `Video-Clip mit Quellstelle ${S} s auf Video 1 gefunden`)
    else {
      /** Kanal 1 einer Tonspur im Bereich [a, b) (Sekunden der Datei) */
      const readAudio = async (sink: AudioBufferSink, a: number, b: number): Promise<{ x: Float32Array; sr: number }> => {
        const parts: Float32Array[] = []
        let sr = 48000
        for await (const wb of sink.buffers(a, b)) {
          sr = wb.buffer.sampleRate
          const d = wb.buffer.getChannelData(0)
          const i0 = Math.max(0, Math.round((a - wb.timestamp) * sr))
          const i1 = Math.min(d.length, Math.round((b - wb.timestamp) * sr))
          if (i1 > i0) parts.push(d.slice(i0, i1))
        }
        const x = new Float32Array(parts.reduce((n, q) => n + q.length, 0))
        let at = 0
        for (const q of parts) {
          x.set(q, at)
          at += q.length
        }
        return { x, sr }
      }
      /** Nulldurchgänge pro Sekunde (steigt mit der Tonhöhe) und Lautstärke (RMS) */
      const measure = ({ x, sr }: { x: Float32Array; sr: number }): { zcr: number; rms: number } => {
        let n = 0
        let e = 0
        for (let i = 1; i < x.length; i++) {
          if (x[i - 1] < 0 !== x[i] < 0) n++
          e += x[i] * x[i]
        }
        return { zcr: x.length ? (n * sr) / x.length : 0, rms: Math.sqrt(e / Math.max(1, x.length)) }
      }
      const srcSink = newAudioSink(await openHandle(m.path))
      for (const speed of [2, 0.5]) {
        changeSpeed(K.id, speed)
        const fps = s().project.settings.fps
        const a = Math.round((K.start + (S - K.sourceIn) / speed) * fps) / fps
        await testExport(a, a + 2, `export-ton-${speed}.mp4`, false)
        s().undo() // In/Out
        const kc = s().project.clips.find((c) => c.id === K.id) as MediaClip
        const eIn = new Input({ source: new UrlSource(mediaUrl(`${outDir}\\export-ton-${speed}.mp4`)), formats: ALL_FORMATS })
        const eTrack = await eIn.getPrimaryAudioTrack()
        if (!eTrack || !srcSink) check(false, `Ton bei ${speed}×: Tonspuren lesbar`)
        else {
          const out = measure(await readAudio(new AudioBufferSink(eTrack), 0.2, 1.8))
          const src = measure(await readAudio(srcSink, sourceAt(kc, a + 0.2), sourceAt(kc, a + 1.8)))
          const ratio = out.zcr / Math.max(1, src.zcr)
          const loud = out.rms / Math.max(1e-6, src.rms)
          log(`Ton bei ${speed}×: Nulldurchgänge Export ${out.zcr.toFixed(0)}/s, Quelle ${src.zcr.toFixed(0)}/s (Verhältnis ${ratio.toFixed(2)}, mit Mickey-Mouse-Effekt wäre es ≈ ${speed}), Lautstärke ${(loud * 100).toFixed(0)} % (Quelle RMS ${src.rms.toFixed(3)})`)
          check(src.rms > 0.003, `Ton bei ${speed}×: Quelle an der Stelle nicht stumm (RMS ${src.rms.toFixed(3)})`)
          check(ratio > 0.8 && ratio < 1.25, `Export bei ${speed}×: Tonhöhe bleibt (Verhältnis ${ratio.toFixed(2)})`)
          check(loud > 0.6 && loud < 1.6, `Export bei ${speed}×: Lautstärke bleibt (${(loud * 100).toFixed(0)} %)`)
        }
        eIn.dispose?.()
      }
      // Wiedergabe bei 2×: Ton läuft, Rechenzeit der Zeitdehnung
      changeSpeed(K.id, 2)
      s().select([])
      s().setPlayhead(K.start + (S - K.sourceIn) / 2)
      await sleep(700)
      const st0 = { ...stretchStats }
      const pb0 = { ...playbackStats }
      setRate(1)
      await sleep(3000)
      setRate(0)
      const ms = stretchStats.ms - st0.ms
      const secs = stretchStats.seconds - st0.seconds
      const perSec = secs > 0 ? ms / secs : Infinity
      log(`Zeitdehnung bei der Wiedergabe: ${secs.toFixed(1)} s Ton in ${ms.toFixed(0)} ms gerechnet (${perSec.toFixed(1)} ms pro Sekunde Ton)`)
      check(playbackStats.audioBuffers > pb0.audioBuffers && secs > 2, `Wiedergabe bei 2×: zeitgedehnter Ton wird abgespielt (${secs.toFixed(1)} s)`)
      check(perSec < 60, `Zeitdehnung braucht wenig Rechenzeit (${perSec.toFixed(1)} ms pro Sekunde Ton)`)
    }
    for (let i = 0; i < 40 && JSON.stringify(s().project) !== startPitch; i++) s().undo()
    check(JSON.stringify(s().project) === startPitch, 'Rückgängig nimmt alle Schritte des Ton-Tests zurück')
    s().select([])
  }

  // ---- Speed-Ramps (3.11): Vorlage, richtiges Bild, Wiedergabe, Export, Kurven-Editor
  {
    const startRamp = JSON.stringify(s().project)
    s().exec({ label: 'Video 2 aus', run: (p) => setTrackFlag(p, v2, 'hidden', true) })
    const K = clipsOnTrack(s().project, v1).find((c) => c.start < 20 && clipEnd(c) > 50) as MediaClip | undefined
    if (!K) check(false, 'Video-Clip 20–50 s auf Video 1 gefunden')
    else {
      const rCv = new OffscreenCanvas(W, H)
      const rR = new GlRenderer(rCv)
      const smallR = async (p: Project, t: number): Promise<Uint8ClampedArray> => {
        const layers = await framesAt(p, t, () => null)
        rR.drawLayers(layers)
        closeLayers(layers)
        const img = rCv.transferToImageBitmap()
        const cv = new OffscreenCanvas(160, 90)
        const cx = cv.getContext('2d')!
        cx.drawImage(img, 0, 0, 160, 90)
        img.close()
        return cx.getImageData(0, 0, 160, 90).data
      }
      const smallRF = (vf: VideoFrame): Uint8ClampedArray => {
        const cv = new OffscreenCanvas(160, 90)
        const cx = cv.getContext('2d')!
        cx.drawImage(vf, 0, 0, 160, 90)
        return cx.getImageData(0, 0, 160, 90).data
      }
      const diffR = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
        let sum = 0
        for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
        return sum / ((a.length / 4) * 3)
      }
      const q = <T extends Element = HTMLElement>(sel: string): T | null => document.querySelector<T>(sel)
      const kc = (): MediaClip => s().project.clips.find((c) => c.id === K.id) as MediaClip
      const next = (): MediaClip | undefined => clipsOnTrack(s().project, v1).find((c) => c.start >= clipEnd(kc()) - 1e-6) as MediaClip | undefined
      const gap0 = (next()?.start ?? NaN) - clipEnd(K)
      const p0 = s().project
      s().select([K.id])
      await sleep(300)
      q('[data-speed-mode="kurve"]')?.click()
      await sleep(150)
      q('[data-ramp-panel]')?.scrollIntoView({ block: 'center' })
      check(document.querySelectorAll('[data-ramp-preset]').length === RAMP_PRESETS.length && !!q('[data-action="ramp-custom"]'), `Reiter „Kurve“ zeigt ${document.querySelectorAll('[data-ramp-preset]').length} Vorlagen + „Eigene Kurve“`)
      // Vorlage „Zeitlupen-Moment“
      q('[data-ramp-preset="zeitlupen-moment"]')?.click()
      await sleep(250)
      const r = kc()
      const content = sourceLength(r)
      check(
        rampOf(r)?.length === 5 && r.duration > K.duration * 1.3 && Math.abs(content - K.duration) < 0.05 && Math.abs((next()?.start ?? NaN) - clipEnd(r) - gap0) < 1e-6,
        `Vorlage „Zeitlupen-Moment“: Clip ${K.duration.toFixed(1)} → ${r.duration.toFixed(1)} s, gleicher Inhalt (${content.toFixed(2)} s), Clip dahinter rückt nach`
      )
      // Bild: in der Zeitlupe zeigt die Vorschau genau den Inhalt, den die Kurve vorgibt
      const slow = timelineAt(r, K.sourceIn + K.duration * 0.5)
      const devs: number[] = []
      for (const t of [K.start + 2, slow - 1, slow, slow + 0.7]) devs.push(diffR(await smallR(s().project, t), await smallR(p0, K.start + (sourceAt(r, t) - K.sourceIn))))
      check(Math.max(...devs) < 1.5, `Vorschau mit Kurve: richtiges Bild an 4 Stellen (Abweichung ${devs.map((d) => d.toFixed(1)).join(' / ')}); Geschwindigkeit in der Mitte ${formatSpeed(speedAt(r, slow))}`)
      // Wiedergabe durch die Kurve: flüssig, Bild beim Ton
      s().select([])
      s().setPlayhead(slow - 1.5)
      await sleep(700)
      const pb0 = { ...playbackStats }
      playbackStats.maxLag = 0
      setRate(1)
      await sleep(3000)
      setRate(0)
      const held = playbackStats.blankDraws - pb0.blankDraws
      log(`Wiedergabe mit Kurve: ${playbackStats.newFrames - pb0.newFrames} neue Bilder, ${playbackStats.audioBuffers - pb0.audioBuffers} Ton-Puffer, ${held} gehaltene Bilder, Bild hinkt höchstens ${(playbackStats.maxLag * 1000).toFixed(0)} ms hinterher`)
      check(held <= 3 && playbackStats.audioBuffers > pb0.audioBuffers && playbackStats.maxLag < 0.25, `Abspielen durch die Kurve: Ton läuft, ${held} gehaltene Bilder, Bild höchstens ${(playbackStats.maxLag * 1000).toFixed(0)} ms hinter dem Ton`)
      // Export in der Zeitlupe = Vorschau
      const ea = Math.round((slow - 0.5) * 60) / 60
      await testExport(ea, ea + 1, 'export-ramp.mp4', false)
      s().undo() // In/Out
      const eIn = new Input({ source: new UrlSource(mediaUrl(`${outDir}\\export-ramp.mp4`)), formats: ALL_FORMATS })
      const eTrack = await eIn.getPrimaryVideoTrack()
      const eSample = eTrack ? await new VideoSampleSink(eTrack).getSample(0.5) : null
      if (eSample) {
        const vf = eSample.toVideoFrame()
        const at = ea + eSample.timestamp
        eSample.close()
        const exp = smallRF(vf)
        vf.close()
        const d = diffR(exp, await smallR(s().project, at))
        check(d < 6, `Export mit Kurve sieht aus wie die Vorschau (Abweichung ${d.toFixed(1)} bei ${at.toFixed(3)} s)`)
      } else check(false, 'Exportiertes Bild mit Kurve lesbar')
      eIn.dispose?.()

      // Kurven-Editor: mittleren Punkt nach oben ziehen (Zeitlupe → schneller)
      s().select([K.id])
      await sleep(300)
      q('[data-ramp-editor]')?.scrollIntoView({ block: 'center' })
      await sleep(100)
      const svg = q<SVGSVGElement>('[data-ramp-svg]')
      const dot = (i: number): SVGCircleElement | null => document.querySelector<SVGCircleElement>(`[data-ramp-point="${i}"]`)
      const ptr = (el: Element, type: string, x: number, y: number): void => {
        el.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 7, button: 0, buttons: type === 'pointerup' ? 0 : 1, isPrimary: true, pointerType: 'mouse' }))
      }
      const at = (cx: number, cy: number): { x: number; y: number } => {
        const b = svg!.getBoundingClientRect()
        const vb = svg!.viewBox.baseVal
        return { x: b.left + (cx / vb.width) * b.width, y: b.top + (cy / vb.height) * b.height }
      }
      const before = rampOf(kc())![2].speed
      const d2 = dot(2)
      if (svg && d2) {
        // Lage in SVG-Koordinaten; Bildschirm-Punkte bei jedem Schritt neu (die Liste kann beim Ziehen scrollen)
        const cx = Number(d2.getAttribute('cx'))
        const cy0 = Number(d2.getAttribute('cy'))
        const cy1 = 8 + (110 - 16) * (1 - (Math.log10(1) + 1) / 2) // Höhe von 1×
        const from = at(cx, cy0)
        ptr(d2, 'pointerdown', from.x, from.y)
        for (let i = 1; i <= 6; i++) {
          const p = at(cx, cy0 + ((cy1 - cy0) * i) / 6)
          ptr(svg, 'pointermove', p.x, p.y)
          await sleep(16)
        }
        const during = rampOf(kc())![2].speed
        const to = at(cx, cy1)
        ptr(svg, 'pointerup', to.x, to.y)
        await sleep(200)
        const after = rampOf(kc())![2].speed
        check(before === 0.25 && during === 0.25 && Math.abs(after - 1) < 0.06 && kc().duration < r.duration - 5 && s().undoLabel === 'Geschwindigkeits-Kurve ändern', `Kurven-Editor: Punkt ziehen ${formatSpeed(before)} → ${formatSpeed(after)} (übernommen beim Loslassen, Clip jetzt ${kc().duration.toFixed(1)} s)`)
      } else check(false, 'Kurven-Editor mit Punkten sichtbar')
      // Doppelklick auf freie Fläche: Punkt einfügen; Doppelklick auf Punkt: löschen
      const svg2 = q<SVGSVGElement>('[data-ramp-svg]')
      if (svg2) {
        const n0 = rampOf(kc())!.length
        const b = svg2.getBoundingClientRect()
        svg2.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: b.left + b.width * 0.15, clientY: b.top + b.height * 0.2 }))
        await sleep(200)
        const n1 = rampOf(kc())!.length
        const d1 = dot(1)
        if (d1) d1.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
        await sleep(200)
        const n2 = rampOf(kc())!.length
        check(n1 === n0 + 1 && n2 === n0, `Doppelklick: Punkt einfügen (${n0} → ${n1}) und wieder löschen (→ ${n2})`)
      }
      // Speichern + Öffnen
      const rFile = `${outDir}\\ramp.veyra`
      await window.veyra.projectSave(rFile, s().project)
      const reopened = (await window.veyra.projectOpen(rFile)).project.clips.find((c) => c.id === K.id) as MediaClip | undefined
      check(!!reopened && JSON.stringify(reopened.ramp) === JSON.stringify(kc().ramp) && reopened.duration === kc().duration, 'Speichern + Öffnen: Kurve bleibt erhalten')
      // Bild für die Doku: Kurve mit Zeitlupe, Abspielkopf in der Mitte
      s().undo()
      s().undo()
      s().undo()
      s().setView(12, 0)
      s().setPlayhead(slow)
      await sleep(900)
      await window.veyra.selftestCapture(`${outDir}\\speed-ramp.png`)
      // Entfernen: zurück auf 1×, Inhalt bleibt
      q<HTMLButtonElement>('[data-action="ramp-remove"]')?.click()
      await sleep(200)
      check(!rampOf(kc()) && Math.abs(kc().duration - K.duration) < 0.05, `„Entfernen“: keine Kurve mehr, Clip wieder ${kc().duration.toFixed(2)} s`)
      rR.dispose()
    }
    for (let i = 0; i < 40 && JSON.stringify(s().project) !== startRamp; i++) s().undo()
    check(JSON.stringify(s().project) === startRamp, 'Rückgängig nimmt alle Kurven-Schritte zurück')
    s().select([])
  }

  // ---- Beat-Erkennung (4.1): Klick-Spur mit bekannten Zeiten (44,1 kHz Stereo → ganzer Weg über FFmpeg),
  //      Zwischenspeicher, Abbrechen, Testvideo im Hintergrund (Oberfläche bleibt flüssig)
  {
    const waitBeats = (path: string, timeoutMs: number): Promise<string | null> =>
      new Promise((resolve) => {
        const timer = setTimeout(() => {
          off()
          resolve('Zeitüberschreitung')
        }, timeoutMs)
        const off = window.veyra.onBeatsReady((p, err) => {
          if (p !== path) return
          off()
          clearTimeout(timer)
          resolve(err)
        })
      })
    const wellFormed = (r: BeatResult, duration: number): boolean =>
      r.beats.every((t, i) => t >= 0 && t <= duration + 0.05 && (i === 0 || t > r.beats[i - 1])) && r.downbeats.every((i, k) => Number.isInteger(i) && i >= 0 && i < r.beats.length && (k === 0 || i > r.downbeats[k - 1]))
    // Klick-Spur schreiben: 40 s, 44,1 kHz Stereo, 128 BPM ab 1,234 s (nicht im Raster der Analyse)
    const wav = `${outDir}\\beats-klick.wav`
    const sr = 44100
    const secs = 40
    const truth: number[] = []
    for (let t = 1.234; t < secs - 0.5; t += 60 / 128) truth.push(t)
    const frames = sr * secs
    const pcm = new Int16Array(frames * 2)
    for (const t of truth) {
      const s0 = Math.round(t * sr)
      for (let i = 0; i < sr * 0.03 && s0 + i < frames; i++) {
        const v = Math.round(26000 * Math.sin((2 * Math.PI * 1000 * i) / sr) * Math.exp(-i / sr / 0.004))
        pcm[(s0 + i) * 2] = v
        pcm[(s0 + i) * 2 + 1] = v
      }
    }
    const head = new DataView(new ArrayBuffer(44))
    const str = (o: number, x: string): void => [...x].forEach((c, i) => head.setUint8(o + i, c.charCodeAt(0)))
    str(0, 'RIFF')
    head.setUint32(4, 36 + pcm.byteLength, true)
    str(8, 'WAVEfmt ')
    head.setUint32(16, 16, true)
    head.setUint16(20, 1, true)
    head.setUint16(22, 2, true)
    head.setUint32(24, sr, true)
    head.setUint32(28, sr * 4, true)
    head.setUint16(32, 4, true)
    head.setUint16(34, 16, true)
    str(36, 'data')
    head.setUint32(40, pcm.byteLength, true)
    const fh = await window.veyra.fileOpenWrite(wav)
    await window.veyra.fileWrite(fh, 0, new Uint8Array(head.buffer))
    await window.veyra.fileWrite(fh, 44, new Uint8Array(pcm.buffer))
    await window.veyra.fileClose(fh)
    const fresh = await window.veyra.beatsGet(wav)
    const tb = performance.now()
    const readyK = waitBeats(wav, 60000)
    await window.veyra.beatsDetect({ path: wav, duration: secs })
    const errK = await readyK
    const msK = performance.now() - tb
    const rk = await window.veyra.beatsGet(wav)
    if (!rk || errK) check(false, `Beat-Erkennung der Klick-Spur fertig (${errK ?? 'kein Ergebnis'})`)
    else {
      const errs = truth.map((t) => rk.beats.reduce((best, b) => (Math.abs(b - t) < Math.abs(best) ? b - t : best), Infinity))
      const found = errs.filter((e) => Math.abs(e) < 0.05)
      const worst = found.reduce((mx, e) => Math.max(mx, Math.abs(e)), 0)
      const mean = found.reduce((sum, e) => sum + e, 0) / Math.max(1, found.length)
      log(`Beats Klick-Spur: ${rk.beats.length} erkannt / ${truth.length} echt, Tempo ${rk.tempo}, Abweichung im Mittel ${(mean * 1000).toFixed(1)} ms, höchstens ${(worst * 1000).toFixed(1)} ms, ${msK.toFixed(0)} ms`)
      check(fresh === null && Math.abs((rk.tempo ?? 0) - 128) < 0.5 && found.length >= truth.length - 1 && rk.beats.length <= truth.length && worst < 0.012 && wellFormed(rk, secs), `Klick-Spur 128 BPM (44,1 kHz Stereo): ${found.length}/${truth.length} Beats, höchstens ${(worst * 1000).toFixed(1)} ms daneben, Tempo ${rk.tempo}`)
      // zweites Mal: aus dem Zwischenspeicher
      const t2 = performance.now()
      const again = waitBeats(wav, 5000)
      await window.veyra.beatsDetect({ path: wav, duration: secs })
      const err2 = await again
      const ms2 = performance.now() - t2
      check(!err2 && ms2 < 500 && JSON.stringify(await window.veyra.beatsGet(wav)) === JSON.stringify(rk), `Zweites Mal aus dem Zwischenspeicher (${ms2.toFixed(0)} ms)`)
    }

    // Testvideo (lang): Abbrechen (falls noch nicht erkannt), dann ganz erkennen – Oberfläche bleibt flüssig
    let rv = await window.veyra.beatsGet(m.path)
    if (!rv) {
      const cancelled = waitBeats(m.path, 30000)
      await window.veyra.beatsDetect({ path: m.path, duration: m.duration })
      let job = null
      for (let i = 0; i < 50 && !job; i++) {
        await sleep(100)
        job = (await window.veyra.jobsList()).find((j) => j.key === `beats:${m.path}` && j.state === 'running') ?? null
      }
      await sleep(800)
      if (job) await window.veyra.jobsCancel(job.id)
      const errC = await cancelled
      check(!!job && errC === 'abgebrochen' && (await window.veyra.beatsGet(m.path)) === null, `Abbrechen: Job beendet („${errC}“), nichts gespeichert`)
      await sleep(500)
      let worstGap = 0
      let last = performance.now()
      let looping = true
      const frame = (): void => {
        const now = performance.now()
        worstGap = Math.max(worstGap, now - last)
        last = now
        if (looping) requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
      const tv = performance.now()
      const readyV = waitBeats(m.path, 10 * 60_000)
      await window.veyra.beatsDetect({ path: m.path, duration: m.duration })
      const errV = await readyV
      looping = false
      const secsV = (performance.now() - tv) / 1000
      rv = await window.veyra.beatsGet(m.path)
      log(`Beats Testvideo (${(m.duration / 60).toFixed(0)} min): ${secsV.toFixed(1)} s (${(m.duration / Math.max(0.1, secsV)).toFixed(0)}× Echtzeit), längste Pause der Oberfläche ${worstGap.toFixed(0)} ms`)
      check(!errV && !!rv && worstGap < 250, `Testvideo ganz erkannt (${secsV.toFixed(1)} s), Oberfläche bleibt flüssig (längste Pause ${worstGap.toFixed(0)} ms)`)
    } else log('Beats Testvideo: schon im Zwischenspeicher (Abbrechen/Tempo nicht neu gemessen)')
    if (rv) {
      // Läufe (zusammenhängende Beats): Anzahl, längster
      const runs: number[][] = []
      for (const t of rv.beats) {
        const last = runs[runs.length - 1]
        if (last && t - last[last.length - 1] < 1.2) last.push(t)
        else runs.push([t])
      }
      const longest = runs.reduce<number[]>((best, r) => (r.length > best.length ? r : best), [])
      log(`Beats Testvideo: ${rv.beats.length} Beats in ${runs.length} Läufen, ${rv.downbeats.length} Taktanfänge, Tempo ${rv.tempo ?? '–'} BPM; längster Lauf ${longest.length} Beats (${longest[0]?.toFixed(1) ?? '–'}–${longest[longest.length - 1]?.toFixed(1) ?? '–'} s)`)
      check(wellFormed(rv, m.duration), 'Beats des Testvideos: aufsteigend, innerhalb der Datei, Taktanfänge gültig')
    }
  }

  // ---- Beats anzeigen und nutzen (4.2): Knopf, Striche, Einrasten (Ziehen, Abspielkopf), Teilen, ↑/↓, Geschwindigkeit, Speichern
  {
    const startBeats = JSON.stringify(s().project)
    const q = <T extends Element = HTMLElement>(sel: string): T | null => document.querySelector<T>(sel)
    const wav = `${outDir}\\beats-klick.wav` // aus 4.1: Klicks bei 128 BPM ab 1,234 s
    const period = 60 / 128
    await s().importPaths([wav])
    const song = s().project.media.find((x) => x.path === wav)
    const aTrack = s().project.tracks.find((t) => t.kind === 'audio')
    if (!song || !aTrack) check(false, 'Klick-Spur importiert, Tonspur vorhanden')
    else {
      const at0 = Math.ceil(Math.max(0, ...clipsOnTrack(s().project, aTrack.id).map(clipEnd))) + 10
      const sc: MediaClip = { ...createClip(song, aTrack.id, at0), duration: 30, sourceIn: 2 }
      s().exec({ label: 'Musik einfügen', run: (p) => addClip(p, sc) })
      const truthTl = (): number[] => {
        const out: number[] = []
        for (let t = 1.234; t < 40; t += period) if (t >= 2 && t < 32) out.push(at0 + t - 2)
        return out
      }
      s().select([sc.id])
      s().setView(60, at0 - 2)
      await sleep(300)
      q('[data-beats-panel]')?.scrollIntoView({ block: 'center' })
      const btn = q<HTMLButtonElement>('[data-action="beats-find"]')
      // Die Klick-Spur wurde in 4.1 schon erkannt → der Knopf heißt dann „Beats zeigen“
      check(!!btn && /Beats (finden|zeigen)/.test(btn.textContent ?? ''), `Eigenschaften eines Ton-Clips: Abschnitt „Beats“ mit Knopf „${btn?.textContent ?? '–'}“`)
      btn?.click()
      for (let i = 0; i < 300 && useBeats.getState().byPath[wav]?.status !== 'done'; i++) await sleep(100)
      await sleep(300)
      const info = q('[data-beats-info]')?.textContent ?? ''
      const mc = (): MediaClip => s().project.clips.find((c) => c.id === sc.id) as MediaClip
      check(mc().beats === true && s().undoLabel === 'Beats anzeigen' && /128 BPM/.test(info), `„Beats finden“: Beats auf dem Clip, Anzeige „${info}“`)
      const marks = clipBeats(mc(), useBeats.getState().byPath[wav]!.result!)
      const truth = truthTl()
      const maxDev = truth.reduce((mx, t) => Math.max(mx, Math.min(...marks.map((m) => Math.abs(m.time - t)))), 0)
      check(marks.length === truth.length && maxDev < 0.012, `Beats auf der Timeline: ${marks.length}/${truth.length}, höchstens ${(maxDev * 1000).toFixed(1)} ms neben dem Klick`)
      await sleep(200)
      check(drawStats.beatLines >= 20 && drawStats.beatDownLines >= 5, `Striche auf dem Clip gezeichnet: ${drawStats.beatLines}, davon ${drawStats.beatDownLines} Taktanfänge (lang)`)

      // Abspielkopf in der Zeitleiste ziehen: rastet am Beat ein → Teilen genau dort
      const ruler = document.getElementById('veyra-ruler') as HTMLCanvasElement
      const view = (): { pxPerSec: number; scrollTime: number } => ({ pxPerSec: s().pxPerSec, scrollTime: s().scrollTime })
      const beat = marks[10].time
      const rr = ruler.getBoundingClientRect()
      const rx = rr.left + timeToX(beat, view()) + 4 // 4 px daneben
      for (const type of ['pointerdown', 'pointerup']) ruler.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: rx, clientY: rr.top + 10, pointerId: 1, button: 0, buttons: type === 'pointerup' ? 0 : 1, isPrimary: true }))
      await sleep(100)
      const ph = s().playhead
      runCommand('split')
      await sleep(100)
      const didSplit = s().undoLabel === 'Clip teilen'
      const pieces = clipsOnTrack(s().project, aTrack.id).filter((c) => c.type === 'media' && c.mediaId === song.id)
      check(Math.abs(ph - beat) < 0.5 / 60 && pieces.length === 2 && Math.abs(pieces[1].start - beat) <= 0.5 / 60 + 1e-9 && pieces.every((c) => (c as MediaClip).beats), `Abspielkopf rastet am Beat ein (${ph.toFixed(3)} statt ${(beat + 4 / s().pxPerSec).toFixed(3)} s), Teilen dort; beide Stücke zeigen Beats`)
      if (didSplit) s().undo()

      // Clip ziehen: Anfang rastet am Beat ein
      s().exec({ label: 'Text', run: (p) => insertTextClip(p, { ...createTextClip('', at0 + 3.1, 'BEAT'), duration: 1 }) })
      const tx = s().project.clips.find((c) => c.type === 'text' && c.start === at0 + 3.1)!
      await sleep(200)
      const tracksCv = document.getElementById('veyra-tracks') as HTMLCanvasElement
      const row = layoutTracks(s().project.tracks).find((x) => x.track.id === tx.trackId)!
      const target = marks.find((m) => m.time > at0 + 4.5)!.time
      const tr = tracksCv.getBoundingClientRect()
      const x0 = tr.left + timeToX(tx.start + 0.5, view())
      const y0 = tr.top + row.y + row.height / 2
      const dx = (target + 0.05 - tx.start) * s().pxPerSec // 3 px neben dem Beat loslassen
      const ptr = (type: string, x: number): void => {
        tracksCv.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y0, pointerId: 1, button: 0, buttons: type === 'pointerup' ? 0 : 1, isPrimary: true }))
      }
      ptr('pointerdown', x0)
      for (let i = 1; i <= 10; i++) {
        ptr('pointermove', x0 + (dx * i) / 10)
        await sleep(16)
      }
      ptr('pointerup', x0 + dx)
      await sleep(150)
      const moved = s().project.clips.find((c) => c.id === tx.id)!
      check(Math.abs(moved.start - target) <= 0.5 / 60 + 1e-9, `Text-Clip ziehen: Anfang rastet am Beat ein (${moved.start.toFixed(3)} s, Beat ${target.toFixed(3)} s)`)
      if (s().undoLabel === 'Clip verschieben') s().undo()
      if (s().undoLabel === 'Text') s().undo()

      // ↑/↓: von Beat zu Beat
      s().setPlayhead(marks[3].time + 0.01)
      runCommand('nextPoint')
      const j1 = s().playhead
      runCommand('nextPoint')
      const j2 = s().playhead
      runCommand('prevPoint')
      check(Math.abs(j1 - marks[4].time) < 1e-9 && Math.abs(j2 - marks[5].time) < 1e-9 && Math.abs(s().playhead - marks[4].time) < 1e-9, `↓/↑ springt von Beat zu Beat (Abstand ${((j2 - j1) * 1000).toFixed(0)} ms)`)
      // doppelte Geschwindigkeit: Beats rücken zusammen
      s().exec({ label: 'Geschwindigkeit', run: (p) => setClipSpeed(p, sc.id, 2) })
      const fast = clipBeats(mc(), useBeats.getState().byPath[wav]!.result!)
      check(fast.length === marks.length && Math.abs(fast[5].time - fast[4].time - period / 2) < 0.002, `Bei 2× liegen die Beats doppelt so dicht (${((fast[5].time - fast[4].time) * 1000).toFixed(0)} ms)`)
      s().undo()

      // Ausblenden: keine Striche, kein Springen mehr auf Beats (Ziehen hatte den Text ausgewählt → Musik wieder wählen)
      s().select([sc.id])
      await sleep(250)
      q<HTMLButtonElement>('[data-action="beats-hide"]')?.click()
      await sleep(250)
      s().setPlayhead(marks[3].time + 0.01)
      runCommand('nextPoint')
      check(!mc().beats && drawStats.beatLines === 0 && s().playhead > marks[3].time + 1 && !!q('[data-action="beats-find"]'), `„Ausblenden“: keine Striche, ↓ springt wieder zu Schnitten (${s().playhead.toFixed(2)} s)`)
      if (s().undoLabel === 'Beats ausblenden') s().undo()
      // Speichern + Öffnen
      const bFile = `${outDir}\\beats.veyra`
      await window.veyra.projectSave(bFile, s().project)
      const reopened = (await window.veyra.projectOpen(bFile)).project.clips.find((c) => c.id === sc.id) as MediaClip | undefined
      check(reopened?.beats === true, 'Speichern + Öffnen: Beats bleiben eingeschaltet')
      // Bild für die Doku
      s().setView(90, at0 + 1)
      s().setPlayhead(marks[8].time)
      await sleep(600)
      await window.veyra.selftestCapture(`${outDir}\\beats.png`)
    }
    for (let i = 0; i < 40 && JSON.stringify(s().project) !== startBeats; i++) s().undo()
    const mediaBack = s().project.media.length
    check(JSON.stringify(s().project) === startBeats, `Rückgängig nimmt alle Beat-Schritte zurück (Medien: ${mediaBack})`)
    s().select([])
  }

  // ---- Auf den Beat (4.3): Schnitte auf den nächsten Beat, Clips im Takt aneinanderreihen – je ein Rückgängig-Schritt
  {
    const startSync = JSON.stringify(s().project)
    const q = <T extends Element = HTMLElement>(sel: string): T | null => document.querySelector<T>(sel)
    const wav = `${outDir}\\beats-klick.wav` // Klicks bei 128 BPM ab 1,234 s (Beats schon im Zwischenspeicher)
    const fps = s().project.settings.fps
    const half = 0.5 / fps + 1e-9
    await s().importPaths([wav])
    const song = s().project.media.find((x) => x.path === wav)
    const aTrack = s().project.tracks.find((t) => t.kind === 'audio')
    if (!song || !aTrack) check(false, 'Auf den Beat: Klick-Spur importiert, Tonspur vorhanden')
    else {
      const at0 = Math.ceil(projectDuration(s().project)) + 10
      const sc: MediaClip = { ...createClip(song, aTrack.id, at0), duration: 30, sourceIn: 2 }
      s().exec({ label: 'Musik einfügen', run: (p) => addClip(p, sc) })
      findBeats(sc.id)
      for (let i = 0; i < 300 && useBeats.getState().byPath[wav]?.status !== 'done'; i++) await sleep(100)
      // vier Video-Stücke direkt hintereinander, Schnitte zwischen den Beats
      const parts: MediaClip[] = [
        [1.1, 2.2, 10],
        [3.3, 2.3, 20],
        [5.6, 2.5, 30],
        [8.1, 1.9, 40]
      ].map(([t, d, src]) => ({ ...createClip(m, v1, at0 + t), duration: d, sourceIn: src }))
      s().exec({ label: 'Testclips', run: (p) => parts.reduce((acc, c) => addClip(acc, c), p) })
      const ids = parts.map((c) => c.id)
      const cur = (): MediaClip[] => ids.map((id) => s().project.clips.find((c) => c.id === id) as MediaClip)
      const marks = shownBeatMarks(s().project)
      const onBeat = (t: number): boolean => marks.some((b) => Math.abs(b.time - t) <= half + 0.0005)
      s().select([])
      s().setView(70, at0 - 1)
      q<HTMLButtonElement>('[data-action="timeline-more"]')?.click()
      check(!!q('#timeline-more:popover-open'), 'Weitere Timeline-Werkzeuge öffnen')
      q<HTMLButtonElement>('[data-action="beat-tool"]')?.click()
      await sleep(300)
      const header = [...document.querySelectorAll('h2')].some((h) => h.textContent === 'Werkzeug')
      const cutsInfo = q('[data-beat-cuts-info]')?.textContent ?? ''
      check(!!q('[data-beat-tool]') && header && /^3 werden verschoben/.test(cutsInfo), `Knopf „Auf den Beat“ öffnet das Werkzeug („${cutsInfo}“)`)

      // Schnitte auf den Beat
      const before = cur()
      const beforeJson = JSON.stringify(s().project)
      q<HTMLButtonElement>('[data-action="beat-cuts"]')?.click()
      await sleep(200)
      const after = cur()
      const cutsOk = [1, 2, 3].every((i) => Math.abs(clipEnd(after[i - 1]) - after[i].start) < 1e-6 && onBeat(after[i].start))
      const sameContent = after.every((c, i) => Math.abs(sourceAt(c, c.start + c.duration / 2) - sourceAt(before[i], c.start + c.duration / 2)) < 1e-6)
      const edgesKept = Math.abs(after[0].start - before[0].start) < 1e-9 && Math.abs(clipEnd(after[3]) - clipEnd(before[3])) < 1e-9
      const music = s().project.clips.find((c) => c.id === sc.id)!
      log(`Auf den Beat – Schnitte: ${before.slice(1).map((c) => (c.start - at0).toFixed(3)).join(' / ')} → ${after.slice(1).map((c) => (c.start - at0).toFixed(3)).join(' / ')} s (ab Musik-Beginn)`)
      check(cutsOk && sameContent && edgesKept && music.start === at0 && s().undoLabel === 'Schnitte auf den Beat', 'Schnitte auf den Beat: alle 3 auf einem Beat, Inhalt bleibt an seiner Zeit, Anfang/Ende und Musik unverändert')
      await sleep(100)
      const cutsInfo2 = q('[data-beat-cuts-info]')?.textContent ?? ''
      check(/^0 werden verschoben · 3 liegen schon auf dem Beat/.test(cutsInfo2), `Werkzeug zeigt danach „${cutsInfo2}“`)
      s().undo()
      check(JSON.stringify(s().project) === beforeJson, 'Schnitte auf den Beat: ein Rückgängig-Schritt')

      // Clips im Takt (je 2 Beats)
      s().select(ids)
      await sleep(150)
      q<HTMLButtonElement>('[data-beats-per="2"]')?.click()
      await sleep(150)
      const arrInfo = q('[data-beat-arrange-info]')?.textContent ?? ''
      q<HTMLButtonElement>('[data-action="beat-arrange"]')?.click()
      await sleep(200)
      const ar = cur()
      const between = (a: number, b: number): number => marks.filter((x) => x.time > a + half && x.time < b - half).length
      const chain = ar.every((c, i) => i === 0 || Math.abs(clipEnd(ar[i - 1]) - c.start) < 1e-6)
      const twoBeats = ar.every((c) => onBeat(c.start) && onBeat(clipEnd(c)) && between(c.start, clipEnd(c)) === 1)
      const firstDown = marks.some((b) => b.down && Math.abs(b.time - ar[0].start) <= half + 0.0005)
      const sameStart = ar.every((c, i) => c.sourceIn === before[i].sourceIn)
      log(`Auf den Beat – im Takt: ${ar.map((c) => `${(c.start - at0).toFixed(3)}+${c.duration.toFixed(3)}`).join(', ')} s („${arrInfo}“)`)
      check(/^4 Clips/.test(arrInfo) && chain && twoBeats && firstDown && sameStart && s().undoLabel === 'Clips im Takt (je 2 Beats)', 'Clips im Takt: lückenlos, je 2 Beats, Beginn auf einem Taktanfang, jeder zeigt weiter seinen Anfang')
      s().setPlayhead(ar[1].start)
      await sleep(500)
      await window.veyra.selftestCapture(`${outDir}\\beat-sync.png`)
      s().undo()
      check(JSON.stringify(s().project) === beforeJson, 'Clips im Takt: ein Rückgängig-Schritt')
      q<HTMLButtonElement>('[data-beat-tool] button[title="Schließen"]')?.click()
      await sleep(150)
      check(!q('[data-beat-tool]'), 'Werkzeug „Auf den Beat“ schließt wieder')
    }
    for (let i = 0; i < 40 && JSON.stringify(s().project) !== startSync; i++) s().undo()
    check(JSON.stringify(s().project) === startSync, 'Rückgängig nimmt alle „Auf den Beat“-Schritte zurück')
    s().select([])
  }

  // ---- Hintergrund entfernen (4.5): Masken als Hintergrund-Job, Zwischenspeicher, Abbrechen (bewusst nur kurze Stücke)
  {
    const startCut = JSON.stringify(s().project)
    const q = <T extends Element = HTMLElement>(sel: string): T | null => document.querySelector<T>(sel)
    const status = (): string | null => q('[data-cutout-status]')?.getAttribute('data-cutout-status') ?? null
    const key = matteKey(m.path, 'person')
    const waitDone = async (maxMs: number): Promise<{ download: boolean; running: boolean }> => {
      const seen = { download: false, running: false }
      for (let t = 0; t < maxMs; t += 100) {
        const st = status()
        if (st === 'download') seen.download = true
        if (st === 'running') seen.running = true
        if (st === 'done' || st === 'error') break
        await sleep(100)
      }
      return seen
    }
    // nur die Stücke dieser Stelle zählen (das Verzeichnis gilt für die ganze Datei, auch aus früheren Läufen)
    const inWant = (ix: MatteIndex | undefined, want: SourceRange[]): MatteSegment[] =>
      (ix?.segments ?? []).filter((x) => want.some((w) => x.to > w.from + 1e-6 && x.from < w.to - 1e-6))
    const at0 = Math.ceil(projectDuration(s().project)) + 10
    // jedes Mal eine andere Stelle der Datei, an der noch keine Masken liegen (auch nicht aus früheren Läufen)
    const known = (await window.veyra.matteGet(m.path, 'person'))?.index.segments ?? []
    const span = Math.max(1, Math.floor(m.duration - 60))
    let src = 20 + (Math.floor(Date.now() / 1000) % span)
    for (let i = 0; i < 500 && known.some((x) => x.to > src - 1 && x.from < src + 24); i++) src = 20 + ((src - 20 + 37) % span)
    const vc: MediaClip = { ...createClip(m, v1, at0), duration: 2, sourceIn: src }
    s().exec({ label: 'Testclip', run: (p) => addClip(p, vc) })
    s().select([vc.id])
    await sleep(300)
    check(!!q('[data-cutout-panel]') && q('[data-cutout="off"]')?.getAttribute('aria-pressed') === 'true', 'Eigenschaften: Abschnitt „Hintergrund entfernen“ steht auf „Aus“')
    q<HTMLButtonElement>('[data-cutout="person"]')?.click()
    await sleep(100)
    const clipNow = (): MediaClip => s().project.clips.find((c) => c.id === vc.id) as MediaClip
    check(clipNow().cutout?.model === 'person' && s().undoLabel === 'Hintergrund entfernen', 'Klick auf „Personen“ schaltet Freistellen ein (ein Rückgängig-Schritt)')
    const c0 = performance.now()
    const seen = await waitDone(180_000)
    const ix = useMatte.getState().byKey[key]?.files?.index
    const want = neededRanges(s().project, m, 'person')
    const mine = inWant(ix, want)
    const frames = mine.reduce((n, x) => n + x.frames, 0)
    const rate = matteRate(m.fps)
    log(
      `Freistellen: ${((performance.now() - c0) / 1000).toFixed(1)} s (KI-Modell ${seen.download ? 'geladen' : 'war schon da'}), ${frames} Masken, ${ix?.rate}/s, ${ix?.w}×${ix?.h}, Stücke ${mine.map((x) => `${x.from.toFixed(2)}–${x.to.toFixed(2)}`).join(', ')}`
    )
    check(status() === 'done' && !!ix && missingForIndex(ix, want, false).length === 0, `Masken berechnet und gespeichert (Status „${status()}“, Fortschritt sichtbar: ${seen.running ? 'ja' : 'nein'})`)
    check(!!ix && ix.rate === rate && Math.abs(frames - 3 * rate) <= 2, `Masken: 3 s (2 s Clip + Rand) × ${rate}/s = ${frames} Bilder`)
    // Masken-Video lässt sich in der Oberfläche lesen (für 4.6): richtige Größe, Graustufen
    const seg = mine.find((x) => x.frames > 0)
    const dir = useMatte.getState().byKey[key]?.files?.dir
    if (seg && dir && ix) {
      const mIn = new Input({ source: new UrlSource(mediaUrl(`${dir}\\${seg.file}`)), formats: ALL_FORMATS })
      const mTrack = await mIn.getPrimaryVideoTrack()
      const smp = mTrack ? await new VideoSampleSink(mTrack).getSample(1) : null
      if (smp) {
        const vf = smp.toVideoFrame()
        smp.close()
        const cv = new OffscreenCanvas(vf.displayWidth, vf.displayHeight)
        const cx = cv.getContext('2d')!
        cx.drawImage(vf, 0, 0)
        const px = cx.getImageData(0, 0, cv.width, cv.height).data
        let gray = true
        for (let i = 0; i < px.length; i += 4 * 97) if (Math.abs(px[i] - px[i + 1]) > 6 || Math.abs(px[i + 1] - px[i + 2]) > 6) gray = false
        check(vf.displayWidth === ix.w && vf.displayHeight === ix.h && gray, `Masken-Video lesbar: ${vf.displayWidth}×${vf.displayHeight}, Graustufen`)
        vf.close()
      } else check(false, 'Masken-Video lesbar')
      mIn.dispose?.()
    } else check(false, 'Masken-Datei vorhanden')

    // ---- Hintergrund ersetzen (4.6) – erst genau mit einer selbst gemalten Maske: links Person (weiß), rechts Hintergrund
    {
      const SW = 1920
      const SH = 1080
      const paint = (draw: (x: OffscreenCanvasRenderingContext2D) => void, w = SW, h = SH): OffscreenCanvas => {
        const c = new OffscreenCanvas(w, h)
        draw(c.getContext('2d')!)
        return c
      }
      const fill = (css: string, w = SW, h = SH): OffscreenCanvas => paint((x) => ((x.fillStyle = css), x.fillRect(0, 0, w, h)), w, h)
      const maskCv = paint((x) => ((x.fillStyle = '#000'), x.fillRect(0, 0, SW, SH), (x.fillStyle = '#fff'), x.fillRect(0, 0, SW / 2, SH)))
      const stripes = paint((x) => {
        x.fillStyle = '#000'
        x.fillRect(0, 0, SW, SH)
        x.fillStyle = '#fff'
        for (let i = 0; i < SW; i += 8) x.fillRect(i, 0, 4, SH)
      })
      const yellowImg = await createImageBitmap(fill('#ffcc00', 400, 100))
      const shot = (cut: Partial<CutoutLayer>, opts: { below?: string; frame?: OffscreenCanvas } = {}): ((x: number) => [number, number, number]) => {
        const cv = new OffscreenCanvas(SW, SH)
        const r = new GlRenderer(cv)
        const layers: Layer[] = []
        if (opts.below) layers.push({ frame: new VideoFrame(fill(opts.below), { timestamp: 0 }), transform: { ...DEFAULT_TRANSFORM } })
        const cutout: CutoutLayer = { mask: new VideoFrame(maskCv, { timestamp: 0 }), bg: 'none', color: [1, 0, 0], blurPx: 0, edgePx: 0, ...cut }
        layers.push({ frame: new VideoFrame(opts.frame ?? fill('#0000ff'), { timestamp: 0 }), transform: { ...DEFAULT_TRANSFORM }, cutout })
        r.drawLayers(layers)
        closeLayers(layers)
        const read = paint((x) => x.drawImage(cv, 0, 0))
        r.dispose()
        const d = read.getContext('2d')!.getImageData(0, SH / 2, SW, 1).data
        return (x: number) => [d[x * 4], d[x * 4 + 1], d[x * 4 + 2]]
      }
      const near = (c: [number, number, number], t: [number, number, number], tol = 40): boolean => c.every((v, i) => Math.abs(v - t[i]) < tol)
      const L = SW / 4
      const R = (SW * 3) / 4
      const red = shot({ bg: 'color' })
      check(near(red(L), [0, 0, 255]) && near(red(R), [255, 0, 0]), `Farbe: Person bleibt, Hintergrund rot (links ${red(L)}, rechts ${red(R)})`)
      const through = shot({ bg: 'none' }, { below: '#00ff00' })
      const alone = shot({ bg: 'none' })
      check(near(through(R), [0, 255, 0]) && near(through(L), [0, 0, 255]) && near(alone(R), [0, 0, 0]), `Durchsichtig: Spur darunter scheint durch (${through(R)}), ohne sie schwarz (${alone(R)})`)
      const img = shot({ bg: 'image', image: yellowImg })
      check(near(img(R), [255, 204, 0]) && near(img(L), [0, 0, 255]), `Bild: Hintergrund-Bild füllt den Clip (${img(R)})`)
      const blurred = shot({ bg: 'blur', blurPx: 30 }, { frame: stripes })
      const sharpL = blurred(L - 2)[0]
      check(Math.abs(blurred(R)[0] - 128) < 50 && Math.abs(blurred(R + 3)[0] - blurred(R)[0]) < 30 && (sharpL < 30 || sharpL > 225), `Unschärfe: Hintergrund verwischt (${blurred(R)[0]}), Person scharf (${sharpL})`)
      const hard = shot({ bg: 'color' })
      const soft = shot({ bg: 'color', edgePx: 20 })
      const at = SW / 2 - 3
      check(hard(at)[0] < 30 && soft(at)[0] > 40 && soft(at)[2] > 40 && near(soft(SW / 2 - 60), [0, 0, 255]), `Weiche Kante: Übergang am Rand gemischt (${hard(at)} → ${soft(at)}), weiter innen unverändert`)
      yellowImg.close()
    }

    // … dann mit der echten Maske in Vorschau und Export (gleiches Bild)
    {
      q<HTMLButtonElement>('[data-cutout-bg="color"]')?.click()
      await sleep(100)
      setCutoutLook(vc.id, { color: '#ff0000' }, 'Hintergrund-Farbe ändern')
      const look = clipNow().cutout
      check(look?.bg === 'color' && look.color === '#ff0000' && !!q('[data-cutout-look] input[type="color"]'), `Eigenschaften: Hintergrund „Farbe“ gewählt (${JSON.stringify(look)})`)
      const RED: [number, number, number] = [255, 0, 0]
      const T = at0 + 1
      const prevRed = countNear(await renderAt(s().project, T), RED, 40)
      const plain = countNear(await renderAt(setClipCutout(s().project, vc.id, null), T), RED, 40)
      log(`Freistellen mit roter Farbe: ${prevRed} rote Pixel (ohne Freistellen ${plain}) von ${W * H}`)
      check(prevRed - plain > W * H * 0.2, `Vorschau: Hintergrund rot ersetzt (${Math.round((prevRed / (W * H)) * 100)} % des Bilds)`)
      await testExport(at0 + 0.5, at0 + 1.5, 'export-freistellen.mp4', false)
      const eIn = new Input({ source: new UrlSource(mediaUrl(`${outDir}\\export-freistellen.mp4`)), formats: ALL_FORMATS })
      const eTrack = await eIn.getPrimaryVideoTrack()
      const eSample = eTrack ? await new VideoSampleSink(eTrack).getSample(0.5) : null
      if (eSample) {
        const vf = eSample.toVideoFrame()
        eSample.close()
        const expRed = countNear(vf, RED, 40)
        vf.close()
        check(Math.abs(expRed - prevRed) < W * H * 0.03, `Export sieht aus wie die Vorschau (${expRed} ≈ ${prevRed} rote Pixel)`)
      } else check(false, 'Exportiertes Bild mit Freistellen lesbar')
      eIn.dispose?.()
      s().exec({ label: 'In/Out', run: (p) => setOutPoint(setInPoint(p, null), null) })
      q<HTMLButtonElement>('[data-cutout-bg="blur"]')?.click()
      q('[data-cutout-look]')?.scrollIntoView({ block: 'center' })
      await sleep(400)
      check(clipNow().cutout?.bg === 'blur' && document.querySelectorAll('[data-cutout-look] input[type="range"]').length === 2, 'Hintergrund „Unschärfe“ mit Stärke-Regler')
      await window.veyra.selftestCapture(`${outDir}\\freistellen-unschaerfe.png`)
    }

    // aus und wieder ein → sofort fertig aus dem Zwischenspeicher (kein neuer Job)
    q<HTMLButtonElement>('[data-cutout="off"]')?.click()
    await sleep(100)
    check(!clipNow().cutout && s().undoLabel === 'Hintergrund behalten' && !q('[data-cutout-status]'), '„Aus“ schaltet Freistellen ab')
    await sleep(3200) // alte Job-Anzeige verschwindet
    q<HTMLButtonElement>('[data-cutout="person"]')?.click()
    let newJob = false
    for (let t = 0; t < 1500; t += 100) {
      if (s().jobs.some((j) => j.kind === 'matte' || j.kind === 'matte-download')) newJob = true
      await sleep(100)
    }
    check(status() === 'done' && !newJob, `Wieder ein: sofort fertig aus dem Zwischenspeicher (neuer Job: ${newJob ? 'ja' : 'nein'})`)

    // Clip verlängern → nur der neue Teil wird berechnet; dabei abbrechen und weiter berechnen
    s().exec({ label: 'Clip verlängern', run: (p) => ({ ...p, clips: p.clips.map((c) => (c.id === vc.id ? { ...c, duration: 22 } : c)) }) })
    const want2 = neededRanges(s().project, m, 'person')
    let job: JobInfo | undefined
    for (let t = 0; t < 30_000; t += 50) {
      job = s().jobs.find((j) => j.kind === 'matte' && j.state === 'running')
      if (job && job.progress > 0.04) break
      await sleep(50)
    }
    const prog = job?.progress ?? 0
    const runText = q('[data-cutout-status="running"]')?.textContent ?? ''
    q<HTMLButtonElement>('[data-action="cutout-cancel"]')?.click()
    for (let t = 0; t < 5000 && status() !== 'error'; t += 100) await sleep(100)
    const ixC = useMatte.getState().byKey[key]?.files?.index
    check(!!job && status() === 'error' && /Abgebrochen/.test(q('[data-cutout-status="error"]')?.textContent ?? ''), `Abbrechen bei ${Math.round(prog * 100)} % („${runText}“) → „Abgebrochen“`)
    check(inWant(ixC, want2).length === 1, `Nach dem Abbrechen bleibt das schon Berechnete erhalten (${inWant(ixC, want2).length} Stück)`)
    q<HTMLButtonElement>('[data-action="cutout-retry"]')?.click()
    for (let t = 0; t < 3000 && status() === 'error'; t += 50) await sleep(50) // Anzeige aktualisiert sich
    await waitDone(120_000)
    const ix2 = useMatte.getState().byKey[key]?.files?.index
    const mine2 = inWant(ix2, want2)
    log(`Freistellen verlängert: Stücke ${mine2.map((x) => `${x.from.toFixed(2)}–${x.to.toFixed(2)} (${x.frames})`).join(', ')}`)
    check(
      status() === 'done' && !!ix2 && missingForIndex(ix2, want2, false).length === 0 && mine2.length === 2 && Math.abs(mine2[1].from - mine2[0].to) < 1e-6,
      '„Weiter berechnen“: nur der neue Teil, danach alles fertig'
    )
    await window.veyra.selftestCapture(`${outDir}\\cutout.png`)
    for (let i = 0; i < 40 && JSON.stringify(s().project) !== startCut; i++) s().undo()
    check(JSON.stringify(s().project) === startCut, 'Rückgängig nimmt alle Freistell-Schritte zurück')
    s().select([])
  }

  const withText = s().project
  const noText = { ...withText, tracks: withText.tracks.map((x) => (isTextTrack(x.kind) ? { ...x, hidden: true } : x)) }
  const r0 = performance.now()
  const yPrev = countNear(await renderAt(withText, 70.5), YELLOW)
  log(`Text gezeichnet in ${(performance.now() - r0).toFixed(0)} ms (inkl. Videobild)`)
  const yBase = countNear(await renderAt(noText, 70.5), YELLOW)
  log(`Gelbe Pixel bei 70,5 s: ohne Text ${yBase}, mit Text ${yPrev}`)
  check(yPrev - yBase > 3000, `Text erscheint in der Vorschau (+${yPrev - yBase} gelbe Pixel)`)

  await testExport(70, 71, 'export-text.mp4', false)
  s().exec({ label: 'In/Out', run: (p) => setOutPoint(setInPoint(p, null), null) })
  const textInput = new Input({ source: new UrlSource(mediaUrl(`${outDir}\\export-text.mp4`)), formats: ALL_FORMATS })
  const textTrack = await textInput.getPrimaryVideoTrack()
  const sample = textTrack ? await new VideoSampleSink(textTrack).getSample(0.5) : null
  if (sample) {
    const vf = sample.toVideoFrame()
    sample.close()
    const yExp = countNear(vf, YELLOW)
    vf.close()
    log(`Gelbe Pixel im exportierten Bild: ${yExp}`)
    check(Math.abs(yExp - yPrev) < (yPrev - yBase) * 0.15, `Export zeigt den Text wie die Vorschau (${yExp} ≈ ${yPrev})`)
  } else check(false, 'Exportiertes Bild mit Text lesbar')
  textInput.dispose?.()

  s().select([title.id])
  s().setPlayhead(70)
  s().setView(1500 / 60, 50)
  await sleep(1500)
  await window.veyra.selftestCapture(`${outDir}\\text.png`)

  // ---- Text-Bibliothek: Vorlage einfügen, Vorschau beim Drüberfahren, im Bild verschieben, auf die Timeline ziehen
  useLibrary.setState({ tab: 'text' })
  const textTracksBefore = s().project.tracks.filter((x) => x.kind === 'text').length
  const wowId = addTextFromPreset(getPreset('gelb'))
  const wow = s().project.clips.find((x) => x.id === wowId)
  check(wow?.type === 'text' && s().selection[0] === wowId && Math.abs(wow.start - 70) < 1e-6, 'Vorlage per Klick am Abspielkopf eingefügt und ausgewählt')
  check(s().project.tracks.filter((x) => x.kind === 'text').length === textTracksBefore + 1, 'Überlappender Text bekommt automatisch eine neue Textspur')
  await sleep(600)

  const previewCv = document.getElementById('veyra-preview') as HTMLCanvasElement
  const PINK: [number, number, number] = [255, 79, 216]
  const pinkBefore = countNear(previewCv, PINK, 60)
  useLibrary.setState({ hoverPreset: getPreset('neon') })
  await sleep(800)
  const pinkHover = countNear(previewCv, PINK, 60)
  useLibrary.setState({ hoverPreset: null })
  check(pinkHover - pinkBefore > 1000, `Vorschau beim Drüberfahren zeigt die Vorlage (+${pinkHover - pinkBefore} pinke Pixel)`)
  await sleep(500)

  // echte Maus-Ereignisse auf dem Vorschaubild
  const pr = previewCv.getBoundingClientRect()
  const k = pr.width / W
  const pointer = (type: string, x: number, y: number): void => {
    previewCv.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === 'pointerup' ? 0 : 1, pointerId: 1, isPrimary: true, pointerType: 'mouse' }))
  }
  const textX = (): number => (s().project.clips.find((x) => x.id === wowId) as TextClip).transform.x
  const sx = pr.left + 0.5 * W * k
  const sy = pr.top + 0.5 * H * k
  pointer('pointerdown', sx, sy)
  for (let i = 1; i <= 10; i++) {
    pointer('pointermove', sx + i * 30 * k, sy)
    await sleep(16)
  }
  pointer('pointerup', sx + 300 * k, sy)
  await sleep(50)
  check(Math.abs(textX() - (0.5 + 300 / W)) < 0.002, `Text im Vorschaubild verschoben (x = ${(textX() * 100).toFixed(1)} %)`)
  const movedX = textX()
  // zurück, aber 6 Pixel neben die Mitte → rastet genau in der Mitte ein
  const bx = pr.left + movedX * W * k
  pointer('pointerdown', bx, sy)
  pointer('pointermove', bx - 150 * k, sy)
  pointer('pointermove', bx - (300 - 6) * k, sy)
  pointer('pointerup', bx - (300 - 6) * k, sy)
  await sleep(50)
  check(textX() === 0.5, 'Text rastet an der Bildmitte ein')
  s().undo()
  check(Math.abs(textX() - movedX) < 1e-9, 'Ein Rückgängig nimmt genau eine Verschiebung zurück')

  // Vorlage per Drag & Drop auf die Timeline (auf die Videospur gezogen → landet auf einer Textspur)
  const tracksCv = document.getElementById('veyra-tracks') as HTMLCanvasElement
  const tr = tracksCv.getBoundingClientRect()
  const v1Row = layoutTracks(s().project.tracks).find((r) => r.track.id === v1)!
  const dt = new DataTransfer()
  dt.setData(TEXT_DRAG_TYPE, 'comic')
  setDraggedTextPreset(getPreset('comic'))
  const dropX = tr.left + timeToX(80, { pxPerSec: s().pxPerSec, scrollTime: s().scrollTime })
  const dropY = tr.top + v1Row.y + v1Row.height / 2
  tracksCv.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, clientX: dropX, clientY: dropY, dataTransfer: dt }))
  tracksCv.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, clientX: dropX, clientY: dropY, dataTransfer: dt }))
  await sleep(100)
  const boom = s().project.clips.find((x): x is TextClip => x.type === 'text' && x.text === 'Boom!')
  const boomTrack = boom && s().project.tracks.find((x) => x.id === boom.trackId)
  check(!!boom && boomTrack?.kind === 'text' && Math.abs(boom.start - 80) < 0.35, `Vorlage auf die Timeline gezogen (Start ${boom?.start.toFixed(2)} s, Spur ${boomTrack?.name})`)

  s().select([wowId])
  await sleep(1200)
  await window.veyra.selftestCapture(`${outDir}\\text-edit.png`)
  useLibrary.setState({ tab: 'media' })

  // ---- Text-Animationen (Plugins): Bilder zu bestimmten Zeitpunkten messen
  check(TEXT_ANIMS.size >= 6, `Text-Animationen geladen (${[...TEXT_ANIMS.keys()].join(', ')})`)
  // nur der gelbe Titel (68–72 s) als Text, damit andere gelbe Texte nicht mitzählen
  const only: Project = { ...s().project, clips: s().project.clips.filter((x) => x.type !== 'text' || x.id === title.id) }
  const hidden: Project = { ...only, tracks: only.tracks.map((x) => (isTextTrack(x.kind) ? { ...x, hidden: true } : x)) }
  const animated = (patch: TextPatch): Project => updateTextClip(only, title.id, patch)
  /** gelbe Textpixel zum Zeitpunkt t (Videobild ohne Text abgezogen) */
  const textYellow = async (proj: Project, t: number): Promise<number> => countNear(await renderAt(proj, t), YELLOW) - countNear(await renderAt(hidden, t), YELLOW)

  const pop = animated({ animIn: { id: 'pop', duration: 0.5 } })
  const popStart = await textYellow(pop, 68.03)
  const full = await textYellow(pop, 68.8)
  check(full > 3000 && popStart < full * 0.2, `Pop: Text wächst aus dem Nichts (${popStart} → ${full} gelbe Pixel)`)
  const twHalf = await textYellow(animated({ animIn: { id: 'typewriter', duration: 1 } }), 68.5)
  check(twHalf > full * 0.2 && twHalf < full * 0.75, `Schreibmaschine: nach halber Zeit etwa halber Text (${twHalf} von ${full})`)
  const fadeEnd = await textYellow(animated({ animOut: { id: 'fade', duration: 1 } }), 71.97)
  check(fadeEnd < full * 0.2, `Ausblenden: am Ende fast unsichtbar (${fadeEnd} von ${full})`)
  const slid = await textYellow(animated({ animIn: { id: 'slide', duration: 0.5 } }), 68.05)
  check(slid < full * 0.6, `Reinrutschen: am Anfang noch blass und verschoben (${slid} von ${full})`)
  const RED: [number, number, number] = [255, 0, 0]
  const redGlitch = countNear(await renderAt(animated({ animIn: { id: 'glitch', duration: 1 } }), 68.12), RED, 60)
  const redPlain = countNear(await renderAt(only, 68.12), RED, 60)
  check(redGlitch - redPlain > 300, `Glitch: Farbkanäle verrutscht (+${redGlitch - redPlain} rote Pixel)`)
  const loopA = await textYellow(animated({ animLoop: { id: 'pop', duration: 1 } }), 69.0)
  const loopB = await textYellow(animated({ animLoop: { id: 'pop', duration: 1 } }), 69.5)
  check(loopB > loopA * 1.08, `Dauer-Animation pulsiert (${loopA} → ${loopB} gelbe Pixel)`)

  // Export mit Schreibmaschine: Bild bei 0,5 s muss wie die Vorschau aussehen (Zeit kommt im Export richtig an)
  s().exec({ label: 'Animation', run: (p) => updateTextClip(p, title.id, { animIn: { id: 'typewriter', duration: 1 } }) })
  const twPrev = countNear(await renderAt(s().project, 68.5), YELLOW)
  await testExport(68, 69, 'export-anim.mp4', false)
  s().exec({ label: 'In/Out', run: (p) => setOutPoint(setInPoint(p, null), null) })
  const animInput = new Input({ source: new UrlSource(mediaUrl(`${outDir}\\export-anim.mp4`)), formats: ALL_FORMATS })
  const animTrack = await animInput.getPrimaryVideoTrack()
  const animSample = animTrack ? await new VideoSampleSink(animTrack).getSample(0.5) : null
  if (animSample) {
    const vf = animSample.toVideoFrame()
    animSample.close()
    const yExp = countNear(vf, YELLOW)
    vf.close()
    check(Math.abs(yExp - twPrev) < full * 0.15, `Export zeigt die Animation wie die Vorschau (${yExp} ≈ ${twPrev})`)
  } else check(false, 'Exportiertes Bild mit Animation lesbar')
  animInput.dispose?.()
  s().exec({ label: 'Animation', run: (p) => updateTextClip(p, title.id, { animIn: null }) })

  // Bedienung: Animation rechts auswählen → wird gesetzt und sofort einmal abgespielt
  s().select([title.id])
  s().setPlayhead(70)
  await sleep(600)
  const animSelect = document.querySelector<HTMLSelectElement>('select[data-anim="in"]')
  if (animSelect) {
    animSelect.scrollIntoView({ block: 'center' })
    animSelect.value = 'pop'
    animSelect.dispatchEvent(new Event('change', { bubbles: true }))
    await sleep(150)
    const picked = s().project.clips.find((x): x is TextClip => x.id === title.id && x.type === 'text')
    check(picked?.animIn?.id === 'pop' && s().rate === 1, 'Animation in den Eigenschaften gewählt und Vorschau läuft')
    await sleep(1600)
    check(s().rate === 0 && s().playhead > 68.5 && s().playhead < 69.3, `Vorschau hält nach der Animation an (bei ${s().playhead.toFixed(2)} s)`)
    await sleep(800)
    await window.veyra.selftestCapture(`${outDir}\\text-anim.png`)
    s().undo()
    check(!s().project.clips.some((x) => x.id === title.id && x.type === 'text' && x.animIn), 'Rückgängig entfernt die Animation wieder')
  } else check(false, 'Auswahlfeld für Animationen gefunden')

  // ---- Spracherkennung einrichten: Download mit Fortschritt, Abbrechen, Probestart von whisper.cpp
  useLibrary.setState({ tab: 'captions' })
  await refreshSpeech()
  const sp = (): ReturnType<typeof useSpeech.getState> => useSpeech.getState()
  const model = 'large-v3-turbo'
  const key = speechJobKey(model)
  const job = (): ReturnType<typeof s>['jobs'][number] | undefined => s().jobs.find((j) => j.key === key)
  const waitUntil = async (cond: () => boolean, ms: number): Promise<boolean> => {
    const t0 = performance.now()
    while (!cond()) {
      if (performance.now() - t0 > ms) return false
      await sleep(250)
    }
    return true
  }
  log(`Spracherkennung vorher: ${JSON.stringify({ ...sp().status, dir: undefined })}`)
  if (sp().status && missingDownloads(sp().status!, model).length > 0) {
    chooseModel(model)
    await sleep(300)
    await window.veyra.selftestCapture(`${outDir}\\captions-setup.png`)
    check(!!document.querySelector('[data-speech="setup"]'), 'Untertitel-Reiter zeigt, was noch herunterzuladen ist')
    // 1) starten und nach den ersten Megabytes abbrechen
    await installModel(model)
    const started = await waitUntil(() => (job()?.progress ?? 0) > 0.003, 120_000)
    check(started && !!document.querySelector('[data-speech="busy"]'), `Download läuft mit Fortschritt (${((job()?.progress ?? 0) * 100).toFixed(1)} %)`)
    await window.veyra.jobsCancel(job()!.id)
    await waitUntil(() => !job() || job()!.state === 'cancelled', 10_000)
    await sleep(1500)
    await refreshSpeech()
    check(!sp().status!.models[model] && !!document.querySelector('[data-speech="setup"]'), 'Abbrechen: Modell gilt als nicht geladen, Knopf ist wieder da')
    // 2) ganz herunterladen
    const t0 = performance.now()
    await waitUntil(() => !job(), 10_000)
    await installModel(model)
    let lastLog = 0
    const finished = await waitUntil(() => {
      const j = job()
      if (j && performance.now() - lastLog > 15_000) {
        lastLog = performance.now()
        log(`Download ${(j.progress * 100).toFixed(0)} % …`)
      }
      if (j?.state === 'error') return true
      return !!sp().status && missingDownloads(sp().status!, model).length === 0
    }, 25 * 60_000)
    const err = job()?.state === 'error' ? job()!.error : null
    check(finished && !err, `Spracherkennung komplett geladen in ${((performance.now() - t0) / 1000).toFixed(0)} s${err ? ` – Fehler: ${err}` : ''}`)
  } else log('Spracherkennung war schon eingerichtet – Download-Test übersprungen')
  await refreshSpeech()
  const st = sp().status
  check(!!st?.engine && !!st.vad && !!st.models[model], 'whisper.cpp entpackt + Probestart ok, Pausen-Erkennung und Modell vorhanden')
  await sleep(500)
  check(!!document.querySelector('[data-speech="ready"]'), 'Untertitel-Reiter meldet „bereit“')
  check(!!document.querySelector('[data-model-summary]') && !document.querySelector('[data-model]'), 'Modellwahl ist eingeklappt (eine Zeile), wenn alles bereit ist')
  await window.veyra.selftestCapture(`${outDir}\\captions-ready.png`)
  // anderes (nicht geladenes) Modell wählen → nur noch das Modell selbst fehlt; nichts wird geladen
  if (!st?.models['small']) {
    chooseModel('small')
    await sleep(300)
    const btn = document.querySelector('[data-speech="setup"] button')?.textContent ?? ''
    check(btn.includes('181 MB'), `Anderes Modell: Knopf bietet nur noch das Modell an („${btn.trim()}“)`)
    await window.veyra.selftestCapture(`${outDir}\\captions-setup.png`)
    chooseModel(model)
  }

  // ---- Untertitel: nur 40 s der Datei (ab 10:00, dort wird gesprochen) liegen auf der Timeline
  if (st?.engine && st.vad && st.models[model]) {
    chooseLanguage('de')
    chooseCaptionLength('medium')
    useSpeech.setState({ captionPreset: 'klassisch' })
    const clipIds = (): string => s().project.clips.map((x) => x.id).join(',')
    const beforeIds = clipIds()
    const captionTracks = new Set(s().project.tracks.filter((t) => t.kind === 'caption').map((t) => t.id))
    s().exec({
      label: 'Selbsttest: Sprachtest',
      run: (p) => ({
        ...p,
        tracks: p.tracks.map((t) => ({ ...t, muted: false })),
        clips: [...p.clips.filter((x) => x.type !== 'media' && !captionTracks.has(x.trackId)), { ...createClip(p.media[0], v1, 0), sourceIn: 600, duration: 40 }]
      })
    })
    const caps = (): TextClip[] => allCaptions(s().project)
    const tjob = (): ReturnType<typeof s>['jobs'][number] | undefined => s().jobs.find((j) => j.kind === 'transcribe')
    const startBtn = (): HTMLButtonElement | null => document.querySelector('[data-transcribe="start"]')
    // Rückfragen („ersetzen?“) im Selbsttest nie als Fenster zeigen, sondern mitzählen
    const realConfirm = window.confirm
    let confirms = 0
    window.confirm = () => (confirms++, true)
    await waitUntil(() => sp().loaded && !!startBtn(), 10_000)
    const hint = startBtn()?.parentElement?.textContent ?? ''
    const cached = sp().missing === 0
    if (!cached) {
      check(!!startBtn() && hint.includes('5 min'), `Knopf „Untertitel erzeugen“ da, nur der benutzte 5-Minuten-Abschnitt wird erkannt („${hint.slice(0, 80)}“)`)
      // 1) starten und abbrechen
      startBtn()?.click()
      const running = await waitUntil(() => tjob()?.state === 'running' && !!document.querySelector('[data-transcribe="busy"]'), 20_000)
      check(running, 'Erkennung läuft als Hintergrund-Job mit Fortschritt')
      await sleep(4000)
      if (tjob()) await window.veyra.jobsCancel(tjob()!.id)
      await waitUntil(() => !!startBtn() && !sp().pendingPlace, 15_000)
      check(!!startBtn() && sp().missing > 0 && caps().length === 0, 'Abbrechen: Knopf ist wieder da, nichts halb Fertiges gespeichert, keine Untertitel eingefügt')
      await waitUntil(() => !tjob(), 10_000)
    } else {
      check(hint.includes('Schon erkannt'), `Schon erkannt (Zwischenspeicher) – Knopf sagt „geht sofort“; Erkennen + Abbrechen übersprungen`)
    }
    // 2) ganz erkennen → landet automatisch auf der Timeline
    const t0 = performance.now()
    startBtn()?.click()
    let lastLog = 0
    await waitUntil(() => {
      const j = tjob()
      if (j && performance.now() - lastLog > 10_000) {
        lastLog = performance.now()
        log(`Erkennung ${(j.progress * 100).toFixed(0)} % …`)
      }
      return j?.state === 'error' || caps().length > 0
    }, 10 * 60_000)
    const terr = tjob()?.state === 'error' ? tjob()!.error : null
    const secs = (performance.now() - t0) / 1000
    const words = wordsOnTimeline(s().project, sp().words)
    check(!terr && words.length > 30, `Erkannt: ${words.length} Wörter in ${secs.toFixed(cached ? 2 : 0)} s${terr ? ` – Fehler: ${terr}` : ''}`)
    check(confirms === 0, 'Erstes Erzeugen fragt nicht nach (es gab noch keine Untertitel)')
    check(words.every((w, i) => w.start >= 0 && w.end <= 40.001 && w.end > w.start && (i === 0 || w.start >= words[i - 1].start)), 'Wort-Zeiten liegen im Clip, aufsteigend')
    // Wort-Zeiten trotz herausgeschnittener Pausen richtig: „Hotel“ wird bei ~24–26 s gesprochen (vorher von Hand gemessen)
    const hotel = words.find((w) => /Hotel/i.test(w.text))
    check(!!hotel && hotel.start > 24 && hotel.start < 27.5, `Wort-Zeit stimmt nach langer Pause („Hotel“ bei ${hotel?.start.toFixed(2)} s, erwartet 24–27,5 s)`)
    check(words.some((w) => /WLAN/i.test(w.text) && w.start < 12), 'Deutsch erkannt (WLAN am Anfang)')

    // Untertitel auf der Timeline
    const placed = caps()
    log(`Untertitel: ${placed.map((c) => `[${c.start.toFixed(2)}–${clipEnd(c).toFixed(2)}] ${c.text}`).join(' | ')}`)
    check(placed.length >= 4, `Nach der Erkennung automatisch ${placed.length} Untertitel auf der Timeline`)
    check(placed.map((c) => c.text).join(' ') === words.map((w) => w.text).join(' '), 'Kein Wort fehlt oder ist doppelt')
    check(
      placed.every((c, i) => c.words?.length === c.text.split(/\s+/).length && (i === 0 || c.start >= clipEnd(placed[i - 1]) - 1e-6) && (c.text.length <= 32 || !c.text.includes(' '))),
      'Untertitel überlappen nicht, höchstens 32 Zeichen, jedes Wort hat eine Zeit'
    )
    const hc = placed.find((c) => /Hotel/.test(c.text))
    check(!!hc && !!hotel && hc.start <= hotel.start + 1e-6 && clipEnd(hc) > hotel.start, `Untertitel mit „Hotel“ steht genau dann im Bild (${hc?.start.toFixed(2)}–${hc ? clipEnd(hc).toFixed(2) : '?'} s)`)
    // in der Vorschau: weiße Schrift unten im Bild
    const WHITE: [number, number, number] = [255, 255, 255]
    const mid = hc ? hc.start + hc.duration / 2 : 25
    const noCaps = { ...s().project, tracks: s().project.tracks.map((x) => (x.kind === 'caption' ? { ...x, hidden: true } : x)) }
    const whiteGain = countNear(await renderAt(s().project, mid), WHITE, 30) - countNear(await renderAt(noCaps, mid), WHITE, 30)
    check(whiteGain > 2000, `Untertitel erscheint in der Vorschau (+${whiteGain} weiße Pixel)`)

    // bearbeitbare Liste
    await sleep(300)
    const rowEl = (i: number): HTMLElement | null => document.querySelector(`[data-caption-index="${i}"]`)
    check(Number(document.querySelector('[data-captions]')?.getAttribute('data-captions')) === placed.length, `Liste zeigt alle ${placed.length} Untertitel`)
    const typeInto = (el: HTMLTextAreaElement | HTMLInputElement, value: string): void => {
      const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    // a) Text ändern
    const area0 = rowEl(0)?.querySelector('textarea')
    // Ohne Fensterfokus feuert focus()/blur() keine Ereignisse → dann werden sie nachgestellt
    if (!document.hasFocus()) log('Hinweis: Veyra-Fenster hat keinen Fokus (anderes Fenster angeklickt?) – Fokus-Ereignisse der Untertitel-Liste werden nachgestellt')
    const focusEl = (el: HTMLElement | null | undefined): void => {
      el?.focus()
      if (el && !document.hasFocus()) el.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
    }
    const blurEl = (el: HTMLElement | null | undefined): void => {
      el?.blur()
      if (el && !document.hasFocus()) el.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
    }
    focusEl(area0)
    await sleep(100)
    check(s().selection[0] === placed[0].id && Math.abs(s().playhead - placed[0].start) < 0.01, 'Klick in den Text wählt den Untertitel aus und springt hin')
    const edited = `${placed[0].text} Test`
    if (area0) typeInto(area0, edited)
    blurEl(area0)
    await sleep(100)
    const c0 = caps()[0]
    check(c0.text === edited && c0.words?.length === edited.split(' ').length && c0.words![0].start === placed[0].words![0].start, 'Text in der Liste geändert, Wort-Zeiten bleiben erhalten')
    // b) am Cursor teilen (Strg+Enter) – nach dem 2. Wort
    const area1 = rowEl(1)?.querySelector('textarea')
    const t1text = caps()[1].text
    const caret = t1text.split(' ').slice(0, 2).join(' ').length + 1
    focusEl(area1)
    area1?.setSelectionRange(caret, caret)
    area1?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true }))
    await sleep(150)
    const afterSplit = caps()
    check(
      afterSplit.length === placed.length + 1 && afterSplit[1].text === t1text.split(' ').slice(0, 2).join(' ') && afterSplit[2].text === t1text.split(' ').slice(2).join(' '),
      `Teilen am Cursor: „${afterSplit[1]?.text}“ | „${afterSplit[2]?.text}“`
    )
    // c) mit dem nächsten zusammenfügen
    rowEl(1)?.querySelector<HTMLButtonElement>('[data-action="merge"]')?.click()
    await sleep(150)
    check(caps().length === placed.length && caps()[1].text === t1text, 'Zusammenfügen stellt den Untertitel wieder her')
    // d) Anfang eintippen (zu früh → stößt am vorigen an); einen Untertitel mit Lücke davor nehmen
    const gi = caps().findIndex((c, i) => i > 0 && c.start - clipEnd(caps()[i - 1]) > 0.1)
    const startField = rowEl(gi)?.querySelector<HTMLInputElement>('input[aria-label="Anfang"]')
    focusEl(startField)
    if (startField) typeInto(startField, '0:00.00')
    blurEl(startField)
    await sleep(100)
    check(gi > 0 && Math.abs(caps()[gi].start - clipEnd(caps()[gi - 1])) < 1e-6, `Anfang eingetippt: stößt am vorigen Untertitel an (${caps()[gi]?.start.toFixed(2)} s)`)
    await window.veyra.selftestCapture(`${outDir}\\captions-list.png`)
    // e) Rückgängig: jeder Schritt einzeln
    for (let i = 0; i < 4; i++) s().undo()
    check(caps().map((c) => c.text).join('|') === placed.map((c) => c.text).join('|'), '4× Rückgängig: Untertitel wie nach dem Einfügen')
    // f) Rasierklinge (S) im Untertitel teilt auch den Text
    const big = caps().find((c) => c.text.split(' ').length >= 4)!
    s().select([big.id])
    s().exec({ label: 'Clip teilen', run: (p) => splitAt(p, big.start + big.duration / 2, [big.id]) })
    const halves = caps().filter((c) => c.start >= big.start - 1e-6 && clipEnd(c) <= clipEnd(big) + 1e-6)
    check(halves.length === 2 && `${halves[0].text} ${halves[1].text}` === big.text, `Teilen auf der Timeline teilt den Text: „${halves[0]?.text}“ | „${halves[1]?.text}“`)
    s().undo()

    // g) Stil-Vorlagen und Wort-Hervorhebung
    const look = (): string | null => presetOf(lookOf(caps()[0]))
    check(look() === 'klassisch', `Neue Untertitel haben die gewählte Vorlage (${look()})`)
    if (!document.querySelector('[data-caption-preset]')) document.querySelector<HTMLButtonElement>('[data-caption-styles-toggle]')?.click()
    await sleep(800)
    const tiles = [...document.querySelectorAll<HTMLButtonElement>('[data-caption-preset]')]
    const inked = tiles.filter((b) => {
      const cv = b.querySelector('canvas')
      if (!cv?.width) return false
      const d = cv.getContext('2d')!.getImageData(0, 0, cv.width, cv.height).data
      let n = 0
      for (let i = 3; i < d.length; i += 4) if (d[i] > 128) n++
      return n > 100
    }).length
    check(tiles.length === CAPTION_PRESETS.length && inked === tiles.length, `${tiles.length} Stil-Vorlagen mit Vorschaubild (${inked} gezeichnet)`)
    const pick = async (id: string): Promise<void> => {
      document.querySelector<HTMLButtonElement>(`[data-caption-preset="${id}"]`)?.click()
      await sleep(150)
    }
    const timing = (): string => caps().map((c) => `${c.start}|${c.duration}|${c.text}|${JSON.stringify(c.words)}`).join(';')
    const timingBefore = timing()
    await pick('karaoke')
    check(caps().every((c) => c.highlight?.mode === 'karaoke') && look() === 'karaoke' && timing() === timingBefore, 'Vorlage „Karaoke“ gilt sofort für alle Untertitel; Text, Zeiten und Wörter bleiben')
    check(document.querySelector('[data-caption-preset="karaoke"]')?.getAttribute('aria-pressed') === 'true', 'Gewählte Vorlage ist markiert')
    s().undo()
    check(look() === 'klassisch', 'Ein Rückgängig nimmt die Vorlage zurück')
    s().redo()
    // im Bild messen: Untertitel mit den meisten Wörtern, Zeit = Mitte von Wort i
    const many = caps().reduce((a, b) => ((b.words?.length ?? 0) > (a.words?.length ?? 0) ? b : a))
    const nW = many.words!.length
    const wt = (i: number): number => many.start + (many.words![i].start + many.words![i].end) / 2 - many.sourceIn
    const capsHidden = (): Project => ({ ...s().project, tracks: s().project.tracks.map((x) => (x.kind === 'caption' ? { ...x, hidden: true } : x)) })
    const gain = async (rgb: [number, number, number], t: number, tol = 40): Promise<number> =>
      countNear(await renderAt(s().project, t), rgb, tol) - countNear(await renderAt(capsHidden(), t), rgb, tol)
    const KARAOKE: [number, number, number] = [255, 214, 10]
    const yFirst = await gain(KARAOKE, wt(0))
    const yLast = await gain(KARAOKE, wt(nW - 1))
    check(nW >= 3 && yFirst > 150 && yLast > yFirst * 2, `Karaoke: Farbe wandert mit den Wörtern („${many.text}“: erstes Wort ${yFirst}, letztes ${yLast} gelbe Pixel)`)
    // gleich schnell wie normaler Text: Neuzeichnen bei jedem Wortwechsel
    const tr0 = performance.now()
    for (let i = 0; i < 30; i++) rasterizeText(many.text, many.style, 1 + i * 0.001, -1, { mode: 'karaoke', color: '#ffd60a', index: i % nW })
    const perWord = (performance.now() - tr0) / 30
    check(perWord < 10, `Wortwechsel neu zeichnen: ${perWord.toFixed(2)} ms`)
    // Export = Vorschau: richtiges Wort im exportierten Bild hervorgehoben
    const mi = Math.max(1, Math.floor(nW / 2))
    const from = Math.floor(wt(mi))
    const q = Math.round((wt(mi) - from) * 60) / 60
    const yPrevRaw = countNear(await renderAt(s().project, from + q), KARAOKE)
    // so viel gelber wird es durch Wort mi (Videobild abgezogen) – Export muss viel näher dran sein
    const kStep = (await gain(KARAOKE, from + q)) - (await gain(KARAOKE, wt(mi - 1)))
    await testExport(from, from + 1, 'export-karaoke.mp4', false)
    s().exec({ label: 'In/Out', run: (p) => setOutPoint(setInPoint(p, null), null) })
    const kIn = new Input({ source: new UrlSource(mediaUrl(`${outDir}\\export-karaoke.mp4`)), formats: ALL_FORMATS })
    const kTrack = await kIn.getPrimaryVideoTrack()
    const kSample = kTrack ? await new VideoSampleSink(kTrack).getSample(q + 0.004) : null
    if (kSample) {
      const vf = kSample.toVideoFrame()
      kSample.close()
      const yExp = countNear(vf, KARAOKE)
      vf.close()
      check(kStep > 100 && Math.abs(yExp - yPrevRaw) < kStep / 2, `Export hebt dasselbe Wort hervor wie die Vorschau (${yExp} ≈ ${yPrevRaw}, ein Wort macht ${kStep} aus)`)
    } else check(false, 'Exportiertes Bild mit Karaoke lesbar')
    kIn.dispose?.()
    // Kasten hinter dem Wort, Wörter nacheinander
    await pick('wortkasten')
    const boxPx = await gain([139, 92, 246], wt(1))
    check(boxPx > 1500, `Wort-Kasten: farbiger Kasten hinter dem gesprochenen Wort (+${boxPx} lila Pixel)`)
    await pick('wortfuerwort')
    const wFirst = await gain([255, 255, 255], wt(0), 30)
    const wLast = await gain([255, 255, 255], wt(nW - 1), 30)
    check(wFirst > 100 && wFirst < wLast * 0.6, `Wort für Wort: Wörter erscheinen nacheinander (${wFirst} → ${wLast} weiße Pixel)`)
    // rechts in den Eigenschaften: Hervorhebung für einen Untertitel, dann auf alle übertragen
    await pick('klassisch')
    s().select([many.id])
    await sleep(300)
    document.querySelector<HTMLElement>('[data-section="Wort-Hervorhebung"] [data-section-toggle]')?.click()
    await sleep(150)
    document.querySelector<HTMLElement>('[data-highlight-mode="box"]')?.click()
    await sleep(150)
    check(caps().find((c) => c.id === many.id)?.highlight?.mode === 'box' && caps().filter((c) => c.highlight).length === 1, 'Eigenschaften: Hervorhebung für einen Untertitel einschalten und Art wählen')
    document.querySelector<HTMLButtonElement>('[data-action="look-to-all"]')?.click()
    await sleep(150)
    check(caps().every((c) => c.highlight?.mode === 'box') && timing() === timingBefore, '„Aussehen auf alle Untertitel übertragen“')
    await pick('karaoke')
    s().setPlayhead(wt(mi))
    await sleep(1500)
    await window.veyra.selftestCapture(`${outDir}\\captions-style.png`)
    // 8 Stil-Schritte + 2× In/Out vom Export-Test
    for (let i = 0; i < 10; i++) s().undo()
    check(look() === 'klassisch' && caps().every((c) => !c.highlight) && timing() === timingBefore, '10× Rückgängig: Aussehen wie nach dem Einfügen')

    // h) SRT-Datei speichern (Knopf im Reiter; Dialog übersprungen → fester Pfad)
    check(!!document.querySelector('[data-action="save-srt"]'), 'Knopf „Als SRT-Datei speichern“ da')
    const srtFile = await saveSrt(`${outDir}\\captions.srt`)
    const readFile = async (path: string): Promise<Uint8Array | null> => {
      const r = await fetch(mediaUrl(path)).catch(() => null)
      return r?.ok ? new Uint8Array(await r.arrayBuffer()) : null
    }
    const srtBytes = srtFile ? await readFile(srtFile) : null
    const srtText = srtBytes ? new TextDecoder().decode(srtBytes) : ''
    const blocks = srtText.trim().split(/\r\n\r\n/)
    const c0s = caps()[0]
    check(
      !!srtBytes && srtBytes[0] === 0xef && srtBytes[1] === 0xbb && srtBytes[2] === 0xbf && blocks.length === caps().length,
      `SRT gespeichert: ${blocks.length} Einträge, UTF-8 mit BOM (${srtBytes?.length ?? 0} Bytes)`
    )
    check(
      blocks[0] === `1\r\n${srtTime(c0s.start)} --> ${srtTime(clipEnd(c0s))}\r\n${c0s.text}` && caps().every((c, i) => blocks[i]?.endsWith(c.text)),
      `SRT-Inhalt stimmt (erster Eintrag: ${JSON.stringify(blocks[0])})`
    )
    check(/ähm/.test(srtText), 'Umlaute in der SRT-Datei richtig („ähm“)')
    // i) Export ohne Einbrennen, mit SRT daneben: Bild ohne Untertitel, SRT-Zeiten ab Bereichsanfang
    const cx = caps().reduce((a, b) => (b.duration > a.duration ? b : a)) // längster Untertitel (> 2 s)
    const efrom = Math.ceil(cx.start)
    const eAt = Math.min(clipEnd(cx), efrom + 1) - 0.25 // Zeitpunkt im Export, an dem der Untertitel noch steht
    const eq = Math.round((eAt - efrom) * 60) / 60
    const W2: [number, number, number] = [255, 255, 255]
    const wWith = countNear(await renderAt(s().project, efrom + eq), W2, 30)
    const wWithout = countNear(await renderAt(capsHidden(), efrom + eq), W2, 30)
    const einfo = await testExport(efrom, efrom + 1, 'export-ohne-untertitel.mp4', false, { burn: false, srt: true })
    s().undo() // In/Out vom Export-Test
    const nIn = new Input({ source: new UrlSource(mediaUrl(`${outDir}\\export-ohne-untertitel.mp4`)), formats: ALL_FORMATS })
    const nTrack = await nIn.getPrimaryVideoTrack()
    const nSample = nTrack ? await new VideoSampleSink(nTrack).getSample(eq + 0.004) : null
    if (nSample) {
      const vf = nSample.toVideoFrame()
      nSample.close()
      const wExp = countNear(vf, W2, 30)
      vf.close()
      check(cx.duration > 2 && wWith - wWithout > 2000 && Math.abs(wExp - wWithout) < (wWith - wWithout) / 3, `Nicht einbrennen: Export ohne Untertitel im Bild (${wExp} weiße Pixel, ohne ${wWithout}, mit ${wWith})`)
    } else check(false, 'Exportiertes Bild ohne Untertitel lesbar')
    nIn.dispose?.()
    const eSrt = einfo?.srtPath ? await readFile(einfo.srtPath) : null
    const eText = eSrt ? new TextDecoder().decode(eSrt) : ''
    const expFirst = `1\r\n${srtTime(Math.max(0, cx.start - efrom))} --> ${srtTime(Math.min(clipEnd(cx), efrom + 1) - efrom)}\r\n${cx.text}`
    check(
      !!einfo?.srtPath && /export-ohne-untertitel\.srt$/.test(einfo.srtPath) && eText.trim().startsWith(expFirst),
      `SRT neben dem Video, Zeiten ab Bereichsanfang (${JSON.stringify(eText.trim().split('\r\n\r\n')[0])})`
    )
    // Export-Fenster zeigt die Untertitel-Wahl (Reiter „Mehr“); die echte gemerkte Wahl bleibt unberührt
    const savedExport = localStorage.getItem('veyra.exportSettings')
    localStorage.removeItem('veyra.exportSettings')
    openExportDialog()
    await sleep(500)
    document.querySelector<HTMLElement>('[data-export-tab="mehr"]')?.click()
    await sleep(200)
    const burnBox = document.querySelector<HTMLElement>('[data-export-burn]')
    const srtBox = document.querySelector<HTMLElement>('[data-export-srt]')
    srtBox?.click()
    await sleep(100)
    const remembered = JSON.parse(localStorage.getItem('veyra.exportSettings') ?? '{}') as { burn?: boolean; srt?: boolean }
    check(isOn(burnBox) && isOn(srtBox) && remembered.burn === true && remembered.srt === true, 'Export-Fenster: Einbrennen + SRT wählbar, Wahl wird gemerkt')
    await window.veyra.selftestCapture(`${outDir}\\export-captions.png`)
    useExportDialog.setState({ open: false })
    if (savedExport === null) localStorage.removeItem('veyra.exportSettings')
    else localStorage.setItem('veyra.exportSettings', savedExport)

    // 3) viele Untertitel (3-Stunden-Video): Liste und Bearbeiten bleiben flüssig
    const frames2 = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    const fake = Array.from({ length: 3000 }, (_, i) => ({
      start: 40 + i * 3,
      end: 40 + i * 3 + 2.5,
      words: ['Das', 'ist', 'Nummer', `${i}.`].map((t, k) => ({ text: t, start: 40 + i * 3 + k * 0.5, end: 40 + i * 3 + k * 0.5 + 0.4, p: 1 }))
    }))
    const tp = performance.now()
    s().exec({ label: 'Selbsttest: viele Untertitel', run: (p) => placeCaptions(p, fake).project })
    await frames2()
    const placeMs = performance.now() - tp
    const someId = caps()[1500].id
    const te = performance.now()
    s().exec({ label: 'Untertitel ändern', run: (p) => updateTextClip(p, someId, { text: 'Geändert' }) })
    await frames2()
    const editMs = performance.now() - te
    check(placeMs < 3000 && editMs < 300, `3000 Untertitel: eingefügt + Liste gezeichnet in ${placeMs.toFixed(0)} ms, eine Änderung in ${editMs.toFixed(0)} ms`)
    s().undo()
    s().undo()

    // 4) nochmal erzeugen → kommt sofort aus dem Zwischenspeicher und ersetzt die alten Untertitel
    const oldFirst = caps()[0]?.id
    chooseCaptionPreset('neon') // eigener Stil soll beim Neu-Erzeugen erhalten bleiben
    const t1 = performance.now()
    startBtn()?.click()
    await waitUntil(() => caps().length > 0 && caps()[0].id !== oldFirst, 5000)
    window.confirm = realConfirm
    check(confirms === 1 && caps().length === placed.length && performance.now() - t1 < 3000, `„Neu erzeugen“ fragt einmal nach, kommt aus dem Zwischenspeicher (${(performance.now() - t1).toFixed(0)} ms), ersetzt statt verdoppelt`)
    check(look() === 'neon', `„Neu erzeugen“ behält den Stil der vorhandenen Untertitel (${look()})`)
    s().undo() // neu erzeugt
    s().undo() // Stil Neon
    s().undo() // eingefügt
    s().undo() // Sprachtest
    check(clipIds() === beforeIds, 'Rückgängig stellt die Timeline wieder her')
    useSpeech.setState({ captionPreset: 'klassisch' })
    localStorage.removeItem('veyra.captionPreset')
  }
  useLibrary.setState({ tab: 'media' })

  s().select([parts[1].id])
  s().setPlayhead(70)
  fitView()
  await sleep(2500)
  check(!!c?.waveform && waveformLoaded(c.waveform), 'Tonwelle in der Timeline geladen')
  await window.veyra.selftestCapture(`${outDir}\\screen.png`)

  // ---- Einstellungen (5.2): Proxys, Zwischenspeicher, KI-Modelle, Sicherungs-Abstand (eigene Test-Datei)
  {
    const waitUntil = async (ok: () => boolean, maxMs: number): Promise<boolean> => {
      for (let t = 0; t < maxMs && !ok(); t += 50) await sleep(50)
      return ok()
    }
    const dlg = (): HTMLElement | null => document.querySelector('[data-settings-dialog]')
    const box = (id: string): HTMLElement | null => document.querySelector(`[data-settings-dialog] [data-setting="${id}"]`)
    const rowBytes = (id: string): number | null => {
      const v = document.querySelector(`[data-cache-row="${id}"]`)?.getAttribute('data-cache-bytes')
      return v ? Number(v) : null
    }
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ',', ctrlKey: true, bubbles: true }))
    await waitUntil(() => !!dlg() && rowBytes('pictures') !== null, 5000)
    check(!!dlg(), 'Strg+, öffnet die Einstellungen')
    const rows = document.querySelectorAll('[data-cache-row]').length
    log(`Zwischenspeicher: ${CACHE_AREAS.map((a) => `${a.name} ${formatSize(rowBytes(a.id) ?? 0)}`).join(', ')}`)
    check(rows === CACHE_AREAS.length && (rowBytes('pictures') ?? 0) > 0 && (rowBytes('waveforms') ?? 0) > 0, `Speicherplatz: ${rows} Bereiche mit Größe (Vorschaubilder ${formatSize(rowBytes('pictures') ?? 0)})`)
    // Proxys aus/an: gilt sofort und bleibt gespeichert
    box('useProxies')?.click()
    await waitUntil(() => !useEditor.getState().useProxies, 2000)
    const saved = await window.veyra.settingsGet()
    check(!useEditor.getState().useProxies && !saved.useProxies && !isOn(box('useProxies')), 'Proxys in der Vorschau aus: gilt sofort und ist gespeichert')
    box('useProxies')?.click()
    box('autoProxies')?.click()
    await sleep(200)
    const saved2 = await window.veyra.settingsGet()
    check(saved2.useProxies && !saved2.autoProxies && useEditor.getState().useProxies, 'Proxys wieder an, Proxys beim Import erstellen aus')
    box('autoProxies')?.click()
    // KI-Modelle (nur anzeigen – Löschen würde ein neues Herunterladen bedeuten)
    const modelRows = [...document.querySelectorAll('[data-model-row]')].map((el) => el.getAttribute('data-model-row'))
    log(`KI-Modelle: ${modelRows.join(', ')}`)
    check(modelRows.includes('matte:longpipe-l-landscape-521aefe.onnx'), `KI-Modelle: Freistell-Modell „Personen“ mit Größe und Löschen-Knopf (${modelRows.length} Modelle)`)
    // Beats leeren (wird nur bei Bedarf neu berechnet → belastet den PC nicht)
    const beatsBefore = rowBytes('beats') ?? 0
    const confirmBefore = window.confirm
    window.confirm = () => true
    document.querySelector<HTMLButtonElement>('[data-action="cache-clear"][data-cache="beats"]')?.click()
    await waitUntil(() => rowBytes('beats') === 0, 5000)
    window.confirm = confirmBefore
    check(beatsBefore > 0 && rowBytes('beats') === 0, `„Beats“ geleert (${formatSize(beatsBefore)} → ${formatSize(rowBytes('beats') ?? 0)})`)
    // Mehr: Sicherungs-Abstand
    document.querySelector<HTMLButtonElement>('[data-action="settings-more"]')?.click()
    await sleep(100)
    const sel = document.querySelector<HTMLSelectElement>('[data-setting="autosaveSeconds"]')
    if (sel) {
      sel.value = '120'
      sel.dispatchEvent(new Event('change', { bubbles: true }))
    }
    await sleep(200)
    check((await window.veyra.settingsGet()).autosaveSeconds === 120 && !!document.querySelector('[data-settings-more]'), '„Mehr“: Sicherung gegen Absturz alle 2 Minuten (gespeichert)')
    await sleep(300)
    await window.veyra.selftestCapture(`${outDir}\\einstellungen.png`)
    await setSetting({ autosaveSeconds: 30 })
    // Editor-Tasten ruhen, solange das Fenster offen ist; Esc schließt
    const snap = JSON.stringify(s().project)
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'm', bubbles: true }))
    await sleep(50)
    check(JSON.stringify(s().project) === snap, 'Editor-Tasten ruhen, solange die Einstellungen offen sind')
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await waitUntil(() => !dlg(), 2000)
    check(!dlg(), 'Esc schließt die Einstellungen')
  }

  // ---- Tastenkürzel (5.3): Kopieren/Einfügen/Verdoppeln/Alles auswählen, Übersicht mit F1
  {
    const waitUntil = async (ok: () => boolean, maxMs: number): Promise<boolean> => {
      for (let t = 0; t < maxMs && !ok(); t += 50) await sleep(50)
      return ok()
    }
    const press = (key: string, mods: KeyboardEventInit = {}): void => {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, ...mods }))
    }
    const unlocked = (): string[] => s().project.tracks.filter((t) => !t.locked).map((t) => t.id)
    const src = s().project.clips.find((c) => c.type === 'media' && unlocked().includes(c.trackId) && getTrack(s().project, c.trackId)?.kind === 'video')
    check(!!src, 'Tastenkürzel: ein Videoclip zum Ausprobieren ist da')
    if (src) {
      const before = s().project.clips.length
      const ids0 = new Set(s().project.clips.map((c) => c.id))
      // Kopieren + Einfügen am Abspielkopf (hinter dem Ende → Platz auf derselben Spur)
      s().select([src.id])
      press('c', { ctrlKey: true })
      const at = Math.ceil(projectDuration(s().project)) + 5
      s().setPlayhead(at)
      press('v', { ctrlKey: true })
      await sleep(50)
      const pasted = s().project.clips.filter((c) => !ids0.has(c.id))
      check(pasted.length === 1 && Math.abs(pasted[0].start - at) < 0.02 && pasted[0].trackId === src.trackId, `Strg+C / Strg+V: Kopie am Abspielkopf (${pasted.map((c) => c.start.toFixed(2)).join(', ')} s)`)
      check(pasted.length === 1 && s().selection.length === 1 && s().selection[0] === pasted[0].id, 'eingefügter Clip ist ausgewählt')
      check(pasted.length === 1 && pasted[0].duration === src.duration && pasted[0].sourceIn === src.sourceIn, 'Kopie hat dieselbe Länge und Quellstelle')
      s().undo()
      check(s().project.clips.length === before, 'Einfügen ist ein Rückgängig-Schritt')
      // Verdoppeln: direkt hinter den Clip (oder auf eine andere Videospur, falls dort kein Platz)
      s().select([src.id])
      press('d', { ctrlKey: true })
      await sleep(50)
      const dup = s().project.clips.filter((c) => !ids0.has(c.id))
      const dupTrack = dup[0] && getTrack(s().project, dup[0].trackId)
      check(dup.length === 1 && Math.abs(dup[0].start - clipEnd(src)) < 0.02 && dupTrack?.kind === 'video', `Strg+D: Kopie beginnt am Ende des Clips (${dup[0]?.start.toFixed(2)} s, Spur ${dupTrack?.name})`)
      s().undo()
      // Alles auswählen, Ausschneiden, Einfügen
      press('a', { ctrlKey: true })
      const all = s().project.clips.filter((c) => unlocked().includes(c.trackId)).length
      check(s().selection.length === all && all > 0, `Strg+A wählt alle ${all} Clips (ohne gesperrte Spuren)`)
      s().select([src.id])
      press('x', { ctrlKey: true })
      await sleep(50)
      check(!s().project.clips.some((c) => c.id === src.id), 'Strg+X nimmt den Clip heraus')
      s().undo()
      check(s().project.clips.length === before && s().project.clips.some((c) => c.id === src.id), 'Ausschneiden rückgängig')
      // Tasten in Textfeldern gehören dem Textfeld
      const input = document.createElement('input')
      document.body.appendChild(input)
      input.focus()
      const sel = [...s().selection]
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true }))
      check(JSON.stringify(s().selection) === JSON.stringify(sel), 'Strg+A im Textfeld wählt keine Clips aus')
      input.remove()
      s().select([])
    }
    // Übersicht: F1 öffnet, alle Kürzel aus der einen Liste, Suche, Tasten ruhen, Esc schließt
    const dlg = (): HTMLElement | null => document.querySelector('[data-shortcuts-dialog]')
    const rows = (): string[] => [...document.querySelectorAll('[data-shortcut-row]')].map((r) => r.getAttribute('data-shortcut-row') ?? '')
    press('F1')
    await waitUntil(() => !!dlg(), 2000)
    check(!!dlg(), 'F1 öffnet die Tastenkürzel-Übersicht')
    check(rows().length === SHORTCUTS.length + MOUSE_HINTS.length && SHORTCUTS.every((k) => rows().includes(k.command)), `Übersicht zeigt alle ${SHORTCUTS.length} Kürzel + ${MOUSE_HINTS.length} Maus-Hinweise (${rows().length})`)
    await sleep(200)
    await window.veyra.selftestCapture(`${outDir}\\tastenkuerzel.png`)
    const search = document.querySelector<HTMLInputElement>('[data-shortcuts-search]')
    check(document.activeElement === search, 'Suchfeld hat gleich die Schreibmarke')
    if (search) {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
      setter.call(search, 'strg+d')
      search.dispatchEvent(new Event('input', { bubbles: true }))
      await sleep(100)
      check(JSON.stringify(rows()) === JSON.stringify(['duplicate']), `Suche „strg+d“ findet nur Verdoppeln (${rows().join(', ')})`)
      search.blur()
    }
    const snap = JSON.stringify(s().project)
    press('m')
    await sleep(50)
    check(JSON.stringify(s().project) === snap, 'Editor-Tasten ruhen, solange die Übersicht offen ist')
    press('Escape')
    await waitUntil(() => !dlg(), 2000)
    check(!dlg(), 'Esc schließt die Übersicht')

    // Suche „Was möchtest du tun?“ (7.7): Strg+K, tippen, ↓/Enter, Esc
    const sdlg = (): HTMLElement | null => document.querySelector('[data-search]')
    const results = (): string[] => [...document.querySelectorAll('[data-search-result]')].map((r) => r.getAttribute('data-search-result') ?? '')
    const typeInto = async (text: string): Promise<void> => {
      const box = document.querySelector<HTMLInputElement>('[data-search] input')!
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(box, text)
      box.dispatchEvent(new Event('input', { bubbles: true }))
      await sleep(100)
    }
    const keyIn = (key: string): void => {
      document.querySelector('[data-search] input')?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    }
    press('k', { ctrlKey: true })
    await waitUntil(() => !!sdlg(), 2000)
    check(!!sdlg() && document.activeElement === document.querySelector('[data-search] input'), 'Strg+K öffnet die Suche, Schreibmarke im Suchfeld')
    check(results()[0] === 'captions' && results().length >= 5, `Vorschläge bei leerem Feld: ${results().join(', ')}`)
    await sleep(250)
    await window.veyra.selftestCapture(`${outDir}\suche.png`)
    const fmt0 = `${s().project.settings.width}x${s().project.settings.height}`
    await typeInto('tiktok')
    check(results()[0] === 'format:9:16', `„tiktok“ findet zuerst Hochkant (${results().join(', ')})`)
    await typeInto('hochknt')
    check(results()[0] === 'format:9:16', `Tippfehler „hochknt“ findet trotzdem Hochkant (${results().join(', ')})`)
    keyIn('Enter')
    await waitUntil(() => !sdlg(), 2000)
    const fmt1 = `${s().project.settings.width}x${s().project.settings.height}`
    check(!sdlg() && s().project.settings.height > s().project.settings.width && /Format 9:16/.test(s().undoLabel ?? ''), `Enter führt aus und schließt: ${fmt0} → ${fmt1} (${s().undoLabel})`)
    s().undo()
    press('k', { ctrlKey: true })
    await waitUntil(() => !!sdlg(), 2000)
    await typeInto('stille')
    const onlySilence = results().join(', ')
    await typeInto('bildformat')
    keyIn('ArrowDown')
    await sleep(50)
    const sel2 = document.querySelector('[data-search-result][aria-selected="true"]')?.getAttribute('data-search-result')
    check(onlySilence === 'silence' && results().length === 3 && sel2 === results()[1], `„stille“ → ${onlySilence}; ↓ wählt den nächsten Treffer (${results().join(', ')} → ${sel2})`)
    await typeInto('qqxxzz')
    check(results().length === 0 && /Nichts gefunden/.test(sdlg()?.textContent ?? ''), '„Nichts gefunden“ bei Unsinn')
    const snap2 = JSON.stringify(s().project)
    press('m')
    await sleep(50)
    check(JSON.stringify(s().project) === snap2, 'Editor-Tasten ruhen, solange die Suche offen ist')
    keyIn('Escape')
    await waitUntil(() => !sdlg(), 2000)
    check(!sdlg(), 'Esc schließt die Suche')
  }

  // ---- Startbildschirm (5.1): zuletzt geöffnete Projekte (eigene Test-Liste – die echte Liste bleibt unberührt)
  {
    const waitUntil = async (ok: () => boolean, maxMs: number): Promise<boolean> => {
      for (let t = 0; t < maxMs && !ok(); t += 50) await sleep(50)
      return ok()
    }
    const cards = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('[data-recent-item]')]
    const card = (file: string): HTMLElement | undefined => cards().find((el) => el.getAttribute('data-recent-item') === file)
    const recent = await window.veyra.recentList()
    log(`Zuletzt geöffnet: ${recent.map((r) => `${r.name} (${r.duration === null ? '?' : r.duration.toFixed(0)} s, ${r.clips} Clips${r.poster ? ', Bild' : ''})`).join(' | ')}`)
    check(recent.length >= 3 && recent.every((r) => r.exists), `Gespeicherte Projekte stehen in „Zuletzt geöffnet“ (${recent.length})`)
    const top = recent[0]
    check(!!top && top.duration !== null && top.duration > 0 && top.clips > 0, `Neuester Eintrag mit Länge und Clip-Zahl (${top?.name})`)
    check(recent.some((r) => !!r.poster), 'Vorschaubild aus dem Zwischenspeicher')
    showView('start')
    await sleep(200)
    const hasNew = !!document.querySelector('[data-action="start-new"]') && !!document.querySelector('[data-action="start-back"]')
    document.querySelector<HTMLButtonElement>('[data-launcher-nav="projects"]')?.click() // „Start“ zeigt nur die neuesten 4
    await waitUntil(() => cards().length === recent.length, 3000)
    check(!!document.querySelector('[data-start-screen]') && cards().length === recent.length && cards()[0]?.getAttribute('data-recent-item') === top?.file, `Startbildschirm zeigt ${cards().length} Projekte, neuestes zuerst`)
    check(hasNew, '„Neues Projekt“ und „Zurück zum Projekt“ da')
    // Tasten des Editors ruhen hier (nichts wird unsichtbar geschnitten oder gelöscht)
    const snap = JSON.stringify(s().project)
    const someClip = s().project.clips.find((c) => c.type === 'media')
    if (someClip) s().select([someClip.id])
    for (const key of ['s', 'Delete', 'm', 'i']) document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    await sleep(100)
    check(JSON.stringify(s().project) === snap, 'Editor-Tasten (S, Entf, M, I) ruhen auf dem Startbildschirm')
    await sleep(400)
    await window.veyra.selftestCapture(`${outDir}\\start.png`)
    // aus der Liste entfernen (die Datei bleibt)
    const victim = recent[recent.length - 1]
    card(victim.file)?.querySelector<HTMLButtonElement>('[data-action="recent-remove"]')?.click()
    await waitUntil(() => cards().length === recent.length - 1, 3000)
    const left = await window.veyra.recentList()
    check(!card(victim.file) && !left.some((r) => r.file === victim.file), `„${victim.name}“ aus der Liste entfernt`)
    // Klick auf einen Eintrag öffnet das Projekt im Editor
    const confirmBefore = window.confirm
    window.confirm = () => true // ungespeicherte Änderungen des Tests verwerfen
    card(top.file)?.click()
    await waitUntil(() => useView.getState().view === 'editor' && s().filePath === top.file, 10_000)
    window.confirm = confirmBefore
    check(useView.getState().view === 'editor' && s().filePath === top.file && !document.querySelector('[data-start-screen]'), `Klick öffnet „${s().project.name}“ im Editor`)
    const after = await window.veyra.recentList()
    check(after[0]?.file === top.file && after.length === recent.length - 1, 'Geöffnetes Projekt steht oben')
  }
  // ---- Bildformat 9:16 (6.4): umstellen, Vorschau, alle Videos bildfüllend, Untertitel passen, Export
  {
    const before = JSON.stringify(s().project)
    s().select([])
    s().setPlayhead(62)
    await sleep(300)
    document.querySelector<HTMLButtonElement>('[data-format="9:16"]')?.click()
    await sleep(400)
    const ps = s().project.settings
    check(ps.width === 1080 && ps.height === 1920 && s().undoLabel === 'Format 9:16 (Hochkant)', `Format-Knopf „Hochkant“ stellt auf 1080×1920 um (${ps.width}×${ps.height}, „${s().undoLabel}“)`)
    const cv = document.getElementById('veyra-preview') as HTMLCanvasElement | null
    check(!!cv && cv.width === 1080 && cv.height === 1920 && cv.clientHeight > cv.clientWidth * 1.7, `Vorschau ist hochkant (${cv?.clientWidth}×${cv?.clientHeight} auf dem Bildschirm)`)
    const VW = 1080
    const VH = 1920
    const onlyV1 = (proj: Project): Project => ({ ...proj, tracks: proj.tracks.map((x) => (x.id === v1 ? x : { ...x, hidden: true })) })
    const blackShare = async (proj: Project, t: number): Promise<number> => {
      const c = new OffscreenCanvas(VW, VH)
      const r = new GlRenderer(c)
      const layers = await framesAt(proj, t, () => null)
      r.drawLayers(layers)
      closeLayers(layers)
      const g = new OffscreenCanvas(108, 192).getContext('2d')!
      g.drawImage(c, 0, 0, 108, 192)
      const d = g.getImageData(0, 0, 108, 192).data
      // ganz schwarze Zeilen = Balken oben/unten (dunkle Stellen im Bild selbst zählen nicht)
      let rows = 0
      for (let y = 0; y < 192; y++) {
        let all = true
        for (let x = 0; x < 108 && all; x++) {
          const i = (y * 108 + x) * 4
          all = d[i] < 8 && d[i + 1] < 8 && d[i + 2] < 8
        }
        if (all) rows++
      }
      return rows / 192
    }
    const fitBlack = await blackShare(onlyV1(s().project), 62)
    const v1Clip = s().project.clips.find((c) => c.trackId === v1 && c.start <= 62 && 62 < c.start + c.duration) as MediaClip | undefined
    const fillBtn = document.querySelector<HTMLButtonElement>('[data-action="fill-all"]')
    check(!!fillBtn && clipsNotFilling(s().project).length > 0, `Hinweis „… Videos bildfüllend machen“ erscheint (${fillBtn?.textContent?.trim()})`)
    fillBtn?.click()
    await sleep(300)
    const filled = v1Clip && (s().project.clips.find((c) => c.id === v1Clip.id) as MediaClip)
    const want = coverScale(1920, 1080, VW, VH)
    check(clipsNotFilling(s().project).length === 0 && !!filled && Math.abs(filled.transform.scale - want) < 1e-6, `Alle Videos bildfüllend (Größe ${filled?.transform.scale.toFixed(2)} statt 1)`)
    const fillBlack = await blackShare(onlyV1(s().project), 62)
    check(fitBlack > 0.5 && fillBlack < 0.02, `Schwarze Balken: eingepasst ${(fitBlack * 100).toFixed(0)} % der Höhe, bildfüllend ${(fillBlack * 100).toFixed(0)} %`)
    // langer Untertitel: wird im schmalen Bild umgebrochen statt abgeschnitten (Text-Clips bleiben, wie sie sind)
    const long = createTextClip('', 62, 'Das ist ein ziemlich langer Untertitel für ein Hochkant-Video', {}, 2)
    const one = textBounds(long, VW, VH, 62.5, false)
    const cap = textBounds(long, VW, VH, 62.5, true)
    check(
      one.w > VW && cap.w <= VW * CAPTION_MAX_WIDTH + 1 && cap.h > one.h * 1.8,
      `Langer Untertitel umgebrochen: ${Math.round(cap.w)}×${Math.round(cap.h)} px statt ${Math.round(one.w)}×${Math.round(one.h)} px (Bild ${VW} px breit)`
    )
    s().exec({ label: 'Untertitel', run: (p) => insertTextClip(p, { ...long, transform: { ...long.transform, y: 0.8 } }, 'caption') })
    await sleep(500)
    await window.veyra.selftestCapture(`${outDir}\\hochkant.png`)
    await testExport(62, 63, 'export-hochkant.mp4', false)
    for (let i = 0; i < 20 && JSON.stringify(s().project) !== before; i++) s().undo()
    check(JSON.stringify(s().project) === before, 'Rückgängig: wieder 16:9, alles wie vorher')
  }

  // ---- Hochkant gefilmte Handy-Videos (6.2): Dreh-Angabe beachten, genau wie FFmpeg (Proxys/Masken)
  {
    const { video, reference } = await window.veyra.selftestRotated(media, outDir)
    const probed = (await window.veyra.mediaProbe([video])).items[0]
    check(probed?.width === 1080 && probed?.height === 1920, `Handy-Video: Größe wie angezeigt (${probed?.width}×${probed?.height}, gespeichert 1920×1080)`)
    const h = await openHandle(video)
    const sample = await h.stillSink?.getSample(1)
    const frame = sample ? frameOfSample(sample) : null
    sample?.close()
    check(!!frame && frame.displayWidth === 1080 && frame.displayHeight === 1920, `Handy-Video: Bild aufgerichtet (${frame?.displayWidth}×${frame?.displayHeight})`)
    const W = 36
    const H = 64
    const pixels = (src: CanvasImageSource, turn180 = false): Uint8ClampedArray => {
      const c = new OffscreenCanvas(W, H)
      const g = c.getContext('2d')!
      if (turn180) g.setTransform(-1, 0, 0, -1, W, H)
      g.drawImage(src, 0, 0, W, H)
      return g.getImageData(0, 0, W, H).data
    }
    const diff = (a: Uint8ClampedArray, b: Uint8ClampedArray): number => {
      let sum = 0
      for (let i = 0; i < a.length; i += 4) sum += Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])
      return sum / ((a.length / 4) * 3)
    }
    if (frame) {
      const ref = pixels(await loadImage(reference))
      const same = diff(pixels(frame), ref)
      const wrong = diff(pixels(frame, true), ref) // falsch herum gedreht (90° statt 270°) = um 180° verdreht
      log(`Handy-Video: Abweichung zu FFmpeg ${same.toFixed(1)}, falsch herum wäre ${wrong.toFixed(1)}`)
      check(same < 12 && same * 2 < wrong, 'Handy-Video: gleich herum wie FFmpeg (Proxys, Vorschaubilder, Masken)')
      frame.close()
    }
  }

  // ---- Launcher (7.3): Fenster „Neues Projekt“, gespeichert im Projekt-Ordner, „Wie mein erstes Video“
  {
    const q = <T extends Element = HTMLElement>(sel: string): T | null => document.querySelector<T>(sel)
    const waitUntil = async (ok: () => boolean, maxMs: number): Promise<boolean> => {
      for (let t = 0; t < maxMs && !ok(); t += 50) await sleep(50)
      return ok()
    }
    const typeName = (v: string): void => {
      const input = q<HTMLInputElement>('[data-np-name]')
      if (!input) return
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, v)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const openDialog = async (format: string): Promise<boolean> => {
      showView('start')
      await waitUntil(() => !!q(`[data-new-format="${format}"]`), 3000)
      q<HTMLButtonElement>(`[data-new-format="${format}"]`)?.click()
      return waitUntil(() => !!q('[data-new-project]') && !!q('[data-np-dir]')?.getAttribute('data-np-dir'), 3000)
    }
    const confirmBefore = window.confirm
    window.confirm = () => true // ungespeicherte Änderungen des Tests verwerfen
    await openDialog('9:16')
    check(
      q('[data-np-format="9:16"]')?.getAttribute('aria-pressed') === 'true' && q('[data-np-match]')?.getAttribute('aria-pressed') === 'true',
      'Neues Projekt: Fenster öffnet mit „Hochkant“ und „Wie mein erstes Video“'
    )
    typeName('Selbsttest Hochkant')
    q<HTMLButtonElement>('[data-np-match]')?.click()
    await sleep(100)
    q<HTMLButtonElement>('[data-np-res="720p"]')?.click()
    q<HTMLButtonElement>('[data-np-fps="25"]')?.click()
    await sleep(300)
    await window.veyra.selftestCapture(`${outDir}\\neues-projekt.png`)
    q<HTMLButtonElement>('[data-np-create]')?.click()
    await waitUntil(() => useView.getState().view === 'editor' && s().project.name === 'Selbsttest Hochkant' && !s().dirty, 5000)
    const ps = s().project.settings
    const file = s().filePath ?? ''
    check(
      useView.getState().view === 'editor' && ps.width === 720 && ps.height === 1280 && ps.fps === 25 && !ps.matchFirstVideo && /\\Projekte\\Selbsttest Hochkant( \(\d+\))?\.veyra$/.test(file),
      `Von Hand: 720×1280, 25 Bilder/s, gleich gespeichert (${ps.width}×${ps.height}, ${ps.fps}, ${file.split('\\').slice(-2).join('\\')})`
    )
    check((await window.veyra.recentList())[0]?.file === file, 'Neues Projekt steht oben in „Zuletzt geöffnet“')
    // gleicher Name noch einmal → „(2)“, nichts wird überschrieben
    await openDialog('16:9')
    typeName('Selbsttest Hochkant')
    await sleep(100)
    q<HTMLButtonElement>('[data-np-create]')?.click()
    await waitUntil(() => !!s().filePath && s().filePath !== file && !s().dirty, 5000)
    const file2 = s().filePath ?? ''
    check(file2 !== file && file2.replace(/ \(\d+\)\.veyra$/, '.veyra').toLowerCase() === file.replace(/ \(\d+\)\.veyra$/, '.veyra').toLowerCase(), `Gleicher Name: neue Datei daneben (${file2.split('\\').pop()})`)
    check(s().project.settings.matchFirstVideo === 'size' && s().project.settings.width === 1920, 'Mit „Wie mein erstes Video“: erst einmal 1920×1080, wartet aufs erste Video')
    // erstes Video auf die Timeline → Auflösung und Bildrate kommen vom Video (ein Rückgängig-Schritt)
    await s().importPaths([media])
    const m = s().project.media.find((x) => x.kind === 'video')
    if (m) s().addMediaToTimeline(m.id)
    await sleep(200)
    const a = s().project.settings
    const want = m?.width && m.height ? sizeFor('16:9', shortSideOf(resolutionFor(m.width, m.height))) : null
    check(
      !!m && !!want && !a.matchFirstVideo && a.width === want.width && a.height === want.height && a.fps === nearestFps(m.fps),
      `Wie das erste Video: ${a.width}×${a.height}, ${a.fps} Bilder/s (Video ${m?.width}×${m?.height}, ${m?.fps?.toFixed(2)})`
    )
    s().undo()
    check(s().project.settings.matchFirstVideo === 'size' && s().project.clips.length === 0, 'Rückgängig: Clip weg, wartet wieder aufs erste Video')
    window.confirm = confirmBefore
  }

  log(fail.length ? `ERGEBNIS: ${fail.length} Fehler` : 'ERGEBNIS: alles OK')
}
