import { win32 } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Word } from '../transcript'
import { alignWords, joinTokens, tokenize, wordIndexAtCaret } from './caption-words'
import { allCaptions, groupWords, mergeCaptionWithNext, placeCaptions, setCaptionTimes, splitCaption } from './captions'
import { createEmptyProject } from './factory'
import { createPathMapper } from './path-mapper'
import { deserializeProject, serializeProject } from './serialize'
import { updateTextClip } from './text'
import { clipEnd, removeTimeRanges, splitClip } from './timeline'
import type { CaptionWord, Project, TextClip } from './types'

const W = (text: string, start: number, end = start + 0.3, brk = false): Word => ({ text, start, end, p: 1, brk })

describe('Wörter ↔ Text', () => {
  it('zerlegt Text in Wörter und setzt ihn wieder zusammen (Zeilenumbruch bleibt)', () => {
    const t = tokenize('Hallo  Welt,\nwie geht’s? ')
    expect(t.map((x) => x.text)).toEqual(['Hallo', 'Welt,', 'wie', 'geht’s?'])
    expect(joinTokens(t)).toBe('Hallo  Welt,\nwie geht’s?')
    expect(joinTokens(t.slice(2))).toBe('wie geht’s?')
  })

  const old: CaptionWord[] = [
    { text: 'Das', start: 0, end: 0.3 },
    { text: 'ist', start: 0.3, end: 0.5 },
    { text: 'ein', start: 0.5, end: 0.7 },
    { text: 'Tset.', start: 0.7, end: 1.2 }
  ]
  const span = { start: 0, end: 2 }

  it('korrigiertes Wort behält seine Zeit, Satzzeichen/Großschreibung egal', () => {
    const w = alignWords(old, 'das ist ein Test!', span)
    expect(w.map((x) => [x.text, x.start, x.end])).toEqual([
      ['das', 0, 0.3],
      ['ist', 0.3, 0.5],
      ['ein', 0.5, 0.7],
      ['Test!', 0.7, 1.2]
    ])
  })

  it('eingefügte Wörter bekommen Zeit zwischen den Nachbarn, gelöschte verschwinden', () => {
    const w = alignWords(old, 'Das ist wirklich ein Tset.', span)
    expect(w).toHaveLength(5)
    expect(w[2].text).toBe('wirklich')
    // kein Platz zwischen „ist“ und „ein“ → bekommt die hintere Hälfte von „ist“
    expect(w[2].start).toBeCloseTo(0.4)
    expect(w[2].end).toBeCloseTo(0.5)
    expect(w[1].end).toBeCloseTo(0.4)
    expect(w.every((x, i) => i === 0 || x.start >= w[i - 1].start)).toBe(true)
    expect(alignWords(old, 'Das Tset.', span).map((x) => x.start)).toEqual([0, 0.7])
    // am Ende angehängt → nach dem letzten Wort
    const tail = alignWords(old, 'Das ist ein Tset. Ende', span)
    expect(tail[4].start).toBeCloseTo(1.2)
  })

  it('ganz neuer Text → gleichmäßig nach Länge über den Clip verteilt', () => {
    const w = alignWords([], 'aa bbbb', { start: 1, end: 4 })
    expect(w.map((x) => [x.start, x.end])).toEqual([
      [1, 2],
      [2, 4]
    ])
  })

  it('Cursor-Position → Wort, vor dem geteilt wird', () => {
    expect(wordIndexAtCaret('Hallo Welt wie', 5)).toBe(1)
    expect(wordIndexAtCaret('Hallo Welt wie', 6)).toBe(1)
    expect(wordIndexAtCaret('Hallo Welt wie', 8)).toBe(1) // mitten im Wort → Wort kommt nach rechts
    expect(wordIndexAtCaret('Hallo Welt wie', 0)).toBe(0)
  })
})

describe('Untertitel bauen', () => {
  it('trennt an Satzenden, langen Pausen und nach Länge', () => {
    const words = [W('Hallo', 0), W('Leute.', 0.4, 0.8, true), W('Heute', 1.0), W('bauen', 1.4), W('wir', 1.8), W('was.', 2.0), W('Pause', 5)]
    const g = groupWords(words, 'medium')
    expect(g.map((x) => x.words.map((w) => w.text).join(' '))).toEqual(['Hallo Leute.', 'Heute bauen wir was.', 'Pause'])
    // kurz: höchstens 16 Zeichen
    const short = groupWords(words, 'short')
    expect(short.every((x) => x.words.map((w) => w.text).join(' ').length <= 16)).toBe(true)
    expect(short.length).toBeGreaterThan(g.length)
  })

  it('zu langer Satz wird ausgewogen geteilt (kein einzelnes Wort übrig), bevorzugt am Komma', () => {
    const say = (text: string, t0: number): Word[] => text.split(' ').map((x, i, all) => W(x, t0 + i * 0.3, t0 + i * 0.3 + 0.28, i === all.length - 1))
    const g1 = groupWords(say('Nee, das darfst du nicht verwechseln.', 0), 'medium')
    expect(g1.map((x) => x.words.map((w) => w.text).join(' '))).toEqual(['Nee, das darfst du', 'nicht verwechseln.'])
    const g2 = groupWords(say('Es kann also nicht daran liegen, dass ich am Meer bin.', 0), 'medium')
    expect(g2.map((x) => x.words.map((w) => w.text).join(' '))).toEqual(['Es kann also nicht daran liegen,', 'dass ich am Meer bin.'])
  })

  it('bleibt nach dem letzten Wort kurz stehen, aber nie über den nächsten Untertitel', () => {
    const g = groupWords([W('Eins.', 0, 0.3, true), W('Zwei.', 0.35, 0.6, true), W('Drei', 3, 3.1)])
    expect(g[0].end).toBeCloseTo(0.35) // stößt an „Zwei“
    expect(g[1].end).toBeCloseTo(0.85) // 0,6 + 0,15 → mindestens 0,5 s
    expect(g[2].end).toBeCloseTo(3.5) // Mindestdauer
  })
})

