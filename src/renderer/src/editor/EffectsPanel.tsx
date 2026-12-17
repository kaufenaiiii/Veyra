import { deleteWithUndoHint } from './shortcuts'
import { contextMenu } from '../ui/ContextMenu'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Eye, EyeOff, FileUp, Plus, RotateCcw, Sparkles, Trash2, X } from 'lucide-react'
import { Section, SectionButton } from '../ui/Section'
import { CATEGORY_ORDER, EFFECT_CATEGORIES, resolveParams, type EffectManifest, type EffectParam } from '@shared/effects/effect-plugin'
import { MAX_CLIP_EFFECTS } from '@shared/project/effects'
import type { EffectClip, EffectParamValue, EffectRef, MediaClip } from '@shared/project/types'
import { formatTimecode } from '@shared/time'
import { EFFECT_LIST, EFFECTS } from '../render/effects'
import { forgetLut, lutStatus, lutVersion, subscribeLuts } from '../render/lut-cache'
import { addEffectToClip, moveEffect, removeEffect, resetEffectParams, setEffectEnabled, setEffectParam, switchEffect } from './effect-actions'
import { ColorField, Slider } from './Slider'
import { useEditor } from './store'
import { CheckTile } from '../ui/CheckTile'
import { t } from '../i18n'

/** Auswahlliste aller Effekte, nach Kategorie gruppiert (klappt unter dem Knopf auf). */
export function EffectPicker(props: { onPick: (id: string) => void; onClose: () => void; className?: string }): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const close = (e: PointerEvent): void => {
      if (ref.current && !ref.current.contains(e.target as Node)) props.onClose()
    }
    const esc = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') props.onClose()
    }
    window.addEventListener('pointerdown', close, true)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', close, true)
      window.removeEventListener('keydown', esc)
    }
  }, [props])
  return (
    <div
      ref={ref}
      data-effect-picker
      className={`z-30 max-h-80 w-56 overflow-y-auto rounded-control border border-border bg-surface-2 p-1 text-xs text-text shadow-lg ${props.className ?? ''}`}
    >
      {CATEGORY_ORDER.map((cat) => {
        const list = EFFECT_LIST.filter((m) => m.category === cat)
        if (!list.length) return null
        return (
          <div key={cat} className="py-0.5">
            <div className="px-2 py-1 text-[11px] uppercase tracking-wide text-muted">{t(EFFECT_CATEGORIES[cat])}</div>
            {list.map((m) => (
              <button
                key={m.id}
                data-effect-pick={m.id}
                title={t(m.description)}
                onClick={() => {
                  props.onPick(m.id)
                  props.onClose()
                }}
                className="block w-full rounded px-2 py-1 text-left hover:bg-accent/25"
              >
                {t(m.name)}
              </button>
            ))}
          </div>
        )
      })}
    </div>
  )
}

/** Abschnitt „Effekte“ eines Video-/Bild-Clips: Liste der Effekte (nur auf diesem Clip) + hinzufügen. */
export function ClipEffects({ clip }: { clip: MediaClip }): React.JSX.Element {
  const [picking, setPicking] = useState(false)
  const full = clip.effects.length >= MAX_CLIP_EFFECTS
  return (
    <Section
      id="effects"
      title={t('Effekte')}
      icon={<Sparkles size={15} />}
      info={t('Effekte wirken nur auf diesen Clip. Für alle Videos gleichzeitig: „+ Effekt“ oben in der Timeline.')}
      data={{ 'data-clip-effects': '' }}
      action={
        <span className="relative">
          <SectionButton
            data-action="add-effect"
            disabled={full}
            onClick={() => setPicking(!picking)}
            title={full ? t('Höchstens {n} Effekte pro Clip', { n: MAX_CLIP_EFFECTS }) : t('Effekt nur auf diesen Clip legen')}
          >
            <Plus size={13} /> {t('Effekt')}
          </SectionButton>
          {picking && <EffectPicker className="absolute right-0 top-8" onPick={(id) => addEffectToClip(clip.id, id)} onClose={() => setPicking(false)} />}
        </span>
      }
    >
      {clip.effects.length === 0 ? (
        <p className="text-xs text-muted">{t('Noch keine Effekte auf diesem Clip.')}</p>
      ) : (
        clip.effects.map((e, i) => <EffectCard key={e.id} clipId={clip.id} effect={e} index={i} count={clip.effects.length} />)
      )}
    </Section>
  )
}

