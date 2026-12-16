import { describe, expect, it } from 'vitest'
import type { BeatResult } from '../audio/beats'
import { arrangeOnBeats, cutsToBeats } from './beat-sync'
import { beatMarks, type BeatMark } from './beats'
import { createClip, createEmptyProject } from './factory'
import { History } from './history'
import { sourceAt } from './speed'
import { addMedia, clipEnd } from './timeline'
import type { Clip, MediaClip, MediaItem, Project } from './types'

const SONG: MediaItem = { id: 'm', path: 'C:\\Musik\\lied.mp3', name: 'lied', kind: 'audio', duration: 120, hasVideo: false, hasAudio: true }
const VID: MediaItem = { id: 'v', path: 'C:\\Videos\\spiel.mp4', name: 'spiel', kind: 'video', duration: 600, width: 1920, height: 1080, hasVideo: true, hasAudio: true }
const IMG: MediaItem = { id: 'i', path: 'C:\\Bilder\\foto.jpg', name: 'foto', kind: 'image', duration: 0, width: 1920, height: 1080, hasVideo: true, hasAudio: false }

/** Lied mit 120 BPM: Beats alle 0,5 s ab 0,25 s, Taktanfang auf jedem 4. Beat ab Beat 1 */
const BEATS: BeatResult = (() => {
  const beats: number[] = []
  for (let t = 0.25; t < 120; t += 0.5) beats.push(Math.round(t * 1000) / 1000)
  const downbeats: number[] = []
  for (let i = 1; i < beats.length; i += 4) downbeats.push(i)
  return { v: 2, tempo: 120, beats, downbeats }
})()
const beatsOf = (path: string): BeatResult | null => (path === SONG.path ? BEATS : null)

interface Setup {
  p: Project
  video: string
  video2: string
  audio2: string
  song: string
}

/** Musik 10–30 s (Lied ab 4 s → Beats bei 10,25 / 10,75 / …, Taktanfänge 10,75 / 12,75 / …) mit gezeigten Beats. */
function setup(): Setup {
  const p = addMedia(createEmptyProject(), [SONG, VID, IMG])
  const [video2, video, audio] = p.tracks.map((t) => t.id)
  const song: MediaClip = { ...createClip(SONG, audio, 10), duration: 20, sourceIn: 4, beats: true }
  return { p: { ...p, clips: [song] }, video, video2, audio2: p.tracks[3].id, song: song.id }
}

/** Clip direkt einfügen (ohne Einrasten/Verschieben), Felder überschreibbar */
function put(p: Project, media: MediaItem, trackId: string, start: number, duration: number, extra: Partial<MediaClip> = {}): { p: Project; id: string } {
  const c: MediaClip = { ...createClip(media, trackId, start), duration, ...extra }
  return { p: { ...p, clips: [...p.clips, c] }, id: c.id }
}

const get = (p: Project, id: string): Clip => p.clips.find((c) => c.id === id)!
const marks = (p: Project): BeatMark[] => beatMarks(p, beatsOf)

