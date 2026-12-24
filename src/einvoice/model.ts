import Big from 'big.js'
import type { Company, DocData, DocRef, Party, Totals } from '../core/types.ts'
import { computeTotals, dec, m2, netUnit, plain, r2 } from '../core/calc.ts'
import { laborNote } from '../core/labor.ts'
import { taxOf } from '../core/tax.ts'
import { DOC_TYPES, typeCode } from '../core/doctypes.ts'
import { cleanIban, cleanVatId, formatIban } from '../core/ids.ts'

export const XRECHNUNG_ID = 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0'
export const EN16931_ID = 'urn:cen.eu:en16931:2017'
export const PROCESS_ID = 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0'

export interface SemParty {
  name: string; id?: string; legalId?: string; vatId?: string; taxNumber?: string
  street?: string; street2?: string; zip?: string; city?: string; country: string
  contact?: { name?: string; phone?: string; email?: string }
  endpoint?: string
}
export interface SemLine {
  id: string; name: string; description?: string; articleNo?: string; note?: string
  qty: string; unit: string; price: string; net: string
  allowance?: { amount: string; basis: string; pct: string }
  category: string; rate: string; periodStart?: string; periodEnd?: string
}
export interface SemAllowance { isCharge: boolean; amount: string; basis?: string; pct?: string; reason: string; category: string; rate: string }

/** Syntaxneutrales Modell der EN 16931. CII- und UBL-Ausgabe lesen beide nur hieraus. */
export interface SemInvoice {
  profileId: string; number: string; typeCode: string; issueDate: string; dueDate?: string; currency: string
  buyerReference?: string; projectRef?: string; contractRef?: string; orderRef?: string; /** BT-14 */ salesOrderRef?: string; /** BT-16 */ despatchRef?: string
  notes: { code?: string; text: string }[]; preceding: DocRef[]
  seller: SemParty; buyer: SemParty; deliverTo?: SemParty; deliveryDate?: string; periodStart?: string; periodEnd?: string
  payment: { code: string; iban?: string; accountName?: string; bic?: string; reference?: string; mandate?: string; creditorId?: string; debitedIban?: string }
  terms?: string
  /** Rechnungsbegründende Unterlagen (BG-24) */
  attachments?: { id: string; description: string; name: string; mime: string; bytes: Uint8Array }[]
  lines: SemLine[]; allowances: SemAllowance[]
  groups: { category: string; rate: string; basis: string; tax: string; reason?: string; vatex?: string }[]
  totals: Totals
}

const t = (v?: string) => { const s = v?.trim(); return s ? s : undefined }

function party(p: Party, withContact: boolean, hideVat: boolean): SemParty {
  const vatId = hideVat ? undefined : t(cleanVatId(p.vatId))
  return {
    name: p.name.trim(), legalId: t(p.registerId), vatId, taxNumber: t(p.taxNumber),
    // BR-CO-26 verlangt eine Kennung des Verkäufers. Ohne USt-IdNr. und Registernummer dient die Steuernummer als BT-29.
    id: t(p.customerNo) ?? (withContact && !vatId && !t(p.registerId) ? t(p.taxNumber) : undefined),
    street: t(p.street), street2: t(p.street2), zip: t(p.zip), city: t(p.city), country: p.country || 'DE',
    contact: withContact || p.contactName ? { name: t(p.contactName) ?? (withContact ? p.name.trim() : undefined), phone: t(p.phone), email: t(p.email) } : undefined,
    endpoint: t(p.email),
  }
}

export function skontoText(d: DocData): string | undefined {
  if (!d.skonto || !d.skonto.days || dec(d.skonto.percent).lte(0)) return undefined
  // Format nach BR-DE-18, muss mit Zeilenumbruch enden
  return `#SKONTO#TAGE=${d.skonto.days}#PROZENT=${dec(d.skonto.percent).toFixed(2)}#\n`
}

const deDate = (iso: string) => iso.split('-').reverse().join('.')

