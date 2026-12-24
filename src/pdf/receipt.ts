import type { Company, DocData } from '../core/types.ts'
import { computeTotals, dec, lineGross, m2, r2 } from '../core/calc.ts'
import { DOC_TYPES } from '../core/doctypes.ts'
import { fmtDate, fmtNum } from '../core/format.ts'
import { formatIban } from '../core/ids.ts'
import { taxOf } from '../core/tax.ts'
import { unitLabel } from '../core/units.ts'
import { giroForDocument } from '../einvoice/girocode.ts'
import { termsText } from '../einvoice/model.ts'
import { eur, roll, rollCard, rollPays, rollTill } from './roll.ts'

const num = (v: string, min?: number, max?: number) => fmtNum(v, min, max).replace('-', '\u2212')

/** Bon für Rollendrucker, 80 oder 58 mm breit und so lang wie nötig. Enthält alles, was § 33 UStDV von einer Kleinbetragsrechnung verlangt. */
export async function renderReceipt(inp: { data: DocData; company: Company; number: string; fontsDir: string; draft?: boolean; createdAt?: Date }): Promise<Uint8Array> {
  const { data: d, company: c, number } = inp, type = DOC_TYPES[d.kind], tot = computeTotals(d), gross = d.prices === 'gross', bi = d.language === 'de-tr'
  const L = (de: string, tr: string) => (bi ? `${de} / ${tr}` : de)
  const payable = tot.payable, giro = giroForDocument(d, c, inp.draft ? 'ENTWURF' : number, payable)
  return roll({ paper: d.paper ?? 80, title: `${type.titleDe} ${number}`.trim(), author: c.name, fontsDir: inp.fontsDir, createdAt: inp.createdAt }, (r) => {
    const { fs, line, pair, rule } = r
    r.head(c)
    rule(5)
    line(inp.draft ? `${L(type.titleDe, type.titleTr)} ENTWURF` : `${L(type.titleDe, type.titleTr)} ${number}`, { f: 'B', size: fs + 1 }); r.y += 1
    pair(`${L('Datum', 'Tarih')} ${fmtDate(d.date)}`, d.serviceDate && d.serviceDate !== d.date ? `Leistung ${fmtDate(d.serviceDate)}` : '')
    if (d.preceding?.length) line(`Bezug: ${d.preceding.map((r) => `${r.number} vom ${fmtDate(r.date)}`).join(', ')}`)
    if (d.reason) line(d.reason)
    if (d.partner.name) { r.y += 3; line([d.partner.name, d.partner.street, `${d.partner.zip ?? ''} ${d.partner.city ?? ''}`.trim()].filter(Boolean).join('\n')) }
    rule()
    const rates = [...new Set(d.lines.map((l) => taxOf(l.taxCase).rate))].sort((a, b) => Number(b) - Number(a)), mark = (r: string) => (rates.length > 1 ? ` ${'ABCDE'[rates.indexOf(r)]}` : '')
    for (const [i, l] of d.lines.entries()) {
      const price = gross ? m2(r2(lineGross(l))) : l.unitPrice, sum = gross ? tot.lines[i].gross! : tot.lines[i].net, one = dec(l.qty).eq(1) && l.unit === 'C62'
      const how = `${num(l.qty, 0, 4)} ${l.unit === 'C62' ? '×' : `${unitLabel(l.unit)} ×`} ${eur(price)}`, disc = dec(l.discountPct).gt(0) ? `Rabatt ${num(l.discountPct!, 0, 2)} %` : ''
      if (one && !disc) pair(l.name, eur(sum) + mark(taxOf(l.taxCase).rate), { f: 'S' })
      else { line(l.name, { f: 'S' }); pair([how, disc].filter(Boolean).join(', '), eur(sum) + mark(taxOf(l.taxCase).rate)) }
      if (l.description) line(l.description, { size: fs - 1 })
      r.y += 2.5
    }
    rule(2.5)
    const extra = (de: string, tr: string, v: string) => { if (!dec(v).eq(0)) pair(L(de, tr), eur(v)) }
    if (tot.shown) { extra('Rabatt', 'İskonto', m2(dec(tot.shown.docDiscount).neg())); extra('Versand', 'Kargo', tot.shown.shipping) } else { extra('Rabatt', 'İskonto', m2(dec(tot.docDiscount).neg())); extra('Versand', 'Kargo', tot.shipping) }
    pair(L('Summe', 'Toplam'), eur(tot.gross), { f: 'B', size: fs + 4 }); r.y += 3
    for (const g of tot.groups) if (['S', 'Z'].includes(g.category)) pair(`${rates.length > 1 ? `${'ABCDE'[rates.indexOf(g.rate)]}: ` : ''}${gross ? 'enthaltene ' : ''}USt. ${g.rate} % auf ${eur(g.basis)}`, eur(g.tax), { size: fs - 0.5 })
    for (const n of new Set(d.lines.map((l) => (l.taxCase === 'E4' && d.exemptionText ? d.exemptionText : taxOf(l.taxCase).noteDe)).filter(Boolean))) { r.y += 2; line(n!, { size: fs - 0.5 }) }
    rule()
    if (d.till?.pays.length) rollPays(r, d.till); else line(termsText(d, payable), { f: 'S' })
    if (d.card) rollCard(r, d.card)
    if (giro) {
      r.y += 6
      r.qr(giro)
      line(L('Mit der Banking-App scannen', 'Banka uygulamasıyla okutun'), { align: 'center' })
      line(formatIban(c.iban!), { align: 'center', size: fs - 0.5 })
    }
    if (d.till) { if (giro) rule(6); rollTill(r, d.till) }
    if (d.closing) { r.y += 5; line(d.closing, { align: 'center' }) }
  })
}
