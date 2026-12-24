import { createContext, useContext } from 'react'
import { TAX } from '../../core/tax.ts'
import type { TaxCase } from '../../core/types.ts'
import { EN, EN_TAX } from './en.ts'
import { M, type Key } from './messages.ts'
import { RULE_HELP_EN } from './rules-en.ts'
import { RULE_HELP } from './rules.ts'
export type Lang = 'de' | 'en' | 'tr'
export type { Key }
/** Deutsch ist die Hauptsprache und steht überall an erster Stelle. */
export const LANGS: { value: Lang; label: string }[] = [{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'English' }, { value: 'tr', label: 'Türkçe' }]
const LOCALE: Record<Lang, string> = { de: 'de-DE', en: 'en-GB', tr: 'tr-TR' }
export const translate = (lang: Lang, k: Key, v?: Record<string, string | number>): string => {
  const s: string = lang === 'en' ? EN[k] : M[k][lang === 'de' ? 0 : 1]
  return v ? s.replace(/\{(\w+)\}/g, (m, n: string) => (n in v ? String(v[n]) : m)) : s
}
export const isKey = (k: string): k is Key => k in M
export const LangCtx = createContext<Lang>('de')
export function useT() {
  const lang = useContext(LangCtx)
  const t = (k: Key, v?: Record<string, string | number>) => translate(lang, k, v)
  const taxLabel = (k: TaxCase) => (lang === 'en' ? EN_TAX[k] : lang === 'de' ? TAX[k].labelDe : TAX[k].labelTr)
  return { t, lang, taxLabel, rule: (id: string): string | undefined => (lang === 'en' ? RULE_HELP_EN[id] : RULE_HELP[id]?.[lang === 'de' ? 0 : 1]), locale: LOCALE[lang] }
}
