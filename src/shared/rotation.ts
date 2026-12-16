/**
 * Dreh-Angabe eines Videos in Grad, 0…359 (Handy-Videos: oft 90 oder 270). Neuere Dateien haben
 * sie als „Display Matrix“ (ffprobe: `side_data_list[].rotation`), ältere als Schlagwort `rotate`.
 */
export function streamRotation(s: { side_data_list?: { rotation?: number }[]; tags?: { rotate?: string } }): number {
  const r = s.side_data_list?.find((d) => typeof d.rotation === 'number')?.rotation ?? Number(s.tags?.rotate ?? 0)
  return Number.isFinite(r) ? ((Math.round(r) % 360) + 360) % 360 : 0
}
