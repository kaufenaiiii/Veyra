import { ChevronLeft, ChevronRight, Crosshair, Diamond, Maximize, RotateCcw, Trash2 } from 'lucide-react'
import { fillClip } from '@shared/project/format'
import { EASING_PRESETS, easingPreset, isEasing } from '@shared/anim/easing'
import { resetClipTransform } from '@shared/project/clip-transform'
import {
  adjacentKeyframe,
  groupKeyframeState,
  hasKeyframes,
  KEYFRAME_GROUP_NAMES,
  keyframeAt,
  keyframeTimes,
  transformAt,
  type GroupKeyframeState,
  type KeyframeGroup
} from '@shared/project/keyframes'
import { getTrack } from '@shared/project/timeline'
import type { PlacedClip } from '@shared/project/types'
import { changeTransform, clearAllKeyframes, jumpToKeyframe, keyframeTimeFor, OFF_CLIP_HINT, onClip, setEaseAtPlayhead, toggleKeyframe } from './keyframe-actions'
import { Slider } from './Slider'
import { useEditor } from './store'
import { t } from '../i18n'

/**
 * Lage eines Clips im Bild (Texte und Videos/Bilder): Position, Größe, Drehung, Deckkraft.
 * Neben jedem Regler eine Raute: setzt/entfernt einen Keyframe am Abspielkopf. Hat ein Wert Keyframes,
 * zeigen die Regler den Wert am Abspielkopf, und Ändern setzt dort einen Keyframe.
 * Jede Änderung ist ein Befehl; ein Regler-Zug = ein Rückgängig-Schritt.
 */
/** hints = false: die Erklärtexte stehen schon woanders (z. B. hinter dem ⓘ der Karte) */
export function TransformFields({ clip, hints = true }: { clip: PlacedClip; hints?: boolean }): React.JSX.Element {
  const animated = hasKeyframes(clip)
  // Abspielkopf nur beobachten, wo er etwas ändert (sonst würde das Feld beim Abspielen ständig neu gezeichnet)
  const playhead = useEditor((s) => (animated ? s.playhead : 0))
  const inside = useEditor((s) => onClip(clip, s.playhead))
  const locked = useEditor((s) => getTrack(s.project, clip.trackId)?.locked ?? false)
  const tf = animated ? transformAt(clip, keyframeTimeFor(clip, playhead)) : clip.transform
  const isText = clip.type === 'text'
  const upd = (field: string, label: string, patch: Parameters<typeof changeTransform>[3]): void => changeTransform(clip, label, field, patch)
  const row = (group: KeyframeGroup, field: string, slider: React.JSX.Element): React.JSX.Element => (
    <div className="flex items-end gap-1.5" data-tf-row={field}>
      <div className="min-w-0 flex-1">{slider}</div>
      <KeyframeToggle group={group} state={groupKeyframeState(clip, group, playhead)} dim={!inside || locked} onClick={() => toggleKeyframe(clip, group)} />
    </div>
  )
  return (
    <div className="space-y-3" data-transform-fields>
      {hints && <p className="text-xs text-muted">{isText ? t('Tipp: Text im Vorschaubild mit der Maus verschieben, an den Ecken größer/kleiner ziehen.') : t('Tipp: Clip im Vorschaubild mit der Maus verschieben, an den Ecken größer/kleiner ziehen.')}</p>}
      <KeyframeBar clip={clip} playhead={playhead} inside={inside} animated={animated} hints={hints} />
      {row('position', 'x', <Slider label={t('Waagrecht')} value={Math.round(tf.x * 1000) / 10} min={0} max={100} step={0.5} unit="%" resetTo={50} onChange={(v) => upd('pos', isText ? t('Text verschieben') : t('Clip verschieben'), { x: v / 100 })} />)}
      {row('position', 'y', <Slider label={t('Senkrecht')} value={Math.round(tf.y * 1000) / 10} min={0} max={100} step={0.5} unit="%" resetTo={50} onChange={(v) => upd('pos', isText ? t('Text verschieben') : t('Clip verschieben'), { y: v / 100 })} />)}
      {row('scale', 'scale', <Slider label={t('Größe')} value={Math.round(tf.scale * 100)} min={5} max={500} step={1} unit="%" resetTo={100} onChange={(v) => upd('scale', isText ? t('Text skalieren') : t('Clip skalieren'), { scale: v / 100 })} />)}
      {row('rotation', 'rotation', <Slider label={t('Drehung')} value={Math.round(tf.rotation * 10) / 10} min={-180} max={180} step={1} unit="°" resetTo={0} onChange={(v) => upd('rot', isText ? t('Text drehen') : t('Clip drehen'), { rotation: v })} />)}
      {row('opacity', 'opacity', <Slider label={t('Deckkraft')} value={Math.round(tf.opacity * 100)} min={0} max={100} step={1} unit="%" resetTo={100} onChange={(v) => upd('opacity', t('Deckkraft'), { opacity: v / 100 })} />)}
      <div className="flex flex-wrap gap-1">
        <button
          onClick={() => upd('center', isText ? t('Text zentrieren') : t('Clip zentrieren'), { x: 0.5, y: 0.5 })}
          className="flex items-center gap-1.5 rounded-control px-2 py-1 text-xs text-muted hover:bg-border hover:text-text"
        >
          <Crosshair size={13} /> {t('In die Bildmitte')}
        </button>
        {clip.type === 'media' && (
          <button
            data-action="reset-transform"
            title={animated ? t('Ganz sichtbar, Mitte – alle Keyframes werden entfernt') : t('Ganz sichtbar, Mitte')}
            onClick={() => useEditor.getState().exec({ label: t('Lage zurücksetzen'), run: (p) => resetClipTransform(p, clip.id) })}
            className="flex items-center gap-1.5 rounded-control px-2 py-1 text-xs text-muted hover:bg-border hover:text-text"
          >
            <RotateCcw size={13} /> {t('Zurücksetzen')}
          </button>
        )}
        {clip.type === 'media' && (
          <button
            data-action="fill-clip"
            title={animated ? t('Bild ganz ausfüllen, Mitte – die Ränder werden abgeschnitten, alle Keyframes werden entfernt') : t('Bild ganz ausfüllen, Mitte – die Ränder werden abgeschnitten')}
            onClick={() => useEditor.getState().exec({ label: t('Bild füllen'), run: (p) => fillClip(p, clip.id) })}
            className="flex items-center gap-1.5 rounded-control px-2 py-1 text-xs text-muted hover:bg-border hover:text-text"
          >
            <Maximize size={13} /> {t('Bild füllen')}
          </button>
        )}
      </div>
    </div>
  )
}

