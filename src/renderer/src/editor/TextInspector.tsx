import { useState } from 'react'
import { AlignCenter, AlignLeft, AlignRight, ChevronRight, Copy, Play } from 'lucide-react'
import { animWindows, type AnimKind } from '@shared/anim/text-anim'
import { updateTextClip, type TextPatch } from '@shared/project/text'
import type { HighlightMode, TextClip, TextStyle } from '@shared/project/types'
import { formatTimecode } from '@shared/time'
import { FONTS, fontInfo } from '../render/fonts'
import { animsFor, TEXT_ANIMS } from '../render/text-anims'
import { ColorField, Slider } from './Slider'
import { applyLookToAll } from './speech-store'
import { TransformFields } from './TransformFields'
import { setRate, useEditor } from './store'
import { CheckButton, CheckTile } from '../ui/CheckTile'
import { tr, tx } from '../i18n'

/** ID des Textfelds – Doppelklick auf den Text in der Vorschau springt hierher. */
export const TEXT_INPUT_ID = 'veyra-text-input'

const WEIGHT_NAMES: Record<number, string> = {
  100: tx('Hauchdünn'),
  200: tx('Extraleicht'),
  300: tx('Leicht'),
  400: tx('Normal'),
  500: tx('Mittel'),
  600: tx('Halbfett'),
  700: tx('Fett'),
  800: tx('Extrafett'),
  900: tx('Schwarz')
}

const DEFAULTS = {
  stroke: { color: '#000000', width: 6 },
  shadow: { color: '#000000', opacity: 0.5, blur: 10, x: 0, y: 4 },
  box: { color: '#000000', opacity: 0.6, padding: 16, radius: 10 },
  gradient: { color: '#7c5cff', angle: 90 },
  highlight: { mode: 'color' as HighlightMode, color: '#ffd60a' }
}

/** Arten der Wort-Hervorhebung: Art, Name, Erklärung */
const HIGHLIGHT_ROWS: ReadonlyArray<readonly [HighlightMode, string, string]> = [
  ['color', tx('Wort farbig'), tx('Das gerade gesprochene Wort bekommt die Farbe')],
  ['karaoke', tx('Karaoke'), tx('Alles bis zum gesprochenen Wort bekommt die Farbe')],
  ['box', tx('Kasten'), tx('Farbiger Kasten hinter dem gesprochenen Wort')],
  ['reveal', tx('Nacheinander'), tx('Die Wörter erscheinen erst, wenn sie gesprochen werden')]
]

