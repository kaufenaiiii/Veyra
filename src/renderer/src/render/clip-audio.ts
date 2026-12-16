import type { AudioBufferSink } from 'mediabunny'
import { STRETCH_FRAME, STRETCH_SEEK, stretchStart, TimeStretcher, type StretchBlock } from '@shared/audio/time-stretch'
import { isRetimed, maxSpeedOf, sourceAt, sourceLength, timelineAt } from '@shared/project/speed'
import { clipEnd } from '@shared/project/timeline'
import type { MediaClip } from '@shared/project/types'

/**
 * Ton eines Clips als Folge von Puffern auf der Timeline – EINE Quelle für Wiedergabe und Export.
 * - Geschwindigkeit 1: die dekodierten Puffer der Datei, unverändert.
 * - Sonst: durch die Zeitdehnung (gleiche Tonhöhe, kein Mickey-Mouse-Effekt); jeder Puffer ist
 *   schon auf Timeline-Tempo, wird also immer mit playbackRate 1 abgespielt.
 */

export interface TimelineAudio {
  buffer: AudioBuffer
  /** Timeline-Zeit des ersten Samples */
  tl: number
}

/** Rechenzeit der Zeitdehnung (für Selbsttest und Log). */
export const stretchStats = { ms: 0, seconds: 0 }

function toAudioBuffer(b: StretchBlock, sampleRate: number): AudioBuffer {
  const buf = new AudioBuffer({ length: b.data[0].length, numberOfChannels: b.data.length, sampleRate })
  b.data.forEach((d, c) => buf.copyToChannel(d, c))
  return buf
}

/** Ton ab Timeline-Zeit `from` bis zum Clip-Ende. */
export async function* clipAudio(sink: AudioBufferSink, clip: MediaClip, from: number): AsyncGenerator<TimelineAudio, void, unknown> {
  const srcEnd = clip.sourceIn + sourceLength(clip)
  if (!isRetimed(clip)) {
    for await (const wb of sink.buffers(Math.max(0, sourceAt(clip, from) - 0.05), srcEnd)) yield { buffer: wb.buffer, tl: timelineAt(clip, wb.timestamp) }
    return
  }
  // Etwas mehr Quelle vorn und hinten: Stücke und Suchfenster reichen über den Zeitpunkt hinaus
  const margin = (STRETCH_FRAME * 2 + STRETCH_SEEK) * maxSpeedOf(clip) + 0.05
  const end = clipEnd(clip)
  let st: TimeStretcher | null = null
  let sr = 48000
  for await (const wb of sink.buffers(Math.max(0, sourceAt(clip, from) - margin), srcEnd + margin)) {
    const t0 = performance.now()
    const buf = wb.buffer
    if (!st) {
      sr = buf.sampleRate
      st = new TimeStretcher({ sampleRate: sr, channels: buf.numberOfChannels, map: (t) => sourceAt(clip, t), outStart: stretchStart(clip.start, from, sr) })
    }
    st.push(
      Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c)),
      wb.timestamp
    )
    const blocks = st.pull(4096)
    stretchStats.ms += performance.now() - t0
    for (const b of blocks) {
      stretchStats.seconds += b.data[0].length / sr
      if (b.time >= end) return
      yield { buffer: toAudioBuffer(b, sr), tl: b.time }
    }
  }
  if (st) for (const b of st.finish()) if (b.time < end) yield { buffer: toAudioBuffer(b, sr), tl: b.time }
}
