import { describe, expect, it } from 'vitest'
import { isUpdateNewer, parseUpdateInfo } from './update'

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
