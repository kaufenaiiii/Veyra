/**
 * Datenmodell eines Veyra-Projekts.
 * Alle Zeiten in Sekunden. Objekte werden nie verändert, sondern immer neu erzeugt
 * (das macht Rückgängig/Wiederholen einfach und sicher).
 */

import type { Easing } from '../anim/easing'

/**
 * Aktuelle Version des Projektformats. Bei Änderungen erhöhen + Migration in serialize.ts.
 * 1 = Phase 1 (nur Medien-Clips), 2 = Text-Clips + Text-/Untertitel-Spuren,
 * 3 = Untertitel mit Wort-Zeiten (`TextClip.words`), 4 = Wort-Hervorhebung (`TextClip.highlight`),
 * 5 = Lage für Video-/Bild-Clips (`MediaClip.transform`),
 * 6 = Effekte (`MediaClip.effects`, Effekt-Clips auf Effekt-Spuren),
 * 7 = Übergänge (`MediaClip.transition`),
 * 8 = Keyframes für die Lage (`MediaClip.keyframes`, `TextClip.keyframes`),
 * 9 = Geschwindigkeit (`MediaClip.speed`),
 * 10 = Speed-Ramps (`MediaClip.ramp`).
 * 11 = Beats auf dem Clip zeigen (`MediaClip.beats`),
 * 12 = Hintergrund entfernen (`MediaClip.cutout`: Modell, Hintergrund, weiche Kante).
 */
export const PROJECT_VERSION = 12

export type MediaKind = 'video' | 'audio' | 'image'
/**
 * Spurarten, von oben nach unten: Untertitel, Text, Effekte, Video, Ton.
 * Effekt-Clips wirken auf alle Videospuren darunter (Texte/Untertitel liegen darüber und bleiben unberührt).
 */
export type TrackKind = 'caption' | 'text' | 'effect' | 'video' | 'audio'

export interface ProjectSettings {
  /** Ausgabegröße – 16:9 (1920×1080) als Standard, 9:16 usw. später möglich. */
  width: number
  height: number
  fps: number
  sampleRate: number
  /** Beim Löschen rücken nachfolgende Clips auf der Spur nach (Lücken schließen). */
  autoCloseGaps: boolean
  /** Einrasten (Magnet) an Clip-Kanten, Abspielkopf und Markern. */
  snapping: boolean
  /**
   * „Wie mein erstes Video“: Auflösung und Bildrate (bei „all“ auch die Form) vom ersten Video
   * übernehmen, sobald eines auf der Timeline liegt; danach fällt die Angabe weg (siehe new-project.ts).
   */
  matchFirstVideo?: 'size' | 'all'
}

export interface MediaItem {
  id: string
  /** Im Speicher immer absolut; in der Projektdatei relativ zur .veyra-Datei. */
  path: string
  name: string
  kind: MediaKind
  /** Länge in Sekunden (Bilder: 0 = beliebig lang). */
  duration: number
  width?: number
  height?: number
  fps?: number
  hasVideo: boolean
  hasAudio: boolean
}

export interface Track {
  id: string
  kind: TrackKind
  name: string
  muted: boolean
  locked: boolean
  hidden: boolean
}

/** Gemeinsame Felder aller Clips. */
interface ClipBase {
  id: string
  trackId: string
  /** Startzeit auf der Timeline. */
  start: number
  /** Länge auf der Timeline. */
  duration: number
  /**
   * Startpunkt innerhalb des Inhalts: bei Medien die Stelle in der Quelldatei,
   * bei Text der Versatz für Wort-Zeitstempel (Untertitel). Beim Teilen/Trimmen mitgeführt.
   */
  sourceIn: number
}

/** Clip aus einer Datei (Video, Ton oder Bild). */
export interface MediaClip extends ClipBase {
  type: 'media'
  mediaId: string
  /** Lautstärke als Faktor: 1 = 100 %, 0 = stumm, 2 = +6 dB. */
  volume: number
  /** Lautstärke vor dem Stummschalten. */
  unmuteVolume?: number
  /**
   * Geschwindigkeit 0,1–10 (fehlt = 1). Bild und Ton laufen gemeinsam schneller/langsamer;
   * `duration` ist die Länge auf der Timeline, der gezeigte Inhalt ist `duration × speed` lang.
   */
  speed?: number
  /**
   * Speed-Ramp: Geschwindigkeits-Kurve, Punkte nach Quellzeit sortiert (mind. 2). Ist sie da, gilt sie
   * statt `speed`. Hängt am Inhalt wie Keyframes.
   */
  ramp?: SpeedPoint[]
  /** Beats der Datei auf diesem Clip zeigen (Einrasten + Springen); die Beats selbst liegen im Zwischenspeicher. */
  beats?: true
  /** Hintergrund entfernen (nur Video/Bild): mit welchem Modell; die Masken liegen im Zwischenspeicher. */
  cutout?: Cutout
  /** Ein- und Ausblenden des Tons in Sekunden. */
  fadeIn: number
  fadeOut: number
  /**
   * Lage im Bild (nur Video/Bild): Mittelpunkt relativ zur Bildgröße, scale 1 = so groß,
   * dass das Bild ins Ausgabebild passt (Seitenverhältnis bleibt).
   */
  transform: Transform
  /** Änderungen der Lage über die Zeit (fehlt = keine). */
  keyframes?: ClipKeyframes
  /** Effekte nur auf diesem Clip (nur Video/Bild), in dieser Reihenfolge angewendet. */
  effects: EffectRef[]
  /**
   * Übergang am ENDE dieses Clips in den direkt anschließenden Clip derselben Videospur.
   * Wirkt nur, solange dort wirklich ein Clip ohne Lücke folgt (sonst ruht er unsichtbar).
   */
  transition?: TransitionRef
}