/** Raute neben einem Regler: leer = keine Keyframes, Umriss in Akzentfarbe = Keyframes woanders, gefüllt = Keyframe hier. */
function KeyframeToggle(props: { group: KeyframeGroup; state: GroupKeyframeState; dim: boolean; onClick: () => void }): React.JSX.Element {
  const name = t(KEYFRAME_GROUP_NAMES[props.group])
  const title =
    props.state === 'on'
      ? t('Keyframe hier entfernen ({name})', { name })
      : props.state === 'off'
        ? t('Keyframe hier setzen ({name})', { name })
        : t('Keyframe setzen ({name}) – danach ändert sich der Wert über die Zeit', { name })
  return (
    <button
      type="button"
      data-kf-toggle={props.group}
      data-kf-state={props.state}
      title={title}
      onClick={props.onClick}
      className={`mb-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-control hover:bg-border ${props.state === 'none' ? 'text-muted hover:text-text' : 'text-accent'} ${props.dim ? 'opacity-40' : ''}`}
    >
      <Diamond size={13} strokeWidth={2.2} fill={props.state === 'on' ? 'currentColor' : 'none'} />
    </button>
  )
}

/** Leiste über den Reglern: springen, Anzahl, Verlauf des Keyframes am Abspielkopf, alle löschen. */
function KeyframeBar(props: { clip: PlacedClip; playhead: number; inside: boolean; animated: boolean; hints: boolean }): React.JSX.Element {
  const { clip, playhead, inside, animated } = props
  // ohne Erklärtext: nur eine unsichtbare Markierung (die steht dann hinter dem ⓘ)
  if (!animated && !props.hints) return <span hidden data-kf-bar="empty" />
  if (!animated) {
    return (
      <p className="text-xs text-muted" data-kf-bar="empty">
        <Diamond size={11} className="mr-1 inline" />
        {t('neben einem Regler setzt einen Keyframe am Abspielkopf. Zwei Keyframes mit verschiedenen Werten = Bewegung (z. B. langsamer Zoom).')}
      </p>
    )
  }
  const count = keyframeTimes(clip).length
  const here = inside ? keyframeAt(clip, playhead) : null
  const prev = adjacentKeyframe(clip, playhead, -1)
  const next = adjacentKeyframe(clip, playhead, 1)
  const btn = 'flex h-6 w-6 items-center justify-center rounded-control text-muted hover:bg-border hover:text-text disabled:opacity-30 disabled:hover:bg-transparent'
  return (
    <div className="space-y-2 rounded-control border border-border p-2" data-kf-bar="active">
      <div className="flex items-center gap-1 text-xs">
        <button type="button" data-kf-jump="prev" className={btn} disabled={prev === null} title={t('Zum vorherigen Keyframe')} onClick={() => jumpToKeyframe(clip, -1)}>
          <ChevronLeft size={14} />
        </button>
        <span className="flex-1 text-center" data-kf-count={count}>
          {here ? <span className="text-accent">{t('Keyframe hier')}</span> : t('Keyframes')} · {count} {count === 1 ? t('Stelle') : t('Stellen')}
        </span>
        <button type="button" data-kf-jump="next" className={btn} disabled={next === null} title={t('Zum nächsten Keyframe')} onClick={() => jumpToKeyframe(clip, 1)}>
          <ChevronRight size={14} />
        </button>
        <button type="button" data-action="clear-keyframes" className={btn} title={t('Alle Keyframes dieses Clips löschen (die Lage bleibt wie gerade zu sehen)')} onClick={() => clearAllKeyframes(clip)}>
          <Trash2 size={13} />
        </button>
      </div>
      {here && (
        <label className="block text-xs">
          <span className="mb-1 block">{t('Verlauf bis zum nächsten Keyframe')}</span>
          <select
            data-kf-ease
            value={here.ease}
            onChange={(e) => isEasing(e.target.value) && setEaseAtPlayhead(clip, e.target.value)}
            className="w-full rounded-control border border-border bg-surface-2 px-2 py-1"
          >
            {EASING_PRESETS.map((e) => (
              <option key={e.id} value={e.id}>
                {t(e.name)}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-muted">
            {t(easingPreset(here.ease).description)}
            {next === null ? ` ${t('(Wirkt erst, wenn danach noch ein Keyframe kommt.)')}` : ''}
          </span>
        </label>
      )}
      {!inside && <p className="text-xs text-muted">{t(OFF_CLIP_HINT)}</p>}
    </div>
  )
}
