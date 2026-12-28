import { createContext, useContext } from 'react'
import { landName, ossOf, taxOf } from '../../core/tax.ts'
import type { HomeTaxCase, TaxCase } from '../../core/types.ts'
import { EN, EN_TAX } from './en.ts'
import { M, type Key } from './messages.ts'
import { RULE_HELP_EN } from './rules-en.ts'
import { RULE_HELP } from './rules.ts'
export type Lang = 'de' | 'en' | 'tr'
export type { Key }
/** Deutsch ist die Hauptsprache und steht überall an erster Stelle. */
export const LANGS: { value: Lang; label: string }[] = [{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'English' }, { value: 'tr', label: 'Türkçe' }]
const LOCALE: Record<Lang, string> = { de: 'de-DE', en: 'en-GB', tr: 'tr-TR' }
const SERVED = typeof document !== 'undefined' && !!document.querySelector('meta[name="nr-server"]')
/** Auf dem Server liegen die Daten nicht auf dem Rechner, vor dem jemand sitzt. Solche Texte haben dafür eine zweite Fassung mit `_srv`. */
const fitting = (k: Key): Key => { const o = `${k}_srv`; return SERVED && isKey(o) ? o : k }
export const translate = (lang: Lang, key: Key, v?: Record<string, string | number>): string => {
  const k = fitting(key), s: string = lang === 'en' ? EN[k] : M[k][lang === 'de' ? 0 : 1]
  return v ? s.replace(/\{(\w+)\}/g, (m, n: string) => (n in v ? String(v[n]) : m)) : s
}
const SEEN = 'nr-sprache'
/** Sprache, bevor jemand angemeldet ist: die zuletzt hier benutzte, sonst die des Browsers */
export const firstLang = (): Lang => {
  let last: string | null = null; try { last = localStorage.getItem(SEEN) } catch { /* Speicher gesperrt */ }
  return ([last, ...navigator.languages].map((l) => l?.slice(0, 2).toLowerCase()).find((l) => LANGS.some((x) => x.value === l)) as Lang | undefined) ?? 'de'
}
export const keepLang = (l: Lang): void => { try { localStorage.setItem(SEEN, l) } catch { /* Speicher gesperrt */ } }
export const isKey = (k: string): k is Key => k in M
const enTax = (k: TaxCase): string => { const o = ossOf(k); return o ? `${o.rate} % VAT ${landName(o.land, 'en')} (OSS)` : EN_TAX[k as HomeTaxCase] }
export const LangCtx = createContext<Lang>('de')
export function useT() {
  const lang = useContext(LangCtx)
  const t = (k: Key, v?: Record<string, string | number>) => translate(lang, k, v)
  const taxLabel = (k: TaxCase) => (lang === 'en' ? enTax(k) : lang === 'de' ? taxOf(k).labelDe : taxOf(k).labelTr)
  return { t, lang, taxLabel, rule: (id: string): string | undefined => (lang === 'en' ? RULE_HELP_EN[id] : RULE_HELP[id]?.[lang === 'de' ? 0 : 1]), locale: LOCALE[lang] }
}