describe('Schnitte auf den Beat', () => {
  it('rutschen zum nächsten Beat: Clip davor länger/kürzer, Clip danach entsprechend – Inhalt bleibt an seiner Zeit', () => {
    const s = setup()
    let p = s.p
    const a = put(p, VID, s.video, 0, 12.4, { sourceIn: 100 })
    const b = put(a.p, VID, s.video, 12.4, 2.7, { sourceIn: 112.4 })
    const c = put(b.p, VID, s.video, 15.1, 4.9, { sourceIn: 115.1 })
    p = c.p
    const r = cutsToBeats(p, marks(p))
    expect(r).toMatchObject({ moved: 2, onBeat: 0, noBeat: 0, blocked: 0 })
    const A = get(r.project, a.id)
    const B = get(r.project, b.id)
    const C = get(r.project, c.id)
    // 12,4 → 12,25 (näher als 12,75), 15,1 → 15,25
    expect(A.start).toBe(0)
    expect(clipEnd(A)).toBeCloseTo(12.25, 9)
    expect(B.start).toBeCloseTo(12.25, 9)
    expect(clipEnd(B)).toBeCloseTo(15.25, 9)
    expect(C.start).toBeCloseTo(15.25, 9)
    expect(clipEnd(C)).toBeCloseTo(20, 9) // Ende der Reihe bleibt
    // Rollen verschiebt keinen Inhalt in der Zeit: am Schnitt zeigen beide Seiten dieselbe Stelle der Datei
    expect(sourceAt(A, 12.25)).toBeCloseTo(sourceAt(B, 12.25), 9)
    expect(B.sourceIn).toBeCloseTo(112.25, 9)
    expect(C.sourceIn).toBeCloseTo(115.25, 9)
    // die Musik bleibt, wo sie ist; ein zweiter Durchlauf ändert nichts mehr
    expect(get(r.project, s.song)).toBe(get(p, s.song))
    const again = cutsToBeats(r.project, marks(r.project))
    expect(again.project).toBe(r.project)
    expect(again.onBeat).toBe(2)
  })

  it('fehlt Material, wird der Beat auf der anderen Seite genommen; ohne Beat in der Nähe bleibt der Schnitt', () => {
    const s = setup()
    let p = s.p
    // b beginnt am Anfang seiner Datei → kann nicht früher anfangen → 12,75 statt 12,25
    const a = put(p, VID, s.video, 0, 12.4, { sourceIn: 0 })
    const b = put(a.p, VID, s.video, 12.4, 4.35, { sourceIn: 0 })
    // 16,75 liegt schon auf dem Beat
    const c = put(b.p, VID, s.video, 16.75, 3.25, { sourceIn: 300 })
    // 40 s: weit hinter der Musik
    const d = put(c.p, VID, s.video, 35, 5, { sourceIn: 0 })
    const e = put(d.p, VID, s.video, 40, 5, { sourceIn: 0 })
    p = e.p
    const r = cutsToBeats(p, marks(p))
    expect(r).toMatchObject({ moved: 1, onBeat: 1, noBeat: 1, blocked: 0 })
    expect(get(r.project, b.id).start).toBeCloseTo(12.75, 9)
    expect(get(r.project, b.id).sourceIn).toBeCloseTo(0.35, 9) // b fängt 0,35 s später in seiner Datei an
    expect(get(r.project, e.id)).toBe(get(p, e.id))

    // keine Seite geht: a hat kein Material mehr hinter 12,4, b keins davor
    const short: MediaItem = { ...VID, id: 'k', path: 'C:\\Videos\\kurz.mp4', duration: 12.4 }
    let q = addMedia(s.p, [short])
    const a2 = put(q, short, s.video, 0, 12.4, { sourceIn: 0 })
    const b2 = put(a2.p, VID, s.video, 12.4, 3, { sourceIn: 0 })
    q = b2.p
    const r2 = cutsToBeats(q, marks(q))
    expect(r2).toMatchObject({ moved: 0, blocked: 1 })
    expect(r2.project).toBe(q)
  })

  it('beachtet die Geschwindigkeit beim Material', () => {
    const s = setup()
    // a zeigt 591,5–599,5 s bei 2× → nur noch 0,25 s Material dahinter (auf der Timeline) – reicht nicht bis 12,75
    const a = put(s.p, VID, s.video, 8.4, 4, { sourceIn: 591.5, speed: 2 })
    const b = put(a.p, VID, s.video, 12.4, 3, { sourceIn: 0 })
    expect(cutsToBeats(b.p, marks(b.p))).toMatchObject({ moved: 0, blocked: 1 })
    // bei 1× sind es 4,5 s → geht
    const slow = { ...b.p, clips: b.p.clips.map((c) => (c.id === a.id ? { ...c, speed: undefined } : c)) }
    const r = cutsToBeats(slow, marks(slow))
    expect(r.moved).toBe(1)
    expect(get(r.project, b.id).start).toBeCloseTo(12.75, 9)
  })

  it('ohne Auswahl nur Videospuren, mit Auswahl nur Schnitte an den gewählten Clips; Musik und gesperrte Spuren bleiben', () => {
    const s = setup()
    let p = s.p
    const v1 = put(p, VID, s.video, 0, 12.4, { sourceIn: 100 })
    const v2 = put(v1.p, VID, s.video, 12.4, 5, { sourceIn: 112.4 })
    const o1 = put(v2.p, VID, s.video2, 0, 14.1, { sourceIn: 0 })
    const o2 = put(o1.p, VID, s.video2, 14.1, 5, { sourceIn: 14.1 })
    const t1 = put(o2.p, SONG, s.audio2, 0, 11.1, { sourceIn: 0 })
    const t2 = put(t1.p, SONG, s.audio2, 11.1, 5, { sourceIn: 11.1 })
    p = t2.p
    // nichts gewählt: beide Videospuren, Tonspur nicht
    const all = cutsToBeats(p, marks(p))
    expect(all.moved).toBe(2)
    expect(get(all.project, t2.id)).toBe(get(p, t2.id))
    // gewählt: nur der Ton-Clip
    const one = cutsToBeats(p, marks(p), [t2.id])
    expect(one.moved).toBe(1)
    expect(get(one.project, t2.id).start).toBeCloseTo(11.25, 9)
    expect(get(one.project, v2.id)).toBe(get(p, v2.id))
    // gesperrte Spur
    const locked = { ...p, tracks: p.tracks.map((t) => (t.id === s.video ? { ...t, locked: true } : t)) }
    const r = cutsToBeats(locked, marks(locked))
    expect(r.moved).toBe(1)
    expect(get(r.project, v2.id)).toBe(get(locked, v2.id))
    // geteilte Musik: ihr Schnitt bleibt
    const split = {
      ...s.p,
      clips: [
        { ...(get(s.p, s.song) as MediaClip), duration: 10.1 },
        { ...(get(s.p, s.song) as MediaClip), id: 'zweite', start: 20.1, duration: 9.9, sourceIn: 14.1 }
      ]
    }
    expect(cutsToBeats(split, marks(split), ['zweite']).project).toBe(split)
  })

  it('ein Rückgängig-Schritt', () => {
    const s = setup()
    const a = put(s.p, VID, s.video, 0, 12.4, { sourceIn: 100 })
    const b = put(a.p, VID, s.video, 12.4, 2.7, { sourceIn: 112.4 })
    const h = new History(b.p)
    const m = marks(b.p)
    expect(h.execute({ label: 'Schnitte auf den Beat', run: (p) => cutsToBeats(p, m).project })).toBe(true)
    expect(h.state).not.toBe(b.p)
    h.undo()
    expect(h.state).toBe(b.p)
  })
})

