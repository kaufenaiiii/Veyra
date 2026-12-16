import { Merge, Play, Scissors, Trash2 } from 'lucide-react'
import { memo, useEffect, useRef, useState } from 'react'
import { tokenize, wordIndexAtCaret } from '@shared/project/caption-words'
import { mergeCaptionWithNext, setCaptionTimes, splitCaption } from '@shared/project/captions'
import { updateTextClip } from '@shared/project/text'
import { clipEnd, deleteClips } from '@shared/project/timeline'
import type { Project, TextClip } from '@shared/project/types'
import { formatClock, parseClock } from '@shared/time'
import { toast } from './toast'
import { setRate, useEditor } from './store'
import { tr, useLanguage } from '../i18n'

/** Index des Untertitels unter dem Abspielkopf (−1 = keiner). Untertitel sind nach Start sortiert. */
function activeIndex(caps: readonly TextClip[], t: number): number {
  let lo = 0
  let hi = caps.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (caps[mid].start <= t + 1e-6) {
      found = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return found >= 0 && t < clipEnd(caps[found]) - 1e-6 ? found : -1
}

/**
 * Bearbeitbare Untertitel-Liste: Text direkt ändern, Anfang/Ende eintippen, am Cursor teilen,
 * mit dem nächsten zusammenfügen, löschen. Jede Änderung = ein Befehl (Rückgängig mit Strg+Z).
 */
export function CaptionList(props: { captions: TextClip[] }): React.JSX.Element {
  const { captions } = props
  const active = useEditor((s) => activeIndex(captions, s.playhead))
  const selection = useEditor((s) => s.selection)
  const playing = useEditor((s) => s.rate !== 0)
  const listRef = useRef<HTMLOListElement>(null)

  const reveal = (i: number): void => {
    const el = listRef.current?.querySelector(`[data-caption-index="${i}"]`)
    if (el && !el.contains(document.activeElement)) el.scrollIntoView({ block: 'nearest' })
  }
  // während der Wiedergabe mitscrollen
  useEffect(() => {
    if (playing && active >= 0) reveal(active)
  }, [active, playing])
  // auf der Timeline angeklickt → in der Liste zeigen
  useEffect(() => {
    if (selection.length !== 1) return
    const i = captions.findIndex((c) => c.id === selection[0])
    if (i >= 0) reveal(i)
    // nur bei neuer Auswahl, nicht bei jeder Textänderung
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection])

  return (
    <div className="space-y-1 border-t border-border pt-2">
      <div className="flex items-baseline gap-2 text-xs">
        <span className="font-medium">{captions.length} Untertitel</span>
        <span className="ml-auto text-[10px] text-muted">Strg+Enter = am Cursor teilen</span>
      </div>
      <ol ref={listRef} className="space-y-0.5" data-captions={captions.length}>
        {captions.map((c, i) => (
          <CaptionRow key={c.id} clip={c} index={i} active={i === active} selected={selection.includes(c.id)} last={i === captions.length - 1} />
        ))}
      </ol>
    </div>
  )
}

const exec = (label: string, run: (p: Project) => Project): void => useEditor.getState().exec({ label, run })

const CaptionRow = memo(function CaptionRow(props: { clip: TextClip; index: number; active: boolean; selected: boolean; last: boolean }): React.JSX.Element {
  useLanguage()
  const { clip } = props
  const [draft, setDraft] = useState(clip.text)
  const [editing, setEditing] = useState(false)
  const caret = useRef<number | null>(null)
  const area = useRef<HTMLTextAreaElement>(null)
  const skipCommit = useRef(false)
  useEffect(() => {
    if (!editing) setDraft(clip.text)
  }, [clip.text, editing])

  const text = draft.trim()
  /** geänderten Text in denselben Befehl mitnehmen (ein Rückgängig-Schritt) */
  const withDraft = (p: Project): Project => (text && text !== clip.text ? updateTextClip(p, clip.id, { text }) : p)
  const commit = (): void => {
    if (text === clip.text) return
    if (!text) exec(tr('Untertitel löschen'), (p) => deleteClips(p, [clip.id], false))
    else exec(tr('Untertitel ändern'), (p) => updateTextClip(p, clip.id, { text }))
  }
  /** Textfeld verlassen, ohne den Entwurf extra zu speichern (der Befehl danach nimmt ihn mit oder verwirft ihn) */
  const leave = (): void => {
    skipCommit.current = true
    area.current?.blur()
    skipCommit.current = false
    setEditing(false) // auch wenn blur kein Ereignis auslöst (Fenster ohne Fokus) → Text folgt wieder dem Clip
  }
  const act = (label: string, run: (p: Project) => Project): void => {
    leave()
    exec(label, run)
  }
  const split = (): void => {
    const n = tokenize(text).length
    if (n < 2) return toast(tr('Zum Teilen braucht der Untertitel mindestens zwei Wörter'), 'error')
    const at = caret.current === null ? -1 : wordIndexAtCaret(draft, caret.current)
    const k = at > 0 && at < n ? at : Math.floor(n / 2)
    act(tr('Untertitel teilen'), (p) => splitCaption(withDraft(p), clip.id, k))
  }
  const focusClip = (): void => {
    const s = useEditor.getState()
    if (s.selection.length !== 1 || s.selection[0] !== clip.id) s.select([clip.id])
    if (s.playhead < clip.start - 1e-6 || s.playhead >= clipEnd(clip) - 1e-6) s.setPlayhead(clip.start)
  }
  const keepFocus = (e: React.MouseEvent): void => e.preventDefault() // Klick auf Knopf soll das Textfeld nicht verlassen

  return (
    <li
      data-caption-index={props.index}
      data-caption={clip.id}
      style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 52px' }}
      className={`group rounded-control border px-1.5 py-1 ${props.active ? 'border-accent/50 bg-accent/15' : props.selected ? 'border-accent/40' : 'border-transparent hover:bg-surface-2'}`}
    >
      <div className="flex items-center gap-0.5 text-muted">
        <button onMouseDown={keepFocus} onClick={() => (focusClip(), setRate(1))} title={tr('Ab hier abspielen')} className="rounded p-0.5 hover:bg-border hover:text-text">
          <Play size={10} />
        </button>
        <TimeField value={clip.start} label={tr('Anfang')} onCommit={(v) => exec(tr('Untertitel-Zeit ändern'), (p) => setCaptionTimes(p, clip.id, v, clipEnd(clip)))} />
        <span className="text-[10px]">–</span>
        <TimeField value={clipEnd(clip)} label={tr('Ende')} onCommit={(v) => exec(tr('Untertitel-Zeit ändern'), (p) => setCaptionTimes(p, clip.id, clip.start, v))} />
        <span className="ml-auto flex opacity-0 group-focus-within:opacity-100 group-hover:opacity-100">
          <button onMouseDown={keepFocus} onClick={split} title={tr('Am Cursor teilen (Strg+Enter)')} data-action="split" className="rounded p-1 hover:bg-border hover:text-text">
            <Scissors size={11} />
          </button>
          <button
            onMouseDown={keepFocus}
            onClick={() => act(tr('Untertitel zusammenfügen'), (p) => mergeCaptionWithNext(withDraft(p), clip.id))}
            disabled={props.last}
            title={tr('Mit dem nächsten zusammenfügen')}
            data-action="merge"
            className="rounded p-1 hover:bg-border hover:text-text disabled:opacity-30"
          >
            <Merge size={11} />
          </button>
          <button onMouseDown={keepFocus} onClick={() => act(tr('Untertitel löschen'), (p) => deleteClips(p, [clip.id], false))} title={tr('Löschen')} data-action="delete" className="rounded p-1 hover:bg-border hover:text-danger">
            <Trash2 size={11} />
          </button>
        </span>
      </div>
      <textarea
        ref={area}
        value={draft}
        rows={1}
        spellCheck
        lang="de"
        aria-label={tr('Untertitel-Text')}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={() => {
          setEditing(true)
          focusClip()
        }}
        onBlur={() => {
          setEditing(false)
          if (!skipCommit.current) commit()
        }}
        onSelect={(e) => (caret.current = e.currentTarget.selectionStart)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault()
            caret.current = e.currentTarget.selectionStart
            split()
          } else if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault()
            e.currentTarget.blur()
          } else if (e.key === 'Escape') {
            leave() // Änderung verwerfen
          }
        }}
        className="block w-full resize-none rounded bg-transparent px-1 py-0.5 text-xs [field-sizing:content] focus:bg-surface-2 focus:outline-none"
      />
    </li>
  )
})

/** Zeit-Feld „0:12.40“: anklicken, eintippen, Enter. */
function TimeField(props: { value: number; label: string; onCommit: (v: number) => void }): React.JSX.Element {
  const [text, setText] = useState(formatClock(props.value))
  const [focus, setFocus] = useState(false)
  const cancel = useRef(false)
  useEffect(() => {
    if (!focus) setText(formatClock(props.value))
  }, [props.value, focus])
  return (
    <input
      value={text}
      aria-label={props.label}
      title={`${props.label} (tippen, z. B. 1:23.40)`}
      onChange={(e) => setText(e.target.value)}
      onFocus={(e) => {
        setFocus(true)
        e.currentTarget.select()
      }}
      onBlur={() => {
        setFocus(false)
        const v = parseClock(text)
        if (!cancel.current && v !== null && Math.abs(v - props.value) > 0.004) props.onCommit(v)
        else setText(formatClock(props.value))
        cancel.current = false
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur()
        if (e.key === 'Escape') {
          cancel.current = true
          e.currentTarget.blur()
        }
      }}
      className="w-16 rounded bg-transparent px-0.5 font-mono text-[10px] hover:text-text focus:bg-surface-2 focus:text-text focus:outline-none"
    />
  )
}
