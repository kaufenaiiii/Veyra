import { useEffect, useMemo, useState } from 'react'
import { AudioLines, X } from 'lucide-react'
import { DEFAULT_SILENCE, findSilences, timelineEnvelope, totalLength, type PeakSource } from '@shared/project/silence'
import { getMedia, projectDuration, removeTimeRanges } from '@shared/project/timeline'
import { formatTimecode } from '@shared/time'
import { closeSilenceTool, useSilenceTool } from './silence-tool'
import { Slider } from './Slider'
import { useEditor } from './store'
import { toast } from './toast'
import { loadWaveform, getWaveform } from './waveforms'
import { CheckTile } from '../ui/CheckTile'
import { t, tn } from '../i18n'

const PPS = 100

/**
 * Werkzeug „Stille entfernen“: Pausen aus den Tonwellen finden (sofort, auch bei Stunden),
 * live in der Timeline markieren und per Klick über alle Spuren herausschneiden.
 */
export function SilencePanel(): React.JSX.Element {
  const project = useEditor((s) => s.project)
  const mediaCache = useEditor((s) => s.mediaCache)
  const { settings, onlyRange, ranges, missing } = useSilenceTool()
  const [loaded, setLoaded] = useState(0)
  const fps = project.settings.fps
  const hasRange = project.inPoint !== null || project.outPoint !== null
  const total = projectDuration(project)
  const start = onlyRange ? (project.inPoint ?? 0) : 0
  const end = onlyRange ? Math.min(total, project.outPoint ?? total) : total

  // Tonwellen aller hörbaren Medien laden
  useEffect(() => {
    for (const m of project.media) {
      const file = mediaCache[m.path]?.waveform
      if (m.hasAudio && file) void loadWaveform(file).then(() => setLoaded((n) => n + 1))
    }
  }, [project.media, mediaCache])

  // Lautstärke-Kurve der Timeline (ändert sich nur, wenn sich das Projekt ändert)
  const envelope = useMemo(() => {
    const peaksFor = (mediaId: string): PeakSource | null => {
      const m = getMedia(project, mediaId)
      const file = m ? mediaCache[m.path]?.waveform : null
      return file ? getWaveform(file) : null
    }
    return timelineEnvelope(project, peaksFor, start, end, PPS)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project, mediaCache, loaded, start, end])

  // Pausen finden (läuft bei jeder Regler-Bewegung, ist aber schnell)
  useEffect(() => {
    useSilenceTool.setState({ ranges: findSilences(envelope.env, PPS, start, settings), missing: envelope.missing })
  }, [envelope, settings, start])

  const set = (patch: Partial<typeof settings>): void => useSilenceTool.setState({ settings: { ...settings, ...patch } })
  const removed = totalLength(ranges)

  function apply(): void {
    if (!ranges.length) return
    const cuts = ranges
    const before = projectDuration(useEditor.getState().project)
    useEditor.getState().exec({ label: t('Stille entfernen ({n} Pausen)', { n: cuts.length }), run: (p) => removeTimeRanges(p, cuts) })
    useEditor.getState().select([])
    const after = projectDuration(useEditor.getState().project)
    closeSilenceTool()
    toast(`${t('{n} Pausen entfernt – {time} kürzer.', { n: cuts.length, time: formatTimecode(before - after, fps) })} ${t('Rückgängig mit Strg+Z.')}`)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 font-medium">
        <AudioLines size={16} className="text-accent" /> {t('Stille entfernen')}
        <button className="ml-auto rounded-control p-1 text-muted hover:bg-border" onClick={closeSilenceTool} title={t('Schließen')}>
          <X size={16} />
        </button>
      </div>
      <p className="text-xs text-muted">{t('Rot markiert = wird herausgeschnitten, auf allen Spuren gleichzeitig (bleibt synchron). Gesperrte Spuren bleiben unverändert.')}</p>

      <Slider
        label={t('Schwellwert')}
        value={settings.thresholdDb}
        min={-70}
        max={-10}
        step={1}
        unit="dB"
        resetTo={DEFAULT_SILENCE.thresholdDb}
        hint={t('Alles, was leiser ist, gilt als Stille. Höher = mehr wird entfernt.')}
        onChange={(v) => set({ thresholdDb: v })}
      />
      <Slider
        label={t('Mindestlänge')}
        value={settings.minDuration}
        min={0.2}
        max={5}
        step={0.1}
        unit="s"
        resetTo={DEFAULT_SILENCE.minDuration}
        hint={t('Nur Pausen, die mindestens so lang sind.')}
        onChange={(v) => set({ minDuration: v })}
      />
      <Slider
        label={t('Puffer')}
        value={settings.padding}
        min={0}
        max={1}
        step={0.05}
        digits={2}
        unit="s"
        resetTo={DEFAULT_SILENCE.padding}
        hint={t('So viel Pause bleibt vor und nach dem Gesprochenen stehen, damit nichts abgehackt klingt.')}
        onChange={(v) => set({ padding: v })}
      />

      <CheckTile
        size="sm"
        disabled={!hasRange}
        on={onlyRange && hasRange}
        onChange={(on) => useSilenceTool.setState({ onlyRange: on })}
        label={t('Nur im In/Out-Bereich')}
        hint={hasRange ? undefined : t('Erst einen In- und Out-Punkt setzen')}
      />

      <div className="rounded-control bg-surface-2 p-2 text-xs">
        {total <= 0 ? (
          <span className="text-muted">{t('Die Timeline ist leer.')}</span>
        ) : (
          <>
            <div>
              {tn('{n} Pausen gefunden, zusammen {time}', { n: <b>{ranges.length}</b>, time: <b className="font-mono">{formatTimecode(removed, fps)}</b> })}
            </div>
            <div className="text-muted">
              Neue Länge: <span className="font-mono">{formatTimecode(Math.max(0, total - removed), fps)}</span>
            </div>
          </>
        )}
        {missing.length > 0 && <div className="mt-1 text-danger">{t('Tonwelle wird noch berechnet: {list} – diese Stellen werden noch nicht geprüft.', { list: missing.join(', ') })}</div>}
      </div>

      {/* bleibt unten sichtbar, auch wenn das Panel scrollt */}
      <div className="sticky -bottom-3 -mx-3 flex gap-2 border-t border-border bg-surface px-3 pt-2 pb-3">
        <button onClick={closeSilenceTool} className="flex-1 rounded-control px-3 py-1.5 text-sm text-muted hover:bg-border">
          {t('Abbrechen')}
        </button>
        <button
          onClick={apply}
          disabled={!ranges.length}
          className="flex-1 rounded-control bg-accent px-3 py-1.5 text-sm text-white hover:bg-accent-hover disabled:opacity-40"
        >
          {t('Anwenden')}
        </button>
      </div>
    </div>
  )
}
