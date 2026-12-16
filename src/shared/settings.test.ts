import { describe, expect, it } from 'vitest'
import { busyJob, cacheArea, CACHE_AREAS, DEFAULT_SETTINGS, formatSize, sanitizeSettings } from './settings'

describe('Einstellungen', () => {
  it('Standardwerte für leere, kaputte oder fremde Daten', () => {
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS)
    expect(sanitizeSettings('quatsch')).toEqual(DEFAULT_SETTINGS)
    expect(sanitizeSettings({ autosaveSeconds: 7, useProxies: 'ja', autoProxies: false, fremd: 1 })).toEqual({ ...DEFAULT_SETTINGS, autoProxies: false })
  })

  it('Änderungen auf bestehende Werte, nur erlaubte Abstände', () => {
    const base = { autosaveSeconds: 120, useProxies: false, autoProxies: false, glass: false, updateCheck: true, language: 'auto' as const }
    expect(sanitizeSettings({ autosaveSeconds: 300 }, base)).toEqual({ ...base, autosaveSeconds: 300 })
    expect(sanitizeSettings({ autosaveSeconds: 31 }, base)).toEqual(base)
    expect(sanitizeSettings({ useProxies: true }, base).useProxies).toBe(true)
    expect(sanitizeSettings({ glass: true }, base).glass).toBe(true)
    expect(sanitizeSettings({ updateCheck: false }, base).updateCheck).toBe(false)
    expect(sanitizeSettings({ updateCheck: 'nein' }, base).updateCheck).toBe(true)
    expect(sanitizeSettings({ language: 'es' }, base).language).toBe('es')
    expect(sanitizeSettings({ language: 'fr' }, base).language).toBe('auto')
  })

  it('Zwischenspeicher-Bereiche: eindeutig, laufende Jobs blockieren nur ihren Bereich', () => {
    expect(new Set(CACHE_AREAS.map((a) => a.id)).size).toBe(CACHE_AREAS.length)
    const dirs = CACHE_AREAS.flatMap((a) => a.dirs)
    expect(new Set(dirs).size).toBe(dirs.length)
    const jobs = [
      { kind: 'proxy', state: 'running', label: 'Proxy: a.mp4' },
      { kind: 'poster', state: 'done', label: 'Vorschaubild: a.mp4' },
      { kind: 'matte', state: 'queued', label: 'Hintergrund entfernen' }
    ]
    expect(busyJob(cacheArea('proxies')!, jobs)?.label).toBe('Proxy: a.mp4')
    expect(busyJob(cacheArea('pictures')!, jobs)).toBeNull()
    expect(busyJob(cacheArea('masks')!, jobs)?.kind).toBe('matte')
    expect(cacheArea('gibtsnicht')).toBeUndefined()
  })

  it('Größen wie im Explorer', () => {
    expect(formatSize(0)).toBe('0 KB')
    expect(formatSize(1536)).toBe('1,5 KB')
    expect(formatSize(500 * 1024)).toBe('500 KB')
    expect(formatSize(5.5 * 1024 ** 2)).toBe('5,5 MB')
    expect(formatSize(114538221)).toBe('109 MB')
    expect(formatSize(3.25 * 1024 ** 3)).toBe('3,3 GB')
  })
})
