/**
 * Übersetzungen: Deutsch ist die Ausgangssprache und zugleich der Schlüssel. Im Code steht jeder sichtbare
 * Text als t('Deutscher Text') oder – wenn er erst später angezeigt wird – als tx('Deutscher Text').
 * Englisch und Spanisch stehen in en.json und es.json (Schlüssel = deutscher Text). Platzhalter: {name}.
 * `node scripts/i18n-check.cjs` (und ein Test) findet jeden Text, der in einer Sprache fehlt.
 */
import enJson from './en.json'
import esJson from './es.json'

const en: Readonly<Record<string, string>> = enJson
const es: Readonly<Record<string, string>> = esJson

export const LANGUAGES = ['de', 'en', 'es'] as const
export type Language = (typeof LANGUAGES)[number]
/** Einstellung: automatisch (wie Windows) oder fest */
export type LanguageSetting = 'auto' | Language

/** Namen in der jeweiligen Sprache selbst – so findet man seine Sprache immer */
export const LANGUAGE_NAMES: Record<Language, string> = { de: 'Deutsch', en: 'English', es: 'Español' }

const DICTS: Record<Language, Readonly<Record<string, string>>> = { de: {}, en, es }
/** Für toLocaleString & Co. */
export const LOCALES: Record<Language, string> = { de: 'de-DE', en: 'en-US', es: 'es-ES' }

/** Automatisch: erste Windows-Sprache, die Veyra kann; sonst Englisch. */
export function resolveLanguage(setting: LanguageSetting | undefined, systemLanguages: readonly string[]): Language {
  if (setting && setting !== 'auto') return setting
  for (const tag of systemLanguages) {
    const base = tag.toLowerCase().split(/[-_]/)[0] as Language
    if ((LANGUAGES as readonly string[]).includes(base)) return base
  }
  return 'en'
}

let current: Language = 'de'
const listeners = new Set<(l: Language) => void>()

export function setLanguage(l: Language): void {
  if (l === current) return
  current = l
  for (const cb of listeners) cb(l)
}
export const getLanguage = (): Language => current
export const getLocale = (): string => LOCALES[current]
export function onLanguageChange(cb: (l: Language) => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

function fill(text: string, params?: Record<string, string | number>): string {
  if (!params) return text
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m))
}

/** Text in der aktuellen Sprache (fehlt die Übersetzung: Deutsch). */
export function t(de: string, params?: Record<string, string | number>): string {
  return fill(DICTS[current][de] ?? de, params)
}

/** Dasselbe wie t – für Dateien, in denen „t“ schon eine Zeit (Sekunden) ist */
export const tr = t

/** Text in einer bestimmten Sprache */
export function tIn(lang: Language, de: string, params?: Record<string, string | number>): string {
  return fill(DICTS[lang][de] ?? de, params)
}

/** Markiert einen Text zum Übersetzen, ohne ihn schon zu übersetzen (für Listen, die beim Laden entstehen;
 *  angezeigt wird er dann mit t(…)). */
export const tx = <T extends string>(de: T): T => de
