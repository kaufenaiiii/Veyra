import { describe, expect, it } from 'vitest'
import { streamRotation } from './rotation'

describe('streamRotation', () => {
  it('liest die Display Matrix (auch negativ)', () => {
    expect(streamRotation({ side_data_list: [{}, { rotation: 90 }] })).toBe(90)
    expect(streamRotation({ side_data_list: [{ rotation: -90 }] })).toBe(270)
    expect(streamRotation({ side_data_list: [{ rotation: -180 }] })).toBe(180)
  })
  it('ältere Dateien: Schlagwort rotate; ohne Angabe 0', () => {
    expect(streamRotation({ tags: { rotate: '270' } })).toBe(270)
    expect(streamRotation({})).toBe(0)
    expect(streamRotation({ tags: { rotate: 'quatsch' } })).toBe(0)
  })
})