/** Eigenschaften eines Text-Clips: Text, Schrift, Farben, Kontur, Schatten, Box, Lage. */
export function TextInspector({ clip }: { clip: TextClip }): React.JSX.Element {
  const fps = useEditor((s) => s.project.settings.fps)
  const locked = useEditor((s) => s.project.tracks.find((t) => t.id === clip.trackId)?.locked ?? false)
  const isCaption = useEditor((s) => s.project.tracks.find((t) => t.id === clip.trackId)?.kind === 'caption')
  const hl = clip.highlight ?? null
  const s = clip.style
  const font = fontInfo(s.font)

  /** Jede Änderung = Befehl; schnelle Folgeänderungen desselben Felds werden zu einem Rückgängig-Schritt. */
  const upd = (field: string, label: string, patch: TextPatch): void =>
    useEditor.getState().exec({ label, mergeKey: `${field}:${clip.id}`, run: (p) => updateTextClip(p, clip.id, patch) })
  const st = (field: string, label: string, style: Partial<TextStyle>): void => upd(field, label, { style })

  const weights = [100, 200, 300, 400, 500, 600, 700, 800, 900].filter((w) => w >= font.weights[0] && w <= font.weights[1])

  return (
    <div className={`space-y-2.5 ${locked ? 'pointer-events-none opacity-50' : ''}`}>
      <div className="flex items-baseline justify-between">
        <span className="font-medium">{tr('Text')}</span>
        <span className="font-mono text-xs text-muted">
          {formatTimecode(clip.start, fps)} · {formatTimecode(clip.duration, fps)}
        </span>
      </div>
      {locked && <p className="text-xs text-danger">{tr('Spur ist gesperrt.')}</p>}
      <textarea
        id={TEXT_INPUT_ID}
        rows={3}
        value={clip.text}
        onChange={(e) => upd('text', tr('Text ändern'), { text: e.target.value })}
        className="w-full resize-y rounded-control border border-border bg-surface-2 px-2 py-1.5 text-sm outline-none focus:border-accent"
        placeholder={tr('Text eingeben …')}
      />

      {isCaption && (
        <Section title={tr('Wort-Hervorhebung')} defaultOpen={!!hl} enabled={!!hl} onToggle={(on) => upd('hl-on', tr('Wort-Hervorhebung'), { highlight: on ? DEFAULTS.highlight : null })}>
          {hl && (
            <>
              <div className="grid grid-cols-2 gap-1" data-highlight-modes>
                {HIGHLIGHT_ROWS.map(([mode, name, hint]) => (
                  <Toggle key={mode} active={hl.mode === mode} title={tr(hint)} onClick={() => upd('hl', tr('Wort-Hervorhebung'), { highlight: { ...hl, mode } })}>
                    <span data-highlight-mode={mode}>{tr(name)}</span>
                  </Toggle>
                ))}
              </div>
              {hl.mode !== 'reveal' && <ColorField label={tr('Farbe')} value={hl.color} onChange={(c) => upd('hl-color', tr('Hervorhebungsfarbe'), { highlight: { ...hl, color: c } })} />}
              {!clip.words && <p className="text-xs text-muted">{tr('Dieser Untertitel hat keine erkannten Wort-Zeiten – die Wörter werden gleichmäßig verteilt.')}</p>}
            </>
          )}
        </Section>
      )}
      {isCaption && (
        <button
          data-action="look-to-all"
          onClick={() => applyLookToAll(clip.id)}
          className="flex w-full items-center justify-center gap-1.5 rounded-control border border-border px-2 py-1 text-xs hover:bg-surface-2"
          title={tr('Schrift, Farben, Lage, Hervorhebung und Animation dieses Untertitels für alle Untertitel übernehmen')}
        >
          <Copy size={12} /> {tr('Aussehen auf alle Untertitel übertragen')}
        </button>
      )}

      <Section title={tr('Schrift')} defaultOpen>
        <select
          value={font.family}
          onChange={(e) => {
            const next = fontInfo(e.target.value)
            st('font', tr('Schrift ändern'), {
              font: next.family,
              weight: Math.min(next.weights[1], Math.max(next.weights[0], s.weight)),
              italic: s.italic && next.hasItalic
            })
          }}
          className="w-full rounded-control border border-border bg-surface-2 px-2 py-1 text-sm"
          style={{ fontFamily: `"${font.family}"` }}
        >
          {FONTS.map((f) => (
            <option key={f.family} value={f.family} style={{ fontFamily: `"${f.family}"` }}>
              {f.family} ({f.category})
            </option>
          ))}
        </select>
        <div className="flex gap-2">
          <select
            value={Math.min(font.weights[1], Math.max(font.weights[0], s.weight))}
            disabled={weights.length < 2}
            onChange={(e) => st('weight', tr('Schriftstärke ändern'), { weight: Number(e.target.value) })}
            className="min-w-0 flex-1 rounded-control border border-border bg-surface-2 px-2 py-1 text-xs disabled:opacity-50"
            title={tr('Schriftstärke')}
          >
            {weights.map((w) => (
              <option key={w} value={w}>
                {tr(WEIGHT_NAMES[w] ?? String(w))}
              </option>
            ))}
          </select>
          <Toggle active={s.italic} disabled={!font.hasItalic} onClick={() => st('italic', tr('Kursiv'), { italic: !s.italic })} title={tr('Kursiv')}>
            <span className="italic">K</span>
          </Toggle>
          <Toggle active={s.uppercase} onClick={() => st('upper', tr('Großbuchstaben'), { uppercase: !s.uppercase })} title={tr('Alles in Großbuchstaben')}>
            AA
          </Toggle>
        </div>
        <div className="flex gap-1">
          {(
            [
              ['left', AlignLeft, tr('Linksbündig')],
              ['center', AlignCenter, tr('Zentriert')],
              ['right', AlignRight, tr('Rechtsbündig')]
            ] as const
          ).map(([a, Icon, title]) => (
            <Toggle key={a} active={s.align === a} onClick={() => st('align', tr('Ausrichtung'), { align: a })} title={title}>
              <Icon size={14} />
            </Toggle>
          ))}
        </div>
        <Slider label={tr('Größe')} value={s.size} min={8} max={400} step={1} unit="px" resetTo={96} onChange={(v) => st('size', tr('Schriftgröße'), { size: v })} />
        <Slider label={tr('Zeilenabstand')} value={s.lineHeight} min={0.6} max={3} step={0.05} digits={2} unit="×" resetTo={1.15} onChange={(v) => st('lh', tr('Zeilenabstand'), { lineHeight: v })} />
        <Slider label={tr('Buchstabenabstand')} value={s.letterSpacing} min={-20} max={100} step={1} unit="px" resetTo={0} onChange={(v) => st('ls', tr('Buchstabenabstand'), { letterSpacing: v })} />
      </Section>

      <Section title={tr('Farbe')} defaultOpen>
        <ColorField label={s.gradient ? tr('Farbe oben/links') : tr('Textfarbe')} value={s.color} onChange={(c) => st('color', tr('Textfarbe'), { color: c })} />
        <CheckTile size="sm" on={!!s.gradient} onChange={(on) => st('grad-on', tr('Farbverlauf'), { gradient: on ? DEFAULTS.gradient : null })} label={tr('Farbverlauf')} />
        {s.gradient && (
          <>
            <ColorField label={tr('Zweite Farbe')} value={s.gradient.color} onChange={(c) => st('grad', tr('Farbverlauf'), { gradient: { ...s.gradient!, color: c } })} />
            <Slider label={tr('Richtung')} value={s.gradient.angle} min={0} max={359} step={1} unit="°" resetTo={90} hint={tr('0° = von links nach rechts, 90° = von oben nach unten')} onChange={(v) => st('grad', tr('Farbverlauf'), { gradient: { ...s.gradient!, angle: v } })} />
          </>
        )}
      </Section>

      <Section title={tr('Kontur')} enabled={!!s.stroke} onToggle={(on) => st('stroke-on', tr('Kontur'), { stroke: on ? DEFAULTS.stroke : null })}>
        {s.stroke && (
          <>
            <ColorField label={tr('Farbe')} value={s.stroke.color} onChange={(c) => st('stroke', tr('Kontur'), { stroke: { ...s.stroke!, color: c } })} />
            <Slider label={tr('Breite')} value={s.stroke.width} min={1} max={40} step={1} unit="px" resetTo={6} onChange={(v) => st('stroke', tr('Kontur'), { stroke: { ...s.stroke!, width: v } })} />
          </>
        )}
      </Section>

      <Section title={tr('Schatten')} enabled={!!s.shadow} onToggle={(on) => st('shadow-on', tr('Schatten'), { shadow: on ? DEFAULTS.shadow : null })}>
        {s.shadow && (
          <>
            <ColorField label={tr('Farbe')} value={s.shadow.color} onChange={(c) => st('shadow', tr('Schatten'), { shadow: { ...s.shadow!, color: c } })} />
            <Slider label={tr('Deckkraft')} value={Math.round(s.shadow.opacity * 100)} min={0} max={100} step={1} unit="%" resetTo={50} onChange={(v) => st('shadow', tr('Schatten'), { shadow: { ...s.shadow!, opacity: v / 100 } })} />
            <Slider label={tr('Weichheit')} value={s.shadow.blur} min={0} max={60} step={1} unit="px" resetTo={10} onChange={(v) => st('shadow', tr('Schatten'), { shadow: { ...s.shadow!, blur: v } })} />
            <Slider label={tr('Versatz waagrecht')} value={s.shadow.x} min={-40} max={40} step={1} unit="px" resetTo={0} onChange={(v) => st('shadow', tr('Schatten'), { shadow: { ...s.shadow!, x: v } })} />
            <Slider label={tr('Versatz senkrecht')} value={s.shadow.y} min={-40} max={40} step={1} unit="px" resetTo={4} onChange={(v) => st('shadow', tr('Schatten'), { shadow: { ...s.shadow!, y: v } })} />
          </>
        )}
      </Section>

      <Section title={tr('Hintergrund')} enabled={!!s.box} onToggle={(on) => st('box-on', tr('Hintergrund'), { box: on ? DEFAULTS.box : null })}>
        {s.box && (
          <>
            <ColorField label={tr('Farbe')} value={s.box.color} onChange={(c) => st('box', tr('Hintergrund'), { box: { ...s.box!, color: c } })} />
            <Slider label={tr('Deckkraft')} value={Math.round(s.box.opacity * 100)} min={0} max={100} step={1} unit="%" resetTo={60} onChange={(v) => st('box', tr('Hintergrund'), { box: { ...s.box!, opacity: v / 100 } })} />
            <Slider label={tr('Innenabstand')} value={s.box.padding} min={0} max={80} step={1} unit="px" resetTo={16} onChange={(v) => st('box', tr('Hintergrund'), { box: { ...s.box!, padding: v } })} />
            <Slider label={tr('Ecken runden')} value={s.box.radius} min={0} max={80} step={1} unit="px" resetTo={10} onChange={(v) => st('box', tr('Hintergrund'), { box: { ...s.box!, radius: v } })} />
          </>
        )}
      </Section>

      <Section title={tr('Animation')} defaultOpen>
        {ANIM_ROWS.map(([kind, label, key, max]) => {
          const ref = clip[key]
          const options = animsFor(kind)
          const current = ref ? TEXT_ANIMS.get(ref.id) : undefined
          return (
            <div key={kind} className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="w-20 shrink-0 text-xs">{tr(label)}</span>
                <select
                  value={ref?.id ?? ''}
                  data-anim={kind}
                  onChange={(e) => {
                    const m = TEXT_ANIMS.get(e.target.value)
                    upd(`anim-${kind}`, tr('Animation: {name}', { name: tr(label) }), { [key]: m ? { id: m.id, duration: m.duration[kind] } : null })
                    if (m) previewAnimation(clip.id, kind)
                  }}
                  className="min-w-0 flex-1 rounded-control border border-border bg-surface-2 px-2 py-1 text-xs"
                  title={current ? tr(current.description) : undefined}
                >
                  <option value="">{tr('Keine')}</option>
                  {ref && !current && <option value={ref.id}>{tr('{name} (fehlt)', { name: ref.id })}</option>}
                  {options.map((m) => (
                    <option key={m.id} value={m.id} title={tr(m.description)}>
                      {tr(m.name)}
                    </option>
                  ))}
                </select>
                <button
                  disabled={!current}
                  onClick={() => previewAnimation(clip.id, kind)}
                  className="rounded-control p-1 text-muted hover:bg-border hover:text-text disabled:opacity-30"
                  title={tr('Animation ansehen')}
                >
                  <Play size={13} />
                </button>
              </div>
              {ref && current && (
                <Slider
                  label={kind === 'loop' ? tr('Dauer eines Durchlaufs') : tr('Dauer')}
                  value={ref.duration}
                  min={0.1}
                  max={max}
                  step={0.05}
                  digits={2}
                  unit="s"
                  resetTo={current.duration[kind]}
                  onChange={(v) => upd(`anim-${kind}-d`, tr('Animation: {name}', { name: tr(label) }), { [key]: { id: ref.id, duration: v } })}
                />
              )}
            </div>
          )
        })}
      </Section>

      <Section title={tr('Lage')} defaultOpen>
        <TransformFields clip={clip} />
      </Section>
    </div>
  )
}

