import { create } from 'zustand'
import { Film, Focus, Vibrate, ZoomIn, ZoomOut, type LucideIcon } from 'lucide-react'
import { applyZoomPreset, canZoom, ZOOM_PRESETS, ZOOM_STRENGTHS, zoomRange, type ZoomPreset, type ZoomStrength } from '@shared/project/zoom-presets'
import type { MediaClip } from '@shared/project/types'
import { onClip } from './keyframe-actions'
import { setRate, useEditor } from './store'
import { toast } from './toast'
import { Section } from '../ui/Section'
import { Segmented } from '../ui/Segmented'
import { t, tx } from '../i18n'

/** Gewählte Stärke bleibt beim Wechsel zwischen Clips erhalten. */
export const useZoomStrength = create<{ strength: ZoomStrength }>(() => ({ strength: 'mittel' }))

const ICONS: Record<string, LucideIcon> = { 'punch-in': Focus, 'slow-in': ZoomIn, 'slow-out': ZoomOut, 'ken-burns': Film, 'zoom-shake': Vibrate }
const STRENGTH_LABEL: Record<ZoomStrength, string> = { leicht: tx('Leicht'), mittel: tx('Mittel'), stark: tx('Stark') }

/** Vorlage auf den Clip anwenden (ein Rückgängig-Schritt); Abspielkopf an den Anfang der Vorlage. */
export function applyZoom(clip: MediaClip, preset: ZoomPreset): void {
  const s = useEditor.getState()
  if (!canZoom(s.project, clip.id)) return toast(t('Die Spur ist gesperrt – erst entsperren.'))
  const playhead = s.playhead
  if (preset.scope === 'playhead' && !onClip(clip, playhead)) return toast(t('„{name}“ beginnt am Abspielkopf – erst den Abspielkopf auf den Clip stellen.', { name: t(preset.name) }))
  const strength = useZoomStrength.getState().strength
  s.exec({ label: t('Zoom-Vorlage „{name}“', { name: t(preset.name) }), run: (p) => applyZoomPreset(p, clip.id, preset.id, playhead, strength) })
  if (s.rate !== 0) setRate(0)
  s.setPlayhead(zoomRange(clip, preset, playhead).t0)
  toast(t('„{name}“ gesetzt – Leertaste zum Ansehen. Anpassen über die Keyframes.', { name: t(preset.name) }))
}

/** Zoom-Vorlagen mit einem Klick (Eigenschaften eines Videos/Bilds). */
export function ZoomPresets({ clip }: { clip: MediaClip }): React.JSX.Element {
  const strength = useZoomStrength((s) => s.strength)
  const usable = useEditor((s) => canZoom(s.project, clip.id))
  return (
    <Section
      id="zoom"
      title={t('Zoom-Vorlagen')}
      icon={<ZoomIn size={15} />}
      defaultOpen={false}
      info={t('Ein Klick setzt eine fertige Bewegung. Punch-in und Zoom-Shake beginnen am Abspielkopf, die anderen gehen über den ganzen Clip. Danach lässt sich alles unter „Lage & Größe“ über die Keyframes anpassen.')}
      data={{ 'data-zoom-presets': '' }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs text-muted">{t('Stärke')}</span>
        <Segmented
          size="sm"
          className="w-[180px]"
          aria-label={t('Wie stark gezoomt und bewegt wird')}
          value={strength}
          onChange={(z) => useZoomStrength.setState({ strength: z })}
          options={ZOOM_STRENGTHS.map((z) => ({ value: z, label: t(STRENGTH_LABEL[z]), data: { 'data-zoom-strength': z } }))}
        />
      </div>
      <div className="grid grid-cols-2 gap-1">
        {ZOOM_PRESETS.map((z) => {
          const Icon = ICONS[z.id] ?? ZoomIn
          return (
            <button
              key={z.id}
              type="button"
              data-zoom-preset={z.id}
              title={t(z.description)}
              onClick={() => applyZoom(clip, z)}
              className={`flex items-center gap-1.5 rounded-control border border-border px-2 py-1.5 text-left text-xs hover:border-accent hover:bg-surface-2 ${usable ? '' : 'opacity-40'}`}
            >
              <Icon size={14} className="shrink-0 text-accent" />
              <span className="truncate">{t(z.name)}</span>
            </button>
          )
        })}
      </div>
    </Section>
  )
}
