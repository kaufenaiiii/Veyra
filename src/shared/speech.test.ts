import { describe, expect, it } from 'vitest'
import { DEFAULT_MODEL_ID, downloadSize, formatBytes, missingDownloads, VAD_MODEL, WHISPER_ENGINE, WHISPER_MODELS, whisperModel, type SpeechStatus } from './speech'

const status = (over: Partial<SpeechStatus> = {}): SpeechStatus => ({ engine: false, vad: false, models: {}, dir: 'x', ...over })

describe('Spracherkennung: Katalog und Downloads', () => {
  it('alle Dateien haben feste Adressen (fester Versionsstand) und gültige Prüfsummen', () => {
    for (const f of [WHISPER_ENGINE, VAD_MODEL, ...WHISPER_MODELS]) {
      expect(f.url, f.file).toMatch(/^https:\/\//)
      expect(f.url.endsWith(`/${f.file}`), f.file).toBe(true)
      expect(f.sha256, f.file).toMatch(/^[0-9a-f]{64}$/)
      expect(f.size, f.file).toBeGreaterThan(100_000)
      // kein "main"/"latest" → die Datei hinter der Adresse kann sich nicht ändern
      expect(f.url, f.file).not.toMatch(/\/(main|latest)\//)
    }
    expect(new Set(WHISPER_MODELS.map((m) => m.id)).size).toBe(WHISPER_MODELS.length)
    expect(whisperModel(DEFAULT_MODEL_ID)?.name).toBe('Genau')
  })

  it('weiß, was für ein Modell noch fehlt – und wie groß das ist', () => {
    const large = whisperModel('large-v3-turbo')!
    expect(missingDownloads(status(), 'large-v3-turbo')).toEqual(['engine', 'vad', 'model'])
    expect(downloadSize(status(), 'large-v3-turbo')).toBe(WHISPER_ENGINE.size + VAD_MODEL.size + large.size)
    const done = status({ engine: true, vad: true, models: { 'large-v3-turbo': true } })
    expect(missingDownloads(done, 'large-v3-turbo')).toEqual([])
    expect(downloadSize(done, 'large-v3-turbo')).toBe(0)
    // anderes Modell: nur noch das Modell selbst
    expect(missingDownloads(done, 'base')).toEqual(['model'])
    expect(downloadSize(done, 'base')).toBe(whisperModel('base')!.size)
  })

  it('Größen lesbar wie im Explorer', () => {
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(885_098)).toBe('864 KB')
    expect(formatBytes(574_041_195)).toBe('547 MB')
    expect(formatBytes(3 * 1024 ** 3)).toBe('3,0 GB')
  })
})