/** Animations-Arten: Art, Beschriftung, Feld im Clip, größte Dauer im Regler. */
const ANIM_ROWS = [
  ['in', tx('Erscheinen'), 'animIn', 3],
  ['out', tx('Verschwinden'), 'animOut', 3],
  ['loop', tx('Dauerhaft'), 'animLoop', 5]
] as const satisfies readonly (readonly [AnimKind, string, 'animIn' | 'animOut' | 'animLoop', number])[]

let previewTimer = 0
/**
 * Spielt den Teil des Clips ab, in dem die Animation zu sehen ist (wie beim Auswählen in anderen Schnittprogrammen),
 * und hält danach an – außer der Nutzer hat inzwischen selbst woanders hingespult.
 */
export function previewAnimation(clipId: string, kind: AnimKind): void {
  const s = useEditor.getState()
  const clip = s.project.clips.find((c): c is TextClip => c.id === clipId && c.type === 'text')
  if (!clip) return
  const end = clip.start + clip.duration
  const { inD, outD } = animWindows(clip, TEXT_ANIMS)
  const period = clip.animLoop?.duration ?? 1
  const [from, to] =
    kind === 'in'
      ? [clip.start, Math.min(end, clip.start + inD + 0.6)]
      : kind === 'out'
        ? [Math.max(clip.start, end - outD - 0.6), end]
        : [clip.start, Math.min(end, clip.start + Math.max(1.5, 2 * period))]
  window.clearTimeout(previewTimer)
  s.setPlayhead(from)
  setRate(1)
  previewTimer = window.setTimeout(() => {
    const now = useEditor.getState()
    if (now.rate === 1 && Math.abs(now.playhead - to) < 0.5) {
      setRate(0)
      // danach dort stehen bleiben, wo der Text ganz zu sehen ist
      now.setPlayhead(kind === 'out' ? from : Math.max(from, to - 1 / now.project.settings.fps))
    }
  }, (to - from) * 1000)
}

