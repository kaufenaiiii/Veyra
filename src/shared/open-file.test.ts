import { describe, expect, it } from 'vitest'
import { projectFileFromArgs } from './open-file'

describe('projectFileFromArgs', () => {
  it('findet die Projektdatei nach dem Programm', () => {
    expect(projectFileFromArgs(['C:\\P\\Veyra.exe', 'D:\\Filme\\Urlaub.veyra'])).toBe('D:\\Filme\\Urlaub.veyra')
  })
  it('übergeht Schalter, andere Dateien und das Programm selbst', () => {
    expect(projectFileFromArgs(['electron.exe', '.', '--allow-file-access-from-files', 'x.mp4'])).toBeNull()
    expect(projectFileFromArgs(['C:\\a.veyra'])).toBeNull()
    expect(projectFileFromArgs(['Veyra.exe', '--flag=a.veyra'])).toBeNull()
  })
  it('Groß-/Kleinschreibung und Anführungszeichen, letzte Datei gilt', () => {
    expect(projectFileFromArgs(['Veyra.exe', '"C:\\Mein Film.VEYRA"'])).toBe('C:\\Mein Film.VEYRA')
    expect(projectFileFromArgs(['Veyra.exe', 'a.veyra', 'b.veyra'])).toBe('b.veyra')
  })
})
