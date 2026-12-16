import { CheckCircle2, Download, FolderOpen, Loader2, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { downloadSize, formatBytes, missingDownloads, VAD_MODEL, WHISPER_ENGINE, WHISPER_MODELS } from '@shared/speech'
import { chooseModel, installModel, speechJobKey, useSpeech } from './speech-store'
import { useEditor } from './store'
import { TranscriptPanel } from './TranscriptPanel'

/**
 * Reiter „Untertitel“: Spracherkennung einrichten (Modell wählen + herunterladen),
 * danach Untertitel erzeugen (TranscriptPanel).
 */
export function CaptionLibrary(): React.JSX.Element {
  const status = useSpeech((s) => s.status)
  const modelId = useSpeech((s) => s.modelId)
  const downloadTotal = useSpeech((s) => s.downloadTotal)
  const job = useEditor((s) => s.jobs.find((j) => j.key === speechJobKey(modelId)))
  const busy = job?.state === 'queued' || job?.state === 'running'
  const missing = status ? missingDownloads(status, modelId) : []
  const ready = !!status && missing.length === 0
  const need = status ? downloadSize(status, modelId) : 0
  const current = WHISPER_MODELS.find((m) => m.id === modelId)
  const [pickModel, setPickModel] = useState(false)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-1 text-sm">
        <div>
          <h3 className="font-medium">Automatische Untertitel</h3>
          <p className="mt-1 text-xs text-muted">Veyra hört den Ton und schreibt mit – alles auf deinem PC, nichts wird hochgeladen.</p>
        </div>

        {ready && !pickModel ? (
          // eingerichtet → Modellwahl einklappen, damit die Ergebnisliste Platz hat
          <div className="flex items-center gap-2 text-xs" data-model-summary>
            <span className="font-medium">Modell</span>
            <span className="flex-1 truncate text-muted">
              {current?.name} · {formatBytes(current?.size ?? 0)}
            </span>
            <button onClick={() => setPickModel(true)} className="rounded-control px-1.5 py-0.5 text-muted hover:bg-surface-2 hover:text-text">
              Ändern
            </button>
          </div>
        ) : (
          <div className="space-y-1.5" role="radiogroup" aria-label="Sprachmodell">
            <div className="flex items-center text-xs font-medium">
              <span className="flex-1">Modell</span>
              {ready && (
                <button onClick={() => setPickModel(false)} className="rounded-control px-1.5 py-0.5 font-normal text-muted hover:bg-surface-2 hover:text-text">
                  Fertig
                </button>
              )}
            </div>
            {WHISPER_MODELS.map((m) => {
              const have = !!status?.models[m.id]
              const active = m.id === modelId
              return (
                <div
                  key={m.id}
                  role="radio"
                  aria-checked={active}
                  tabIndex={0}
                  data-model={m.id}
                  onClick={() => chooseModel(m.id)}
                  onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && chooseModel(m.id)}
                  className={`cursor-pointer rounded-control border px-2.5 py-2 ${active ? 'border-accent bg-accent/15' : 'border-border hover:border-muted'}`}
                >
                  <div className="flex items-center gap-2">
                    <span className={`h-3 w-3 shrink-0 rounded-full border ${active ? 'border-accent bg-accent' : 'border-muted'}`} />
                    <span className="font-medium">{m.name}</span>
                    {have && (
                      <span title="heruntergeladen" className="text-success">
                        <CheckCircle2 size={13} />
                      </span>
                    )}
                    <span className="ml-auto font-mono text-xs text-muted">{formatBytes(m.size)}</span>
                  </div>
                  <div className="mt-0.5 flex items-start gap-1 pl-5 text-xs text-muted">
                    <span className="flex-1">{m.detail}</span>
                    {have && (
                      <button
                        className="shrink-0 hover:text-danger"
                        title="Modell löschen (Platz freigeben)"
                        onClick={(e) => {
                          e.stopPropagation()
                          if (window.confirm(`Modell „${m.name}“ (${formatBytes(m.size)}) löschen? Es kann jederzeit neu heruntergeladen werden.`)) void window.veyra.speechRemoveModel(m.id)
                        }}
                      >
                        <Trash2 size={12} />
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}

        {!status ? (
          <p className="text-xs text-muted">Prüfe, was schon da ist …</p>
        ) : busy ? (
          <div className="space-y-1.5 rounded-control border border-border p-2.5" data-speech="busy">
            <div className="flex items-center gap-2 text-xs">
              <Loader2 size={13} className="animate-spin text-accent" />
              <span className="flex-1">{job.state === 'queued' ? 'Wartet …' : 'Wird heruntergeladen …'}</span>
              <span className="font-mono">{Math.floor(job.progress * 100)} %</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
              <div className="h-full bg-accent transition-[width]" style={{ width: `${job.progress * 100}%` }} />
            </div>
            <div className="flex items-center text-xs text-muted">
              {downloadTotal > 0 && (
                <span className="flex-1 font-mono">
                  {formatBytes(job.progress * downloadTotal)} von {formatBytes(downloadTotal)}
                </span>
              )}
              <button onClick={() => void window.veyra.jobsCancel(job.id)} className="ml-auto flex items-center gap-1 rounded-control px-1.5 py-0.5 hover:bg-border hover:text-text">
                <X size={12} /> Abbrechen
              </button>
            </div>
          </div>
        ) : ready ? (
          <div className="space-y-2.5" data-speech="ready">
            <div className="flex items-center gap-1.5 text-xs font-medium text-success">
              <CheckCircle2 size={14} /> Spracherkennung ist bereit
            </div>
            <TranscriptPanel />
          </div>
        ) : (
          <div className="space-y-2 text-xs" data-speech="setup">
            {job?.state === 'error' && <p className="text-danger">Download fehlgeschlagen: {job.error}</p>}
            <button
              onClick={() => void installModel()}
              className="flex w-full items-center justify-center gap-1.5 rounded-control bg-accent px-3 py-1.5 text-sm text-white hover:bg-accent-hover"
            >
              <Download size={14} /> {job?.state === 'error' ? 'Nochmal versuchen' : 'Herunterladen'} ({formatBytes(need)})
            </button>
            <p className="text-muted">
              Einmalig nötig, du kannst währenddessen weiterarbeiten. Enthält:{' '}
              {[
                missing.includes('model') && `Sprachmodell (${formatBytes(WHISPER_MODELS.find((m) => m.id === modelId)?.size ?? 0)})`,
                missing.includes('engine') && `Programm whisper.cpp (${formatBytes(WHISPER_ENGINE.size)})`,
                missing.includes('vad') && `Pausen-Erkennung (${formatBytes(VAD_MODEL.size)})`
              ]
                .filter(Boolean)
                .join(', ')}
              .
            </p>
          </div>
        )}

        {status && (status.engine || status.vad || Object.values(status.models).some(Boolean)) && (
          <button onClick={() => void window.veyra.showInFolder(status.dir)} className="flex items-center gap-1 text-xs text-muted hover:text-text" title={status.dir}>
            <FolderOpen size={12} /> Speicherort öffnen
          </button>
        )}
      </div>
    </div>
  )
}
