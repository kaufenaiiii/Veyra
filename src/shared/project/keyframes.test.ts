import { win32 } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ease, EASING_PRESETS, EASINGS, easingPreset } from '../anim/easing'
import { resetClipTransform } from './clip-transform'
import { createClip, createEmptyProject } from './factory'
import {
  adjacentKeyframe,
  applyTransformAt,
  clearKeyframes,
  curveValue,
  groupKeyframeState,
  hasKeyframes,
  KEYFRAME_GROUPS,
  keyframeAt,
  keyframeTimes,
  MAX_KEYFRAMES,
  moveKeyframes,
  readKeyframes,
  removeKeyframe,
  setKeyframe,
  setKeyframeEase,
  toggleGroupKeyframe,
  transformAt
} from './keyframes'
import { createPathMapper } from './path-mapper'
import { deserializeProject, serializeProject } from './serialize'
import { createTextClip, insertTextClip } from './text'
import { addClip, addMedia, moveClip, setTrackFlag, splitClip, trimClipEnd, trimClipStart } from './timeline'
import { PROJECT_VERSION, type MediaClip, type MediaItem, type PlacedClip, type Project } from './types'

const VID: MediaItem = { id: 'v', path: 'C:\\Videos\\spiel.mp4', name: 'spiel', kind: 'video', duration: 60, width: 1920, height: 1080, hasVideo: true, hasAudio: true }

/** Video-Clip 10–20 s auf der Timeline, Quelle 5–15 s. */
function setup(): { p: Project; id: string; video: string } {
  let p = addMedia(createEmptyProject(), [VID])
  const video = p.tracks.find((t) => t.kind === 'video')!.id
  const c: MediaClip = { ...createClip(VID, video, 10), duration: 10, sourceIn: 5 }
  p = addClip(p, c)
  return { p, id: c.id, video }
}
const clip = (p: Project, id: string): PlacedClip => p.clips.find((c) => c.id === id) as PlacedClip
/** Zoom von 100 % bei 12 s auf 200 % bei 16 s */
function zoomed(easing: 'linear' | 'inOut' = 'linear'): { p: Project; id: string; video: string } {
  const s = setup()
  let p = setKeyframe(s.p, s.id, 'scale', 12, 1, easing)
  p = setKeyframe(p, s.id, 'scale', 16, 2)
  return { ...s, p }
}

describe('Verläufe (Easing-Vorlagen)', () => {
  it('jede Verlaufsform hat eine Vorlage mit Namen und Erklärung, alle laufen von 0 nach 1', () => {
    expect(EASING_PRESETS.map((e) => e.id).sort()).toEqual([...EASINGS].sort())
    for (const e of EASING_PRESETS) {
      expect(e.name.length).toBeGreaterThan(2)
      expect(e.description.length).toBeGreaterThan(10)
      if (e.id === 'hold') continue
      expect(ease(e.id, 0), e.id).toBeCloseTo(0)
      expect(ease(e.id, 1), e.id).toBeCloseTo(1)
    }
    expect(easingPreset('inOut').name).toBe('Sanft')
    expect(ease('inOut', 0.25)).toBeLessThan(0.25) // sanfter Anfang
    expect(ease('out', 0.25)).toBeGreaterThan(0.25) // schneller Anfang
  })
})

