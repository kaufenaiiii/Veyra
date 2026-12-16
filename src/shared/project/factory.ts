import { DEFAULT_TRANSFORM, FORMAT_PRESETS, PROJECT_VERSION, type MediaClip, type MediaItem, type Project, type Track, type TrackKind } from './types'
import { t } from '../i18n'

export function newId(): string {
  return globalThis.crypto.randomUUID()
}

/** Leeres Projekt: 16:9, 60 fps, je zwei Video- und Tonspuren. */
export function createEmptyProject(name = t('Unbenanntes Projekt')): Project {
  return {
    version: PROJECT_VERSION,
    id: newId(),
    name,
    settings: {
      ...FORMAT_PRESETS['16:9'],
      fps: 60,
      sampleRate: 48000,
      autoCloseGaps: true,
      snapping: true
    },
    media: [],
    tracks: [createTrack('video', 'Video 2'), createTrack('video', 'Video 1'), createTrack('audio', 'Ton 1'), createTrack('audio', 'Ton 2')],
    clips: [],
    markers: [],
    inPoint: null,
    outPoint: null
  }
}

export function createTrack(kind: TrackKind, name: string): Track {
  return { id: newId(), kind, name, muted: false, locked: false, hidden: false }
}

/** Neuer Clip aus einem Medium. Bilder bekommen standardmäßig 5 Sekunden. */
export function createClip(media: MediaItem, trackId: string, start: number): MediaClip {
  return {
    type: 'media',
    id: newId(),
    trackId,
    mediaId: media.id,
    start,
    duration: media.kind === 'image' || media.duration <= 0 ? 5 : media.duration,
    sourceIn: 0,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
    transform: { ...DEFAULT_TRANSFORM },
    effects: []
  }
}
