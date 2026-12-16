import antonUrl from '../assets/fonts/anton/Anton-Regular.ttf?url'
import bangersUrl from '../assets/fonts/bangers/Bangers-Regular.ttf?url'
import bebasUrl from '../assets/fonts/bebasneue/BebasNeue-Regular.ttf?url'
import caveatUrl from '../assets/fonts/caveat/Caveat-VF.ttf?url'
import montserratItalicUrl from '../assets/fonts/montserrat/Montserrat-Italic-VF.ttf?url'
import montserratUrl from '../assets/fonts/montserrat/Montserrat-VF.ttf?url'
import oswaldUrl from '../assets/fonts/oswald/Oswald-VF.ttf?url'
import pacificoUrl from '../assets/fonts/pacifico/Pacifico-Regular.ttf?url'
import playfairItalicUrl from '../assets/fonts/playfairdisplay/PlayfairDisplay-Italic-VF.ttf?url'
import playfairUrl from '../assets/fonts/playfairdisplay/PlayfairDisplay-VF.ttf?url'

/**
 * Mitgelieferte Schriften (alle SIL Open Font License 1.1, siehe docs/LIZENZEN.md und
 * jeweils OFL.txt neben der Datei). Werden beim Start einmal geladen – in der Oberfläche
 * UND im Export-Fenster, damit Vorschau und Export gleich aussehen.
 */
export interface FontInfo {
  family: string
  /** Gruppe in der Schriftauswahl */
  category: 'Klar' | 'Auffällig' | 'Handschrift' | 'Elegant'
  /** möglicher Stärkebereich (statische Schriften: nur 400) */
  weights: readonly [number, number]
  hasItalic: boolean
}

export const FONTS: readonly FontInfo[] = [
  { family: 'Montserrat', category: 'Klar', weights: [100, 900], hasItalic: true },
  { family: 'Oswald', category: 'Klar', weights: [200, 700], hasItalic: false },
  { family: 'Bebas Neue', category: 'Auffällig', weights: [400, 400], hasItalic: false },
  { family: 'Anton', category: 'Auffällig', weights: [400, 400], hasItalic: false },
  { family: 'Bangers', category: 'Auffällig', weights: [400, 400], hasItalic: false },
  { family: 'Pacifico', category: 'Handschrift', weights: [400, 400], hasItalic: false },
  { family: 'Caveat', category: 'Handschrift', weights: [400, 700], hasItalic: false },
  { family: 'Playfair Display', category: 'Elegant', weights: [400, 900], hasItalic: true }
]

const FILES: ReadonlyArray<{ family: string; url: string; weight: string; style: 'normal' | 'italic' }> = [
  { family: 'Montserrat', url: montserratUrl, weight: '100 900', style: 'normal' },
  { family: 'Montserrat', url: montserratItalicUrl, weight: '100 900', style: 'italic' },
  { family: 'Oswald', url: oswaldUrl, weight: '200 700', style: 'normal' },
  { family: 'Bebas Neue', url: bebasUrl, weight: '400', style: 'normal' },
  { family: 'Anton', url: antonUrl, weight: '400', style: 'normal' },
  { family: 'Bangers', url: bangersUrl, weight: '400', style: 'normal' },
  { family: 'Pacifico', url: pacificoUrl, weight: '400', style: 'normal' },
  { family: 'Caveat', url: caveatUrl, weight: '400 700', style: 'normal' },
  { family: 'Playfair Display', url: playfairUrl, weight: '400 900', style: 'normal' },
  { family: 'Playfair Display', url: playfairItalicUrl, weight: '400 900', style: 'italic' }
]

export function fontInfo(family: string): FontInfo {
  return FONTS.find((f) => f.family === family) ?? FONTS[0]
}

let loading: Promise<void> | null = null

/** Registriert alle mitgelieferten Schriften (nur einmal) und wartet, bis sie geladen sind. */
export function loadFonts(): Promise<void> {
  loading ??= Promise.all(
    FILES.map(async (f) => {
      try {
        const face = new FontFace(f.family, `url("${f.url}")`, { weight: f.weight, style: f.style })
        await face.load()
        document.fonts.add(face)
      } catch (err) {
        window.veyra?.log('error', `Schrift ${f.family} (${f.style}) konnte nicht geladen werden: ${String(err)}`)
      }
    })
  ).then(() => undefined)
  return loading
}