/**
 * Übergang (Plugin-Ordner mit manifest.json + transition.glsl). Liegt mittig auf dem Schnitt:
 * der linke Clip läuft `duration/2` über sein Ende hinaus weiter, der rechte beginnt `duration/2` früher
 * (Material hinter den Schnittpunkten) – die Gesamtlänge der Timeline bleibt gleich.
 */
export interface TransitionRef {
  id: string
  pluginId: string
  /** gewünschte Länge in Sekunden (wird beim Zeichnen auf die Clip-Längen begrenzt) */
  duration: number
  params: Record<string, EffectParamValue>
}

/** KI-Modell fürs Freistellen: „person“ = Personen (schnell), „all“ = alles Auffällige (genauer, langsam). */
export type CutoutModel = 'person' | 'all'
export const CUTOUT_MODELS: readonly CutoutModel[] = ['person', 'all']

/** Was hinter dem Freigestellten zu sehen ist: durchsichtig (Ebenen darunter), Farbe, eigenes Bild weichgezeichnet, Bild aus der Bibliothek */
export type CutoutBg = 'none' | 'color' | 'blur' | 'image'
export const CUTOUT_BGS: readonly CutoutBg[] = ['none', 'color', 'blur', 'image']

export interface Cutout {
  model: CutoutModel
  /** fehlt = durchsichtig */
  bg?: CutoutBg
  /** Farbe ('#rrggbb') für „Farbe“ */
  color?: string
  /** Stärke der Unschärfe 0…100 */
  blur?: number
  /** Bild aus der Bibliothek (Medien-ID) für „Bild“ */
  imageId?: string
  /** weiche Kante 0…100 (0 = Maske unverändert) */
  edge?: number
}

/** Wert eines Effekt-Parameters: Zahl, Farbe ('#rrggbb') oder Schalter. */
export type EffectParamValue = number | string | boolean

/** Ein angewendeter Effekt (Plugin-Ordner mit manifest.json + effect.glsl). */
export interface EffectRef {
  /** eindeutig – zum Bearbeiten/Entfernen in der Liste */
  id: string
  /** Ordnername des Plugins, z. B. "vignette" */
  pluginId: string
  /** aus = wird übersprungen (zum Vergleichen) */
  enabled: boolean
  /** Parameterwerte; fehlende/ungültige → Standard aus dem Manifest */
  params: Record<string, EffectParamValue>
}

/** Effekt-Clip auf einer Effekt-Spur: wirkt für seine Dauer auf alle Videos darunter. */
export interface EffectClip extends ClipBase {
  type: 'effect'
  effect: EffectRef
}

/**
 * Aussehen eines Textes. Größen in Pixeln bezogen auf 1080 px kürzere Bildseite
 * (bei 4K wird alles mit 2 multipliziert → sieht in jeder Auflösung gleich aus).
 */
export interface TextStyle {
  /** Schriftfamilie (mitgelieferte Schrift). */
  font: string
  /** 100 (dünn) … 900 (sehr fett) */
  weight: number
  italic: boolean
  size: number
  /** Füllfarbe '#rrggbb' */
  color: string
  /** Farbverlauf von `color` nach `gradient.color` im Winkel (Grad, 90 = von oben nach unten); null = einfarbig */
  gradient: { color: string; angle: number } | null
  align: 'left' | 'center' | 'right'
  /** Zeilenabstand als Faktor der Schriftgröße */
  lineHeight: number
  /** zusätzlicher Buchstabenabstand in Pixeln */
  letterSpacing: number
  uppercase: boolean
  /** Kontur um die Buchstaben */
  stroke: { color: string; width: number } | null
  /** Schlagschatten; opacity 0…1 */
  shadow: { color: string; opacity: number; blur: number; x: number; y: number } | null
  /** Hintergrundbox hinter dem Text; opacity 0…1 */
  box: { color: string; opacity: number; padding: number; radius: number } | null
}