describe('Keyframes', () => {
  it('ohne Keyframes gilt die feste Lage', () => {
    const { p, id } = setup()
    expect(transformAt(clip(p, id), 15)).toBe(clip(p, id).transform)
    expect(hasKeyframes(clip(p, id))).toBe(false)
  })

  it('Werte zwischen zwei Keyframes, davor/danach bleibt der Wert stehen', () => {
    const { p, id } = zoomed()
    const c = clip(p, id)
    expect(hasKeyframes(c, 'scale')).toBe(true)
    expect(hasKeyframes(c, 'x')).toBe(false)
    expect(transformAt(c, 10).scale).toBe(1)
    expect(transformAt(c, 12).scale).toBe(1)
    expect(transformAt(c, 14).scale).toBeCloseTo(1.5)
    expect(transformAt(c, 16).scale).toBe(2)
    expect(transformAt(c, 19).scale).toBe(2)
    // andere Werte bleiben fest
    expect(transformAt(c, 14).x).toBe(0.5)
    // ein einzelner Keyframe = fester Wert
    const s = setup()
    const one = setKeyframe(s.p, s.id, 'rotation', 14, 30)
    expect(transformAt(one.clips[0] as PlacedClip, 11).rotation).toBe(30)
  })

  it('Verlauf des linken Keyframes bestimmt die Kurve bis zum nächsten', () => {
    const lin = zoomed('linear')
    const soft = zoomed('inOut')
    expect(transformAt(clip(soft.p, soft.id), 14).scale).toBeCloseTo(1.5)
    expect(transformAt(clip(soft.p, soft.id), 13).scale).toBeLessThan(transformAt(clip(lin.p, lin.id), 13).scale)
    const held = setKeyframeEase(lin.p, lin.id, 12, 'hold')
    expect(transformAt(clip(held, lin.id), 15.9).scale).toBe(1)
    expect(transformAt(clip(held, lin.id), 16).scale).toBe(2)
    // Überschwingen bleibt in gültigen Grenzen
    let o = setKeyframe(lin.p, lin.id, 'opacity', 12, 0, 'backOut')
    o = setKeyframe(o, lin.id, 'opacity', 13, 1)
    for (let t = 12; t <= 13; t += 0.05) {
      const op = transformAt(clip(o, lin.id), t).opacity
      expect(op).toBeGreaterThanOrEqual(0)
      expect(op).toBeLessThanOrEqual(1)
    }
  })

  it('Setzen am selben Zeitpunkt ändert den Keyframe, sonst wird sortiert eingefügt (Verlauf vom Vorgänger)', () => {
    const { p, id } = zoomed('inOut')
    let q = setKeyframe(p, id, 'scale', 16.001, 3) // < halbes Bild daneben = derselbe
    expect(clip(q, id).keyframes!.scale!.map((k) => k.value)).toEqual([1, 3])
    q = setKeyframe(q, id, 'scale', 14, 1.2)
    expect(clip(q, id).keyframes!.scale!.map((k) => k.value)).toEqual([1, 1.2, 3])
    expect(clip(q, id).keyframes!.scale![1].ease).toBe('inOut')
    // Zeiten hängen am Inhalt (Quellzeit): Clip beginnt bei 10 s mit Quelle 5 s → 14 s = Quelle 9 s
    expect(clip(q, id).keyframes!.scale![1].time).toBe(9)
    expect(keyframeTimes(clip(q, id))).toEqual([12, 14, 16])
    // Werte werden begrenzt
    q = setKeyframe(q, id, 'opacity', 13, 7)
    expect(clip(q, id).keyframes!.opacity![0].value).toBe(1)
  })

  it('Keyframe-Zeitpunkte: alle Werte zusammen, springen vor/zurück, Keyframe am Zeitpunkt', () => {
    let { p, id } = zoomed()
    p = setKeyframe(p, id, 'x', 14, 0.3)
    p = setKeyframe(p, id, 'x', 16, 0.7)
    const c = clip(p, id)
    expect(keyframeTimes(c)).toEqual([12, 14, 16])
    expect(adjacentKeyframe(c, 12, 1)).toBe(14)
    expect(adjacentKeyframe(c, 15, -1)).toBe(14)
    expect(adjacentKeyframe(c, 16, 1)).toBeNull()
    expect(adjacentKeyframe(c, 12, -1)).toBeNull()
    expect(keyframeAt(c, 14)?.value).toBe(0.3)
    expect(keyframeAt(c, 14, 'scale')).toBeNull()
    expect(keyframeAt(c, 13)).toBeNull()
  })

  it('Entfernen: Werte ohne Keyframes behalten den letzten Wert (kein Sprung im Bild)', () => {
    const { p, id } = zoomed()
    let q = removeKeyframe(p, id, 12)
    expect(clip(q, id).keyframes!.scale!.length).toBe(1)
    q = removeKeyframe(q, id, 16)
    expect(clip(q, id).keyframes).toBeUndefined()
    expect(clip(q, id).transform.scale).toBe(2)
    expect(removeKeyframe(q, id, 16)).toBe(q) // nichts mehr da
    // nur einen Wert entfernen
    let r = setKeyframe(p, id, 'x', 12, 0.2)
    r = removeKeyframe(r, id, 12, ['x'])
    expect(clip(r, id).keyframes!.scale!.length).toBe(2)
    expect(clip(r, id).keyframes!.x).toBeUndefined()
  })

  it('Alle löschen: Lage bleibt so, wie sie im Moment aussah', () => {
    const { p, id } = zoomed()
    const q = clearKeyframes(p, id, 14)
    expect(clip(q, id).keyframes).toBeUndefined()
    expect(clip(q, id).transform.scale).toBeCloseTo(1.5)
  })

  it('Keyframes verschieben (bleiben im Clip, ersetzen einen am Ziel)', () => {
    const { p, id } = zoomed()
    let q = moveKeyframes(p, id, 16, 18)
    expect(keyframeTimes(clip(q, id))).toEqual([12, 18])
    expect(transformAt(clip(q, id), 15).scale).toBeCloseTo(1.5)
    q = moveKeyframes(q, id, 18, 99)
    expect(keyframeTimes(clip(q, id))).toEqual([12, 20])
    q = moveKeyframes(q, id, 20, 12) // auf den anderen drauf → ersetzt ihn
    expect(clip(q, id).keyframes!.scale!.map((k) => k.value)).toEqual([2])
  })

  it('Ändern im Vorschaubild/Regler: mit Keyframes → Keyframe am Abspielkopf, sonst feste Lage', () => {
    const { p, id } = zoomed()
    const q = applyTransformAt(p, id, 14, { scale: 3, x: 0.25 })
    expect(clip(q, id).keyframes!.scale!.map((k) => k.value)).toEqual([1, 3, 2])
    expect(clip(q, id).transform.x).toBe(0.25)
    expect(clip(q, id).keyframes!.x).toBeUndefined()
    expect(transformAt(clip(q, id), 14).scale).toBe(3)
  })

  it('Verschieben, Trimmen und Teilen: die Bewegung bleibt an derselben Stelle im Video', () => {
    const { p, id } = zoomed()
    const at = (q: Project, cid: string, t: number): number => transformAt(clip(q, cid), t).scale
    // verschieben um +5 s: alles 5 s später
    const moved = moveClip(p, id, 15)
    expect(at(moved, id, 19)).toBeCloseTo(at(p, id, 14))
    expect(keyframeTimes(clip(moved, id))).toEqual([17, 21])
    // links kürzen: Inhalt bleibt, wo er war
    const trimmed = trimClipStart(p, id, 13)
    expect(at(trimmed, id, 14)).toBeCloseTo(1.5)
    expect(keyframeTimes(clip(trimmed, id))).toEqual([16]) // 12 s liegt jetzt außerhalb, wirkt aber weiter
    expect(at(trimmed, id, 13)).toBeCloseTo(at(p, id, 13))
    // rechts kürzen und wieder verlängern: Keyframes kommen zurück
    const back = trimClipEnd(trimClipEnd(p, id, 13), id, 20)
    expect(keyframeTimes(clip(back, id))).toEqual([12, 16])
    // teilen bei 14 s: beide Stücke sehen genau aus wie vorher
    const split = splitClip(p, id, 14)
    const right = split.clips.find((c) => c.id !== id)!.id
    for (const t of [10, 12, 13, 13.9]) expect(at(split, id, t)).toBeCloseTo(at(p, id, t))
    for (const t of [14, 15, 16, 19]) expect(at(split, right, t)).toBeCloseTo(at(p, id, t))
  })

  it('Teilen behält nur die nötigen Keyframes (je Stück plus ein Nachbar)', () => {
    let { p, id } = setup()
    for (const t of [11, 12, 13, 14, 15, 16, 17, 18]) p = setKeyframe(p, id, 'x', t, (t - 10) / 10)
    const split = splitClip(p, id, 14.5)
    const left = clip(split, id)
    const right = split.clips.find((c) => c.id !== id) as PlacedClip
    expect(left.keyframes!.x!.length).toBe(5) // 11–14 + 15 als Nachbar
    expect(right.keyframes!.x!.length).toBe(5) // 14 als Nachbar + 15–18
    expect(transformAt(left, 14.4).x).toBeCloseTo(transformAt(clip(p, id), 14.4).x)
    expect(transformAt(right, 14.6).x).toBeCloseTo(transformAt(clip(p, id), 14.6).x)
  })

  it('Text-Clips haben auch Keyframes', () => {
    const tc = { ...createTextClip('', 2), duration: 4 }
    let p = insertTextClip(createEmptyProject(), tc)
    p = setKeyframe(p, tc.id, 'y', 2, 0.9)
    p = setKeyframe(p, tc.id, 'y', 4, 0.5)
    expect(transformAt(clip(p, tc.id), 3).y).toBeCloseTo(0.7)
  })

  it('gesperrte Spuren und Grenzen: nichts passiert', () => {
    const { p, id, video } = zoomed()
    const locked = setTrackFlag(p, video, 'locked', true)
    expect(setKeyframe(locked, id, 'x', 13, 0.1)).toBe(locked)
    expect(removeKeyframe(locked, id, 12)).toBe(locked)
    expect(applyTransformAt(locked, id, 13, { x: 0.1 })).toBe(locked)
    expect(setKeyframe(p, id, 'x', Number.NaN, 0.1)).toBe(p)
    let full = p
    for (let i = 0; i < MAX_KEYFRAMES; i++) full = setKeyframe(full, id, 'rotation', 10 + i * 0.04, i)
    expect(clip(full, id).keyframes!.rotation!.length).toBe(MAX_KEYFRAMES)
    expect(setKeyframe(full, id, 'rotation', 19.99, 1)).toBe(full)
  })

  it('„Zurücksetzen“ entfernt auch die Keyframes', () => {
    const { p, id } = zoomed()
    const q = resetClipTransform(p, id)
    expect(clip(q, id).keyframes).toBeUndefined()
    expect(clip(q, id).transform.scale).toBe(1)
  })

  it('Rauten je Gruppe: Position setzt x und y gemeinsam, ohne dass sich das Bild ändert', () => {
    let { p, id } = zoomed()
    const c0 = clip(p, id)
    expect(groupKeyframeState(c0, 'scale', 12)).toBe('on')
    expect(groupKeyframeState(c0, 'scale', 14)).toBe('off')
    expect(groupKeyframeState(c0, 'position', 14)).toBe('none')
    p = toggleGroupKeyframe(p, id, 'position', 14)
    expect(clip(p, id).keyframes!.x!.length).toBe(1)
    expect(clip(p, id).keyframes!.y!.length).toBe(1)
    expect(groupKeyframeState(clip(p, id), 'position', 14)).toBe('on')
    // Raute an einer Stelle mitten in der Bewegung: Wert = momentaner Wert → Bild bleibt gleich
    const before = transformAt(clip(p, id), 15)
    p = toggleGroupKeyframe(p, id, 'scale', 15)
    expect(transformAt(clip(p, id), 15).scale).toBeCloseTo(before.scale)
    expect(clip(p, id).keyframes!.scale!.length).toBe(3)
    // nochmal = entfernen
    p = toggleGroupKeyframe(p, id, 'scale', 15)
    expect(clip(p, id).keyframes!.scale!.length).toBe(2)
    // Ziehen nur waagrecht ändert bei Keyframes beide Werte am Abspielkopf (y behält seinen Wert)
    p = applyTransformAt(p, id, 18, { x: 0.8 })
    expect(clip(p, id).keyframes!.x!.map((k) => k.value)).toEqual([0.5, 0.8])
    expect(clip(p, id).keyframes!.y!.map((k) => k.value)).toEqual([0.5, 0.5])
    expect(KEYFRAME_GROUPS.position).toEqual(['x', 'y'])
  })

  it('Speichern + Öffnen behält Keyframes; kaputte Einträge werden aussortiert', () => {
    const { p, id } = zoomed('inOut')
    const paths = createPathMapper('C:\\Projekte\\a.veyra', win32, () => true)
    const json = serializeProject(p, paths)
    expect(JSON.parse(json).version).toBe(PROJECT_VERSION)
    const back = deserializeProject(json, paths).project
    expect(clip(back, id).keyframes).toEqual(clip(p, id).keyframes)
    // Projekt ohne Keyframes (ältere Version) → Feld fehlt
    const plain = deserializeProject(serializeProject(setup().p, paths), paths).project
    expect('keyframes' in plain.clips[0]).toBe(false)
    expect(
      readKeyframes({
        scale: [{ time: 3, value: 2, ease: 'gibtsnicht' }, { time: 1, value: 1, ease: 'out' }, { time: 1.001, value: 5 }, { time: 'x', value: 1 }],
        opacity: [{ time: 0, value: 4 }],
        blur: [{ time: 0, value: 1 }],
        x: []
      })
    ).toEqual({
      scale: [
        { time: 1, value: 1, ease: 'out' },
        { time: 3, value: 2, ease: 'linear' }
      ],
      opacity: [{ time: 0, value: 1, ease: 'linear' }]
    })
    expect(readKeyframes('kaputt')).toBeUndefined()
    expect(readKeyframes({ x: [] })).toBeUndefined()
  })

  it('Kurve: binäre Suche liefert dieselben Werte wie Schritt für Schritt', () => {
    const kfs = Array.from({ length: 50 }, (_, i) => ({ time: i, value: (i * 7) % 11, ease: 'linear' as const }))
    for (let k = 0; k < 49; k += 0.37) {
      const i = Math.floor(k)
      expect(curveValue(kfs, k)).toBeCloseTo(kfs[i].value + (kfs[i + 1].value - kfs[i].value) * (k - i))
    }
  })
})
