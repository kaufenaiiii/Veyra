import { create } from 'zustand'
import { DEFAULT_MODEL_ID, downloadSize, SPEECH_LANGUAGES, whisperModel, type SpeechLanguage, type SpeechStatus, type TranscribeRequest } from '@shared/speech'
import { applyCaptionLook, CAPTION_PRESETS, DEFAULT_CAPTION_PRESET, lookOf, presetLook } from '@shared/project/caption-styles'
import { allCaptions, CAPTION_LENGTHS, groupWords, placeCaptions, type CaptionLength } from '@shared/project/captions'
import { audioSources, wordsOnTimeline, type Word } from '@shared/transcript'
import { toast } from './toast'
import { useEditor } from './store'
import { t } from '../i18n'

const MODEL_KEY = 'veyra.speechModel'
const LANG_KEY = 'veyra.speechLanguage'
const LENGTH_KEY = 'veyra.captionLength'
const PRESET_KEY = 'veyra.captionPreset'

/** Zustand der Spracherkennung: was ist eingerichtet, welches Modell/welche Sprache, erkannte Wörter. */
export const useSpeech = create<{
  status: SpeechStatus | null
  modelId: string
  language: SpeechLanguage
  /** Gesamtgröße des laufenden Downloads (für „x MB von y MB“) */
  downloadTotal: number
  /** erkannte Wörter je Medien-ID (Zeiten in der Datei) */
  words: Record<string, Word[]>
  /** Sekunden Ton der Timeline-Dateien, die noch nicht erkannt sind (in 5-Minuten-Abschnitten gezählt) */
  missing: number
  loaded: boolean
  /** Länge der Untertitel beim Einfügen */
  captionLength: CaptionLength
  /** Stil-Vorlage für neue Untertitel (wenn noch keine da sind) */
  captionPreset: string
  /** nach der laufenden Erkennung automatisch einfügen */
  pendingPlace: boolean
}>(() => {
  const saved = localStorage.getItem(MODEL_KEY)
  const lang = localStorage.getItem(LANG_KEY)
  const len = localStorage.getItem(LENGTH_KEY)
  const preset = localStorage.getItem(PRESET_KEY)
  return {
    status: null,
    modelId: saved && whisperModel(saved) ? saved : DEFAULT_MODEL_ID,
    language: SPEECH_LANGUAGES.some(([id]) => id === lang) ? (lang as SpeechLanguage) : 'de',
    downloadTotal: 0,
    words: {},
    missing: 0,
    loaded: false,
    captionLength: len && len in CAPTION_LENGTHS ? (len as CaptionLength) : 'medium',
    captionPreset: CAPTION_PRESETS.some((x) => x.id === preset) ? preset! : DEFAULT_CAPTION_PRESET,
    pendingPlace: false
  }
})

export async function refreshSpeech(): Promise<void> {
  useSpeech.setState({ status: await window.veyra.speechStatus() })
}

export function chooseModel(id: string): void {
  if (!whisperModel(id)) return
  localStorage.setItem(MODEL_KEY, id)
  useSpeech.setState({ modelId: id, words: {}, loaded: false })
  void loadTranscripts()
}

export function chooseLanguage(lang: SpeechLanguage): void {
  localStorage.setItem(LANG_KEY, lang)
  useSpeech.setState({ language: lang, words: {}, loaded: false })
  void loadTranscripts()
}

/** Download für das gewählte Modell starten (läuft als Hintergrund-Job). */
export async function installModel(id = useSpeech.getState().modelId): Promise<void> {
  const st = useSpeech.getState().status
  useSpeech.setState({ downloadTotal: st ? downloadSize(st, id) : 0 })
  await window.veyra.speechInstall(id)
}

export const speechJobKey = (modelId: string): string => `speech:${modelId}`

/** Aufträge für alle hörbaren Dateien der Timeline (nur die benutzten Teile). */
function requests(): TranscribeRequest[] {
  const { modelId, language } = useSpeech.getState()
  return audioSources(useEditor.getState().project).map((s) => ({ path: s.path, duration: s.duration, ranges: s.ranges, modelId, language }))
}

/** Erkennung für die ganze Timeline starten. Schon erkannte Abschnitte werden übersprungen. */
export async function startTranscription(): Promise<void> {
  const reqs = requests()
  if (!reqs.length) {
    toast(t('Auf der Timeline ist kein Clip mit Ton'), 'error')
    return
  }
  for (const r of reqs) await window.veyra.transcribe(r)
}