function captioned(): { p: Project; caps: TextClip[]; trackId: string } {
  const words = [W('Das', 10), W('ist', 10.4), W('ein', 10.8), W('Test.', 11.2, 11.6, true), W('Und', 12), W('noch', 12.4), W('was.', 12.8, 13.2, true)]
  const r = placeCaptions(createEmptyProject(), groupWords(words, 'medium'))
  return { p: r.project, caps: allCaptions(r.project), trackId: r.trackId }
}

describe('Untertitel auf der Timeline', () => {
  it('landen auf der Untertitel-Spur, auf ganze Bilder gerundet, mit Wort-Zeiten relativ zum Clip', () => {
    const { p, caps, trackId } = captioned()
    expect(p.tracks.find((t) => t.id === trackId)?.kind).toBe('caption')
    expect(caps.map((c) => c.text)).toEqual(['Das ist ein Test.', 'Und noch was.'])
    expect(caps[0].start).toBeCloseTo(10)
    expect(caps[0].words![1].start).toBeCloseTo(0.4)
    expect(caps[0].transform.y).toBeCloseTo(0.85)
    expect(clipEnd(caps[0])).toBeLessThanOrEqual(caps[1].start + 1e-9)
    for (const c of caps) expect(Math.abs(c.start * 30 - Math.round(c.start * 30))).toBeLessThan(1e-6)
    // nochmal einfügen ersetzt statt zu verdoppeln
    const again = placeCaptions(p, groupWords([W('Neu.', 1, 1.3, true)]))
    expect(allCaptions(again.project).map((c) => c.text)).toEqual(['Neu.'])
  })

  it('Teilen an einem Wort: Text, Wörter und Zeit passen zusammen', () => {
    const { p, caps } = captioned()
    const s = splitCaption(p, caps[0].id, 2)
    const [a, b] = allCaptions(s)
    expect([a.text, b.text]).toEqual(['Das ist', 'ein Test.'])
    expect(b.start).toBeCloseTo(10.8)
    expect(clipEnd(a)).toBeCloseTo(b.start)
    // Wort „ein“ bleibt auf der Timeline bei 10,8 s
    expect(b.start + (b.words![0].start - b.sourceIn)).toBeCloseTo(10.8)
    expect(splitCaption(p, caps[0].id, 0)).toBe(p)
  })

  it('Zusammenfügen mit dem nächsten: ein Untertitel, alle Wörter an derselben Stelle', () => {
    const { p, caps } = captioned()
    const m = mergeCaptionWithNext(p, caps[0].id)
    const all = allCaptions(m)
    expect(all).toHaveLength(1)
    expect(all[0].text).toBe('Das ist ein Test. Und noch was.')
    expect(clipEnd(all[0])).toBeCloseTo(clipEnd(caps[1]))
    const und = all[0].words![4]
    expect(all[0].start + (und.start - all[0].sourceIn)).toBeCloseTo(12)
  })

  it('Text ändern ordnet die Wort-Zeiten neu zu', () => {
    const { p, caps } = captioned()
    const e = updateTextClip(p, caps[0].id, { text: 'Das ist ein toller Test.' })
    const c = allCaptions(e)[0]
    expect(c.words).toHaveLength(5)
    expect(c.words![4].start).toBeCloseTo(1.2)
  })

  it('Zeiten setzen: stößt an den Nachbarn, Wörter bleiben beim Ton', () => {
    const { p, caps } = captioned()
    const t = setCaptionTimes(p, caps[1].id, 11, 13.5)
    const c = allCaptions(t)[1]
    expect(c.start).toBeCloseTo(clipEnd(caps[0])) // nicht in den vorigen hinein
    expect(c.start + (c.words![0].start - c.sourceIn)).toBeCloseTo(12)
  })

  it('Rasierklinge und Stille-Entfernen teilen die Wörter mit auf', () => {
    const { p, caps } = captioned()
    // Wort gehört zur Seite, auf der seine Mitte liegt („ein“: 10,8–11,1 → Mitte 10,95)
    const cut = allCaptions(splitClip(p, caps[0].id, 10.9))
    expect([cut[0].text, cut[1].text]).toEqual(['Das ist', 'ein Test.'])
    // Bereich 10,35–11,15 (mit „ist“ und „ein“) entfernen
    const r = allCaptions(removeTimeRanges(p, [{ start: 10.35, end: 11.15 }]))
    expect(r.map((c) => c.text)).toEqual(['Das', 'Test.', 'Und noch was.'])
    const test = r[1]
    expect(test.start + (test.words![0].start - test.sourceIn)).toBeCloseTo(11.2 - 0.8)
    // reine Pause im Untertitel herausgeschnitten → kein leerer Untertitel bleibt übrig
    const gap = allCaptions(removeTimeRanges(p, [{ start: 11.6, end: 11.8 }]))
    expect(gap.every((c) => c.text.length > 0)).toBe(true)
  })

  it('Wörter überstehen Speichern und Öffnen', () => {
    const { p } = captioned()
    const paths = createPathMapper('C:\\Projekte\\a.veyra', win32, () => true)
    const back = deserializeProject(serializeProject(p, paths), paths).project
    expect(allCaptions(back)[0].words).toEqual(allCaptions(p)[0].words)
  })
})