export function termsText(d: DocData, payable: string): string {
  const parts: string[] = []
  if (dec(payable).lt(0) || d.kind === 'credit_note') parts.push('Der Betrag wird erstattet oder verrechnet.')
  else if (d.payment === 'direct_debit') parts.push(`Der Betrag wird per SEPA-Lastschrift eingezogen${d.dueDate ? ` (Fälligkeit ${deDate(d.dueDate)})` : ''}.`)
  else if (d.paidOn) parts.push(`${d.payment === 'cash' ? 'Bar bezahlt' : d.paidBy ? `Bezahlt über ${d.paidBy}` : 'Bezahlt mit Karte'} am ${deDate(d.paidOn)}. Vielen Dank.`)
  else if (d.payment === 'card') parts.push('Betrag per Karte oder Online-Zahlung.')
  else if (d.payment === 'cash') parts.push('Zahlung in bar.')
  // Gutschrift nach § 14 Abs. 2 UStG: Hier zahlt der Aussteller an den Empfänger.
  else if (d.kind === 'self_billing') parts.push(`Wir überweisen den Betrag ${d.dueDate ? `bis ${deDate(d.dueDate)}` : 'umgehend'}${d.partner.iban ? ` auf Ihr Konto ${formatIban(d.partner.iban)}` : ''}.`)
  else if (d.dueDate) parts.push(`Zahlbar bis ${deDate(d.dueDate)} ohne Abzug.`)
  else parts.push('Zahlbar sofort ohne Abzug.')
  return parts.join(' ')
}

