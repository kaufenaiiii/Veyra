import { useMemo } from 'react'
import { Music2, Rows3, Scissors, X } from 'lucide-react'
import { arrangeOnBeats, cutsToBeats, type BeatsPer } from '@shared/project/beat-sync'
import { getClip, getMedia } from '@shared/project/timeline'
import { formatClock } from '@shared/time'
import { closeBeatTool, useBeatTool } from './beat-tool'
import { shownBeatMarks, useBeats } from './beats-store'
import { useEditor } from './store'
import { toast } from './toast'

const PER: BeatsPer[] = [1, 2, 4]
const beatsWord = (n: number): string => (n === 1 ? '1 Beat' : `${n} Beats`)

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
    useEditor.getState().exec({ label: 'Schnitte auf den Beat', run: (p) => (r = cutsToBeats(p, marks, ids)).project })
    const rest = r.noBeat + r.blocked
    toast(`${r.moved} ${r.moved === 1 ? 'Schnitt' : 'Schnitte'} auf den Beat geschoben${rest ? `, ${rest} ${rest === 1 ? 'blieb' : 'blieben'} unverändert` : ''}. Rückgängig mit Strg+Z.`)
  }

  function applyArrange(): void {
    let r = arranged
    useEditor.getState().exec({ label: `Clips im Takt (je ${beatsWord(per)})`, run: (p) => (r = arrangeOnBeats(p, marks, picked, per)).project })
    const n = r.full + r.fewer + r.own
    const notes = [r.fewer ? `${r.fewer} mit weniger Beats` : '', r.own ? `${r.own} mit eigener Länge` : ''].filter(Boolean).join(', ')
    toast(`${n} Clips im Takt angeordnet (je ${beatsWord(per)})${notes ? ` – ${notes}` : ''}. Rückgängig mit Strg+Z.`)
  }

  const btn = 'flex w-full items-center justify-center gap-1.5 rounded-control bg-accent px-3 py-1.5 text-sm text-white hover:bg-accent-hover disabled:opacity-40'
  const cutTotal = cuts.moved + cuts.onBeat + cuts.noBeat + cuts.blocked
  const arrangedCount = arranged.full + arranged.fewer + arranged.own

  return (
    <div className="space-y-4" data-beat-tool>
      <div className="flex items-center gap-2 font-medium">
        <Music2 size={16} className="text-accent" /> Auf den Beat
        <button className="ml-auto rounded-control p-1 text-muted hover:bg-border" onClick={closeBeatTool} title="Schließen">
          <X size={16} />
        </button>
      </div>

      {marks.length === 0 ? (
        <p className="rounded-control bg-surface-2 p-2 text-xs" data-beat-tool-empty>
          {searching && sources.length
            ? 'Beats werden noch gesucht …'
            : 'Noch keine Beats: Musik-Clip anklicken → rechts bei „Beats“ auf „Beats finden“ klicken. Dann hierher zurück.'}
        </p>
      ) : (
        <p className="text-xs text-muted">
          {marks.length} Beats aus {sources.length === 1 ? 'dem Musik-Clip' : `${sources.length} Musik-Clips`}. Die Musik selbst bleibt immer, wo sie ist.
        </p>
      )}

      <div className="space-y-2 border-t border-border pt-3">
        <div className="flex items-center gap-1.5 font-medium">
          <Scissors size={14} /> Schnitte auf den Beat
        </div>
        <p className="text-xs text-muted">
          Jeder Schnitt rutscht auf den nächsten Beat: Der Clip davor wird etwas länger oder kürzer, der danach genauso – alles andere bleibt, wo es ist.
        </p>
        <p className="text-xs">
          {picked.length ? `Gilt für die Schnitte an ${picked.length} ausgewählten Clips.` : 'Gilt für alle Schnitte auf den Videospuren (oder vorher Clips auswählen).'}
        </p>
        {marks.length > 0 && (
          <p className="rounded-control bg-surface-2 p-2 text-xs" data-beat-cuts-info>
            {cutTotal === 0 ? (
              'Keine Schnitte gefunden – Clips müssen direkt aneinanderstoßen.'
            ) : (
              <>
                <b>{cuts.moved}</b> werden verschoben · {cuts.onBeat} liegen schon auf dem Beat
                {cuts.noBeat > 0 && <> · {cuts.noBeat} ohne Beat in der Nähe</>}
                {cuts.blocked > 0 && <> · {cuts.blocked} gehen nicht (zu wenig Material)</>}
              </>
            )}
          </p>
        )}
        <button type="button" data-action="beat-cuts" className={btn} disabled={!cuts.moved} onClick={applyCuts}>
          <Scissors size={14} /> Schnitte verschieben
        </button>
      </div>

      <div className="space-y-2 border-t border-border pt-3">
        <div className="flex items-center gap-1.5 font-medium">
          <Rows3 size={14} /> Clips im Takt aneinanderreihen
        </div>
        <p className="text-xs text-muted">
          Die ausgewählten Clips werden ab dem Beat beim ersten Clip lückenlos hintereinandergelegt, jeder so viele Beats lang. Bei 2 und 4 Beats beginnt
          die Reihe auf einem Taktanfang. Jeder Clip zeigt weiter seinen Anfang.
        </p>
        <div className="flex items-center justify-between gap-2 text-xs">
          <span>Jeder Clip</span>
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
          <p className="text-xs text-muted">Zuerst Clips auswählen: Strg+Klick auf mehrere Clips oder einen Rahmen um sie ziehen.</p>
        ) : (
          marks.length > 0 && (
            <p className="rounded-control bg-surface-2 p-2 text-xs" data-beat-arrange-info>
              {arrangedCount === 0 ? (
                'Für diese Clips gibt es keinen passenden Beat (oder sie liegen auf gesperrten Spuren).'
              ) : (
                <>
                  <b>{arrangedCount}</b> Clips, von <span className="font-mono">{formatClock(arranged.from)}</span> bis{' '}
                  <span className="font-mono">{formatClock(arranged.to)}</span>
                  {arranged.fewer > 0 && <> · {arranged.fewer} mit weniger Beats (zu wenig Material oder Musik zu Ende)</>}
                  {arranged.own > 0 && <> · {arranged.own} behalten ihre Länge (kürzer als ein Beat oder nach der Musik)</>}
                </>
              )}
            </p>
          )
        )}
        <button type="button" data-action="beat-arrange" className={btn} disabled={!picked.length || arranged.project === project} onClick={applyArrange}>
          <Rows3 size={14} /> Im Takt anordnen
        </button>
      </div>
    </div>
  )
}
