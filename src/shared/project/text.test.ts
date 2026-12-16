import { describe, expect, it } from 'vitest'
import { createClip, createEmptyProject } from './factory'
import {
  createTextClip,
  DEFAULT_TEXT_DURATION,
  displayText,
  freeTextTrack,
  insertTextClip,
  sanitizeStyle,
  sanitizeTransform,
  snapTextPosition,
  updateTextClip
} from './text'
import { getPreset, TEXT_PRESETS, textFromPreset } from './text-presets'
import { addClip, addMedia, addTrack, moveClip, removeTimeRanges, removeTrack, setTrackFlag, splitClip, trimClipStart } from './timeline'
import type { MediaItem, Project, TextClip } from './types'

const video: MediaItem = { id: 'm', path: 'C:\\v.mp4', name: 'v', kind: 'video', duration: 100, hasVideo: true, hasAudio: true }

function base(): Project {
  return addMedia(createEmptyProject(), [video])
}
const texts = (p: Project): TextClip[] => p.clips.filter((c): c is TextClip => c.type === 'text')
const trackOf = (p: Project, c: TextClip): string => p.tracks.find((t) => t.id === c.trackId)!.name

describe('Text-Clips anlegen', () => {
  it('neuer Text hat sinnvolle Standardwerte', () => {
    const t = createTextClip('x', 2, 'Hallo')
    expect(t).toMatchObject({ type: 'text', start: 2, duration: DEFAULT_TEXT_DURATION, text: 'Hallo', animIn: null })
    expect(t.transform).toMatchObject({ x: 0.5, y: 0.5, scale: 1 })
    expect(t.style.size).toBeGreaterThan(0)
  })

  it('legt bei Bedarf eine Textspur ganz oben über den Videospuren an', () => {
    const p = insertTextClip(base(), createTextClip('', 0))
    expect(p.tracks.map((t) => t.name)).toEqual(['Text 1', 'Video 2', 'Video 1', 'Ton 1', 'Ton 2'])
    expect(trackOf(p, texts(p)[0])).toBe('Text 1')
  })

  it('nutzt freie Textspuren und legt nur bei Überlappung eine neue an', () => {
    let p = insertTextClip(base(), createTextClip('', 0))
    p = insertTextClip(p, createTextClip('', 5)) // passt hinter den ersten
    expect(p.tracks.filter((t) => t.kind === 'text')).toHaveLength(1)
    p = insertTextClip(p, createTextClip('', 1)) // überlappt → neue Spur oben drüber
    expect(p.tracks.map((t) => t.name).slice(0, 2)).toEqual(['Text 2', 'Text 1'])
    expect(texts(p)).toHaveLength(3)
  })

  it('auf einer angegebenen Textspur landet der Text an der nächsten freien Stelle', () => {
    let p = insertTextClip(base(), createTextClip('', 0))
    const trackId = texts(p)[0].trackId
    p = insertTextClip(p, createTextClip(trackId, 1))
    expect(texts(p).map((t) => t.start)).toEqual([0, 3])
  })

  it('Untertitel bekommen eine eigene Spur ganz oben', () => {
    let p = insertTextClip(base(), createTextClip('', 0))
    p = insertTextClip(p, createTextClip('', 0, 'Hallo'), 'caption')
    expect(p.tracks.map((t) => t.kind)).toEqual(['caption', 'text', 'video', 'video', 'audio', 'audio'])
  })

  it('Spurgruppen bleiben beim Hinzufügen geordnet', () => {
    let p = addTrack(base(), 'text')
    p = addTrack(p, 'video')
    p = addTrack(p, 'caption')
    p = addTrack(p, 'audio')
    expect(p.tracks.map((t) => t.name)).toEqual(['Untertitel 1', 'Text 1', 'Video 3', 'Video 2', 'Video 1', 'Ton 1', 'Ton 2', 'Ton 3'])
  })

  it('gesperrte Spur: es entsteht eine neue', () => {
    let p = insertTextClip(base(), createTextClip('', 0))
    p = setTrackFlag(p, texts(p)[0].trackId, 'locked', true)
    p = insertTextClip(p, createTextClip(texts(p)[0].trackId, 10))
    expect(p.tracks.filter((t) => t.kind === 'text')).toHaveLength(2)
  })
})

describe('Text und Medien bleiben auf ihren Spuren', () => {
  it('Text nicht auf Videospuren, Video nicht auf Textspuren', () => {
    let p = insertTextClip(base(), createTextClip('', 0))
    const text = texts(p)[0]
    const v1 = p.tracks.find((t) => t.name === 'Video 1')!.id
    expect(addClip(p, { ...createTextClip(v1, 0) })).toBe(p)
    expect(addClip(p, createClip(video, text.trackId, 20))).toBe(p)
    expect(moveClip(p, text.id, 0, v1)).toBe(p)
    p = addClip(p, createClip(video, v1, 0))
    const vid = p.clips.find((c) => c.type === 'media')!
    expect(moveClip(p, vid.id, 0, text.trackId).clips.find((c) => c.id === vid.id)!.trackId).toBe(v1)
  })

  it('Text zwischen Text- und Untertitelspur verschieben geht', () => {
    let p = insertTextClip(base(), createTextClip('', 0))
    p = addTrack(p, 'caption')
    const cap = p.tracks.find((t) => t.kind === 'caption')!.id
    p = moveClip(p, texts(p)[0].id, 0, cap)
    expect(texts(p)[0].trackId).toBe(cap)
  })

  it('leere Textspuren lassen sich entfernen, auch die letzte', () => {
    const p = addTrack(base(), 'text')
    const id = p.tracks.find((t) => t.kind === 'text')!.id
    expect(removeTrack(p, id).tracks.some((t) => t.kind === 'text')).toBe(false)
  })
})

