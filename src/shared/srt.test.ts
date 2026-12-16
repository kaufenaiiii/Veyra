import { describe, expect, it } from 'vitest'
import { createEmptyProject } from './project/factory'
import { createTextClip, insertTextClip } from './project/text'
import { addTrackWithId, setTrackFlag } from './project/timeline'
import type { Project } from './project/types'
import { srtCues, srtPathFor, srtTime, toSrt } from './srt'

function withCaptions(): { p: Project; track: string } {
  const added = addTrackWithId(createEmptyProject(), 'caption')
  let p = added.project
  const cap = (start: number, text: string, dur: number): void => {
    p = insertTextClip(p, createTextClip(added.trackId, start, text, {}, dur))
  }
  cap(5, 'Zweiter', 2)
  cap(1.5, 'Hallo  Welt', 2.25)
  cap(3661.0004, 'Über\n\neine Stunde', 1)
  return { p, track: added.trackId }
}

describe('SRT', () => {
  it('Zeitformat HH:MM:SS,mmm', () => {
    expect(srtTime(0)).toBe('00:00:00,000')
    expect(srtTime(1.5)).toBe('00:00:01,500')
    expect(srtTime(3661.0004)).toBe('01:01:01,000')
    expect(srtTime(59.9996)).toBe('00:01:00,000')
    expect(srtTime(-1)).toBe('00:00:00,000')
  })

  it('ganze Timeline: sortiert, nummeriert, Leerzeilen im Text entfernt', () => {
    const { p } = withCaptions()
    const srt = toSrt(srtCues(p))
    expect(srt).toBe(
      '1\r\n00:00:01,500 --> 00:00:03,750\r\nHallo  Welt\r\n' +
        '\r\n2\r\n00:00:05,000 --> 00:00:07,000\r\nZweiter\r\n' +
        '\r\n3\r\n01:01:01,000 --> 01:01:02,000\r\nÜber\r\neine Stunde\r\n'
    )
  })

  it('nur Bereich: Zeiten ab Bereichsanfang, angeschnittene Untertitel gekürzt', () => {
    const { p } = withCaptions()
    expect(srtCues(p, { start: 2, end: 6 })).toEqual([
      { start: 0, end: 1.75, text: 'Hallo  Welt' },
      { start: 3, end: 4, text: 'Zweiter' }
    ])
    expect(srtCues(p, { start: 10, end: 20 })).toEqual([])
    expect(toSrt([])).toBe('')
  })

  it('ausgeblendete Untertitel-Spuren und normale Texte zählen nicht', () => {
    const { p, track } = withCaptions()
    const withTitle = insertTextClip(p, createTextClip('', 0, 'Titel'))
    expect(srtCues(withTitle).map((c) => c.text)).not.toContain('Titel')
    expect(srtCues(setTrackFlag(p, track, 'hidden', true))).toEqual([])
  })

  it('Dateiname neben dem Video', () => {
    expect(srtPathFor('C:\\Videos\\Urlaub 2026.mp4')).toBe('C:\\Videos\\Urlaub 2026.srt')
    expect(srtPathFor('C:\\Vi.deos\\Film')).toBe('C:\\Vi.deos\\Film.srt')
  })
})
