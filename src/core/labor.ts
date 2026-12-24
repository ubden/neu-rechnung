import Big from 'big.js'
import type { DocData, DocLine } from './types.ts'
import { computeTotals, dec, m2, r2, taxIn } from './calc.ts'
import { DOC_TYPES } from './doctypes.ts'
import { fmtEur } from './format.ts'
import { taxOf } from './tax.ts'

/** Arbeitskosten für § 35a EStG. Stunden zählen von selbst voll, andere Zeilen mit ihrem Anteil in Prozent. */
export const laborPct = (l: Pick<DocLine, 'labor' | 'unit' | 'deductionOf'>): Big => (l.labor ? dec(l.labor) : new Big(['HUR', 'MIN'].includes(l.unit) && !l.deductionOf ? 100 : 0))
/** Arbeitskosten je Steuersatz, netto oder bei Endpreisen brutto, nach Rabatten */
function perRate(d: DocData): Map<string, Big> {
  const t = computeTotals(d), keep = new Big(100).minus(dec(d.docDiscountPct)).div(100), out = new Map<string, Big>()
  d.lines.forEach((l, i) => { const p = laborPct(l), rate = taxOf(l.taxCase).rate; if (!l.optional && !p.eq(0)) out.set(rate, (out.get(rate) ?? new Big(0)).plus(dec(d.prices === 'gross' ? t.lines[i].gross : t.lines[i].net).times(p).div(100).times(keep))) })
  return out
}
export function laborCost(d: DocData): { net: string; tax: string; gross: string } | null {
  let net = new Big(0), tax = new Big(0)
  for (const [rate, sum] of perRate(d)) {
    const v = r2(sum), x = d.prices === 'gross' ? dec(taxIn(v, rate)) : r2(v.times(rate).div(100))
    tax = tax.plus(x); net = net.plus(d.prices === 'gross' ? v.minus(x) : v)
  }
  return net.lte(0) ? null : { net: m2(net), tax: m2(tax), gross: m2(net.plus(tax)) }
}
/** Rechnungen an Privatpersonen nennen die Arbeitskosten von selbst, solange niemand widerspricht. */
export const showsLabor = (d: DocData): boolean => DOC_TYPES[d.kind].isInvoice && !['cancellation', 'credit_note', 'self_billing'].includes(d.kind) && (d.laborNote ?? !!d.partner.isPrivate)
export function laborNote(d: DocData): string | undefined {
  const c = showsLabor(d) ? laborCost(d) : null
  return c ? `Darin enthaltene Arbeitskosten: ${fmtEur(c.gross)}${dec(c.tax).eq(0) ? '' : ` (netto ${fmtEur(c.net)}, USt. ${fmtEur(c.tax)})`}. Diese Angabe brauchen Sie für die Steuerermäßigung nach § 35a EStG.` : undefined
}
/** Anteil der Arbeitskosten am Netto eines Steuersatzes. Damit zieht die Schlussrechnung ab, was ein Abschlag schon genannt hat. */
export function laborShare(d: DocData, rate: string, basis: string): string | undefined {
  const v = showsLabor(d) ? perRate(d).get(rate) : undefined
  if (!v || dec(basis).eq(0)) return undefined
  const net = d.prices === 'gross' ? v.times(100).div(dec(rate).plus(100)) : v
  return net.div(dec(basis)).times(100).round(4).toFixed()
}
