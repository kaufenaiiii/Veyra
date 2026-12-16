import { createClip, createEmptyProject } from '@shared/project/factory'
import { addClip, addMedia, addTrackWithId, clipsOnTrack, moveClip, splitAt } from '@shared/project/timeline'
import { placeCaptions, type CaptionGroup } from '@shared/project/captions'
import { createTransitionRef, setTransition } from '@shared/project/transitions'
import { setKeyframe } from '@shared/project/keyframes'
import { setClipCutout, type MatteSegment } from '@shared/matte'
import { createTextClip, insertTextClip } from '@shared/project/text'
import { defaultParams } from '@shared/effects/effect-plugin'
import type { MediaClip, MediaItem, Project } from '@shared/project/types'
import { playbackStats } from '../preview/playback'
import { previewStats, timelineStats, uiStats } from '../perf-stats'
import { TRANSITIONS } from '../render/transitions'
import { showView } from '../app-view'
import { addEffectClip, addEffectToClip } from './effect-actions'
import { matteKey, matteMissing, useMatte } from './matte-store'
import { fitView, setRate, useEditor } from './store'

/**
 * Leistungs-Messung (Phase 5.4): VEYRA_PERFTEST_MEDIA=<lange Aufnahme> + VEYRA_TEST_OUT=<ordner>.
 * Misst Start, Import, Springen, Abspielen (1 und 3 Ebenen mit Effekten, Text und Freistellen),
 * eine große Timeline und den Speicher über viele Wiederholungen. Ergebnisse als „PERF …“-Zeilen im Log.
 * Bewusst schonend: keine Proxys, keine KI-Jobs, wenn Masken schon da sind, kein Export.
 */
