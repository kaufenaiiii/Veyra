import { BASIC_CAPS, type ExportCaps, type VideoCodecId } from '@shared/export'

/**
 * Was können Grafikkarte und Prozessor dieses PCs beim Export? Fragt die Video- und Ton-Encoder
 * von Chromium (WebCodecs) – dieselben, die der Export benutzt. Kein echtes Kodieren, dauert
 * Millisekunden; das Ergebnis gilt für die ganze Sitzung.
 */
const PROBE: Record<VideoCodecId, string> = {
  h264: 'avc1.640028',
  h265: 'hvc1.1.6.L123.B0',
  av1: 'av01.0.08M.08',
  vp9: 'vp09.00.40.08'
}

let cached: Promise<ExportCaps> | null = null

async function videoOk(codec: string, hw: HardwareAcceleration): Promise<boolean> {
  try {
    const r = await VideoEncoder.isConfigSupported({ codec, width: 1920, height: 1080, bitrate: 10_000_000, framerate: 30, hardwareAcceleration: hw })
    return r.supported === true
  } catch {
    return false
  }
}

async function audioOk(codec: string, kbps: number): Promise<boolean> {
  try {
    const r = await AudioEncoder.isConfigSupported({ codec, sampleRate: 48000, numberOfChannels: 2, bitrate: kbps * 1000 })
    return r.supported === true
  } catch {
    return false
  }
}

async function probe(): Promise<ExportCaps> {
  if (typeof VideoEncoder === 'undefined') return BASIC_CAPS
  const video = { ...BASIC_CAPS.video }
  for (const id of Object.keys(PROBE) as VideoCodecId[]) {
    const [gpu, cpu] = await Promise.all([videoOk(PROBE[id], 'prefer-hardware'), videoOk(PROBE[id], 'prefer-software')])
    video[id] = { gpu, cpu }
  }
  let aacMaxKbps = 0
  for (const k of [128, 160, 192, 256, 320]) if (await audioOk('mp4a.40.2', k)) aacMaxKbps = k
  const caps: ExportCaps = { video, aac: aacMaxKbps > 0, aacMaxKbps: aacMaxKbps || 192, opus: await audioOk('opus', 192) }
  const yes = (id: VideoCodecId): string => [video[id].gpu && 'Grafikkarte', video[id].cpu && 'Prozessor'].filter(Boolean).join('+') || 'nein'
  window.veyra.log('info', `Export-Technik: H.264 ${yes('h264')}, H.265 ${yes('h265')}, AV1 ${yes('av1')}, VP9 ${yes('vp9')}; AAC bis ${caps.aacMaxKbps} kbit/s, Opus ${caps.opus ? 'ja' : 'nein'}`)
  return caps
}

export function exportCaps(): Promise<ExportCaps> {
  cached ??= probe().catch(() => BASIC_CAPS)
  return cached
}