/** Aufklappbarer Abschnitt; optional mit Ein/Aus-Schalter (z. B. Kontur). */
function Section(props: { title: string; children: React.ReactNode; defaultOpen?: boolean; enabled?: boolean; onToggle?: (on: boolean) => void }): React.JSX.Element {
  const [open, setOpen] = useState(props.defaultOpen ?? false)
  const switchable = props.onToggle !== undefined
  const expanded = switchable ? open && !!props.enabled : open
  return (
    <div className="rounded-tile border border-white/6 bg-white/[0.03]" data-section={props.title}>
      <div className="flex h-10 items-center gap-1 pr-2 pl-1">
        <button className="flex h-8 flex-1 items-center gap-2 rounded-lg px-1.5 text-left text-[13px] font-semibold hover:bg-white/4" onClick={() => setOpen(!open)} aria-expanded={expanded}>
          <ChevronRight size={14} className={`shrink-0 text-dim transition-transform duration-150 ${expanded ? 'rotate-90' : ''}`} />
          {props.title}
        </button>
        {switchable && (
          <CheckButton
            small
            data-section-toggle
            on={!!props.enabled}
            title={`${props.title} an/aus`}
            onChange={(on) => {
              props.onToggle!(on)
              if (on) setOpen(true)
            }}
          />
        )}
      </div>
      {expanded && <div className="space-y-3 px-3 pt-0.5 pb-3">{props.children}</div>}
    </div>
  )
}

function Toggle(props: { active: boolean; disabled?: boolean; onClick: () => void; title: string; children: React.ReactNode }): React.JSX.Element {
  return (
    <button
      onClick={props.onClick}
      disabled={props.disabled}
      title={props.title}
      className={`min-w-8 rounded-control border px-2 py-1 text-xs disabled:opacity-30 ${props.active ? 'border-accent bg-accent/25 text-text' : 'border-border text-muted hover:text-text'}`}
    >
      {props.children}
    </button>
  )
}
