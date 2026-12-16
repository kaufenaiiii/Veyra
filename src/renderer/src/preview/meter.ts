/** Sample-Spitzen in dBFS. Der Balken fällt um 30 dB/s und reagiert sofort auf laute Signale. */
export function peakDb(samples: Float32Array): number {
  let peak = 0
  for (let i = 0; i < samples.length; i++) peak = Math.max(peak, Math.abs(samples[i]))
  return Math.max(-60, 20 * Math.log10(peak))
}

export function meterLevel(previous: number, peak: number, elapsedMs: number): number {
  return Math.max(-60, Math.min(0, peak), previous - 0.03 * elapsedMs)
}

/** Abzweig am Summensignal. Lautsprechermischung kopiert Mono auf beide Kanäle. */
export function connectMeter(master: GainNode) {
  const ctx = master.context
  const stereo = ctx.createGain()
  stereo.channelCount = 2
  stereo.channelCountMode = 'explicit'
  stereo.channelInterpretation = 'speakers'
  const split = ctx.createChannelSplitter(2)
  master.connect(stereo).connect(split)
  const channels = [0, 1].map((index) => {
    const analyser = ctx.createAnalyser()
    analyser.fftSize = 2048
    split.connect(analyser, index)
    const samples = new Float32Array(analyser.fftSize)
    return () => {
      analyser.getFloatTimeDomainData(samples)
      return peakDb(samples)
    }
  })
  return {
    channels,
    disconnect() {
      master.disconnect(stereo)
      stereo.disconnect()
      split.disconnect()
    }
  }
}
