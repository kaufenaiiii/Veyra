import { win32 } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Word } from '../transcript'
import { applyCaptionLook, CAPTION_PRESETS, lookOf, presetLook, presetOf } from './caption-styles'
import { activeWordIndex, highlightAt } from './caption-words'
import { allCaptions, groupWords, placeCaptions } from './captions'
import { createEmptyProject } from './factory'
import { createPathMapper } from './path-mapper'
import { deserializeProject, serializeProject } from './serialize'
import { createTextClip, insertTextClip, sanitizeStyle, updateTextClip } from './text'
import { setTrackFlag } from './timeline'
import type { CaptionHighlight, Project } from './types'

const W = (text: string, start: number, end = start + 0.3, brk = false): Word => ({ text, start, end, p: 1, brk })

function captioned(look = presetLook('klassisch')): Project {
  const words = [W('Das', 10), W('ist', 10.4), W('ein', 10.8), W('Test.', 11.2, 11.6, true), W('Und', 12), W('noch', 12.4), W('was.', 12.8, 13.2, true)]
  return placeCaptions(createEmptyProject(), groupWords(words), look).project
}

describe('Stil-Vorlagen', () => {
  it('jede Vorlage ist gültig und wird wiedererkannt', () => {
    expect(new Set(CAPTION_PRESETS.map((p) => p.id)).size).toBe(CAPTION_PRESETS.length)
    for (const p of CAPTION_PRESETS) {
      const look = presetLook(p.id)
      expect(sanitizeStyle(look.style)).toEqual(look.style)
      expect(presetOf(look)).toBe(p.id)
    }
    expect(presetLook('gibtsnicht')).toEqual(presetLook('klassisch'))
  })

  it('neue Untertitel bekommen das gewählte Aussehen', () => {
    const caps = allCaptions(captioned(presetLook('wortkasten')))
    expect(caps[0].highlight).toEqual({ mode: 'box', color: '#8b5cf6' })
    expect(caps[0].style.uppercase).toBe(true)
    expect(presetOf(lookOf(caps[1]))).toBe('wortkasten')
  })

  it('auf alle anwenden: Aussehen ändert sich, Text/Zeiten/Wörter bleiben; andere Texte und gesperrte Spuren nicht', () => {
    let p = captioned()
    const before = allCaptions(p)
    p = insertTextClip(p, createTextClip('', 0, 'Titel')) // landet auf einer (neuen) Textspur
    const look = { ...presetLook('neon'), transform: { ...presetLook('neon').transform, y: 0.5 } }
    const q = applyCaptionLook(p, look)
    const after = allCaptions(q)
    expect(after.map((c) => [c.text, c.start, c.duration, c.words])).toEqual(before.map((c) => [c.text, c.start, c.duration, c.words]))
    expect(after.every((c) => c.style.font === 'Anton' && c.transform.y === 0.5 && c.highlight?.mode === 'color')).toBe(true)
    expect(q.clips.find((c) => c.type === 'text' && c.text === 'Titel')).toEqual(p.clips.find((c) => c.type === 'text' && c.text === 'Titel'))
    const locked = setTrackFlag(p, before[0].trackId, 'locked', true)
    expect(applyCaptionLook(locked, look)).toBe(locked)
  })
})

describe('Wort-Hervorhebung', () => {
  it('findet das gerade gesprochene Wort (bleibt bis zum nächsten)', () => {
    const words = [
      { text: 'a', start: 0, end: 0.3 },
      { text: 'b', start: 0.5, end: 0.8 },
      { text: 'c', start: 1, end: 1.2 }
    ]
    expect([-0.1, 0, 0.4, 0.5, 0.9, 5].map((t) => activeWordIndex(words, t))).toEqual([-1, 0, 0, 1, 1, 2])
  })

  it('rechnet Timeline-Zeit über Anfang und sourceIn um', () => {
    const p = captioned(presetLook('karaoke'))
    const c = allCaptions(p)[0] // „Das ist ein Test.“ ab 10 s
    expect(highlightAt(c, 10.05)).toEqual({ mode: 'karaoke', color: '#ffd60a', index: 0 })
    expect(highlightAt(c, 10.85)?.index).toBe(2)
    // vorne getrimmt: Wörter bleiben beim Ton
    const trimmed = { ...c, start: 10.5, duration: c.duration - 0.5, sourceIn: 0.5 }
    expect(highlightAt(trimmed, 10.85)?.index).toBe(2)
    expect(highlightAt({ ...c, highlight: null }, 10.85)).toBeNull()
  })

  it('Hervorhebung ändern, prüfen, speichern und öffnen', () => {
    const p = captioned()
    const id = allCaptions(p)[0].id
    const set = (h: CaptionHighlight | null): CaptionHighlight | null | undefined => {
      const c = updateTextClip(p, id, { highlight: h }).clips.find((x) => x.id === id)
      return c?.type === 'text' ? c.highlight : undefined
    }
    expect(set({ mode: 'box', color: '#FF0000' })).toEqual({ mode: 'box', color: '#ff0000' })
    expect(set({ mode: 'blink' as never, color: '#ff0000' })).toBeNull()
    expect(set({ mode: 'color', color: 'rot' })).toEqual({ mode: 'color', color: '#ffd60a' })
    // von Hand getippter Untertitel ohne Wort-Zeiten: bekommt gleichmäßig verteilte
    const typed = insertTextClip(p, createTextClip(allCaptions(p)[0].trackId, 30, 'Eins zwei drei', {}, 3))
    const tid = allCaptions(typed).find((c) => c.text === 'Eins zwei drei')!.id
    const on = allCaptions(updateTextClip(typed, tid, { highlight: { mode: 'karaoke', color: '#ff0000' } })).find((c) => c.id === tid)!
    expect(on.words?.map((w) => w.text)).toEqual(['Eins', 'zwei', 'drei'])
    expect(highlightAt(on, 31.5)?.index).toBe(1)
    const all = allCaptions(applyCaptionLook(typed, presetLook('karaoke'))).find((c) => c.id === tid)!
    expect(all.words?.length).toBe(3)
    const q = applyCaptionLook(p, presetLook('wortfuerwort'))
    const paths = createPathMapper('C:\\Projekte\\a.veyra', win32, () => true)
    const back = deserializeProject(serializeProject(q, paths), paths).project
    expect(allCaptions(back).map((c) => c.highlight)).toEqual(allCaptions(q).map((c) => c.highlight))
  })
})
