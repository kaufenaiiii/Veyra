import { describe, expect, it } from 'vitest'
import { createClip, createEmptyProject } from './project/factory'
import { addClip, addMedia, setTrackFlag } from './project/timeline'
import type { MediaItem, Project } from './project/types'
import {
  audioSources,
  chunkAt,
  chunksFor,
  cleanWords,
  CHUNK_SECONDS,
  mapVadTime,
  mergeRanges,
  parseVadSegments,
  parseWhisperJson,
  wordsInChunk,
  wordsOnTimeline,
  wordsToLines,
  type Word
} from './transcript'

/** Auszug aus echtem whisper.cpp-Log (b5907) und JSON (-ojf -dtw), gekürzt. */
const LOG = `
whisper_vad: vad_segment_info: orig_start: 0.00, orig_end: 3.58, vad_start: 0.00, vad_end: 3.58
whisper_vad: vad_segment_info: orig_start: 3.97, orig_end: 5.89, vad_start: 3.78, vad_end: 5.70
whisper_vad: vad_segment_info: orig_start: 24.07, orig_end: 26.30, vad_start: 12.63, vad_end: 14.86
whisper_vad: Created time mapping table with 26 points`

const tok = (text: string, dtw: number, p = 0.9): object => ({ text, t_dtw: dtw, p, offsets: { from: dtw * 10, to: dtw * 10 + 100 } })
const JSON_OUT = {
  transcription: [
    {
      offsets: { from: 0, to: 3120 },
      text: ' Ja, immer so bei WLAN.',
      tokens: [tok('[_BEG_]', -1), tok(' Ja', 8), tok(',', 20), tok(' immer', 40), tok(' so', 90), tok(' bei', 150), tok(' W', 200), tok('LAN', 230), tok('.', 300), tok('[_TT_155]', -1)]
    },
    {
      offsets: { from: 21410, to: 26200 },
      text: ' Ja, aber für dich.',
      tokens: [tok('[_BEG_]', -1), tok(' Ja', 1270), tok(',', 1278), tok(' aber', 1286), tok(' f', 1302), tok('ür', 1310, 0.5), tok(' dich', 1330), tok('.', 1350)]
    },
    { offsets: { from: 30000, to: 31000 }, text: ' [Musik]', tokens: [tok(' [', 1400), tok('Mus', 1405), tok('ik', 1410), tok(']', 1420)] }
  ]
}

describe('Abschnitte (5 Minuten, Zwischenspeicher)', () => {
  it('Bereiche werden zusammengefasst und auf feste Abschnitte verteilt', () => {
    expect(mergeRanges([[10, 20], [15, 30], [40, 50], [50, 55], [60, 60]])).toEqual([[10, 30], [40, 55]])
    const dur = 1000
    expect(chunksFor(dur, [[10, 20]]).map((c) => c.index)).toEqual([0])
    expect(chunksFor(dur, [[290, 310]]).map((c) => c.index)).toEqual([0, 1])
    expect(chunksFor(dur, [[0, 1000]]).map((c) => c.index)).toEqual([0, 1, 2, 3])
    // genau auf der Grenze endend → kein zusätzlicher Abschnitt
    expect(chunksFor(dur, [[0, 600]]).map((c) => c.index)).toEqual([0, 1])
  })

  it('Abschnitt schneidet 3 s mehr aus, liefert aber nur seine eigenen Wörter', () => {
    const c = chunkAt(1, 1000)
    expect([c.start, c.end, c.from, c.to]).toEqual([CHUNK_SECONDS, 600, 297, 603])
    expect(chunkAt(3, 1000)).toMatchObject({ start: 900, end: 1000, to: 1000 })
    const w = (start: number): Word => ({ text: 'x', start, end: start + 0.2, p: 1 })
    expect(wordsInChunk([w(298), w(300), w(599.9), w(600)], c).map((x) => x.start)).toEqual([300, 599.9])
  })
})

