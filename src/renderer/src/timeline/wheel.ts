/** Nur die senkrechte Radbewegung verwenden, auch bei diagonalen Gesten. */
export function wheelPixels(e: Pick<WheelEvent, 'deltaY' | 'deltaMode'>, page: number): number {
  return e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? page : 1)
}