describe('Clips im Takt aneinanderreihen', () => {
  it('je 2 Beats ab dem Taktanfang, lückenlos; zu kurze Clips behalten ihre Länge; Clips dahinter rücken mit', () => {
    const s = setup()
    let p = s.p
    const v1 = put(p, VID, s.video, 11, 3, { sourceIn: 0 })
    const im = put(v1.p, IMG, s.video, 14, 5)
    const sh = put(im.p, VID, s.video, 19, 0.3, { sourceIn: 599.7 }) // nur 0,3 s Material
    const v3 = put(sh.p, VID, s.video, 19.3, 2.7, { sourceIn: 50 })
    const f = put(v3.p, VID, s.video, 25, 2, { sourceIn: 0 }) // nicht gewählt
    p = f.p
    const r = arrangeOnBeats(p, marks(p), [v1.id, im.id, sh.id, v3.id, s.song], 2)
    expect(r).toMatchObject({ full: 3, fewer: 0, own: 1 })
    const at = (id: string): [number, number] => {
      const c = get(r.project, id)
      return [Math.round(c.start * 1000) / 1000, Math.round(clipEnd(c) * 1000) / 1000]
    }
    expect(at(v1.id)).toEqual([10.75, 11.75]) // Taktanfang am nächsten zu 11 s
    expect(at(im.id)).toEqual([11.75, 12.75]) // Bild: beliebig lang
    expect(at(sh.id)).toEqual([12.75, 13.05]) // zu kurz für einen Beat: eigene Länge
    expect(at(v3.id)).toEqual([13.05, 13.75]) // nächster ohne Lücke, endet wieder auf dem Takt
    expect(at(f.id)).toEqual([16.75, 18.75]) // „Lücken schließen“: rückt um die Längenänderung nach (Abstand 3 s bleibt)
    expect((get(r.project, v1.id) as MediaClip).sourceIn).toBe(0) // zeigt weiter seinen Anfang
    expect(get(r.project, s.song)).toBe(get(p, s.song)) // die Musik selbst nie
    expect([r.from, r.to]).toEqual([10.75, 13.75])
  })

  it('je 4 Beats: endet die Musik, bekommen Clips weniger Beats bzw. behalten ihre Länge', () => {
    const s = setup()
    const x1 = put(s.p, VID, s.video, 27, 3, { sourceIn: 0 })
    const x2 = put(x1.p, VID, s.video, 30, 3, { sourceIn: 10 })
    const x3 = put(x2.p, VID, s.video, 33, 3, { sourceIn: 20 })
    const r = arrangeOnBeats(x3.p, marks(x3.p), [x1.id, x2.id, x3.id], 4)
    expect(r).toMatchObject({ full: 1, fewer: 1, own: 1 })
    const c = [x1, x2, x3].map((x) => get(r.project, x.id))
    expect(c[0].start).toBeCloseTo(26.75, 9) // Taktanfang
    expect(clipEnd(c[0])).toBeCloseTo(28.75, 9) // 4 Beats
    expect(clipEnd(c[1])).toBeCloseTo(29.75, 9) // nur noch 2 Beats Musik
    expect(c[2].start).toBeCloseTo(29.75, 9)
    expect(c[2].duration).toBeCloseTo(3, 9)
  })

  it('je 1 Beat: nie vor den Clip davor; ohne „Lücken schließen“ rückt der Clip dahinter nur so weit wie nötig', () => {
    const s = setup()
    const before = put(s.p, VID, s.video, 9, 1.6, { sourceIn: 0 }) // endet bei 10,6
    const sel = put(before.p, VID, s.video, 10.6, 0.3, { sourceIn: 50 })
    const sel2 = put(sel.p, VID, s.video, 10.9, 0.2, { sourceIn: 60 })
    const after = put(sel2.p, VID, s.video, 11.4, 1, { sourceIn: 70 })
    const p = { ...after.p, settings: { ...after.p.settings, autoCloseGaps: false } }
    const r = arrangeOnBeats(p, marks(p), [sel.id, sel2.id], 1)
    expect(get(r.project, sel.id).start).toBeCloseTo(10.75, 9) // 10,25 läge vor dem Clip davor
    expect(clipEnd(get(r.project, sel2.id))).toBeCloseTo(11.75, 9)
    expect(get(r.project, after.id).start).toBeCloseTo(11.75, 9) // nur so weit wie nötig
    expect(get(r.project, before.id)).toBe(get(p, before.id))
    // mit „Lücken schließen“: Abstand (0,3 s) bleibt
    const r2 = arrangeOnBeats(after.p, marks(after.p), [sel.id, sel2.id], 1)
    expect(get(r2.project, after.id).start).toBeCloseTo(12.05, 9)
  })

  it('ohne Beats oder ohne Auswahl ändert sich nichts', () => {
    const s = setup()
    const v = put(s.p, VID, s.video, 11, 3, { sourceIn: 0 })
    expect(arrangeOnBeats(v.p, [], [v.id], 2).project).toBe(v.p)
    expect(arrangeOnBeats(v.p, marks(v.p), [], 2).project).toBe(v.p)
    expect(arrangeOnBeats(v.p, marks(v.p), [s.song], 2).project).toBe(v.p)
  })
})

describe('Beats mehrerer Musik-Clips', () => {
  it('sortiert, doppelte zählen einmal, Taktanfang bleibt erhalten', () => {
    const s = setup()
    const song = get(s.p, s.song) as MediaClip
    // dieselbe Musik noch einmal, 10 ms versetzt, auf der zweiten Tonspur
    const copy: MediaClip = { ...song, id: 'kopie', trackId: s.p.tracks[3].id, start: 10.01 }
    const p = { ...s.p, clips: [copy, song] }
    const m = marks(p)
    expect(m).toHaveLength(40)
    expect(m.every((x, i) => i === 0 || x.time > m[i - 1].time)).toBe(true)
    expect(m.filter((x) => x.down)).toHaveLength(10)
  })
})