let loadGen = 0
/** Schon erkannte Wörter für die aktuelle Timeline holen (aus dem Zwischenspeicher). false = von neuerem Aufruf überholt. */
export async function loadTranscripts(): Promise<boolean> {
  const gen = ++loadGen
  const { modelId, language } = useSpeech.getState()
  const words: Record<string, Word[]> = {}
  let missing = 0
  for (const s of audioSources(useEditor.getState().project)) {
    const r = await window.veyra.transcriptGet({ path: s.path, duration: s.duration, ranges: s.ranges, modelId, language })
    words[s.mediaId] = r.words
    missing += r.missing
  }
  // ein neuerer Aufruf läuft schon → dessen Ergebnis gilt
  if (gen !== loadGen) return false
  useSpeech.setState({ words, missing, loaded: true })
  return true
}

export function chooseCaptionLength(length: CaptionLength): void {
  localStorage.setItem(LENGTH_KEY, length)
  useSpeech.setState({ captionLength: length })
}

/**
 * Stil-Vorlage wählen: gilt für neue Untertitel und wird sofort auf alle vorhandenen übertragen
 * (ein Rückgängig-Schritt).
 */
export function chooseCaptionPreset(id: string): void {
  const preset = CAPTION_PRESETS.find((x) => x.id === id)
  if (!preset) return
  localStorage.setItem(PRESET_KEY, id)
  useSpeech.setState({ captionPreset: id })
  const s = useEditor.getState()
  if (!allCaptions(s.project).length) return
  s.exec({ label: t('Untertitel-Stil: {name}', { name: t(preset.name) }), run: (p) => applyCaptionLook(p, presetLook(id)) })
}

/** Aussehen eines Untertitels auf alle übertragen (ein Rückgängig-Schritt). */
export function applyLookToAll(clipId: string): void {
  const s = useEditor.getState()
  const c = s.project.clips.find((x) => x.id === clipId)
  if (c?.type !== 'text') return
  s.exec({ label: t('Aussehen auf alle Untertitel'), run: (p) => applyCaptionLook(p, lookOf(c)) })
  toast(t('Aussehen auf {n} Untertitel übertragen', { n: allCaptions(useEditor.getState().project).length }))
}

/** Erkannte Wörter als Untertitel auf die Timeline legen (ersetzt vorhandene; ein Rückgängig-Schritt). */
export function placeFromTranscript(): number {
  const s = useEditor.getState()
  const { words, captionLength } = useSpeech.getState()
  const groups = groupWords(wordsOnTimeline(s.project, words), captionLength)
  if (!groups.length) {
    toast(t('Keine Sprache erkannt – nichts eingefügt'), 'error')
    return 0
  }
  let count = 0
  let trackId = ''
  s.exec({
    label: t('Untertitel einfügen'),
    run: (p) => {
      // „Neu erzeugen“ behält das Aussehen der vorhandenen Untertitel, sonst die gewählte Vorlage
      const old = allCaptions(p)[0]
      const r = placeCaptions(p, groups, old ? lookOf(old) : presetLook(useSpeech.getState().captionPreset))
      count = r.count
      trackId = r.trackId
      return r.project
    }
  })
  s.select([])
  toast(t('{n} Untertitel eingefügt – Rückgängig mit Strg+Z', { n: count }))
  window.veyra.log('info', `Untertitel eingefügt: ${count} auf Spur ${trackId} (${captionLength})`)
  return count
}

/**
 * „Untertitel erzeugen“: fehlende Teile erkennen, danach automatisch auf die Timeline legen.
 * Ist schon alles erkannt, geht es sofort.
 */
export async function generateCaptions(): Promise<void> {
  if (!requests().length) {
    toast(t('Auf der Timeline ist kein Clip mit Ton'), 'error')
    return
  }
  while (!(await loadTranscripts()));
  if (useSpeech.getState().missing <= 0) {
    placeFromTranscript()
    return
  }
  useSpeech.setState({ pendingPlace: true })
  await startTranscription()
}

/** Erkennung beendet (fertig, abgebrochen oder Fehler) → wenn alles da ist, Untertitel einfügen. */
async function finishPending(): Promise<void> {
  if (!useSpeech.getState().pendingPlace) return
  while (!(await loadTranscripts()));
  useSpeech.setState({ pendingPlace: false })
  if (useSpeech.getState().missing <= 0) placeFromTranscript()
}

let wasActive = false
useEditor.subscribe((s) => {
  const active = s.jobs.some((j) => j.kind === 'transcribe' && (j.state === 'queued' || j.state === 'running'))
  if (wasActive && !active) void finishPending()
  wasActive = active
})

let reloadTimer = 0
window.veyra.onTranscriptReady(() => {
  window.clearTimeout(reloadTimer)
  reloadTimer = window.setTimeout(() => void loadTranscripts(), 150)
})
window.veyra.onSpeechChanged(() => void refreshSpeech())
void refreshSpeech()
