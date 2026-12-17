import { AudioLines, EyeOff, RotateCcw } from 'lucide-react'
import { Section } from '../ui/Section'
import { clipBeats } from '@shared/project/beats'
import { getMedia } from '@shared/project/timeline'
import type { MediaClip } from '@shared/project/types'
import { findBeats, hideBeats, useBeats } from './beats-store'
import { useEditor } from './store'
import { t } from '../i18n'

/** Abschnitt „Beats“ in den Eigenschaften eines Video-/Ton-Clips. */
export function BeatsPanel({ clip }: { clip: MediaClip }): React.JSX.Element | null {
  const project = useEditor((s) => s.project)
  const jobs = useEditor((s) => s.jobs)
  const media = getMedia(project, clip.mediaId)
  const e = useBeats((s) => (media ? s.byPath[media.path] : undefined))
  if (!media?.hasAudio) return null
  const job = jobs.find((j) => j.key === `beats:${media.path}` && (j.state === 'running' || j.state === 'queued'))
  const running = e?.status === 'running' || e?.status === 'checking' || !!job
  const r = e?.status === 'done' ? e.result : undefined
  const here = r ? clipBeats(clip, r) : []
  const btn = 'flex items-center gap-1.5 rounded-control border border-border px-2 py-1 text-xs hover:bg-border disabled:opacity-40'

  let body: React.JSX.Element
  if (running) {
    body = (
      <p className="text-xs text-muted" data-beats-status="running">
        {t('Beats werden gesucht …')} {job ? `${Math.round(job.progress * 100)} %` : ''}
      </p>
    )
  } else if (clip.beats && r) {
    body = (
      <div className="space-y-1.5" data-beats-status="shown">
        <p className="text-xs" data-beats-info>
          {here.length ? (
            <>
              <span className="font-medium">{r.tempo ? `${Math.round(r.tempo)} BPM` : ''}</span> · {t('{n} Beats auf diesem Clip', { n: here.length })}
            </>
          ) : (
            t('Keine Beats gefunden – kein gleichmäßiger Takt erkannt.')
          )}
        </p>
        {here.length > 0 && <p className="text-xs text-muted">{t('Striche auf dem Clip, lange Striche = Taktanfang. Clips rasten an den Beats ein (Magnet), ↑/↓ springt von Beat zu Beat.')}</p>}
        <button type="button" data-action="beats-hide" className={btn} onClick={() => hideBeats(clip.id)}>
          <EyeOff size={12} /> {t('Ausblenden')}
        </button>
      </div>
    )
  } else {
    body = (
      <div className="space-y-1.5" data-beats-status={e?.status ?? 'none'}>
        {e?.status === 'error' && <p className="text-xs text-danger">{e.error === 'abgebrochen' ? t('Abgebrochen.') : t('Fehler: {error}', { error: e.error ?? '' })}</p>}
        <button type="button" data-action="beats-find" className={btn} onClick={() => findBeats(clip.id)}>
          {e?.status === 'error' ? <RotateCcw size={12} /> : <AudioLines size={12} />}
          {r ? t('Beats zeigen') : e?.status === 'error' ? t('Nochmal versuchen') : t('Beats finden')}
        </button>
      </div>
    )
  }
  return (
    <Section
      id="beats"
      title={t('Beats')}
      icon={<AudioLines size={15} />}
      info={t('Findet den Takt der Musik. Danach rasten Clips an den Beats ein (Magnet), ↑/↓ springt von Beat zu Beat.')}
      data={{ 'data-beats-panel': '' }}
    >
      {body}
    </Section>
  )
}
