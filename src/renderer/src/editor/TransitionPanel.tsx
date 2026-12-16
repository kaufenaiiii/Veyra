import { transitionMenu } from '../timeline/context'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeftRight, Plus, Trash2 } from 'lucide-react'
import { Section, SectionButton } from '../ui/Section'
import { resolveParams } from '@shared/effects/effect-plugin'
import { TRANSITION_CATEGORIES, TRANSITION_CATEGORY_ORDER } from '@shared/effects/transition-plugin'
import { getMedia } from '@shared/project/timeline'
import { canHaveTransition, frozenSeconds, maxTransitionDuration, MIN_TRANSITION_DURATION, transitionOf } from '@shared/project/transitions'
import type { MediaClip } from '@shared/project/types'
import { formatTimecode } from '@shared/time'
import { TRANSITION_LIST, TRANSITIONS } from '../render/transitions'
import { ParamFields } from './EffectsPanel'
import { Slider } from './Slider'
import { useEditor } from './store'
import { addTransition, deleteTransition, resetTransitionParams, setTransitionDuration, setTransitionParam, switchTransition } from './transition-actions'

/** Auswahlliste aller Übergänge, nach Kategorie gruppiert (klappt am Schnitt oder unter dem Knopf auf). */
export function TransitionPicker(props: { onPick: (id: string) => void; onClose: () => void; className?: string; style?: React.CSSProperties }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const { onClose } = props
  useEffect(() => {
    const close = (e: PointerEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose()
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', close, true)
      window.removeEventListener('keydown', esc)
    }
  }, [onClose])
  return (
    <div
      ref={ref}
      data-transition-picker
      style={props.style}
      className={`z-30 max-h-72 w-52 overflow-y-auto rounded-control border border-border bg-surface-2 p-1 text-xs text-text shadow-lg ${props.className ?? ''}`}
    >
      <div className="px-2 py-1 font-medium">Übergang einfügen</div>
      {TRANSITION_CATEGORY_ORDER.map((cat) => {
        const list = TRANSITION_LIST.filter((m) => m.category === cat)
        if (!list.length) return null
        return (
          <div key={cat} className="py-0.5">
            <div className="px-2 py-1 text-[11px] uppercase tracking-wide text-muted">{TRANSITION_CATEGORIES[cat]}</div>
            {list.map((m) => (
              <button
                key={m.id}
                data-transition-pick={m.id}
                title={m.description}
                onClick={() => {
                  props.onPick(m.id)
                  onClose()
                }}
                className="block w-full rounded px-2 py-1 text-left hover:bg-accent/25"
              >
                {m.name}
              </button>
            ))}
          </div>
        )
      })}
    </div>
  )
}

const seconds = (s: number): string => `${s.toFixed(1).replace('.', ',')} s`