export async function runPerftest(media: string, outDir: string): Promise<void> {
  const log = (m: string): void => window.veyra.log('info', `PERF ${m}`)
  const s = useEditor.getState
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
  const frame = (): Promise<number> => new Promise((r) => requestAnimationFrame(r))
  const r1 = (n: number): string => n.toFixed(1)
  const med = (xs: number[]): number => {
    if (!xs.length) return 0
    const a = [...xs].sort((x, y) => x - y)
    return a[Math.floor(a.length / 2)]
  }

  // lange Aufgaben im Hauptthread (> 50 ms = Oberfläche hängt spürbar)
  const longTasks: Array<{ at: number; ms: number }> = []
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) longTasks.push({ at: e.startTime, ms: e.duration })
    }).observe({ type: 'longtask', buffered: true })
  } catch {
    log('Hinweis: longtask-Messung nicht verfügbar')
  }
  const tasksSince = (t0: number): string => {
    const l = longTasks.filter((x) => x.at >= t0)
    return l.length ? `${l.length} Hänger > 50 ms (max ${Math.round(Math.max(...l.map((x) => x.ms)))} ms)` : 'keine Hänger > 50 ms'
  }

  /** Bildwechsel des Fensters mitschneiden (Ruckler = Abstand deutlich über dem üblichen) */
  const watchFrames = (): (() => number[]) => {
    const gaps: number[] = []
    let last = performance.now()
    let on = true
    const loop = (t: number): void => {
      gaps.push(t - last)
      last = t
      if (on) requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
    return () => {
      on = false
      return gaps.slice(1)
    }
  }
  const frameSummary = (gaps: number[]): string => {
    const m = med(gaps)
    const stutter = gaps.filter((g) => g > Math.max(2.5 * m, 34)).length
    return `Bildschirm ${r1(1000 / m)} Hz, Ruckler ${stutter} von ${gaps.length}, längste Pause ${Math.round(Math.max(0, ...gaps))} ms`
  }

  const memory = async (label: string): Promise<number> => {
    // erst aufräumen (Messlauf startet mit --expose-gc), sonst misst man liegengebliebenen Müll
    const gc = (globalThis as unknown as { gc?: () => void }).gc
    if (gc) {
      gc()
      await sleep(400)
      gc()
      await sleep(400)
    }
    const mi = await window.veyra.memory()
    const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0
    log(`Speicher ${label}: gesamt ${mi.totalMB} MB (Oberfläche ${mi.rendererMB}, Grafik ${mi.gpuMB}, Hauptprozess ${mi.mainMB}), JS-Heap ${Math.round(heap / 1048576)} MB`)
    return mi.totalMB
  }

  /** Warten, bis die Vorschau das Standbild für t gezeichnet hat; ms oder -1 */
  const waitStill = async (t: number, maxMs = 8000): Promise<number> => {
    const t0 = performance.now()
    while (performance.now() - t0 < maxMs) {
      if (previewStats.lastStillTime === t && previewStats.lastStillAt >= t0) return previewStats.lastStillAt - t0
      await sleep(2)
    }
    return -1
  }
  const seekTo = async (t: number): Promise<number> => {
    const t0 = performance.now()
    s().setPlayhead(t)
    const ms = await waitStill(s().playhead)
    return ms < 0 ? -1 : performance.now() - t0
  }

  const playFor = async (label: string, at: number, seconds: number, lanes: number): Promise<{ fps: number; stutter: number }> => {
    await seekTo(at)
    await sleep(300)
    const pb0 = { ...playbackStats }
    const tl0 = { ...timelineStats }
    playbackStats.maxTickMs = 0
    timelineStats.maxDrawMs = 0
    const stop = watchFrames()
    const t0 = performance.now()
    setRate(1)
    await sleep(seconds * 1000)
    const elapsed = (performance.now() - t0) / 1000
    const pos = s().playhead
    setRate(0)
    const gaps = stop()
    const ticks = playbackStats.ticks - pb0.ticks
    const draws = timelineStats.draws - tl0.draws
    const fps = (playbackStats.newFrames - pb0.newFrames) / lanes / elapsed
    const m = med(gaps)
    const stutter = gaps.filter((g) => g > Math.max(2.5 * m, 34)).length
    log(
      `Abspielen ${label}: ${r1(fps)} Bilder/s je Ebene (${lanes} Ebenen), Abspielkopf ${r1(at)} → ${r1(pos)} in ${r1(elapsed)} s, ` +
        `gehaltene Bilder ${playbackStats.blankDraws - pb0.blankDraws}, Neustarts ${playbackStats.restarts - pb0.restarts}, ` +
        `Engine je Bild ${r1((playbackStats.tickMs - pb0.tickMs) / Math.max(1, ticks))} ms (max ${r1(playbackStats.maxTickMs)}), ` +
        `Timeline zeichnen ${draws}× à ${r1((timelineStats.drawMs - tl0.drawMs) / Math.max(1, draws))} ms (max ${r1(timelineStats.maxDrawMs)}), ` +
        `${frameSummary(gaps)}, ${tasksSince(t0)}`
    )
    return { fps, stutter }
  }

  log(`Start der Messung: ${media}`)

  // ---------------------------------------------------------------- 1. Programmstart
  {
    const st = await window.veyra.startupTimes()
    const ui = Math.round(performance.timeOrigin + uiStats.appMountedAt - st.processStart)
    log(`Start: Fenster sichtbar nach ${st.windowShown} ms, Seite geladen nach ${st.pageLoaded} ms, Oberfläche bereit nach ${ui} ms (ab Programmstart)`)
    await sleep(1500)
    await memory('nach dem Start')
  }

  // ---------------------------------------------------------------- 1b. Projekt öffnen und gleich abspielen (6.3)
  // Die lange Datei ist in dieser Sitzung noch nie geöffnet worden – wie nach dem Programmstart.
  {
    const item = (await window.veyra.mediaProbe([media])).items[0]
    let p = addMedia(createEmptyProject('Öffnen-Test'), [item])
    const v1 = p.tracks.find((t) => t.kind === 'video')!.id
    p = addClip(p, { ...createClip(item, v1, 0), sourceIn: 1000, duration: 30 })
    const file = `${outDir}\oeffnen-test.veyra`
    await window.veyra.projectSave(file, p)
    const t0 = performance.now()
    await s().openProject(file)
    await waitStill(0, 15000)
    const tOpen = performance.now() - t0
    await sleep(1500) // so lange schaut man etwa hin, bevor man auf Abspielen drückt
    const t1 = performance.now()
    const stop = watchFrames()
    setRate(1)
    await sleep(3000)
    setRate(0)
    log(`Öffnen + sofort abspielen: offen mit Bild nach ${Math.round(tOpen)} ms; beim Öffnen ${tasksSince(t0)}; Abspielen (3 s): ${frameSummary(stop())}, ${tasksSince(t1)}`)
  }

  // ---------------------------------------------------------------- 2. Import der langen Aufnahme
  showView('editor')
  await sleep(300)
  let m: MediaItem
  {
    await window.veyra.perfProfile('start')
    const t0 = performance.now()
    const stop = watchFrames()
    await s().importPaths([media])
    const tImport = performance.now() - t0
    m = s().project.media[0]
    s().addMediaToTimeline(m.id)
    s().setPlayhead(0)
    const first = await waitStill(0, 15000)
    const tUsable = performance.now() - t0
    log(
      `Import: ${m.name} (${m.width}×${m.height}, ${m.fps} fps, ${r1(m.duration / 60)} min) – Datei gelesen nach ${Math.round(tImport)} ms, ` +
        `auf der Timeline mit erstem Bild nach ${Math.round(tUsable)} ms${first < 0 ? ' (KEIN Bild!)' : ''}`
    )
    // Hintergrund-Jobs (Vorschaubild, Filmstreifen, Tonwelle) dürfen die Oberfläche nicht bremsen
    await sleep(4000)
    log(`Import, erste 4 s danach: ${frameSummary(stop())}, ${tasksSince(t0)}`)
    await window.veyra.perfProfile('stop', `${outDir}\\perf-import.cpuprofile`)
    const c = s().mediaCache[m.path]
    log(`Import: Zwischenspeicher ${c?.poster ? 'Vorschaubild ✓' : 'Vorschaubild …'}, ${c?.filmstrip ? 'Filmstreifen ✓' : 'Filmstreifen …'}, ${c?.waveform ? 'Tonwelle ✓' : 'Tonwelle …'}`)
    await memory('nach dem Import')
  }

  // ---------------------------------------------------------------- 3. Springen und Scrubben (Original, ohne Proxy)
  {
    const end = m.duration - 5
    const spots = [600, 0.79, 0.01, 0.47, 0.26, 0.96, 0.003, 0.63, 0.16, 0.88, 0.35, 0.02].map((f, i) => (i === 0 ? f : Math.round(f * end)))
    const times: number[] = []
    for (const t of spots) times.push(await seekTo(t))
    const ok = times.filter((x) => x >= 0)
    log(`Springen quer durch die Datei (${spots.length}×): Median ${Math.round(med(ok))} ms, max ${Math.round(Math.max(...ok))} ms${ok.length < times.length ? `, ${times.length - ok.length}× kein Bild!` : ''}`)
    await seekTo(1200)
    const steps: number[] = []
    for (let i = 0; i < 10; i++) steps.push(await seekTo(1200 + (i + 1) / (m.fps ?? 30)))
    log(`Bild für Bild (10×): Median ${r1(med(steps))} ms, max ${r1(Math.max(...steps))} ms`)
    // Scrubben: Abspielkopf 2 s lang bei jedem Bildwechsel weiter (wie Ziehen mit der Maus)
    const stills0 = previewStats.stills
    const t0 = performance.now()
    const stop = watchFrames()
    let t = 1300
    while (performance.now() - t0 < 2000) {
      t += 0.2
      s().setPlayhead(t)
      await frame()
    }
    const lastLag = await waitStill(s().playhead)
    const gaps = stop()
    const shown = previewStats.stills - stills0
    log(`Scrubben 2 s: ${shown} Standbilder (${r1(shown / 2)}/s), letztes Bild ${Math.round(lastLag)} ms nach dem Loslassen, ${frameSummary(gaps)}, ${tasksSince(t0)}`)
  }

  // ---------------------------------------------------------------- 4. Abspielen: 1 Ebene, dann 3 Ebenen + Effekte + Text + Freistellen
  await playFor('1 Ebene (1080p60 Original)', 600, 6, 1)

  const at = 600
  let layered: Project | null = null
  {
    const v1 = s().project.tracks.find((t) => t.name === 'Video 1')!.id
    const v2 = s().project.tracks.find((t) => t.name === 'Video 2')!.id
    // Facecam: kleines Bild unten rechts mit zwei Effekten
    const cam: MediaClip = { ...createClip(m, v2, at), sourceIn: 3000, duration: 14, transform: { x: 0.8, y: 0.75, scale: 0.35, rotation: 0, opacity: 1 } }
    s().exec({ label: 'Facecam (Test)', run: (p) => addClip(p, cam) })
    addEffectToClip(cam.id, 'color-filter')
    addEffectToClip(cam.id, 'vignette')
    // dritte Ebene mit Freistellen: an eine Stelle, für die schon Masken da sind (sonst kurz rechnen)
    const files = await window.veyra.matteGet(m.path, 'person')
    const segs: MatteSegment[] = files?.index.segments ?? []
    const seg = segs.find((x) => x.to - x.from >= 16)
    const src = seg ? seg.from + 1 : 2000
    log(`Freistellen: ${seg ? `vorhandene Masken ${r1(seg.from)}–${r1(seg.to)} s werden benutzt` : 'keine passenden Masken da → 14 s werden berechnet'}`)
    let v3 = ''
    s().exec({
      label: 'Freigestellte Ebene (Test)',
      run: (p) => {
        const added = addTrackWithId(p, 'video')
        v3 = added.trackId
        const clip: MediaClip = { ...createClip(m, v3, at), sourceIn: src, duration: 14, transform: { x: 0.3, y: 0.55, scale: 0.6, rotation: 0, opacity: 1 } }
        return setClipCutout(addClip(added.project, clip), clip.id, 'person')
      }
    })
    // Text und ein Effekt-Clip über allem
    s().exec({ label: 'Text (Test)', run: (p) => insertTextClip(p, createTextClip('', at, 'Leistungstest', {}, 14)) })
    addEffectClip('glow', at)
    const cut = clipsOnTrack(s().project, v3)[0] as MediaClip
    const key = matteKey(m.path, 'person')
    const t0 = performance.now()
    while (performance.now() - t0 < 180_000) {
      const e = useMatte.getState().byKey[key]
      if (e?.status === 'ready' && matteMissing(s().project, m, 'person', e) === 0) break
      if (e?.status === 'error') break
      await sleep(250)
    }
    const e = useMatte.getState().byKey[key]
    log(`Freistellen: Masken ${e?.status === 'ready' && matteMissing(s().project, m, 'person', e) === 0 ? 'bereit' : `NICHT bereit (${e?.status})`} nach ${r1((performance.now() - t0) / 1000)} s`)
    log(`Aufbau: Video 1 (ganzes Bild), Video 2 (Facecam + Farbfilter + Vignette), ${s().project.tracks.find((t) => t.id === v3)?.name} (freigestellt), Text, Effekt-Clip „Leuchten“ – Clip ${cut ? '✓' : 'fehlt'}; Spur Video 1 = ${clipsOnTrack(s().project, v1).length} Clip`)
    const still = await seekTo(at + 3)
    log(`Standbild mit allen Ebenen: ${Math.round(still)} ms`)
    await window.veyra.selftestCapture(`${outDir}\\perf-ebenen.png`)
    await playFor('3 Ebenen + 2 Effekte + Text + Effekt-Clip + Freistellen', at + 1, 8, 3)
    layered = s().project
    await memory('nach dem Abspielen mit 3 Ebenen')
  }

  // ---------------------------------------------------------------- 5. Große Timeline
  {
    const t0 = performance.now()
    let p = createEmptyProject('Große Timeline (Test)')
    p = { ...p, media: [m] }
    const [v2, v1] = p.tracks.map((t) => t.id)
    const pieces = Math.min(1000, Math.floor(m.duration / 11))
    const clips: MediaClip[] = []
    for (let i = 0; i < pieces; i++) clips.push({ ...createClip(m, v1, i * 11), sourceIn: i * 11, duration: 11 })
    for (let i = 0; i < pieces / 2; i++) clips.push({ ...createClip(m, v2, i * 22 + 3), sourceIn: i * 22 + 3, duration: 5, transform: { x: 0.8, y: 0.75, scale: 0.35, rotation: 0, opacity: 1 } })
    p = { ...p, clips }
    const fade = TRANSITIONS.get('dissolve') ?? [...TRANSITIONS.values()][0]
    for (let i = 0; i < pieces - 1; i += 3) p = setTransition(p, clips[i].id, createTransitionRef(fade.id, defaultParams(fade), 0.5))
    for (let i = pieces; i < pieces + 100; i++) {
      const c = clips[i]
      p = setKeyframe(p, c.id, 'scale', c.start + 0.5, 0.35)
      p = setKeyframe(p, c.id, 'scale', c.start + 2.5, 0.5)
      p = setKeyframe(p, c.id, 'scale', c.start + 4.5, 0.35)
    }
    const groups: CaptionGroup[] = []
    const n = Math.min(3000, Math.floor(m.duration / 3.5))
    for (let i = 0; i < n; i++) {
      const s0 = i * 3.5
      groups.push({ start: s0, end: s0 + 3, words: ['Das', 'ist', 'ein', 'Untertitel', `Nummer ${i + 1}`].map((text, k) => ({ text, start: s0 + k * 0.6, end: s0 + k * 0.6 + 0.5, p: 1 })) })
    }
    p = placeCaptions(p, groups).project
    for (let i = 0; i < 200; i++) p = { ...p, markers: [...p.markers, { id: `m${i}`, time: i * 50 + 7, label: '', color: '#f5b942' }] }
    const build = performance.now() - t0
    const json = JSON.stringify(p)
    const tl = performance.now()
    s().loadProject(p, null)
    await frame()
    await frame()
    const loadMs = performance.now() - tl
    log(`Große Timeline: ${p.clips.length} Clips (${pieces} + ${Math.floor(pieces / 2)} Videos, ${n} Untertitel), ${Math.floor(pieces / 3)} Übergänge, 300 Keyframes, 200 Marker, ${r1(json.length / 1048576)} MB JSON – gebaut in ${Math.round(build)} ms, geladen und gezeichnet in ${Math.round(loadMs)} ms`)

    // Zeichnen: alles sichtbar (ganze Timeline), dann normal gezoomt beim Scrollen
    const redraws = async (label: string, frames: number, step: () => void): Promise<void> => {
      await frame()
      const d0 = { ...timelineStats }
      timelineStats.maxDrawMs = 0
      const stop = watchFrames()
      const t1 = performance.now()
      for (let i = 0; i < frames; i++) {
        step()
        await frame()
      }
      await frame()
      const gaps = stop()
      const draws = timelineStats.draws - d0.draws
      log(`Große Timeline, ${label}: ${draws}× gezeichnet à ${r1((timelineStats.drawMs - d0.drawMs) / Math.max(1, draws))} ms (max ${r1(timelineStats.maxDrawMs)}), ${frameSummary(gaps)}, ${tasksSince(t1)}`)
    }
    fitView()
    let k = 0
    await redraws('ganze Timeline sichtbar', 30, () => s().setView(s().pxPerSec * (k++ % 2 ? 1.001 : 1 / 1.001), s().scrollTime))
    s().setView(20, 3000)
    await redraws('Scrollen (100 s sichtbar)', 60, () => s().setView(20, s().scrollTime + 2))
    s().setView(20, 3000)

    // Bearbeiten: eine Änderung + Rückgängig, Teilen am Abspielkopf
    const mid = clips[Math.floor(pieces / 2) + 1]
    const timeEdit = async (label: string, fn: () => void): Promise<void> => {
      const t1 = performance.now()
      fn()
      const sync = performance.now() - t1
      await frame()
      log(`Große Timeline, ${label}: ${r1(sync)} ms Rechnen, ${Math.round(performance.now() - t1)} ms bis sichtbar`)
    }
    await timeEdit('Clip verschieben', () => s().exec({ label: 'Clip verschieben', run: (q) => moveClip(q, mid.id, mid.start, v2) }))
    await timeEdit('Rückgängig', () => s().undo())
    s().setPlayhead(mid.start + 5.5)
    await timeEdit('Teilen am Abspielkopf', () => s().exec({ label: 'Clip teilen', run: (q) => splitAt(q, mid.start + 5.5, []) }))
    await timeEdit('Rückgängig', () => s().undo())

    // Speichern, Öffnen, Sicherung gegen Absturz (Kopie fürs Senden an den Hauptprozess)
    const file = `${outDir}\\perf-gross.veyra`
    let t1 = performance.now()
    await window.veyra.projectSave(file, s().project)
    const saveMs = performance.now() - t1
    t1 = performance.now()
    const opened = await window.veyra.projectOpen(file)
    const openMs = performance.now() - t1
    t1 = performance.now()
    structuredClone(s().project)
    const cloneMs = performance.now() - t1
    log(`Große Timeline: Speichern ${Math.round(saveMs)} ms, Öffnen ${Math.round(openMs)} ms (${opened.project.clips.length} Clips), Kopie für die Absturz-Sicherung ${r1(cloneMs)} ms`)

    // Abspielen mit großer Timeline (Timeline wird bei jedem Bild neu gezeichnet)
    await window.veyra.perfProfile('start')
    // Stelle, an der beide Videospuren ein Bild haben (Video 2: 5-s-Clips alle 22 s)
    const both = clips[pieces + Math.floor(pieces / 4)]
    await playFor('große Timeline, 2 Ebenen', both.start + 0.2, 4.5, 2)
    await window.veyra.perfProfile('stop', `${outDir}\\perf-gross-abspielen.cpuprofile`)
    // dasselbe ganz herausgezoomt (alle 4500 Clips sichtbar)
    fitView()
    await playFor('große Timeline, ganz herausgezoomt', both.start + 0.2, 4.5, 2)
    s().setView(20, mid.start - 10)
    await memory('nach der großen Timeline')
  }

  // ---------------------------------------------------------------- 6. Speicher über eine lange Sitzung
  {
    if (layered) s().loadProject(layered, null)
    await sleep(500)
    const start = await memory('vor den Wiederholungen')
    const totals: number[] = []
    const ROUNDS = 10
    for (let round = 1; round <= ROUNDS; round++) {
      s().setPlayhead(at + 1)
      setRate(1)
      await sleep(3000)
      setRate(0)
      for (const f of [0.1, 0.5, 0.9, 0.3, 0.7, 0.05]) await seekTo(Math.round(f * (m.duration - 5)))
      for (let i = 0; i < 10; i++) s().undo()
      for (let i = 0; i < 10; i++) s().redo()
      await sleep(800)
      totals.push(await memory(`nach Runde ${round}`))
    }
    const growth = totals[totals.length - 1] - totals[1]
    log(`Speicher über ${ROUNDS} Runden (Abspielen, Springen, Rückgängig): ${start} → ${totals.join(' → ')} MB, Zuwachs ab Runde 2: ${growth} MB`)
  }

  log('ERGEBNIS: Messung fertig')
}
