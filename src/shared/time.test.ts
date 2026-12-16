import { describe, expect, it } from 'vitest'
import { formatClock, formatTimecode, frameToSeconds, parseClock, secondsToFrame, snapToFrame } from './time'

describe('Zeitberechnung', () => {
  it('rechnet Sekunden in Frames um', () => {
    expect(secondsToFrame(1, 60)).toBe(60)
    expect(secondsToFrame(0.5, 30)).toBe(15)
    expect(secondsToFrame(0.1 + 0.2, 10)).toBe(3)
  })

  it('rechnet Frames in Sekunden um', () => {
    expect(frameToSeconds(90, 60)).toBe(1.5)
  })

  it('rastet auf ganze Bilder ein', () => {
    // 1 Bild bei 60 fps = 0,01667 s → Grenze bei 1,00833 s
    expect(snapToFrame(1.008, 60)).toBeCloseTo(1, 6)
    expect(snapToFrame(1.009, 60)).toBeCloseTo(61 / 60, 6)
  })

  it('formatiert Timecodes – auch für mehrstündige Aufnahmen', () => {
    expect(formatTimecode(0, 60)).toBe('00:00:00:00')
    expect(formatTimecode(3 * 3600 + 25 * 60 + 7 + 30 / 60, 60)).toBe('03:25:07:30')
    expect(formatTimecode(-5, 30)).toBe('00:00:00:00')
  })
})

describe('Uhrzeit für Untertitel', () => {
  it('zeigt Minuten, Sekunden und Hundertstel', () => {
    expect(formatClock(12.4)).toBe('0:12.40')
    expect(formatClock(62.005)).toBe('1:02.01')
    expect(formatClock(3723.4)).toBe('1:02:03.40')
    expect(formatClock(-1)).toBe('0:00.00')
  })

  it('liest Eingaben mit Punkt oder Komma', () => {
    expect(parseClock('12.4')).toBeCloseTo(12.4)
    expect(parseClock(' 0:12,40 ')).toBeCloseTo(12.4)
    expect(parseClock('1:02:03.4')).toBeCloseTo(3723.4)
    expect(parseClock(formatClock(99.99))).toBeCloseTo(99.99)
    expect(parseClock('abc')).toBeNull()
    expect(parseClock('1.5:20')).toBeNull()
    expect(parseClock('')).toBeNull()
  })
})