/** Lage im Bild. x/y = Mittelpunkt relativ zur Bildgröße (0,5/0,5 = Mitte). */
export interface Transform {
  x: number
  y: number
  /** 1 = 100 % */
  scale: number
  /** Grad im Uhrzeigersinn */
  rotation: number
  /** Deckkraft 0…1 */
  opacity: number
}

/** Standardlage: Mitte, 100 %, nicht gedreht, voll sichtbar. */
export const DEFAULT_TRANSFORM: Transform = { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 }

/** Werte der Lage, die sich mit Keyframes über die Zeit ändern können. */
export const KEYFRAME_PROPS = ['x', 'y', 'scale', 'rotation', 'opacity'] as const
export type KeyframeProp = (typeof KEYFRAME_PROPS)[number]

/**
 * Ein Keyframe: an diesem Zeitpunkt hat der Wert genau `value`.
 * `time` hängt am INHALT des Clips (Quellzeit wie `sourceIn`), nicht an der Timeline:
 * Verschieben, Trimmen und Teilen lassen die Bewegung an derselben Stelle im Video.
 */
export interface TransformKeyframe {
  time: number
  value: number
  /** Verlauf bis zum nächsten Keyframe */
  ease: Easing
}

/**
 * Keyframes je Wert, jeweils nach Zeit sortiert, ohne doppelte Zeitpunkte.
 * Hat ein Wert Keyframes, gilt deren Kurve – der feste Wert in `transform` wird dafür nicht benutzt.
 */
export type ClipKeyframes = Partial<Record<KeyframeProp, TransformKeyframe[]>>

/** Verweis auf eine Animation (Plugin-Ordner mit manifest.json). */
export interface AnimationRef {
  /** Ordnername des Plugins, z. B. "pop" */
  id: string
  /** Dauer in Sekunden (bei Dauer-Animationen: Länge eines Durchlaufs) */
  duration: number
}

/**
 * Gesprochenes Wort eines Untertitels. Zeiten im Inhalt des Clips (wie `sourceIn`):
 * Timeline-Zeit = clip.start + (zeit − clip.sourceIn). So bleiben die Wörter beim Trimmen,
 * Teilen und Stille-Entfernen genau beim Ton.
 */
/** Punkt einer Speed-Ramp: an Quellzeit `src` (Sekunden der Datei) läuft der Clip mit `speed`. */
export interface SpeedPoint {
  src: number
  speed: number
}

export interface CaptionWord {
  text: string
  start: number
  end: number
}

/**
 * Wort-für-Wort-Hervorhebung (nur Untertitel mit Wörtern):
 * color = gesprochenes Wort farbig, karaoke = alles bis zum gesprochenen Wort farbig,
 * box = farbiger Kasten hinter dem gesprochenen Wort, reveal = Wörter erscheinen nacheinander.
 */
export type HighlightMode = 'color' | 'karaoke' | 'box' | 'reveal'
export interface CaptionHighlight {
  mode: HighlightMode
  /** '#rrggbb' */
  color: string
}

/** Text- oder Untertitel-Clip. */
export interface TextClip extends ClipBase {
  type: 'text'
  /** Der Text; Zeilenumbrüche mit \n */
  text: string
  /**
   * Nur Untertitel: Wörter mit Zeiten. Immer genau ein Eintrag je Wort im Text
   * (durch Leerraum getrennt) – wird beim Ändern des Texts neu zugeordnet.
   */
  words?: CaptionWord[]
  /** Nur Untertitel: Wort-für-Wort-Hervorhebung (null/fehlt = aus) */
  highlight?: CaptionHighlight | null
  style: TextStyle
  transform: Transform
  /** Änderungen der Lage über die Zeit (fehlt = keine). */
  keyframes?: ClipKeyframes
  /** Animation beim Erscheinen, beim Verschwinden und während der ganzen Dauer */
  animIn: AnimationRef | null
  animOut: AnimationRef | null
  animLoop: AnimationRef | null
}

export type Clip = MediaClip | TextClip | EffectClip
/** Clips, die selbst im Bild liegen (mit Lage) – Effekt-Clips gehören nicht dazu. */
export type PlacedClip = MediaClip | TextClip

export interface Marker {
  id: string
  time: number
  label: string
  color: string
}

export interface Project {
  version: number
  id: string
  name: string
  settings: ProjectSettings
  media: MediaItem[]
  /**
   * Reihenfolge = Anzeige von oben nach unten: Untertitel, Text, Effekte, Video, Ton.
   * Was weiter oben steht, liegt im Bild weiter vorne.
   */
  tracks: Track[]
  clips: Clip[]
  markers: Marker[]
  /** In/Out-Bereich (z. B. für „Nur Bereich exportieren“). null = nicht gesetzt. */
  inPoint: number | null
  outPoint: number | null
}

/** Formatvorlagen für das Projekt. */
export const FORMAT_PRESETS = {
  '16:9': { width: 1920, height: 1080 },
  '9:16': { width: 1080, height: 1920 },
  '1:1': { width: 1080, height: 1080 }
} as const
