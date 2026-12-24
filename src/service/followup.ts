import type { DocData, DocKind, DocLine } from '../core/types.ts'
import { addDays, computeTotals, dec, localToday, plain } from '../core/calc.ts'
import { TAX } from '../core/tax.ts'

const uid = () => Math.random().toString(36).slice(2, 10)
const neg = (v?: string) => (v ? plain(dec(v).neg()) : v)
export interface SourceDoc { id: number; number: string; date: string; data: DocData }

/** Leitet einen Folgebeleg ab: Storno, Korrektur, Erstattung, Schlussrechnung, Rechnung aus Angebot oder Kopie. */
export function followUp(src: SourceDoc, kind: DocKind | 'copy', paymentDays: number, partials: SourceDoc[] = []): DocData {
  const today = localToday()
  const d = structuredClone(src.data)
  const ref = { id: src.id, number: src.number, date: src.date }
  const lines = d.lines.map((l) => ({ ...l, id: uid() }))
  const base: DocData = { ...d, date: today, dueDate: addDays(today, paymentDays), lines, preceding: undefined, reason: undefined, validUntil: undefined, sourceIds: undefined }
  if (kind === 'copy') return base
  if (kind === 'cancellation') {
    return { ...base, kind, dueDate: undefined, skonto: undefined, preceding: [ref], intro: undefined, closing: undefined, shipping: neg(d.shipping), reason: `Storno der Rechnung ${src.number}`,
      lines: lines.map((l) => ({ ...l, qty: neg(l.qty)! })) }
  }
  if (kind === 'correction') return { ...base, kind, preceding: [ref] }
  if (kind === 'credit_note') return { ...base, kind, dueDate: undefined, skonto: undefined, preceding: [ref], intro: undefined, closing: undefined }
  if (kind === 'final') {
    // § 14 Abs. 5 Satz 2 UStG: vereinnahmte Teilentgelte und die darauf entfallende Steuer absetzen.
    const deductions: DocLine[] = partials.flatMap((p) => computeTotals(p.data).groups.map((g) => ({
      id: uid(), name: `Abzug Abschlagsrechnung ${p.number} vom ${p.date.split('-').reverse().join('.')}`, qty: '-1', unit: 'C62', unitPrice: g.basis, taxCase: g.taxCase, deductionOf: p.number,
      description: TAX[g.taxCase].category === 'S' ? `darin enthaltene USt. ${g.rate} %: ${g.tax.replace('.', ',')} €` : undefined,
    })))
    return { ...base, kind, preceding: partials.map((p) => ({ id: p.id, number: p.number, date: p.date })), lines: [...lines, ...deductions] }
  }
  return { ...base, kind, sourceIds: [src.id], eformat: d.eformat === 'pdf' ? 'zugferd' : d.eformat }
}
