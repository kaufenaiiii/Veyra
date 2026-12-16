import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { animWindows, buildAnimRegistry, charCount, curveAt, ease, graphemes, NO_ANIM, parseAnimManifest, supportsKind, textAnimState, visibleChars, type AnimRegistry } from './text-anim'

const PLUGIN_DIR = resolve(import.meta.dirname, '../../plugins/text-animations')
const entries = readdirSync(PLUGIN_DIR, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d): [string, unknown] => {
    const path = join(PLUGIN_DIR, d.name, 'manifest.json')
    return [path, JSON.parse(readFileSync(path, 'utf8'))]
  })
const { registry: reg, errors } = buildAnimRegistry(entries)

const clip = (over: Partial<Parameters<typeof textAnimState>[0]> = {}): Parameters<typeof textAnimState>[0] => ({
  duration: 4,
  sourceIn: 0,
  animIn: null,
  animOut: null,
  animLoop: null,
  ...over
})

describe('Text-Animations-Plugins', () => {
  it('alle mitgelieferten Manifeste sind gültig', () => {
    expect(errors).toEqual([])
    expect([...reg.keys()].sort()).toEqual(['bounce', 'fade', 'float', 'glitch', 'pop', 'slide', 'spin-in', 'stretch', 'swing', 'typewriter'])
    for (const m of reg.values()) for (const k of ['in', 'out', 'loop'] as const) expect(supportsKind(m, k), `${m.id}/${k}`).toBe(true)
  })

  it('lehnt kaputte Manifeste mit verständlichen Fehlern ab', () => {
    const bad = parseAnimManifest({ id: 'Böse Id', category: 'x', in: { wackeln: [{ t: 0, v: 1 }], scale: [{ t: 0, v: 0 }, { t: 1, v: 2 }] } }, 'boese')
    expect(bad.manifest).toBeNull()
    expect(bad.errors.join('\n')).toMatch(/"id"/)
    expect(bad.errors.join('\n')).toMatch(/"name" fehlt/)
    expect(bad.errors.join('\n')).toMatch(/wackeln: unbekannter Wert/)
    expect(bad.errors.join('\n')).toMatch(/in\.scale: muss bei 1 enden/)
    expect(parseAnimManifest({ id: 'a', name: 'A', category: 'text-animation', loop: { x: [{ t: 0, v: 0, ease: 'wobbel' }] } }).errors[0]).toMatch(/unbekannter Verlauf/)
    // Ordnername muss zur id passen
    expect(parseAnimManifest({ id: 'pop', name: 'P', category: 'text-animation', loop: { x: [{ t: 0, v: 0 }] } }, 'anders').manifest).toBeNull()
  })

  it('Kurven: Verläufe beginnen bei 0 und enden bei 1; Werte zwischen Keyframes', () => {
    for (const e of ['linear', 'in', 'out', 'inOut', 'backIn', 'backOut', 'bounceOut', 'elasticOut'] as const) {
      expect(ease(e, 0), e).toBeCloseTo(0)
      expect(ease(e, 1), e).toBeCloseTo(1)
    }
    expect(ease('backOut', 0.6)).toBeGreaterThan(1) // schießt kurz drüber
    const kfs = [
      { t: 0, v: 0, ease: 'linear' as const },
      { t: 0.5, v: 10, ease: 'hold' as const },
      { t: 1, v: 20, ease: 'linear' as const }
    ]
    expect(curveAt(kfs, 0.25)).toBeCloseTo(5)
    expect(curveAt(kfs, 0.9)).toBe(10) // „hold“ hält bis zum nächsten Keyframe
    expect(curveAt(kfs, 1)).toBe(20)
    expect(curveAt(kfs, 2)).toBe(20)
  })

  it('ohne Animation bleibt der Text unverändert; unbekannte Animation wird ignoriert', () => {
    expect(textAnimState(clip(), 0, reg)).toBe(NO_ANIM)
    expect(textAnimState(clip({ animIn: { id: 'gibtsnicht', duration: 1 } }), 0.1, reg)).toEqual(NO_ANIM)
  })

  it('Pop: am Anfang unsichtbar und klein, danach normal', () => {
    const c = clip({ animIn: { id: 'pop', duration: 0.5 } })
    const s0 = textAnimState(c, 0, reg)
    expect(s0.opacity).toBe(0)
    expect(s0.scaleX).toBe(0)
    const mid = textAnimState(c, 0.3, reg)
    expect(mid.scaleX).toBeGreaterThan(1) // federt über
    expect(textAnimState(c, 0.5, reg)).toEqual(NO_ANIM)
    expect(textAnimState(c, 2, reg)).toEqual(NO_ANIM)
  })

  it('Aus-Animation ohne eigene Kurven läuft die Ein-Animation rückwärts', () => {
    const c = clip({ animOut: { id: 'fade', duration: 1 } })
    expect(textAnimState(c, 2.9, reg).opacity).toBe(1)
    const half = textAnimState(c, 3.5, reg).opacity
    expect(half).toBeGreaterThan(0)
    expect(half).toBeLessThan(1)
    expect(textAnimState(c, 4, reg).opacity).toBeCloseTo(0)
  })

  it('Rutschen: kommt von links, geht nach rechts', () => {
    const c = clip({ animIn: { id: 'slide', duration: 0.5 }, animOut: { id: 'slide', duration: 0.5 } })
    expect(textAnimState(c, 0, reg).x).toBe(-180)
    expect(textAnimState(c, 3.99, reg).x).toBeGreaterThan(150)
  })

  it('Ein + Aus länger als der Clip → beide anteilig gekürzt', () => {
    const c = clip({ duration: 1, animIn: { id: 'pop', duration: 1.5 }, animOut: { id: 'fade', duration: 0.5 } })
    const w = animWindows(c, reg)
    expect(w.inD).toBeCloseTo(0.75)
    expect(w.outD).toBeCloseTo(0.25)
  })

  it('Schreibmaschine: Anteil sichtbarer Buchstaben wächst gleichmäßig', () => {
    const c = clip({ animIn: { id: 'typewriter', duration: 1 } })
    expect(textAnimState(c, 0.5, reg).reveal).toBeCloseTo(0.5)
    expect(visibleChars(10, 0.5)).toBe(5)
    expect(visibleChars(10, 0.04)).toBe(0)
    expect(visibleChars(10, 1)).toBe(10)
  })

  it('Dauer-Animation wiederholt sich und läuft nach dem Teilen nahtlos weiter', () => {
    const c = clip({ animLoop: { id: 'pop', duration: 1 } })
    expect(textAnimState(c, 0.5, reg).scaleX).toBeCloseTo(1.08)
    expect(textAnimState(c, 2.5, reg).scaleX).toBeCloseTo(1.08)
    // rechter Teil eines bei 1,25 s geteilten Clips: sourceIn 1,25 → gleiche Phase wie vorher
    const right = clip({ animLoop: { id: 'pop', duration: 1 }, sourceIn: 1.25 })
    expect(textAnimState(right, 0.25, reg).scaleX).toBeCloseTo(textAnimState(c, 1.5, reg).scaleX)
  })

  it('Glitch: zittert und verschiebt Farben, aber für dieselbe Zeit immer gleich (Vorschau = Export)', () => {
    const c = clip({ animIn: { id: 'glitch', duration: 1 } })
    const a = textAnimState(c, 0.12, reg)
    expect(a.rgbSplit).toBeGreaterThan(5)
    expect(Math.abs(a.x) + Math.abs(a.y)).toBeGreaterThan(0)
    expect(textAnimState(c, 0.12, reg)).toEqual(a)
    expect(textAnimState(c, 1.5, reg)).toEqual(NO_ANIM)
  })

  it('Ein- und Dauer-Animation wirken zusammen (Größe wird multipliziert)', () => {
    const r: AnimRegistry = reg
    const c = clip({ animIn: { id: 'pop', duration: 1 }, animLoop: { id: 'pop', duration: 1 } })
    const both = textAnimState(c, 0.5, r).scaleX
    const onlyIn = textAnimState(clip({ animIn: { id: 'pop', duration: 1 } }), 0.5, r).scaleX
    expect(both).toBeCloseTo(onlyIn * 1.08)
  })
})

it('Schreibmaschine zählt sichtbare Zeichen ohne Zeilenumbruch', () => {
  const line = '👩‍💻👍🏽🇩🇪a\u0308'
  expect(graphemes(line)).toEqual(['👩‍💻', '👍🏽', '🇩🇪', 'a\u0308'])
  expect(charCount(line + '\nOK')).toBe(6)
})
