import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { getLanguage, resolveLanguage, setLanguage, t, tIn } from './index'

const require = createRequire(import.meta.url)
const { check } = require('../../../scripts/i18n-check.cjs') as {
  check: () => { total: number; missing: Record<string, string[]>; unused: Record<string, string[]>; problems: string[] }
}

describe('Sprachen', () => {
  it('automatisch nach Windows, sonst Englisch', () => {
    expect(resolveLanguage('auto', ['de-DE', 'en-US'])).toBe('de')
    expect(resolveLanguage('auto', ['es-MX'])).toBe('es')
    expect(resolveLanguage('auto', ['fr-FR', 'es-ES'])).toBe('es')
    expect(resolveLanguage('auto', ['ja-JP'])).toBe('en')
    expect(resolveLanguage('auto', [])).toBe('en')
    expect(resolveLanguage('es', ['de-DE'])).toBe('es')
    expect(resolveLanguage(undefined, ['de-AT'])).toBe('de')
  })

  it('setzt Platzhalter ein und fällt auf Deutsch zurück', () => {
    const before = getLanguage()
    setLanguage('de')
    expect(t('Version {v} ist da', { v: '1.3.0' })).toBe('Version 1.3.0 ist da')
    expect(tIn('en', 'Gibt es nicht {x}', { x: 1 })).toBe('Gibt es nicht 1')
    setLanguage(before)
  })

  it('jeder Text ist auf Englisch und Spanisch übersetzt', () => {
    const r = check()
    expect(r.problems).toEqual([])
    expect(r.missing['en']).toEqual([])
    expect(r.missing['es']).toEqual([])
    expect(r.unused['en']).toEqual([])
    expect(r.unused['es']).toEqual([])
  })
})
