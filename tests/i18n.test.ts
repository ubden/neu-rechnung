import { describe, expect, it } from 'vitest'
import { UNITS } from '../src/core/units.ts'
import { EN } from '../src/ui/i18n/en.ts'
import { LANGS, translate } from '../src/ui/i18n/index.ts'
import { M, type Key } from '../src/ui/i18n/messages.ts'
import { RULE_HELP_EN } from '../src/ui/i18n/rules-en.ts'
import { RULE_HELP } from '../src/ui/i18n/rules.ts'

const holes = (s: string) => [...s.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]).sort()
describe('Sprachen', () => {
  it('beginnt mit Deutsch und bietet Englisch und Türkisch an', () => { expect(LANGS.map((l) => l.value)).toEqual(['de', 'en', 'tr']) })
  it('hat jeden Text in allen drei Sprachen mit denselben Platzhaltern', () => {
    expect(Object.keys(EN).sort()).toEqual(Object.keys(M).sort())
    for (const k of Object.keys(M) as Key[]) {
      const [de, en, tr] = (['de', 'en', 'tr'] as const).map((l) => translate(l, k))
      expect([de, en, tr].every((x) => x.trim().length > 0), k).toBe(true)
      expect(holes(en), k).toEqual(holes(de)); expect(holes(tr), k).toEqual(holes(de))
    }
    expect(Object.keys(RULE_HELP_EN).sort()).toEqual(Object.keys(RULE_HELP).sort())
    expect(UNITS.every((u) => u.de && u.en && u.tr)).toBe(true)
  })
})
