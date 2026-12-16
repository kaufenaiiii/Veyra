import { expect, it } from 'vitest'
import { wheelPixels } from './wheel'

it('ignoriert horizontale Gesten und behält die vertikale Richtung bei', () => {
  const gesture = { deltaX: 120, deltaY: 0, deltaMode: 0 }
  expect(wheelPixels(gesture, 800)).toBe(0)
  expect(wheelPixels({ ...gesture, deltaY: -10 }, 800)).toBe(-10)
})

it('rechnet Zeilen und Seiten in vertikale Pixel um', () => {
  expect(wheelPixels({ deltaY: 3, deltaMode: 1 }, 800)).toBe(48)
  expect(wheelPixels({ deltaY: 1, deltaMode: 2 }, 800)).toBe(800)
})
