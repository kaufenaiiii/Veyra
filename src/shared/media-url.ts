/** Name des eigenen Protokolls, über das die Oberfläche lokale Mediendateien liest. */
export const MEDIA_SCHEME = 'veyra-media'

/** Windows-Pfad → URL, z. B. C:\Videos\a.mp4 → veyra-media://file/C%3A%5CVideos%5Ca.mp4 */
export function mediaUrl(filePath: string): string {
  return `${MEDIA_SCHEME}://file/${encodeURIComponent(filePath)}`
}

/** Umkehrung von mediaUrl (für Tests und den Hauptprozess). */
export function filePathFromMediaUrl(url: string): string {
  const prefix = `${MEDIA_SCHEME}://file/`
  if (!url.startsWith(prefix)) throw new Error(`Keine Medien-URL: ${url}`)
  return decodeURIComponent(url.slice(prefix.length))
}
