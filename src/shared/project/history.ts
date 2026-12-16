import type { Project } from './types'

/**
 * Befehlssystem für Rückgängig/Wiederholen.
 * Jede Änderung am Projekt läuft als Befehl hierüber. Weil Projekte nie verändert,
 * sondern immer neu erzeugt werden, reicht es, die Zustände vorher/nachher zu merken
 * (unveränderte Teile werden dabei geteilt, das kostet kaum Speicher).
 */
export interface Command {
  /** Wird angezeigt, z. B. „Rückgängig: Clip teilen“. */
  label: string
  run(p: Project): Project
  /**
   * Gleiche mergeKey kurz hintereinander werden zu EINEM Schritt zusammengefasst
   * (z. B. beim Ziehen eines Lautstärke-Reglers).
   */
  mergeKey?: string
}

interface Entry {
  label: string
  before: Project
  after: Project
  mergeKey?: string
  at: number
}

export class History {
  private undoStack: Entry[] = []
  private redoStack: Entry[] = []
  private saved: Project

  constructor(
    private current: Project,
    private readonly limit = 300,
    private readonly mergeWindowMs = 1000,
    private readonly now: () => number = () => Date.now()
  ) {
    this.saved = current
  }

  get state(): Project {
    return this.current
  }

  /** Führt einen Befehl aus. Gibt false zurück, wenn er nichts geändert hat. */
  execute(cmd: Command): boolean {
    const next = cmd.run(this.current)
    if (next === this.current) return false
    const last = this.undoStack[this.undoStack.length - 1]
    const t = this.now()
    if (cmd.mergeKey && last?.mergeKey === cmd.mergeKey && t - last.at < this.mergeWindowMs && this.redoStack.length === 0) {
      last.after = next
      last.at = t
    } else {
      this.undoStack.push({ label: cmd.label, before: this.current, after: next, mergeKey: cmd.mergeKey, at: t })
      if (this.undoStack.length > this.limit) this.undoStack.shift()
    }
    this.redoStack = []
    this.current = next
    return true
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0
  }
  get canRedo(): boolean {
    return this.redoStack.length > 0
  }
  get undoLabel(): string | null {
    return this.undoStack[this.undoStack.length - 1]?.label ?? null
  }
  get redoLabel(): string | null {
    return this.redoStack[this.redoStack.length - 1]?.label ?? null
  }

  undo(): boolean {
    const e = this.undoStack.pop()
    if (!e) return false
    this.redoStack.push(e)
    this.current = e.before
    return true
  }

  redo(): boolean {
    const e = this.redoStack.pop()
    if (!e) return false
    this.undoStack.push({ ...e, mergeKey: undefined })
    this.current = e.after
    return true
  }

  /** Nach dem Speichern aufrufen. */
  markSaved(): void {
    this.saved = this.current
  }

  /** Gibt es ungespeicherte Änderungen? (Auch nach Rückgängig bis zum gespeicherten Stand korrekt.) */
  get isDirty(): boolean {
    return this.current !== this.saved
  }

  /** Neues/anderes Projekt laden: Verlauf leeren. */
  reset(p: Project): void {
    this.current = p
    this.saved = p
    this.undoStack = []
    this.redoStack = []
  }
}
