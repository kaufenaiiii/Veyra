import { Copy, FolderOpen, Trash2 } from 'lucide-react'
import { contextMenu } from '../ui/ContextMenu'
import { toast } from './toast'
import { useState } from 'react'
import { AudioLines, Film, Image as ImageIcon, Import, Plus, TriangleAlert, Zap } from 'lucide-react'
import { mediaUrl } from '@shared/media-url'
import type { MediaCacheInfo } from '@shared/ipc'
import { formatLength } from '@shared/recent'
import { StripScrub, useScrub } from '../ui/StripScrub'
import { LibraryAction } from './LibraryAction'
import type { MediaItem } from '@shared/project/types'
import { MEDIA_DRAG_TYPE, setDraggedMedia } from '../timeline/Timeline'
import { useEditor } from './store'
import { t } from '../i18n'

/** Medienbibliothek: Import per Knopf oder Drag & Drop, Vorschaubilder, Ziehen auf die Timeline. */
export function MediaLibrary(): React.JSX.Element {
  const media = useEditor((s) => s.project.media)
  const cache = useEditor((s) => s.mediaCache)
  const jobs = useEditor((s) => s.jobs)
  const [dropActive, setDropActive] = useState(false)

  async function importDialog(): Promise<void> {
    const paths = await window.veyra.pickMedia()
    await useEditor.getState().importPaths(paths)
  }

  function onDrop(e: React.DragEvent): void {
    e.preventDefault()
    setDropActive(false)
    const paths = [...e.dataTransfer.files].map((f) => window.veyra.getPathForFile(f)).filter(Boolean)
    void useEditor.getState().importPaths(paths)
  }

  return (
    <div
      className={`relative flex min-h-0 flex-1 flex-col gap-3.5 rounded-[14px] transition-shadow ${dropActive ? 'shadow-[0_0_0_2px_var(--color-accent)]' : ''}`}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDropActive(true)
        }
      }}
      onDragLeave={() => setDropActive(false)}
      onContextMenu={(e) => contextMenu(e, [{ label: t('Medien importieren …'), icon: Import, hint: t('Strg+I'), run: importDialog }])}
      onDrop={onDrop}
    >
      <LibraryAction onClick={() => void importDialog()} title={t('Videos, Musik oder Bilder hinzufügen (Strg+I)')}>
        <Plus size={16} strokeWidth={2} /> {t('Videos importieren')}
      </LibraryAction>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {media.length === 0 ? (
          <button
            type="button"
            onClick={() => void importDialog()}
            className="flex h-full min-h-40 w-full flex-col items-center justify-center gap-2 rounded-[14px] border-2 border-dashed border-white/10 text-sm text-muted transition-colors hover:border-accent hover:text-text"
          >
            <Import size={28} />
            {t('Videos, Musik oder Bilder hierher ziehen')}
            <span className="text-xs">{t('oder klicken zum Auswählen')}</span>
          </button>
        ) : (
          <div className="grid grid-cols-2 gap-x-3 gap-y-4 pt-1 pb-1">
            {media.map((m) => (
              <MediaTile
                key={m.id}
                m={m}
                info={cache[m.path]}
                proxyRunning={jobs.some((j) => j.key === `proxy:${m.path}` && j.state === 'running')}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

/** Kachel: Vorschaubild, beim Drüberfahren das Video an der Mausposition (Filmstreifen), Länge, Name. */
function MediaTile(props: { m: MediaItem; info: MediaCacheInfo | undefined; proxyRunning: boolean }): React.JSX.Element {
  const { m, info } = props
  const poster = info?.poster ?? null
  const strip = info?.filmstrip ?? null
  const proxy = !!info?.proxy
  const { scrub, handlers } = useScrub(!!strip)
  const Icon = m.kind === 'audio' ? AudioLines : m.kind === 'image' ? ImageIcon : Film
  return (
    <div
      draggable
      data-media-tile={m.id}
      onContextMenu={(e) => {
        const s = useEditor.getState()
        const used = s.project.clips.some((c) => c.type === 'media' && c.mediaId === m.id)
        contextMenu(e, [
          { label: t('Zur Timeline hinzufügen'), icon: Plus, run: () => s.addMediaToTimeline(m.id) },
          { label: t('Dateipfad kopieren'), icon: Copy, run: async () => {
            await navigator.clipboard.writeText(m.path)
            toast(t('Dateipfad kopiert'))
          } },
          { label: t('Im Explorer anzeigen'), icon: FolderOpen, run: () => window.veyra.showInFolder(m.path) },
          { label: used ? t('In der Timeline verwendet') : t('Aus Bibliothek entfernen'), disabled: used, divider: true, icon: Trash2, danger: true,
            run: () => s.exec({ label: t('Medium entfernen'), run: (p) => p.clips.some((c) => c.type === 'media' && c.mediaId === m.id)
              ? p : { ...p, media: p.media.filter((item) => item.id !== m.id) } }) }
        ])
      }}
      onDragStart={(e) => {
        e.dataTransfer.setData(MEDIA_DRAG_TYPE, m.id)
        e.dataTransfer.effectAllowed = 'copy'
        setDraggedMedia(m.id)
      }}
      onDragEnd={() => setDraggedMedia(null)}
      onDoubleClick={() => useEditor.getState().addMediaToTimeline(m.id)}
      title={`${m.path}\n${t('Doppelklick: ans Ende der Timeline')}\n${t('Oder auf die Timeline ziehen')}`}
      className="group flex min-w-0 cursor-grab flex-col gap-[7px] transition-transform duration-300 ease-veyra hover:-translate-y-0.5"
    >
      <div className="relative flex aspect-video items-center justify-center overflow-hidden rounded-[10px] bg-black/50 shadow-[0_8px_24px_rgba(0,0,0,0.35)]" {...handlers}>
        {poster ? <img src={mediaUrl(poster)} className="h-full w-full object-cover" draggable={false} /> : <Icon size={22} className="text-muted" />}
        {strip && scrub && <StripScrub strip={strip} scrub={scrub} />}
        {m.kind !== 'image' && (
          <span className="absolute right-1.5 bottom-1.5 rounded-md bg-black/60 px-1.5 py-px text-[10px] text-[#e6e9f2] tabular-nums">
            {formatLength(scrub ? scrub.frac * m.duration : m.duration)}
          </span>
        )}
        {info?.missing && (
          <span className="absolute inset-0 flex items-center justify-center gap-1 bg-black/70 text-xs text-danger">
            <TriangleAlert size={14} /> {t('Datei fehlt')}
          </span>
        )}
        {(proxy || props.proxyRunning) && (
          <span
            title={proxy ? t('Proxy fertig – Vorschau springt schneller') : t('Proxy wird erzeugt …')}
            className={`absolute top-1.5 left-1.5 rounded-md bg-black/60 p-0.5 ${proxy ? 'text-success' : 'animate-pulse text-muted'}`}
          >
            <Zap size={11} />
          </span>
        )}
      </div>
      <span className="truncate text-xs text-[#c9cfdc]">{m.name}</span>
    </div>
  )
}