/** Eigenschaften eines ausgewählten Übergangs (Klick auf den Knopf am Schnitt). */
export function TransitionInspector({ clipId }: { clipId: string }): React.JSX.Element | null {
  const project = useEditor((s) => s.project)
  const tr = transitionOf(project, clipId)
  if (!tr) return null
  const m = TRANSITIONS.get(tr.ref.pluginId)
  const max = Math.max(MIN_TRANSITION_DURATION, maxTransitionDuration(project, tr.from))
  const frozen = frozenSeconds(project, tr)
  const fps = project.settings.fps
  const nameA = getMedia(project, tr.from.mediaId)?.name ?? '?'
  const nameB = getMedia(project, tr.to.mediaId)?.name ?? '?'
  return (
    <div className="space-y-4" data-transition-inspector={tr.ref.pluginId} onContextMenu={(e) => transitionMenu(e, clipId)}>
      <div>
        <div className="flex items-center gap-1.5 font-medium">
          Übergang: {m ? m.name : `⚠ ${tr.ref.pluginId}`}
          {m && <span className="text-xs font-normal text-muted">· {TRANSITION_CATEGORIES[m.category]}</span>}
        </div>
        <div className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-xs text-muted">
          <span>Von</span>
          <span className="truncate" title={nameA}>{nameA}</span>
          <span>Nach</span>
          <span className="truncate" title={nameB}>{nameB}</span>
          <span>Schnitt bei</span>
          <span className="font-mono">{formatTimecode(tr.cut, fps)}</span>
        </div>
        <p className="mt-2 text-xs text-muted">Liegt mittig auf dem Schnitt. Die Länge des Videos ändert sich nicht – Ton und andere Spuren bleiben, wo sie sind.</p>
      </div>
      <label className="block text-xs">
        <span className="mb-1 block">Art</span>
        <select
          data-transition-switch
          value={tr.ref.pluginId}
          onChange={(x) => switchTransition(clipId, x.target.value)}
          className="w-full rounded-control border border-border bg-surface-2 px-2 py-1"
        >
          {!m && <option value={tr.ref.pluginId}>⚠ {tr.ref.pluginId}</option>}
          {TRANSITION_CATEGORY_ORDER.map((cat) => {
            const list = TRANSITION_LIST.filter((x) => x.category === cat)
            return list.length ? (
              <optgroup key={cat} label={TRANSITION_CATEGORIES[cat]}>
                {list.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </optgroup>
            ) : null
          })}
        </select>
      </label>
      <div data-transition-duration>
        <Slider
          label="Länge"
          value={tr.ref.duration}
          min={MIN_TRANSITION_DURATION}
          max={max}
          step={0.01}
          digits={2}
          unit="s"
          resetTo={m?.duration}
          hint="Doppelklick: Standard"
          onChange={(v) => setTransitionDuration(clipId, v)}
        />
        {tr.ref.duration > max + 1e-6 && <p className="mt-1 text-xs text-muted">Wirkt nur {seconds(max)} lang – länger geht es mit diesen Clips nicht.</p>}
      </div>
      {(frozen.from > 0.05 || frozen.to > 0.05) && (
        <p className="text-xs text-muted" data-transition-frozen>
          Hinweis: {frozen.from > 0.05 ? `Das alte Video ist ${seconds(frozen.from)} vor dem Übergangsende zu Ende` : `Das neue Video fängt erst ${seconds(frozen.to)} nach Übergangsbeginn an`} – so lange bleibt sein Bild stehen. Kürzer machen oder die Clips etwas trimmen, dann ist es flüssig.
        </p>
      )}
      {m ? (
        <div className="space-y-3" data-transition-params={m.id}>
          <ParamFields
            key={m.id}
            description={m.description}
            params={m.params}
            values={resolveParams(m, tr.ref.params)}
            onSet={(id, v) => setTransitionParam(clipId, m.id, id, v)}
            onReset={() => resetTransitionParams(clipId, m.id)}
          />
        </div>
      ) : (
        <p className="text-xs text-danger">Diesen Übergang gibt es in dieser Version nicht – an seiner Stelle ist ein harter Schnitt. Wähle oben einen anderen.</p>
      )}
      <button
        data-action="remove-transition"
        onClick={() => deleteTransition(clipId)}
        className="flex items-center gap-1.5 rounded-control px-2 py-1 text-xs text-muted hover:bg-border hover:text-danger"
      >
        <Trash2 size={13} /> Übergang entfernen (Entf)
      </button>
    </div>
  )
}

/** Abschnitt im Video-/Bild-Clip: Übergang zum direkt folgenden Clip (falls es einen gibt). */
export function ClipTransition({ clip }: { clip: MediaClip }): React.JSX.Element | null {
  const project = useEditor((s) => s.project)
  const [picking, setPicking] = useState(false)
  if (!canHaveTransition(project, clip)) return null
  const tr = transitionOf(project, clip.id)
  const m = tr ? TRANSITIONS.get(tr.ref.pluginId) : undefined
  return (
    <Section
      id="transition"
      title="Übergang zum nächsten Clip"
      icon={<ArrowLeftRight size={15} />}
      info="Weicher Wechsel zwischen diesem und dem nächsten Clip. Geht auch direkt in der Timeline: mit der Maus auf den Schnitt fahren und auf „+“ klicken."
      data={{ 'data-clip-transition': '' }}
      action={
        !tr ? (
          <span className="relative">
            <SectionButton data-action="add-transition" onClick={() => setPicking(!picking)}>
              <Plus size={13} /> Hinzufügen
            </SectionButton>
            {picking && <TransitionPicker className="absolute right-0 top-8" onPick={(id) => addTransition(clip.id, id)} onClose={() => setPicking(false)} />}
          </span>
        ) : undefined
      }
    >
      {tr ? (
        <button
          onContextMenu={(e) => transitionMenu(e, clip.id)}
          data-action="edit-transition"
          onClick={() => useEditor.getState().selectTransition(clip.id)}
          className="w-full rounded-control border border-border bg-surface-2 px-2 py-1 text-left text-xs hover:border-accent"
        >
          {m ? m.name : `⚠ ${tr.ref.pluginId}`} · {seconds(tr.ref.duration)} – bearbeiten
        </button>
      ) : (
        <p className="text-xs text-muted">Noch kein Übergang – harter Schnitt.</p>
      )}
    </Section>
  )
}
