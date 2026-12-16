import { useMemo } from 'react'
import { Music2, Rows3, Scissors, X } from 'lucide-react'
import { arrangeOnBeats, cutsToBeats, type BeatsPer } from '@shared/project/beat-sync'
import { getClip, getMedia } from '@shared/project/timeline'
import { formatClock } from '@shared/time'
import { closeBeatTool, useBeatTool } from './beat-tool'
import { shownBeatMarks, useBeats } from './beats-store'
import { useEditor } from './store'
import { toast } from './toast'
import { t, tn } from '../i18n'

const PER: BeatsPer[] = [1, 2, 4]
const beatsWord = (n: number): string => (n === 1 ? t('1 Beat') : t('{n} Beats', { n }))

/**
 * Werkzeug „Auf den Beat“: Schnitte auf den nächsten Beat schieben und ausgewählte Clips im Takt
 * aneinanderreihen. Zeigt vorher, was passieren wird; jede Aktion ist ein Rückgängig-Schritt.
 */
export function BeatSyncPanel(): React.JSX.Element {
  const project = useEditor((s) => s.project)
  const selection = useEditor((s) => s.selection)
  const byPath = useBeats((s) => s.byPath)
  const per = useBeatTool((s) => s.per)

  // eslint-disable-next-line react-hooks/exhaustive-deps -- byPath: neu rechnen, wenn Beats fertig werden
  const marks = useMemo(() => shownBeatMarks(project), [project, byPath])
  // die Musik selbst zählt nicht als Auswahl (sie war meist noch vom „Beats finden“ gewählt)
  const picked = useMemo(
    () => selection.filter((id) => {
      const c = getClip(project, id)
      return !!c && !(c.type === 'media' && c.beats)
    }),
    [project, selection]
  )
  const cuts = useMemo(() => cutsToBeats(project, marks, picked.length ? picked : null), [project, marks, picked])
  const arranged = useMemo(() => arrangeOnBeats(project, marks, picked, per), [project, marks, picked, per])

  const sources = project.clips.filter((c) => c.type === 'media' && c.beats)
  const searching = sources.some((c) => {
    const m = c.type === 'media' ? getMedia(project, c.mediaId) : undefined
    const st = m ? byPath[m.path]?.status : undefined
    return st === undefined || st === 'checking' || st === 'running'
  })

  function applyCuts(): void {
    const ids = picked.length ? picked : null
    let r = cuts
    useEditor.getState().exec({ label: t('Schnitte auf den Beat'), run: (p) => (r = cutsToBeats(p, marks, ids)).project })
    const rest = r.noBeat + r.blocked
    const moved = r.moved === 1 ? t('1 Schnitt auf den Beat geschoben') : t('{n} Schnitte auf den Beat geschoben', { n: r.moved })
    const kept = rest ? (rest === 1 ? t(', 1 blieb unverändert') : t(', {n} blieben unverändert', { n: rest })) : ''
    toast(`${moved}${kept}. ${t('Rückgängig mit Strg+Z.')}`)
  }

  function applyArrange(): void {
    let r = arranged
    useEditor.getState().exec({ label: t('Clips im Takt (je {beats})', { beats: beatsWord(per) }), run: (p) => (r = arrangeOnBeats(p, marks, picked, per)).project })
    const n = r.full + r.fewer + r.own
    const notes = [r.fewer ? t('{n} mit weniger Beats', { n: r.fewer }) : '', r.own ? t('{n} mit eigener Länge', { n: r.own }) : ''].filter(Boolean).join(', ')
    toast(`${t('{n} Clips im Takt angeordnet (je {beats})', { n, beats: beatsWord(per) })}${notes ? ` – ${notes}` : ''}. ${t('Rückgängig mit Strg+Z.')}`)
  }

  const btn = 'flex w-full items-center justify-center gap-1.5 rounded-control bg-accent px-3 py-1.5 text-sm text-white hover:bg-accent-hover disabled:opacity-40'
  const cutTotal = cuts.moved + cuts.onBeat + cuts.noBeat + cuts.blocked
  const arrangedCount = arranged.full + arranged.fewer + arranged.own

  return (
    <div className="space-y-4" data-beat-tool>
      <div className="flex items-center gap-2 font-medium">
        <Music2 size={16} className="text-accent" /> {t('Auf den Beat')}
        <button className="ml-auto rounded-control p-1 text-muted hover:bg-border" onClick={closeBeatTool} title={t('Schließen')}>
          <X size={16} />
        </button>
      </div>

      {marks.length === 0 ? (
        <p className="rounded-control bg-surface-2 p-2 text-xs" data-beat-tool-empty>
          {searching && sources.length
            ? t('Beats werden noch gesucht …')
            : t('Noch keine Beats: Musik-Clip anklicken → rechts bei „Beats“ auf „Beats finden“ klicken. Dann hierher zurück.')}
        </p>
      ) : (
        <p className="text-xs text-muted">
          {sources.length === 1 ? t('{n} Beats aus dem Musik-Clip.', { n: marks.length }) : t('{n} Beats aus {m} Musik-Clips.', { n: marks.length, m: sources.length })}{' '}
          {t('Die Musik selbst bleibt immer, wo sie ist.')}
        </p>
      )}

      <div className="space-y-2 border-t border-border pt-3">
        <div className="flex items-center gap-1.5 font-medium">
          <Scissors size={14} /> {t('Schnitte auf den Beat')}
        </div>
        <p className="text-xs text-muted">
          {t('Jeder Schnitt rutscht auf den nächsten Beat: Der Clip davor wird etwas länger oder kürzer, der danach genauso – alles andere bleibt, wo es ist.')}
        </p>
        <p className="text-xs">
          {picked.length ? t('Gilt für die Schnitte an {n} ausgewählten Clips.', { n: picked.length }) : t('Gilt für alle Schnitte auf den Videospuren (oder vorher Clips auswählen).')}
        </p>
        {marks.length > 0 && (
          <p className="rounded-control bg-surface-2 p-2 text-xs" data-beat-cuts-info>
            {cutTotal === 0 ? (
              t('Keine Schnitte gefunden – Clips müssen direkt aneinanderstoßen.')
            ) : (
              <>
                {tn('{moved} werden verschoben · {n} liegen schon auf dem Beat', { moved: <b>{cuts.moved}</b>, n: cuts.onBeat })}
                {cuts.noBeat > 0 && ` · ${t('{n} ohne Beat in der Nähe', { n: cuts.noBeat })}`}
                {cuts.blocked > 0 && ` · ${t('{n} gehen nicht (zu wenig Material)', { n: cuts.blocked })}`}
              </>
            )}
          </p>
        )}
        <button type="button" data-action="beat-cuts" className={btn} disabled={!cuts.moved} onClick={applyCuts}>
          <Scissors size={14} /> {t('Schnitte verschieben')}
        </button>
      </div>

      <div className="space-y-2 border-t border-border pt-3">
        <div className="flex items-center gap-1.5 font-medium">
          <Rows3 size={14} /> {t('Clips im Takt aneinanderreihen')}
        </div>
        <p className="text-xs text-muted">
          {t('Die ausgewählten Clips werden ab dem Beat beim ersten Clip lückenlos hintereinandergelegt, jeder so viele Beats lang. Bei 2 und 4 Beats beginnt die Reihe auf einem Taktanfang. Jeder Clip zeigt weiter seinen Anfang.')}
        </p>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span>{t('Jeder Clip')}</span>
          <div className="flex overflow-hidden rounded-control border border-border text-[11px]">
            {PER.map((n) => (
              <button
                key={n}
                type="button"
                data-beats-per={n}
                aria-pressed={per === n}
                onClick={() => useBeatTool.setState({ per: n })}
                className={`px-2 py-0.5 ${per === n ? 'bg-accent text-white' : 'text-muted hover:bg-border hover:text-text'}`}
              >
                {beatsWord(n)}
              </button>
            ))}
          </div>
        </div>
        {!picked.length ? (
          <p className="text-xs text-muted">{t('Zuerst Clips auswählen: Strg+Klick auf mehrere Clips oder einen Rahmen um sie ziehen.')}</p>
        ) : (
          marks.length > 0 && (
            <p className="rounded-control bg-surface-2 p-2 text-xs" data-beat-arrange-info>
              {arrangedCount === 0 ? (
                t('Für diese Clips gibt es keinen passenden Beat (oder sie liegen auf gesperrten Spuren).')
              ) : (
                <>
                  {tn('{n} Clips, von {from} bis {to}', {
                    n: <b>{arrangedCount}</b>,
                    from: <span className="font-mono">{formatClock(arranged.from)}</span>,
                    to: <span className="font-mono">{formatClock(arranged.to)}</span>
                  })}
                  {arranged.fewer > 0 && ` · ${t('{n} mit weniger Beats (zu wenig Material oder Musik zu Ende)', { n: arranged.fewer })}`}
                  {arranged.own > 0 && ` · ${t('{n} behalten ihre Länge (kürzer als ein Beat oder nach der Musik)', { n: arranged.own })}`}
                </>
              )}
            </p>
          )
        )}
        <button type="button" data-action="beat-arrange" className={btn} disabled={!picked.length || arranged.project === project} onClick={applyArrange}>
          <Rows3 size={14} /> {t('Im Takt anordnen')}
        </button>
      </div>
    </div>
  )
}
