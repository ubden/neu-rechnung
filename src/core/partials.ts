import type { DocData, DocLine } from './types.ts'
import { computeTotals, dec, m2 } from './calc.ts'
import { laborShare } from './labor.ts'
import { taxOf } from './tax.ts'

/** Abzugszeilen für frühere Abschläge, je Steuersatz eine */
export const deductions = (partials: { number: string; date: string; data: DocData }[]): DocLine[] => partials.flatMap((p) => computeTotals(p.data).groups.map((g) => ({
  id: Math.random().toString(36).slice(2, 10), name: `Abzug Abschlagsrechnung ${p.number} vom ${p.date.split('-').reverse().join('.')}`, qty: '-1', unit: 'C62', unitPrice: g.basis, gross: m2(dec(g.basis).plus(dec(g.tax))), taxCase: g.taxCase, deductionOf: p.number, labor: laborShare(p.data, g.rate, g.basis),
  description: taxOf(g.taxCase).category === 'S' ? `darin enthaltene USt. ${g.rate} %: ${g.tax.replace('.', ',')} €` : undefined,
})))
