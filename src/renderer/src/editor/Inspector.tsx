import { StereoMeter } from './StereoMeter'
import { formatTimecode } from '@shared/time'
import { getMedia, getTrack, updateClipAudio } from '@shared/project/timeline'
import { BeatSyncPanel } from './BeatSyncPanel'
import { BeatsPanel } from './BeatsPanel'
import { CutoutPanel } from './CutoutPanel'
import { useBeatTool } from './beat-tool'
import { ClipEffects, EffectClipInspector } from './EffectsPanel'
import { useSilenceTool } from './silence-tool'
import { SilencePanel } from './SilencePanel'
import { Slider } from './Slider'
import { SpeedControl } from './SpeedControl'
import { TextInspector } from './TextInspector'
import { ClipTransition, TransitionInspector } from './TransitionPanel'
import { TransformFields } from './TransformFields'
import { ZoomPresets } from './ZoomPresets'
import { useEditor } from './store'
import { FillAllButton } from './ProjectFormat'
import { Segmented } from '../ui/Segmented'
import { mediaUrl } from '@shared/media-url'
import { formatLength } from '@shared/recent'
import { useLayout, type InspectorTab } from './layout-store'
import { CheckTile } from '../ui/CheckTile'
import { InfoTip, Section } from '../ui/Section'
import { Move, Volume2 } from 'lucide-react'
import { tr, tx } from '../i18n'
import { projectDisplayName } from '@shared/project/factory'

/** Kopf der Eigenschaften: Vorschaubild + Name + Art – oder ein Titel */
function Head(props: { title: string; sub?: string; thumb?: string | null; tip?: string }): React.JSX.Element {
  return (
    <div className="flex min-h-[54px] shrink-0 items-center gap-3" title={props.tip}>
      {props.thumb !== undefined && (
        <div className="h-10 w-[72px] shrink-0 overflow-hidden rounded-lg bg-white/6">
          {props.thumb && <img src={mediaUrl(props.thumb)} className="h-full w-full object-cover" draggable={false} />}
        </div>
      )}
      <div className="flex min-w-0 flex-col gap-0.5">
        <h2 className="truncate text-sm font-semibold">{props.title}</h2>
        {props.sub && <span className="truncate text-xs text-muted">{props.sub}</span>}
      </div>
    </div>
  )
}

const KIND: Record<string, string> = { video: tx('Video'), audio: tx('Ton'), image: tx('Bild') }
const TAB_LABEL: Record<InspectorTab, string> = { bild: tx('Bild'), effekte: tx('Effekte'), ton: tx('Ton'), tempo: tx('Tempo') }