export function toSemantic(d: DocData, company: Company, number: string, target: 'xrechnung' | 'zugferd'): SemInvoice {
  const code = typeCode(d.kind, d.construction)
  if (!code) throw new Error(`Belegart ${d.kind} ist keine Rechnung`)
  const totals = computeTotals(d)
  const outside = totals.groups.some((g) => g.category === 'O')
  const selfBilling = d.kind === 'self_billing'
  const me: Party = { ...company, customerNo: undefined }
  const sellerSrc = selfBilling ? d.partner : me
  const buyerSrc = selfBilling ? me : d.partner

  const notes: SemInvoice['notes'] = []
  const title = DOC_TYPES[d.kind].titleDe
  if (!['invoice', 'small'].includes(d.kind)) notes.push({ code: 'AAI', text: title })
  if ((d.preceding?.length ?? 0) > 1) notes.push({ code: 'AAI', text: `Bezug auf: ${d.preceding!.map((r) => `${r.number}${r.date ? ` vom ${deDate(r.date)}` : ''}`).join(', ')}` })
  if (d.reason) notes.push({ code: 'AAI', text: d.reason })
  if (d.intro) notes.push({ code: 'AAI', text: d.intro })
  if (d.closing) notes.push({ code: 'AAI', text: d.closing })
  if (d.retentionNotice) notes.push({ code: 'AAI', text: RETENTION_NOTE })
  const labor = laborNote(d)
  if (labor) notes.push({ code: 'AAI', text: labor })
  if (!selfBilling) {
    const reg = [company.registerCourt, company.registerId, company.managers && `Geschäftsführung: ${company.managers}`].filter(Boolean).join(', ')
    if (reg) notes.push({ code: 'REG', text: reg })
  }

  const byId = new Map(totals.lines.map((l) => [l.id, l]))
  const lines: SemLine[] = d.lines.map((l, i) => {
    const price = d.prices === 'gross' ? netUnit(l) : dec(l.unitPrice), flip = price.lt(0) // BR-27: Nettopreis darf nicht negativ sein
    const qty = flip ? dec(l.qty).neg() : dec(l.qty)
    const tot = byId.get(l.id)!
    const raw = r2(dec(l.qty).times(price))
    return {
      id: String(i + 1), name: l.name.trim(), description: t(l.description), articleNo: t(l.articleNo),
      note: l.deliveryNote ? `Lieferschein ${l.deliveryNote}` : undefined,
      qty: plain(qty), unit: l.unit, price: plain(price.abs()), net: tot.net,
      allowance: dec(tot.discount).eq(0) ? undefined : { amount: tot.discount, basis: m2(raw), pct: plain(l.discountPct ?? '0') },
      category: taxOf(l.taxCase).category, rate: taxOf(l.taxCase).rate, periodStart: t(l.periodStart), periodEnd: t(l.periodEnd),
    }
  })

  const allowances: SemAllowance[] = totals.allowances.map((a) => ({
    isCharge: false, amount: a.amount, pct: plain(d.docDiscountPct ?? '0'), reason: 'Rabatt',
    basis: m2(d.lines.filter((l) => l.taxCase === a.taxCase).reduce((s, l) => s.plus(byId.get(l.id)!.net), new Big(0))),
    category: taxOf(a.taxCase).category, rate: taxOf(a.taxCase).rate,
  }))
  if (!dec(totals.shipping).eq(0)) {
    const st = taxOf(d.shippingTaxCase ?? d.lines[0]?.taxCase ?? 'S19')
    allowances.push({ isCharge: true, amount: totals.shipping, reason: 'Versandkosten', category: st.category, rate: st.rate })
  }

  const usedCases = [...new Set([...d.lines.map((l) => l.taxCase), ...(dec(totals.shipping).eq(0) ? [] : [d.shippingTaxCase ?? d.lines[0]?.taxCase ?? 'S19'])])]
  const groups = totals.groups.map((g) => {
    const cases = usedCases.filter((c) => taxOf(c).category === g.category && taxOf(c).rate === g.rate)
    const needsReason = !['S', 'Z'].includes(g.category)
    const texts = cases.map((c) => (c === 'E4' && d.exemptionText ? d.exemptionText : taxOf(c).noteDe)).filter(Boolean)
    return {
      category: g.category, rate: g.rate, basis: g.basis, tax: g.tax,
      reason: needsReason ? texts.join('; ') : undefined,
      vatex: needsReason && cases.length === 1 ? taxOf(cases[0]).vatex : undefined,
    }
  })

  const refund = d.kind === 'credit_note' || dec(totals.payable).lt(0)
  const payeeIban = selfBilling ? d.partner.iban : refund && t(d.partner.iban) ? d.partner.iban : company.iban
  const payeeBic = selfBilling ? d.partner.bic : refund && t(d.partner.iban) ? d.partner.bic : company.bic
  const payeeName = selfBilling || (refund && t(d.partner.iban)) ? d.partner.name : company.accountHolder || company.name
  const payment: SemInvoice['payment'] =
    d.payment === 'direct_debit'
      ? { code: '59', mandate: d.mandateRef, creditorId: company.creditorId, debitedIban: cleanIban(d.partner.iban), reference: number }
      : d.payment === 'card' ? { code: '68' }
      : d.payment === 'cash' ? { code: '10' }
      : { code: '58', iban: cleanIban(payeeIban), bic: t(payeeBic)?.replace(/\s/g, ''), accountName: payeeName, reference: number }

  // Beide Felder fassen nur eine Nummer. Bei mehreren Lieferscheinen steht sie in der jeweiligen Zeile.
  const only = (k: DocData['kind']) => { const r = (d.refs ?? []).filter((x) => x.kind === k); return r.length === 1 ? r[0].number : undefined }
  const plainTerms = termsText(d, totals.payable)
  const sk = refund ? undefined : skontoText(d)
  const intra = usedCases.includes('IC')
  const shipTo = d.deliverTo?.name || d.deliverTo?.city ? d.deliverTo : intra ? d.partner : undefined

  return {
    profileId: target === 'xrechnung' ? XRECHNUNG_ID : EN16931_ID,
    number, typeCode: code, issueDate: d.date, dueDate: refund ? undefined : t(d.dueDate), currency: 'EUR',
    buyerReference: t(d.partner.leitwegId) ?? t(d.buyerReference) ?? t(d.partner.customerNo) ?? (target === 'xrechnung' ? number : undefined),
    projectRef: t(d.projectRef), contractRef: t(d.contractRef), orderRef: t(d.orderRef), salesOrderRef: only('order'), despatchRef: only('delivery'),
    notes, preceding: d.preceding ?? [],
    seller: party(sellerSrc, true, outside), buyer: party(buyerSrc, false, outside),
    deliverTo: shipTo ? { ...party(shipTo as Party, false, true), contact: undefined, endpoint: undefined, id: undefined } : undefined,
    deliveryDate: t(d.serviceDate), periodStart: t(d.periodStart), periodEnd: t(d.periodEnd),
    payment, terms: sk ? `${plainTerms}\n${sk}` : plainTerms,
    lines, allowances, groups, totals,
  }
}

export const RETENTION_NOTE = 'Hinweis: Als Privatperson sind Sie verpflichtet, diese Rechnung zwei Jahre lang aufzubewahren (§ 14b Abs. 1 Satz 5 UStG).'
