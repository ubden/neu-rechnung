import { createContext, useContext } from 'react'
import { M, type Key } from './messages.ts'
import { RULE_HELP } from './rules.ts'
export type Lang = 'de' | 'tr'
export type { Key }
export const translate = (lang: Lang, k: Key, v?: Record<string, string | number>): string => {
  const s: string = M[k][lang === 'de' ? 0 : 1]
  return v ? s.replace(/\{(\w+)\}/g, (m, n: string) => (n in v ? String(v[n]) : m)) : s
}
export const isKey = (k: string): k is Key => k in M
export const LangCtx = createContext<Lang>('de')
export function useT() {
  const lang = useContext(LangCtx)
  const t = (k: Key, v?: Record<string, string | number>) => translate(lang, k, v)
  return { t, lang, rule: (id: string) => RULE_HELP[id]?.[lang === 'de' ? 0 : 1], locale: lang === 'de' ? 'de-DE' : 'tr-TR' }
}
