/**
 * Zwei Update-Quellen:
 * - Eigene Entwicklung: `npm.cmd run dist` legt neben das Setup im Ordner `release` die Datei
 *   `veyra-update.json`. Das installierte Veyra liest sie (der Ordner wird beim Bauen eingetragen) und
 *   bietet „Update“ an, wenn dort ein neueres Setup liegt – erkannt an der Bau-Nummer (Zeitpunkt des Baus).
 * - Veröffentlichte Version (`npm.cmd run dist:public`): Veyra fragt GitHub nach dem neuesten Release
 *   (GITHUB_REPO in app-info.ts) und vergleicht die Versionsnummer.
 */
import { GITHUB_REPO } from './app-info'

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
  /** none = aktuell oder keine Update-Quelle; available = Knopf zeigen; downloading = Setup wird geladen;
   *  installing = wird beim Schließen installiert */
  status: 'none' | 'available' | 'downloading' | 'installing'
  /** Fortschritt beim Herunterladen (0…1) */
  progress?: number
  /** Woher das Update kommt: eigener Bau-Ordner oder GitHub */
  source?: 'local' | 'github'
  /** true = Version ohne Installation (ZIP): kein Setup starten, sondern die Download-Seite öffnen */
  manual?: boolean
  /** Letzte Update-Suche bei GitHub ging nicht (z. B. kein Internet) */
  offline?: boolean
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

// ---------------------------------------------------------------- Updates über GitHub (veröffentlichte Version)

/** Neueste Version auf GitHub, nur aus geprüften Angaben */
export interface GithubUpdate {
  version: string
  /** Name der Setup-Datei, z. B. Veyra-Setup-1.2.5.exe */
  file: string
  /** Direkter Download (nur aus GITHUB_REPO) */
  url: string
  /** SHA-256 der Datei (hex), von GitHub berechnet – vor dem Start geprüft */
  sha256: string
  size: number
  /** Seite des Releases (für die Version ohne Installation) */
  page: string
}

export const GITHUB_LATEST_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`
const DOWNLOAD_PREFIX = `https://github.com/${GITHUB_REPO}/releases/download/`
const PAGE_PREFIX = `https://github.com/${GITHUB_REPO}/releases/`

const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,4}$/

/** Vergleicht x.y.z: >0, wenn a neuer ist als b */
export function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) - (pb[i] ?? 0)
  return 0
}

/**
 * Liest die Antwort von GITHUB_LATEST_URL. null, wenn etwas fehlt oder nicht passt: kein Entwurf,
 * keine Vorabversion, Tag „v1.2.3“, genau ein passendes Setup „Veyra-Setup-1.2.3.exe“ aus diesem
 * Repository mit SHA-256-Angabe.
 */
export function parseGithubRelease(json: unknown): GithubUpdate | null {
  if (!json || typeof json !== 'object') return null
  const r = json as Record<string, unknown>
  if (r['draft'] !== false || r['prerelease'] !== false) return null
  const tag = r['tag_name']
  if (typeof tag !== 'string') return null
  const version = tag.replace(/^v/, '')
  if (!VERSION.test(version)) return null
  const page = r['html_url']
  if (typeof page !== 'string' || !page.startsWith(PAGE_PREFIX)) return null
  const assets = Array.isArray(r['assets']) ? (r['assets'] as Record<string, unknown>[]) : []
  const file = `Veyra-Setup-${version}.exe`
  const setup = assets.filter((a) => a && a['name'] === file)
  if (setup.length !== 1) return null
  const a = setup[0]!
  const url = a['browser_download_url']
  const digest = a['digest']
  const size = a['size']
  if (typeof url !== 'string' || url !== `${DOWNLOAD_PREFIX}${encodeURIComponent(tag)}/${file}`) return null
  if (typeof digest !== 'string' || !/^sha256:[0-9a-f]{64}$/.test(digest)) return null
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0 || size > 2 ** 31) return null
  return { version, file, url, sha256: digest.slice(7), size, page }
}

/** Ist die GitHub-Version neuer als diese? */
export function isGithubUpdateNewer(info: GithubUpdate | null, current: string): boolean {
  return !!info && VERSION.test(current) && compareVersions(info.version, current) > 0
}
