import { FileDown, Loader2, Mic, RefreshCw, X } from 'lucide-react'
import { useEffect, useMemo } from 'react'
import { allCaptions, CAPTION_LENGTHS, type CaptionLength } from '@shared/project/captions'
import { SPEECH_LANGUAGES, type SpeechLanguage } from '@shared/speech'
import { audioSources } from '@shared/transcript'
import { CaptionList } from './CaptionList'
import { CaptionStylePicker } from './CaptionStylePicker'
import { saveSrt } from './srt-save'
import { chooseCaptionLength, chooseLanguage, generateCaptions, loadTranscripts, useSpeech } from './speech-store'
import { useEditor } from './store'
import { t } from '../i18n'

const minutes = (secs: number): string => (secs < 90 ? `${Math.max(1, Math.round(secs))} s` : `${Math.round(secs / 60)} min`)

/**
 * Untertitel erzeugen (Reiter „Untertitel“, wenn die Spracherkennung bereit ist):
 * Sprache + Länge wählen → erkennen (Hintergrund-Job) → automatisch auf die Timeline →
 * darunter Stil-Vorlagen und die bearbeitbare Liste.
 */
export function TranscriptPanel(): React.JSX.Element {
  const project = useEditor((s) => s.project)
  const language = useSpeech((s) => s.language)
  const length = useSpeech((s) => s.captionLength)
  const modelId = useSpeech((s) => s.modelId)
  const missing = useSpeech((s) => s.missing)
  const loaded = useSpeech((s) => s.loaded)
  const allJobs = useEditor((s) => s.jobs)
  const jobs = allJobs.filter((j) => j.kind === 'transcribe')
  const active = jobs.filter((j) => j.state === 'queued' || j.state === 'running')
  const failed = jobs.find((j) => j.state === 'error')

  // nur neu laden, wenn sich ändert, welche Dateien/Teile gebraucht werden (nicht bei jeder Änderung)
  const sources = useMemo(() => audioSources(project), [project])
  const sourcesKey = JSON.stringify(sources)
  useEffect(() => {
    void loadTranscripts()
  }, [sourcesKey, modelId, language])

  const captions = useMemo(() => allCaptions(project), [project])
  const has = captions.length > 0

  // Fortschritt über alle laufenden Dateien (meist nur eine)
  const progress = active.length ? active.reduce((s, j) => s + j.progress, 0) / active.length : 0
  const running = active.find((j) => j.state === 'running')
  const eta = running?.startedAt && running.progress > 0.03 ? (((Date.now() - running.startedAt) / running.progress) * (1 - running.progress)) / 1000 : null

  const start = (): void => {
    if (has && !window.confirm(t('Die {n} vorhandenen Untertitel werden durch neue ersetzt (Rückgängig mit Strg+Z möglich). Weiter?', { n: captions.length }))) return
    void generateCaptions()
  }

  return (
    <div className="space-y-2.5" data-transcript>
      <div className="grid grid-cols-[3.5rem_1fr] items-center gap-x-2 gap-y-1.5">
        <span className="text-xs">{t('Sprache')}</span>
        <select
          value={language}
          data-language
          disabled={active.length > 0}
          onChange={(e) => chooseLanguage(e.target.value as SpeechLanguage)}
          className="min-w-0 rounded-control border border-border bg-surface-2 px-2 py-1 text-xs"
        >
          {SPEECH_LANGUAGES.map(([id, name]) => (
            <option key={id} value={id}>
              {name}
            </option>
          ))}
        </select>
        <span className="text-xs">{t('Länge')}</span>
        <select
          value={length}
          data-caption-length
          onChange={(e) => chooseCaptionLength(e.target.value as CaptionLength)}
          className="min-w-0 rounded-control border border-border bg-surface-2 px-2 py-1 text-xs"
          title={t('Wie viel Text höchstens in einem Untertitel steht')}
        >
          {Object.entries(CAPTION_LENGTHS).map(([id, l]) => (
            <option key={id} value={id}>
              {t(l.name)}
            </option>
          ))}
        </select>
      </div>

      {active.length > 0 ? (
        <div className="space-y-1.5 rounded-control border border-border p-2.5" data-transcribe="busy">
          <div className="flex items-center gap-2 text-xs">
            <Loader2 size={13} className="animate-spin text-accent" />
            <span className="flex-1">{running ? t('Erkenne Sprache …') : t('Wartet …')}</span>
            <span className="font-mono">{Math.floor(progress * 100)} %</span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-surface-2">
            <div className="h-full bg-accent transition-[width]" style={{ width: `${progress * 100}%` }} />
          </div>
          <div className="flex items-center text-xs text-muted">
            <span className="flex-1">{eta !== null ? t('noch ca. {time}', { time: minutes(eta) }) : t('Startet …')}</span>
            <button
              onClick={() => active.forEach((j) => void window.veyra.jobsCancel(j.id))}
              className="flex items-center gap-1 rounded-control px-1.5 py-0.5 hover:bg-border hover:text-text"
            >
              <X size={12} /> {t('Abbrechen')}
            </button>
          </div>
          <p className="text-xs text-muted">{t('Du kannst weiterarbeiten. Danach landen die Untertitel automatisch auf der Timeline. Fertige Teile bleiben gespeichert, auch wenn du abbrichst.')}</p>
        </div>
      ) : !sources.length && !has ? (
        <p className="text-xs text-muted" data-transcribe="empty">
          {t('Leg zuerst ein Video oder eine Tonspur mit Sprache auf die Timeline.')}
        </p>
      ) : (
        <div className="space-y-1.5 text-xs">
          {failed && <p className="text-danger">{t('Erkennung fehlgeschlagen: {error}', { error: failed.error ?? '' })}</p>}
          {has ? (
            <button
              data-transcribe="start"
              onClick={start}
              disabled={!sources.length}
              className="flex w-full items-center justify-center gap-1.5 rounded-control border border-border px-3 py-1 text-xs hover:bg-surface-2 disabled:opacity-50"
            >
              <RefreshCw size={12} /> {t('Neu erzeugen')}
            </button>
          ) : (
            <button
              data-transcribe="start"
              onClick={start}
              className="flex w-full items-center justify-center gap-1.5 rounded-control bg-accent px-3 py-1.5 text-sm text-white hover:bg-accent-hover"
            >
              <Mic size={14} /> {t('Untertitel erzeugen')}
            </button>
          )}
          {loaded && sources.length > 0 && (
            <p className="text-muted">
              {missing > 0
                ? has
                  ? t('{time} Ton noch nicht erkannt – nur die Teile, die auf der Timeline benutzt werden.', { time: minutes(missing) })
                  : t('{time} Ton werden erkannt – nur die Teile, die auf der Timeline benutzt werden.', { time: minutes(missing) })
                : has
                  ? ''
                  : t('Schon erkannt – geht sofort.')}
            </p>
          )}
        </div>
      )}

      <CaptionStylePicker first={captions[0]} />

      {has && (
        <button
          data-action="save-srt"
          onClick={() => void saveSrt()}
          className="flex w-full items-center justify-center gap-1.5 rounded-control border border-border px-3 py-1 text-xs hover:bg-surface-2"
          title={t('Untertitel als Datei speichern (SRT) – z. B. zum Hochladen bei YouTube. Ins Video einbrennen: beim Exportieren.')}
        >
          <FileDown size={12} /> {t('Als SRT-Datei speichern')}
        </button>
      )}

      {has && <CaptionList captions={captions} />}
    </div>
  )
}