describe('whisper.cpp-Ausgabe lesen', () => {
  const vad = parseVadSegments(LOG)

  it('liest die Pausen-Zuordnung aus dem Log', () => {
    expect(vad).toHaveLength(3)
    expect(vad[2]).toEqual({ origStart: 24.07, origEnd: 26.3, vadStart: 12.63, vadEnd: 14.86 })
  })

  it('rechnet Zeiten aus dem gekürzten Ton exakt aufs Original zurück', () => {
    expect(mapVadTime(1, vad)).toBeCloseTo(1)
    expect(mapVadTime(4.0, vad)).toBeCloseTo(4.19)
    expect(mapVadTime(12.7, vad)).toBeCloseTo(24.14)
    // in der eingefügten Mini-Pause → nicht in den nächsten Abschnitt hinein
    expect(mapVadTime(3.7, vad)).toBeLessThanOrEqual(3.97)
    expect(mapVadTime(5, [])).toBe(5)
  })

  it('baut Wörter aus Wortteilen, mit genauen Zeiten, Satzenden und ohne Geräusch-Hinweise', () => {
    const words = parseWhisperJson(JSON_OUT, vad, 600)
    expect(words.map((w) => w.text)).toEqual(['Ja,', 'immer', 'so', 'bei', 'WLAN.', 'Ja,', 'aber', 'für', 'dich.'])
    expect(words[0].start).toBeCloseTo(600.08)
    // 2. Satz: whisper sagt 21,41 s, wirklich beginnt das Sprechen bei 24,07 s (Pause herausgeschnitten)
    expect(words[5].start).toBeCloseTo(600 + 24.14)
    expect(words[7].p).toBe(0.5) // schwächster Wortteil zählt
    expect(words.filter((w) => w.brk).map((w) => w.text)).toEqual(['WLAN.', 'dich.'])
    // Enden: bis zum nächsten Wort, nach Satzende nur geschätzte Sprechdauer
    expect(words[0].end).toBeCloseTo(words[1].start)
    expect(words[4].end - words[4].start).toBeLessThan(1.3)
    expect(words.every((w, i) => w.end > w.start && (i === 0 || w.start >= words[i - 1].start))).toBe(true)
  })

  it('ohne Pausen-Erkennung bleiben die Zeiten wie sie sind', () => {
    const words = parseWhisperJson(JSON_OUT, [], 0)
    expect(words[5].start).toBeCloseTo(12.7)
  })

  it('kaputte Ausgabe → verständlicher Fehler', () => {
    expect(() => parseWhisperJson({ foo: 1 }, [], 0)).toThrow(/whisper/)
  })

  it('Geräusch-Hinweise entfernen, auch über mehrere Wörter', () => {
    const w = (text: string, brk = false): Word => ({ text, start: 0, end: 1, p: 1, brk })
    const out = cleanWords([w('Hallo'), w('(lacht'), w('laut)', true), w('[Musik]'), w('*Applaus*'), w('Tschüss', true), w('♪')])
    expect(out.map((x) => x.text)).toEqual(['Hallo', 'Tschüss'])
    expect(out[0].brk).toBe(true) // Satzende vom entfernten „laut)“ übernommen
  })

  it('Zeilen für die Ergebnisliste: an Satzenden und großen Pausen getrennt', () => {
    const w = (text: string, start: number, brk = false): Word => ({ text, start, end: start + 0.3, p: 1, brk })
    const lines = wordsToLines([w('Ja', 0), w('genau.', 0.4, true), w('Und', 1), w('dann', 5)])
    expect(lines.map((l) => l.text)).toEqual(['Ja genau.', 'Und', 'dann'])
  })
})

describe('Auf die Timeline', () => {
  const item = (id: string, kind: MediaItem['kind'] = 'video', hasAudio = true): MediaItem => ({
    id,
    path: `C:\\${id}.mp4`,
    name: id,
    kind,
    duration: 1000,
    hasVideo: kind !== 'audio',
    hasAudio
  })
  function setup(): { p: Project; v1: string; v2: string } {
    let p = addMedia(createEmptyProject(), [item('game'), item('stumm', 'video', false), item('bild', 'image', false)])
    const v1 = p.tracks.find((t) => t.name === 'Video 1')!.id
    const v2 = p.tracks.find((t) => t.name === 'Video 2')!.id
    // Video 1: game 100–120 s der Datei bei 0 s, game 500–510 s bei 20 s
    p = addClip(p, { ...createClip(p.media[0], v1, 0), sourceIn: 100, duration: 20 })
    p = addClip(p, { ...createClip(p.media[0], v1, 20), sourceIn: 500, duration: 10 })
    // Video 2: Datei ohne Ton + Bild → zählen nicht
    p = addClip(p, { ...createClip(p.media[1], v2, 0), duration: 10 })
    p = addClip(p, { ...createClip(p.media[2], v2, 10), duration: 5 })
    return { p, v1, v2 }
  }

  it('nur hörbare Dateien, nur die benutzten Bereiche', () => {
    const { p, v1 } = setup()
    expect(audioSources(p)).toEqual([{ mediaId: 'game', path: 'C:\\game.mp4', duration: 1000, ranges: [[100, 120], [500, 510]] }])
    expect(audioSources(setTrackFlag(p, v1, 'muted', true))).toEqual([])
  })

  it('Wörter landen an der richtigen Stelle; doppelter Ton bleibt einmal', () => {
    const { p, v2 } = setup()
    const w = (text: string, start: number): Word => ({ text, start, end: start + 0.4, p: 1 })
    const words = { game: [w('vorher', 50), w('eins', 101), w('zwei', 119.8), w('drei', 505), w('danach', 700)] }
    const out = wordsOnTimeline(p, words)
    expect(out.map((x) => [x.text, +x.start.toFixed(2)])).toEqual([
      ['eins', 1],
      ['zwei', 19.8],
      ['drei', 25]
    ])
    // Wort am Clip-Ende wird am Schnitt gekappt
    expect(out[1].end).toBeCloseTo(20)
    // dieselbe Stelle noch einmal auf Spur 2 → kein doppeltes Wort
    const p2 = addClip(p, { ...createClip(p.media[0], v2, 30), sourceIn: 500, duration: 10 })
    const twice = { ...p2, clips: p2.clips.map((c) => (c.trackId === v2 && c.type === 'media' && c.mediaId === 'game' ? { ...c, start: 20 } : c)) }
    expect(wordsOnTimeline(twice, words).filter((x) => x.text === 'drei')).toHaveLength(1)
  })
})
