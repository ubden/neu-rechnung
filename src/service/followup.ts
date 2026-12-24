import type { DocData, DocKind, DocLine } from '../core/types.ts'
import { addDays, computeTotals, dec, localToday, m2, plain } from '../core/calc.ts'
import { DOC_TYPES } from '../core/doctypes.ts'
import { TAX } from '../core/tax.ts'

const uid = () => Math.random().toString(36).slice(2, 10)
const neg = (v?: string) => (v ? plain(dec(v).neg()) : v)
export interface SourceDoc { id: number; number: string; date: string; data: DocData }

/** Leitet einen Folgebeleg ab: Storno, Korrektur, Erstattung, Schlussrechnung, Rechnung aus Angebot oder Kopie. */
export function followUp(src: SourceDoc, kind: DocKind | 'copy', paymentDays: number, partials: SourceDoc[] = []): DocData {
  const today = localToday()
  const d = structuredClone(src.data)
  const ref = { id: src.id, number: src.number, date: src.date }
  const target = kind === 'copy' ? d.kind : kind
  const lines = d.lines.map((l) => ({ ...l, id: uid(), trace: undefined }))
  const base: DocData = { ...d, date: today, dueDate: DOC_TYPES[target].isInvoice ? addDays(today, paymentDays) : undefined, lines, preceding: undefined, reason: undefined, validUntil: target === 'quote' ? addDays(today, 30) : undefined, sourceIds: undefined, refs: undefined, restock: undefined, paidOn: undefined, paper: kind === 'copy' ? undefined : d.paper, sale: ['cancellation', 'correction', 'credit_note'].includes(kind) ? d.sale : undefined, small: ['cancellation', 'correction', 'credit_note'].includes(kind) && (d.kind === 'small' || d.small) ? true : undefined }
  if (kind === 'copy') return base
  if (kind === 'cancellation') {
    return { ...base, kind, dueDate: undefined, skonto: undefined, preceding: [ref], intro: undefined, closing: undefined, shipping: neg(d.shipping), reason: `Storno der Rechnung ${src.number}`,
      lines: lines.map((l) => ({ ...l, qty: neg(l.qty)! })) }
  }
  if (kind === 'correction') return { ...base, kind, preceding: [ref], refs: d.refs, lines: d.lines.map((l) => ({ ...l, id: uid() })) }
  if (kind === 'credit_note') return { ...base, kind, dueDate: undefined, skonto: undefined, preceding: [ref], intro: undefined, closing: undefined }
  // Jede Zeile merkt sich ihre Herkunft. Abschläge berechnen Beträge und keine Mengen.
  const traced = (l: DocLine): DocLine => ({ ...l, id: uid(), trace: kind === 'partial' || kind === 'prepayment' ? undefined : [...(l.trace ?? []), l.id] })
  const refs = [...(d.refs ?? []), { kind: d.kind, number: src.number, date: src.date }]
  if (kind === 'final') {
    // § 14 Abs. 5 Satz 2 UStG: vereinnahmte Teilentgelte und die darauf entfallende Steuer absetzen.
    const deductions: DocLine[] = partials.flatMap((p) => computeTotals(p.data).groups.map((g) => ({
      id: uid(), name: `Abzug Abschlagsrechnung ${p.number} vom ${p.date.split('-').reverse().join('.')}`, qty: '-1', unit: 'C62', unitPrice: g.basis, gross: m2(dec(g.basis).plus(dec(g.tax))), taxCase: g.taxCase, deductionOf: p.number,
      description: TAX[g.taxCase].category === 'S' ? `darin enthaltene USt. ${g.rate} %: ${g.tax.replace('.', ',')} €` : undefined,
    })))
    return { ...base, kind, sourceIds: [src.id], refs, preceding: partials.map((p) => ({ id: p.id, number: p.number, date: p.date })), serviceDate: today, lines: [...d.lines.map(traced), ...deductions] }
  }
  const invoice = DOC_TYPES[kind].isInvoice, on = (s: SourceDoc) => s.data.serviceDate || s.date
  if (d.kind === 'delivery' && invoice) {
    // § 31 Abs. 4 UStDV und § 14 Abs. 4 Nr. 6 UStG: Der Tag der Lieferung steht je Lieferschein in der Rechnung.
    const all = [src, ...partials].sort((a, b) => on(a).localeCompare(on(b)) || a.id - b.id), many = all.length > 1, seen = new Set<string>()
    return {
      ...base, kind: many ? 'collective' : kind, sourceIds: all.map((s) => s.id), serviceDate: many ? undefined : on(src), periodStart: many ? on(all[0]) : undefined, periodEnd: many ? on(all[all.length - 1]) : undefined,
      refs: all.flatMap((s) => [...(s.data.refs ?? []), { kind: s.data.kind, number: s.number, date: s.date }]).filter((r) => !seen.has(r.number) && seen.add(r.number)),
      deliverTo: all.every((s) => JSON.stringify(s.data.deliverTo) === JSON.stringify(d.deliverTo)) ? d.deliverTo : undefined,
      lines: all.flatMap((s) => s.data.lines.map((l) => ({ ...traced(l), deliveryNote: s.number, ...(many ? { periodStart: on(s), periodEnd: on(s) } : {}) }))),
    }
  }
  return { ...base, kind, sourceIds: [src.id], refs, lines: d.lines.map(traced), serviceDate: invoice || kind === 'delivery' ? today : d.serviceDate }
}