/** Eigenschaften des gewählten Clips (oder des Projekts, wenn nichts gewählt ist). */
export function Inspector(): React.JSX.Element {
  const project = useEditor((s) => s.project)
  const selection = useEditor((s) => s.selection)
  const transitionSel = useEditor((s) => s.transitionSel)
  const useProxies = useEditor((s) => s.useProxies)
  const cache = useEditor((s) => s.mediaCache)
  const wanted = useLayout((s) => s.inspectorTab)
  const allTabs = useLayout((s) => s.allInspectorTabs)
  const selected = selection.length === 1 ? project.clips.find((c) => c.id === selection[0]) : undefined
  const clip = selected?.type === 'media' ? selected : undefined
  const textClip = selected?.type === 'text' ? selected : undefined
  const effectClip = selected?.type === 'effect' ? selected : undefined
  const media = clip ? getMedia(project, clip.mediaId) : undefined
  // Bild-Einstellungen nur für Videos/Bilder auf einer Videospur (auf Tonspuren zählt nur der Ton)
  const visual = !!clip && !!media && media.kind !== 'audio' && getTrack(project, clip.trackId)?.kind === 'video'
  const fps = project.settings.fps
  const exec = useEditor.getState().exec
  const silenceOpen = useSilenceTool((s) => s.open)
  const beatToolOpen = useBeatTool((s) => s.open)

  // Reiter, die dieser Clip hat; der gewählte bleibt, solange es ihn gibt
  const tabs: InspectorTab[] =
    clip && media ? [...(visual ? (['bild', 'effekte'] as const) : []), ...(media.hasAudio ? ['ton' as const] : []), ...(media.kind !== 'image' ? ['tempo' as const] : [])] : []
  const tab: InspectorTab = tabs.includes(wanted) ? wanted : (tabs[0] ?? 'bild')
  const show = (t: InspectorTab): boolean => tabs.includes(t) && (allTabs || tab === t)

  let head: React.ReactNode
  let body: React.ReactNode
  if (silenceOpen || beatToolOpen) {
    head = <Head title={tr('Werkzeug')} sub={silenceOpen ? tr('Stille entfernen') : tr('Auf den Beat')} />
    body = silenceOpen ? <SilencePanel /> : <BeatSyncPanel />
  } else if (transitionSel) {
    head = <Head title={tr('Übergang')} sub={tr('zwischen zwei Clips')} />
    body = <TransitionInspector key={transitionSel} clipId={transitionSel} />
  } else if (textClip) {
    head = <Head title={tr('Text')} sub={tr('{time} lang', { time: formatLength(textClip.duration) })} />
    body = <TextInspector key={textClip.id} clip={textClip} />
  } else if (effectClip) {
    head = <Head title={tr('Effekt-Clip')} sub={tr('wirkt auf alle Videos darunter')} />
    body = <EffectClipInspector key={effectClip.id} clip={effectClip} />
  } else if (clip && media) {
    head = (
      <Head
        title={media.name}
        sub={`${tr(KIND[media.kind] ?? 'Clip')} · ${tr('{time} lang', { time: formatLength(clip.duration) })}`}
        thumb={cache[media.path]?.poster ?? null}
        tip={`${media.path}\n${tr('Start {start} · Länge {length} · Quelle ab {source}', { start: formatTimecode(clip.start, fps), length: formatTimecode(clip.duration, fps), source: formatTimecode(clip.sourceIn, fps) })}`}
      />
    )
    body = (
      <>
        {show('bild') && (
          <>
            <Section
              id="transform"
              title={tr('Lage & Größe')}
              icon={<Move size={15} />}
              info={tr('Clip im Vorschaubild mit der Maus verschieben, an den Ecken größer/kleiner ziehen. Die Raute ◇ neben einem Regler setzt einen Keyframe am Abspielkopf – zwei Keyframes mit verschiedenen Werten ergeben eine Bewegung (z. B. langsamer Zoom).')}
            >
              <TransformFields key={clip.id} clip={clip} hints={false} />
            </Section>
            <ZoomPresets key={`zoom:${clip.id}`} clip={clip} />
            <CutoutPanel key={`cut:${clip.id}`} clip={clip} />
          </>
        )}
        {show('effekte') && (
          <>
            <ClipEffects key={`fx:${clip.id}`} clip={clip} />
            <ClipTransition key={`tr:${clip.id}`} clip={clip} />
          </>
        )}
        {show('ton') && (
          <>
            <Section
              id="volume"
              title={tr('Lautstärke & Blenden')}
              icon={<Volume2 size={15} />}
              info={tr('Doppelklick auf einen Regler setzt ihn zurück. Ein-/Ausblenden: der Ton wird am Anfang/Ende weich lauter bzw. leiser.')}
            >
              <div className="flex items-stretch gap-3">
                <div className="min-w-0 flex-1 space-y-3">
                  <Slider
                    label={tr('Lautstärke')}
                    value={clip.volume * 100}
                    min={0}
                    max={200}
                    step={1}
                    unit="%"
                    resetTo={100}
                    onChange={(v) => exec({ label: tr('Lautstärke ändern'), mergeKey: `vol:${clip.id}`, run: (p) => updateClipAudio(p, clip.id, { volume: v / 100 }) })}
                  />
                  <Slider
                    label={tr('Einblenden')}
                    value={clip.fadeIn}
                    min={0}
                    max={Math.min(10, clip.duration)}
                    step={0.1}
                    unit="s"
                    resetTo={0}
                    onChange={(v) => exec({ label: tr('Einblenden ändern'), mergeKey: `fin:${clip.id}`, run: (p) => updateClipAudio(p, clip.id, { fadeIn: v }) })}
                  />
                  <Slider
                    label={tr('Ausblenden')}
                    value={clip.fadeOut}
                    min={0}
                    max={Math.min(10, clip.duration)}
                    step={0.1}
                    unit="s"
                    resetTo={0}
                    onChange={(v) => exec({ label: tr('Ausblenden ändern'), mergeKey: `fout:${clip.id}`, run: (p) => updateClipAudio(p, clip.id, { fadeOut: v }) })}
                  />
                </div>
                <StereoMeter />
              </div>
            </Section>
            <BeatsPanel key={`beats:${clip.id}`} clip={clip} />
          </>
        )}
        {show('tempo') && <SpeedControl key={`speed:${clip.id}`} clip={clip} />}
      </>
    )
  } else if (selection.length > 1) {
    head = <Head title={tr('{n} Clips ausgewählt', { n: selection.length })} sub={tr('Entf löscht alle, Strg+C kopiert sie')} />
    body = null
  } else {
    head = <Head title={tr('Kein Clip ausgewählt')} sub={tr('Klick in der Timeline auf einen Clip.')} />
    body = (
      <>
        <div className="space-y-2 rounded-tile border border-white/6 bg-white/[0.03] p-3">
          <div className="flex items-center gap-1">
            <div className="min-w-0 flex-1 truncate font-semibold">{projectDisplayName(project.name)}</div>
            <InfoTip text={tr('Das Bildformat (Quer, Hochkant, Quadrat) stellst du oben über dem Video ein. Wähle einen Clip in der Timeline, um Lage, Effekte, Ton und Tempo einzustellen – oder einen Text, um ihn zu gestalten. Übergänge: mit der Maus auf einen Schnitt zwischen zwei Videos fahren und auf „+“ klicken.')} />
          </div>
          <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-xs text-muted">
            <span>{tr('Größe')}</span>
            <span className="text-[#c9cfdc] tabular-nums">
              {project.settings.width}×{project.settings.height}
            </span>
            <span>{tr('Bildrate')}</span>
            <span className="text-[#c9cfdc] tabular-nums">{project.settings.fps} fps</span>
            <span>{tr('Medien')}</span>
            <span className="text-[#c9cfdc] tabular-nums">{project.media.length}</span>
            <span>{tr('Clips')}</span>
            <span className="text-[#c9cfdc] tabular-nums">{project.clips.length}</span>
          </div>
        </div>
        <FillAllButton />
        <CheckTile on={useProxies} onChange={(on) => useEditor.getState().setUseProxies(on)} label={tr('Proxys für die Vorschau benutzen')} hint={tr('Lange Videos laufen damit flüssiger')} />
      </>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-4">
      {head}
      {tabs.length > 1 && !allTabs && (
        <Segmented
          aria-label={tr('Eigenschaften')}
          value={tab}
          onChange={(t) => useLayout.setState({ inspectorTab: t })}
          options={tabs.map((t) => ({ value: t, label: tr(TAB_LABEL[t]), data: { 'data-inspector-tab': t } }))}
        />
      )}
      <div key={clip ? `${clip.id}:${tab}` : undefined} className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1 pb-2 text-sm">
        {body}
      </div>
    </div>
  )
}
