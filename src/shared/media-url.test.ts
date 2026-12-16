import { describe, expect, it } from 'vitest'
import { filePathFromMediaUrl, mediaUrl } from './media-url'

describe('Medien-URL', () => {
  it('kodiert Windows-Pfade mit Leerzeichen und Umlauten verlustfrei', () => {
    const p = 'C:\\Users\\demo\\Documents\\Veyra Schnittprogramm\\Besipiele zum testen\\Größe #1.mp4'
    const url = mediaUrl(p)
    expect(url.startsWith('veyra-media://file/')).toBe(true)
    expect(url).not.toContain(' ')
    expect(filePathFromMediaUrl(url)).toBe(p)
    // So liest es auch der Hauptprozess (über new URL):
    expect(decodeURIComponent(new URL(url).pathname.slice(1))).toBe(p)
  })
})