describe('Text-Clips schneiden', () => {
  function withAnims(): { p: Project; id: string } {
    const t = createTextClip('', 10, 'Hallo', {}, 10)
    let p = insertTextClip(base(), t)
    p = updateTextClip(p, t.id, { animIn: { id: 'pop', duration: 1 }, animOut: { id: 'fade', duration: 2 }, animLoop: { id: 'bounce', duration: 1 } })
    return { p, id: t.id }
  }

  it('Teilen: links bleibt die Ein-, rechts die Aus-Animation; Dauer-Animation beide', () => {
    const { p, id } = withAnims()
    const [l, r] = texts(splitClip(p, id, 14)).sort((a, b) => a.start - b.start)
    expect([l.start, l.duration, r.start, r.duration, r.sourceIn]).toEqual([10, 4, 14, 6, 4])
    expect([l.animIn?.id, l.animOut, r.animIn, r.animOut?.id]).toEqual(['pop', null, null, 'fade'])
    expect([l.animLoop?.id, r.animLoop?.id]).toEqual(['bounce', 'bounce'])
    expect([l.text, r.text]).toEqual(['Hallo', 'Hallo'])
  })

  it('Stille entfernen schneidet Text-Clips wie Medien-Clips', () => {
    const { p } = withAnims()
    const out = texts(removeTimeRanges(p, [{ start: 12, end: 15 }]))
    expect(out.map((c) => [c.start, c.duration])).toEqual([
      [10, 2],
      [12, 5]
    ])
  })

  it('linke Kante lässt sich bei Text beliebig nach vorne ziehen (nicht vor 0)', () => {
    const { p, id } = withAnims()
    const t = texts(trimClipStart(p, id, -5))[0]
    expect([t.start, t.duration]).toEqual([0, 20])
  })

  it('Animationen werden beim Kürzen begrenzt', () => {
    const { p, id } = withAnims()
    const t = texts(splitClip(p, id, 10.5))[0]
    expect(t.animIn?.duration).toBeCloseTo(0.5)
  })
})

describe('Text bearbeiten', () => {
  it('begrenzt Werte und behält ungültige Farben nicht', () => {
    const t = createTextClip('', 0)
    let p = insertTextClip(base(), t)
    p = updateTextClip(p, t.id, { text: 'Neu', style: { size: 99999, weight: 1234, color: 'blau', lineHeight: -1 }, transform: { scale: 0, opacity: 3 } })
    const c = texts(p)[0]
    expect(c.text).toBe('Neu')
    expect(c.style).toMatchObject({ size: 600, weight: 900, color: '#ffffff', lineHeight: 0.6 })
    expect(c.transform).toMatchObject({ scale: 0.05, opacity: 1 })
  })

  it('Ein-/Aus-Animation nie länger als der Clip; leere ID entfernt die Animation', () => {
    const t = createTextClip('', 0, 'x', {}, 2)
    let p = insertTextClip(base(), t)
    p = updateTextClip(p, t.id, { animIn: { id: 'pop', duration: 5 } })
    expect(texts(p)[0].animIn).toEqual({ id: 'pop', duration: 2 })
    p = updateTextClip(p, t.id, { animIn: null })
    expect(texts(p)[0].animIn).toBeNull()
  })

  it('gesperrte Spur: keine Änderung', () => {
    const t = createTextClip('', 0)
    let p = insertTextClip(base(), t)
    p = setTrackFlag(p, texts(p)[0].trackId, 'locked', true)
    expect(updateTextClip(p, t.id, { text: 'x' })).toBe(p)
  })

  it('Großbuchstaben-Option (auch Umlaute)', () => {
    const t = createTextClip('', 0, 'Grüße aus Köln', { uppercase: true })
    expect(displayText(t)).toBe('GRÜSSE AUS KÖLN')
  })
})

describe('Vorlagen, freie Spur, Einrasten', () => {
  it('alle Vorlagen ergeben gültige Text-Clips (Werte innerhalb der Grenzen)', () => {
    const ids = new Set<string>()
    for (const preset of TEXT_PRESETS) {
      expect(ids.has(preset.id)).toBe(false)
      ids.add(preset.id)
      const c = textFromPreset(preset, 'x', 4)
      expect(c).toMatchObject({ type: 'text', trackId: 'x', start: 4, text: preset.text })
      expect(c.style).toEqual(sanitizeStyle(c.style))
      expect(c.transform).toEqual(sanitizeTransform(c.transform))
    }
    expect(textFromPreset(getPreset('untertitel'), 'x', 0).transform.y).toBe(0.86)
    expect(getPreset('gibt-es-nicht').id).toBe('standard')
  })

  it('freeTextTrack findet die oberste freie Textspur', () => {
    let p = insertTextClip(base(), createTextClip('', 0)) // Text 1: 0–3
    p = insertTextClip(p, createTextClip('', 1)) // überlappt → Text 2 (oben): 1–4
    const [t2, t1] = p.tracks.filter((t) => t.kind === 'text').map((t) => t.id)
    expect(freeTextTrack(p, 3.5, 1)).toBe(t1) // Text 2 ist bis 4 belegt
    expect(freeTextTrack(p, 5, 1)).toBe(t2)
    expect(freeTextTrack(p, 0.5, 1)).toBeNull()
    expect(freeTextTrack(p, 5, 1, 'caption')).toBeNull()
  })

  it('rastet nur nahe der Bildmitte ein', () => {
    expect(snapTextPosition(0.505, 0.3)).toEqual({ x: 0.5, y: 0.3, snapX: true, snapY: false })
    expect(snapTextPosition(0.53, 0.495)).toEqual({ x: 0.53, y: 0.5, snapX: false, snapY: true })
  })
})
