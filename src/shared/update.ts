/**
 * Updates ohne Internet: `npm.cmd run dist` legt neben das Setup im Ordner `release` die Datei
 * `veyra-update.json`. Das installierte Veyra liest sie (der Ordner wird beim Bauen eingetragen) und
 * bietet „Update“ an, wenn dort ein neueres Setup liegt – erkannt an der Bau-Nummer (Zeitpunkt des Baus).
 */

export const UPDATE_INFO_FILE = 'veyra-update.json'

/** Inhalt von veyra-update.json */
export interface UpdateInfo {
  /** Version des neuen Setups, z. B. "0.7.0" */
  version: string
  /** Bau-Nummer (ms seit 1970, beim Bauen festgelegt) – größer = neuer */
  buildId: number
  /** Dateiname des Setups im selben Ordner */
  file: string
  /** SHA-512 des Setups (hex) – vor dem Start geprüft */
  sha512: string
  /** Größe in Bytes */
  size: number
}

/** Was die Oberfläche über Updates weiß */
export interface UpdateState {
  /** none = aktuell oder keine Update-Quelle; available = Knopf zeigen; installing = wird beim Schließen installiert */
  status: 'none' | 'available' | 'installing'
  /** Version dieses Programms */
  current: string
  /** Version des Updates (bei available/installing) */
  version?: string
  /** Nur im installierten Veyra gibt es Updates (nicht beim Starten aus dem Entwicklungsordner) */
  supported: boolean
  /** Öffentlicher Build: keine lokale Update-Quelle, neue Versionen gibt es auf GitHub */
  publicBuild?: boolean
  /** Gerade erfolgreich aktualisiert auf diese Version (wird einmal gemeldet) */
  justUpdated?: string
  /** Das letzte Update hat nicht geklappt (wird einmal gemeldet) */
  failed?: boolean
}

/** Liest veyra-update.json; null, wenn etwas fehlt oder nicht passt. */
export function parseUpdateInfo(text: string): UpdateInfo | null {
  let d: unknown
  try {
    d = JSON.parse(text)
  } catch {
    return null
  }
  if (!d || typeof d !== 'object') return null
  const o = d as Record<string, unknown>
  const { version, buildId, file, sha512, size } = o
  if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) return null
  if (typeof buildId !== 'number' || !Number.isFinite(buildId) || buildId <= 0) return null
  // nur ein Dateiname im selben Ordner – kein Pfad, nur .exe
  if (typeof file !== 'string' || !/^[\w.\- ]+\.exe$/i.test(file) || file.includes('..')) return null
  if (typeof sha512 !== 'string' || !/^[0-9a-f]{128}$/.test(sha512)) return null
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) return null
  return { version, buildId, file, sha512, size }
}

/** Gibt es ein neueres Setup? (ownBuildId 0 = Entwicklungsversion → nie) */
export function isUpdateNewer(info: UpdateInfo | null, ownBuildId: number): boolean {
  return !!info && ownBuildId > 0 && info.buildId > ownBuildId
}

/** Argumente für das Setup: still, nur für diesen Benutzer, als Update, danach Veyra wieder starten */
export const SILENT_INSTALL_ARGS = ['--updated', '/S', '/currentuser', '--force-run'] as const
