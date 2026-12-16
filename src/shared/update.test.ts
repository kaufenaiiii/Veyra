import { describe, expect, it } from 'vitest'
import { compareVersions, isGithubUpdateNewer, isUpdateNewer, parseGithubRelease, parseUpdateInfo } from './update'

const good = { version: '0.7.0', buildId: 1765550000000, file: 'Veyra-Setup-0.7.0.exe', sha512: 'a'.repeat(128), size: 1000 }

describe('Update-Info', () => {
  it('liest eine gültige Datei', () => {
    expect(parseUpdateInfo(JSON.stringify(good))).toEqual(good)
  })

  it('lehnt Kaputtes und Fremdes ab', () => {
    expect(parseUpdateInfo('kein json')).toBeNull()
    expect(parseUpdateInfo('null')).toBeNull()
    expect(parseUpdateInfo(JSON.stringify({ ...good, version: 'neu' }))).toBeNull()
    expect(parseUpdateInfo(JSON.stringify({ ...good, buildId: 0 }))).toBeNull()
    expect(parseUpdateInfo(JSON.stringify({ ...good, sha512: 'xyz' }))).toBeNull()
    expect(parseUpdateInfo(JSON.stringify({ ...good, size: -1 }))).toBeNull()
  })

  it('nimmt nur eine .exe im selben Ordner', () => {
    expect(parseUpdateInfo(JSON.stringify({ ...good, file: '..\\böse.exe' }))).toBeNull()
    expect(parseUpdateInfo(JSON.stringify({ ...good, file: 'C:\\Windows\\x.exe' }))).toBeNull()
    expect(parseUpdateInfo(JSON.stringify({ ...good, file: 'sub/Veyra.exe' }))).toBeNull()
    expect(parseUpdateInfo(JSON.stringify({ ...good, file: 'Veyra-Setup.bat' }))).toBeNull()
  })

  it('neuer nur bei größerer Bau-Nummer und nie in der Entwicklungsversion', () => {
    const info = parseUpdateInfo(JSON.stringify(good))
    expect(isUpdateNewer(info, good.buildId - 1)).toBe(true)
    expect(isUpdateNewer(info, good.buildId)).toBe(false)
    expect(isUpdateNewer(info, good.buildId + 1)).toBe(false)
    expect(isUpdateNewer(info, 0)).toBe(false)
    expect(isUpdateNewer(null, 1)).toBe(false)
  })
})

// Echte Antwort von GitHub zum Release 1.2.4 (gekürzt)
const release = {
  tag_name: 'v1.2.4',
  html_url: 'https://github.com/kaufenaiiii/Veyra/releases/tag/v1.2.4',
  draft: false,
  prerelease: false,
  assets: [
    { name: 'Veyra-1.2.4-ohne-Installation.zip', browser_download_url: 'https://github.com/kaufenaiiii/Veyra/releases/download/v1.2.4/Veyra-1.2.4-ohne-Installation.zip', digest: 'sha256:' + '3'.repeat(64), size: 219683562 },
    {
      name: 'Veyra-Setup-1.2.4.exe',
      browser_download_url: 'https://github.com/kaufenaiiii/Veyra/releases/download/v1.2.4/Veyra-Setup-1.2.4.exe',
      digest: 'sha256:876c4173fc521afcbc1e37eaa7e3831606ec7700563ab02ccacbeccd7cbbf9f8',
      size: 173847923
    }
  ]
}
const withSetup = (patch: Record<string, unknown>): unknown => ({ ...release, assets: [{ ...release.assets[1], ...patch }] })

describe('Updates über GitHub', () => {
  it('liest das echte Release 1.2.4', () => {
    expect(parseGithubRelease(release)).toEqual({
      version: '1.2.4',
      file: 'Veyra-Setup-1.2.4.exe',
      url: 'https://github.com/kaufenaiiii/Veyra/releases/download/v1.2.4/Veyra-Setup-1.2.4.exe',
      sha256: '876c4173fc521afcbc1e37eaa7e3831606ec7700563ab02ccacbeccd7cbbf9f8',
      size: 173847923,
      page: 'https://github.com/kaufenaiiii/Veyra/releases/tag/v1.2.4'
    })
  })

  it('lehnt Entwürfe, Vorabversionen und fremde Tags ab', () => {
    expect(parseGithubRelease(null)).toBeNull()
    expect(parseGithubRelease({ ...release, draft: true })).toBeNull()
    expect(parseGithubRelease({ ...release, prerelease: true })).toBeNull()
    expect(parseGithubRelease({ ...release, tag_name: 'ffmpeg-9.1-veyra1' })).toBeNull()
    expect(parseGithubRelease({ ...release, html_url: 'https://example.com/x' })).toBeNull()
  })

  it('nimmt nur das passende Setup aus diesem Repository mit Prüfsumme', () => {
    expect(parseGithubRelease({ ...release, assets: [release.assets[0]] })).toBeNull()
    expect(parseGithubRelease(withSetup({ browser_download_url: 'https://github.com/jemand/anders/releases/download/v1.2.4/Veyra-Setup-1.2.4.exe' }))).toBeNull()
    expect(parseGithubRelease(withSetup({ browser_download_url: 'https://example.com/Veyra-Setup-1.2.4.exe' }))).toBeNull()
    expect(parseGithubRelease(withSetup({ name: 'Veyra-Setup-1.2.3.exe' }))).toBeNull()
    expect(parseGithubRelease(withSetup({ digest: null }))).toBeNull()
    expect(parseGithubRelease(withSetup({ digest: 'sha512:' + 'a'.repeat(64) }))).toBeNull()
    expect(parseGithubRelease(withSetup({ size: 0 }))).toBeNull()
    expect(parseGithubRelease({ ...release, assets: [release.assets[1], release.assets[1]] })).toBeNull()
  })

  it('vergleicht Versionen als Zahlen', () => {
    expect(compareVersions('1.2.10', '1.2.9')).toBeGreaterThan(0)
    expect(compareVersions('1.3.0', '1.2.99')).toBeGreaterThan(0)
    expect(compareVersions('1.2.4', '1.2.4')).toBe(0)
    expect(compareVersions('0.9.0', '1.0.0')).toBeLessThan(0)
  })

  it('meldet nur eine wirklich neuere Version', () => {
    const info = parseGithubRelease(release)
    expect(isGithubUpdateNewer(info, '1.2.3')).toBe(true)
    expect(isGithubUpdateNewer(info, '1.2.4')).toBe(false)
    expect(isGithubUpdateNewer(info, '1.3.0')).toBe(false)
    expect(isGithubUpdateNewer(null, '1.0.0')).toBe(false)
  })
})