/** Ein Effekt in der Liste: Name, an/aus, Reihenfolge, entfernen; aufgeklappt die Parameter. */
function EffectCard(props: { clipId: string; effect: EffectRef; index: number; count: number }): React.JSX.Element {
  const { clipId, effect } = props
  const m = EFFECTS.get(effect.pluginId)
  const [open, setOpen] = useState(true)
  const icon = 'rounded p-1 text-muted hover:bg-border hover:text-text disabled:opacity-30'
  return (
    <div className={`rounded-control border border-border ${effect.enabled ? '' : 'opacity-60'}`} data-effect={effect.pluginId}
      onContextMenu={(event) => contextMenu(event, [
        { label: t('Effekt bearbeiten'), icon: Sparkles, run: () => setOpen(true) },
        { label: effect.enabled ? t('Deaktivieren') : t('Aktivieren'), icon: effect.enabled ? EyeOff : Eye, run: () => setEffectEnabled(clipId, effect.id, effect.pluginId, !effect.enabled) },
        { label: t('Zurücksetzen'), icon: RotateCcw, disabled: !m, run: () => resetEffectParams(clipId, effect.id, effect.pluginId) },
        { label: t('Effekt entfernen'), icon: Trash2, divider: true, danger: true, run: () => removeEffect(clipId, effect.id, effect.pluginId) }
      ])}>
      <div className="flex items-center gap-0.5 px-1.5 py-1">
        <button className="flex flex-1 items-center gap-1 truncate text-left text-xs font-medium" onClick={() => setOpen(!open)}>
          {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          {m ? t(m.name) : `⚠ ${effect.pluginId}`}
        </button>
        <button data-effect-toggle className={icon} title={effect.enabled ? t('Ausschalten (zum Vergleichen)') : t('Einschalten')} onClick={() => setEffectEnabled(clipId, effect.id, effect.pluginId, !effect.enabled)}>
          {effect.enabled ? <Eye size={13} /> : <EyeOff size={13} />}
        </button>
        <button className={icon} disabled={props.index === 0} title={t('Früher anwenden')} onClick={() => moveEffect(clipId, effect.id, -1)}>
          <ArrowUp size={13} />
        </button>
        <button className={icon} disabled={props.index === props.count - 1} title={t('Später anwenden')} onClick={() => moveEffect(clipId, effect.id, 1)}>
          <ArrowDown size={13} />
        </button>
        <button data-effect-remove className={icon} title={t('Effekt entfernen')} onClick={() => removeEffect(clipId, effect.id, effect.pluginId)}>
          <Trash2 size={13} />
        </button>
      </div>
      {open && (
        <div className="space-y-3 border-t border-border px-2 py-2">
          {m ? <EffectParams clipId={clipId} effect={effect} manifest={m} /> : <MissingEffect id={effect.pluginId} />}
        </div>
      )}
    </div>
  )
}

function MissingEffect({ id }: { id: string }): React.JSX.Element {
  return <p className="text-xs text-muted">{t('Effekt „{id}“ ist in dieser Veyra-Version nicht vorhanden (Plugin-Ordner fehlt). Er wird übersprungen.', { id })}</p>
}

/** Regler/Farben/Schalter eines Effekts; Profi-Einstellungen hinter „Mehr“. */
function EffectParams(props: { clipId: string; effect: EffectRef; manifest: EffectManifest }): React.JSX.Element {
  const { clipId, effect, manifest: m } = props
  return (
    <div className="space-y-3" data-effect-params={m.id}>
      <ParamFields
        description={t(m.description)}
        params={m.params}
        values={resolveParams(m, effect.params)}
        onSet={(id, v) => setEffectParam(clipId, effect.id, m.id, id, v)}
        onReset={() => resetEffectParams(clipId, effect.id, m.id)}
      />
    </div>
  )
}

/**
 * Regler/Felder für die Parameter eines Plugins (Effekt oder Übergang): Beschreibung, Grundeinstellungen,
 * Profi-Einstellungen hinter „Mehr“, „Standardwerte“.
 */
export function ParamFields(props: {
  description: string
  params: readonly EffectParam[]
  values: Readonly<Record<string, EffectParamValue>>
  onSet: (id: string, v: EffectParamValue) => void
  onReset: () => void
}): React.JSX.Element {
  const [more, setMore] = useState(false)
  const { values, params } = props
  const basic = params.filter((p) => !p.advanced)
  const advanced = params.filter((p) => p.advanced)
  const set = props.onSet
  const field = (p: EffectParam): React.JSX.Element => {
    const v = values[p.id]
    if (p.type === 'number') {
      return <Slider key={p.id} label={t(p.name)} value={Number(v)} min={p.min} max={p.max} step={p.step} unit={p.unit} resetTo={p.default} hint={t('Doppelklick: Standard')} onChange={(x) => set(p.id, x)} />
    }
    if (p.type === 'color') return <ColorField key={p.id} label={t(p.name)} value={String(v)} onChange={(x) => set(p.id, x)} />
    if (p.type === 'lut') return <LutField key={p.id} label={t(p.name)} value={String(v)} onChange={(x) => set(p.id, x)} />
    if (p.type === 'choice') {
      return (
        <label key={p.id} className="block text-xs">
          <span className="mb-1 block">{t(p.name)}</span>
          <select
            data-param-choice={p.id}
            value={String(v)}
            onChange={(e) => set(p.id, e.target.value)}
            className="w-full rounded-control border border-border bg-surface-2 px-2 py-1"
          >
            {p.options.map((o) => (
              <option key={o.value} value={o.value}>
                {t(o.label)}
              </option>
            ))}
          </select>
        </label>
      )
    }
    return (
      <CheckTile key={p.id} size="sm" on={!!v} onChange={(on) => set(p.id, on)} label={t(p.name)} />
    )
  }
  return (
    <>
      {props.description && <p className="text-xs text-muted">{props.description}</p>}
      {basic.map(field)}
      {advanced.length > 0 && (
        <button data-params-more className="flex items-center gap-1 text-xs text-muted hover:text-text" onClick={() => setMore(!more)}>
          {more ? <ChevronDown size={13} /> : <ChevronRight size={13} />} {t('Mehr')}
        </button>
      )}
      {more && advanced.map(field)}
      {params.length > 0 && (
        <button className="flex items-center gap-1.5 rounded-control px-2 py-1 text-xs text-muted hover:bg-border hover:text-text" onClick={props.onReset}>
          <RotateCcw size={13} /> {t('Standardwerte')}
        </button>
      )}
    </>
  )
}

/** LUT-Datei wählen/entfernen; zeigt Ladezustand und verständliche Fehler (z. B. 1D-LUT). */
function LutField(props: { label: string; value: string; onChange: (v: string) => void }): React.JSX.Element {
  useSyncExternalStore(subscribeLuts, lutVersion)
  const status = lutStatus(props.value)
  const name = props.value ? props.value.split(/[\\/]/).pop() : ''
  const pick = async (): Promise<void> => {
    const path = await window.veyra.lutPickPath()
    if (!path) return
    forgetLut(path) // gleiche Datei erneut gewählt → neu einlesen (könnte geändert sein)
    props.onChange(path)
  }
  return (
    <div className="space-y-1 text-xs" data-lut-field>
      <div>{props.label}</div>
      <div className="flex items-center gap-1">
        <button
          data-action="pick-lut"
          onClick={() => void pick()}
          title={props.value || t('LUT-Datei (.cube) auswählen')}
          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-control border border-border bg-surface-2 px-2 py-1 text-left hover:border-accent"
        >
          <FileUp size={13} className="shrink-0 text-muted" />
          <span className="truncate">{name || t('Datei wählen …')}</span>
        </button>
        {props.value && (
          <button data-action="clear-lut" title={t('Datei entfernen')} onClick={() => props.onChange('')} className="rounded p-1 text-muted hover:bg-border hover:text-text">
            <X size={13} />
          </button>
        )}
      </div>
      {!props.value && <p className="text-muted">{t('Ohne Datei bleibt das Bild unverändert. Viele kostenlose LUTs gibt es als .cube-Datei.')}</p>}
      {status === 'loading' && <p className="text-muted">{t('Wird geladen …')}</p>}
      {status && status !== 'ok' && status !== 'loading' && <p className="text-danger" data-lut-error>⚠ {status}</p>}
    </div>
  )
}

/** Eigenschaften eines Effekt-Clips (wirkt auf alle Videos darunter). */
export function EffectClipInspector({ clip }: { clip: EffectClip }): React.JSX.Element {
  const fps = useEditor((s) => s.project.settings.fps)
  const m = EFFECTS.get(clip.effect.pluginId)
  const e = clip.effect
  return (
    <div className="space-y-4" data-effect-clip
      onContextMenu={(event) => contextMenu(event, [
        { label: t('Effekt bearbeiten'), icon: Sparkles, run: () => document.querySelector<HTMLElement>('[data-effect-clip] input')?.focus() },
        { label: e.enabled ? t('Deaktivieren') : t('Aktivieren'), icon: e.enabled ? EyeOff : Eye, run: () => setEffectEnabled(clip.id, e.id, e.pluginId, !e.enabled) },
        { label: t('Zurücksetzen'), icon: RotateCcw, disabled: !m, run: () => resetEffectParams(clip.id, e.id, e.pluginId) },
        { label: t('Effekt entfernen'), icon: Trash2, divider: true, danger: true, run: () => deleteWithUndoHint([clip.id]) }
      ])}>
      <div>
        <div className="flex items-center gap-1.5 font-medium">
          <Sparkles size={14} className="text-accent" /> {m ? t(m.name) : `⚠ ${e.pluginId}`}
          {m && <span className="text-xs font-normal text-muted">· {t(EFFECT_CATEGORIES[m.category])}</span>}
        </div>
        <div className="mt-1 grid grid-cols-2 gap-x-2 font-mono text-xs text-muted">
          <span>{t('Start')}</span>
          <span>{formatTimecode(clip.start, fps)}</span>
          <span>{t('Länge')}</span>
          <span>{formatTimecode(clip.duration, fps)}</span>
        </div>
        <p className="mt-2 text-xs text-muted">{t('Wirkt für diese Dauer auf alle Videos darunter. Texte und Untertitel bleiben unberührt. Länge an den Kanten in der Timeline ziehen.')}</p>
      </div>
      <CheckTile size="sm" data-effect-toggle on={e.enabled} onChange={(on) => setEffectEnabled(clip.id, e.id, e.pluginId, on)} label={t('Effekt an')} hint={t('Aus: wird übersprungen, zum Vergleichen')} />
      <label className="block text-xs">
        <span className="mb-1 block">{t('Effekt')}</span>
        <select
          data-effect-switch
          value={e.pluginId}
          onChange={(x) => switchEffect(clip.id, e.id, x.target.value)}
          className="w-full rounded-control border border-border bg-surface-2 px-2 py-1"
        >
          {!m && <option value={e.pluginId}>⚠ {e.pluginId}</option>}
          {CATEGORY_ORDER.map((cat) => {
            const list = EFFECT_LIST.filter((x) => x.category === cat)
            return list.length ? (
              <optgroup key={cat} label={t(EFFECT_CATEGORIES[cat])}>
                {list.map((x) => (
                  <option key={x.id} value={x.id}>
                    {t(x.name)}
                  </option>
                ))}
              </optgroup>
            ) : null
          })}
        </select>
      </label>
      {m ? <EffectParams key={e.pluginId} clipId={clip.id} effect={e} manifest={m} /> : <MissingEffect id={e.pluginId} />}
    </div>
  )
}
