import { describe, expect, it } from 'vitest'
import { createEmptyProject } from './factory'
import { History, type Command } from './history'
import { addMarker, setInPoint, updateClipAudio } from './timeline'

const marker = (t: number): Command => ({ label: 'Marker setzen', run: (p) => addMarker(p, t) })

describe('Rückgängig/Wiederholen', () => {
  it('macht Schritte rückgängig und wiederholt sie', () => {
    const h = new History(createEmptyProject())
    h.execute(marker(1))
    h.execute(marker(2))
    expect(h.state.markers).toHaveLength(2)
    expect(h.undoLabel).toBe('Marker setzen')
    h.undo()
    expect(h.state.markers).toHaveLength(1)
    h.undo()
    expect(h.state.markers).toHaveLength(0)
    expect(h.undo()).toBe(false)
    h.redo()
    h.redo()
    expect(h.state.markers).toHaveLength(2)
    expect(h.redo()).toBe(false)
  })

  it('eine neue Aktion löscht die Wiederholen-Liste', () => {
    const h = new History(createEmptyProject())
    h.execute(marker(1))
    h.undo()
    expect(h.canRedo).toBe(true)
    h.execute(marker(5))
    expect(h.canRedo).toBe(false)
  })

  it('Befehle ohne Wirkung erzeugen keinen Schritt', () => {
    const h = new History(createEmptyProject())
    h.execute(marker(1))
    expect(h.execute(marker(1))).toBe(false) // Marker existiert schon
    h.undo()
    expect(h.canUndo).toBe(false)
  })

  it('fasst schnelle Regler-Änderungen zu einem Schritt zusammen', () => {
    let now = 0
    const h = new History(createEmptyProject(), 300, 1000, () => now)
    const setIn = (t: number): Command => ({ label: 'In-Punkt', run: (p) => setInPoint(p, t), mergeKey: 'in' })
    h.execute(setIn(1))
    now = 300
    h.execute(setIn(2))
    now = 600
    h.execute(setIn(3))
    expect(h.state.inPoint).toBe(3)
    h.undo()
    expect(h.state.inPoint).toBeNull()
    // nach einer Pause entsteht wieder ein eigener Schritt
    h.redo()
    now = 5000
    h.execute(setIn(4))
    h.undo()
    expect(h.state.inPoint).toBe(3)
  })

  it('begrenzt die Anzahl der Schritte', () => {
    const h = new History(createEmptyProject(), 3)
    for (let i = 1; i <= 5; i++) h.execute(marker(i))
    let n = 0
    while (h.undo()) n++
    expect(n).toBe(3)
    expect(h.state.markers).toHaveLength(2)
  })

  it('erkennt ungespeicherte Änderungen', () => {
    const h = new History(createEmptyProject())
    expect(h.isDirty).toBe(false)
    h.execute(marker(1))
    expect(h.isDirty).toBe(true)
    h.markSaved()
    expect(h.isDirty).toBe(false)
    h.undo()
    expect(h.isDirty).toBe(true)
    h.redo()
    expect(h.isDirty).toBe(false)
  })

  it('ungültige Timeline-Aktionen ändern nichts', () => {
    const h = new History(createEmptyProject())
    expect(h.execute({ label: 'x', run: (p) => updateClipAudio(p, 'gibt-es-nicht', { volume: 2 }) })).toBe(false)
  })
})
