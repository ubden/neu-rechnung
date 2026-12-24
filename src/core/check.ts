import type { Company, DocData, FieldIssue, ParsedInvoice, RuleMessage } from './types.ts'
import { DOC_TYPES } from './doctypes.ts'
import { needsPartnerVatId, ossOf, taxOf } from './tax.ts'
import { computeTotals, dec } from './calc.ts'
import { isBic, isEmail, isIban, isLeitwegId, isVatId } from './ids.ts'
import { LEGAL } from './legal-rules.ts'

/** Prüft einen Entwurf auf Pflichtangaben (§§ 14, 14a UStG) und auf Felder, die XRechnung zusätzlich verlangt. */
export function checkDraft(d: DocData, c: Company): FieldIssue[] {
  const out: FieldIssue[] = []
  const err = (field: string, code: string, params?: Record<string, string>) => out.push({ field, code, severity: 'error', params })
  const warn = (field: string, code: string, params?: Record<string, string>) => out.push({ field, code, severity: 'warning', params })
  const type = DOC_TYPES[d.kind]
  const e = type.isInvoice && d.eformat !== 'pdf'
  const xr = type.isInvoice && d.eformat.startsWith('xrechnung')
  const selfBilling = d.kind === 'self_billing'
  // Ein Lieferschein zeigt weder Preise noch Steuern.
  const priced = d.kind !== 'delivery'
  const p = d.partner

  // § 33 UStDV: Bis 250 Euro gehören Name und Anschrift des Kunden nicht zu den Pflichtangaben.
  const simple = d.kind === 'small' || (!!d.small && ['cancellation', 'correction', 'credit_note'].includes(d.kind))
  if (!p.name?.trim() && (!simple || e)) err('partner.name', 'required')
  if (!simple || e) {
    if (!p.street?.trim() && !simple) err('partner.street', 'required')
    if (!p.zip?.trim()) err('partner.zip', 'required')
    if (!p.city?.trim()) err('partner.city', 'required')
  }
  if (xr && !isEmail(p.email)) err('partner.email', p.email ? 'email_invalid' : 'email_xrechnung')
  else if (p.email && !isEmail(p.email)) warn('partner.email', 'email_invalid')
  if (p.vatId && !isVatId(p.vatId)) err('partner.vatId', 'vat_invalid')
  if (p.leitwegId && !isLeitwegId(p.leitwegId)) warn('partner.leitwegId', 'leitweg_invalid')
  if (selfBilling) {
    if (!p.vatId && !p.taxNumber) err('partner.vatId', 'partner_tax_required')
    if (xr && !p.phone) err('partner.phone', 'required')
    if (d.payment === 'transfer' && !isIban(p.iban)) err('partner.iban', 'iban_invalid')
  }

  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date ?? '')) err('date', 'required')
  if (type.isInvoice && !d.serviceDate && !(d.periodStart && d.periodEnd)) {
    if (['partial', 'prepayment'].includes(d.kind)) warn('serviceDate', 'service_date_open')
    else err('serviceDate', 'service_date')
  }
  if (d.periodStart && d.periodEnd && d.periodStart > d.periodEnd) err('periodEnd', 'period_order')
  if (d.dueDate && d.dueDate < d.date) err('dueDate', 'due_before_date')
  if (type.needsPreceding && !d.preceding?.some((r) => r.number)) err('preceding', 'preceding_required')
  if (['cancellation', 'correction'].includes(d.kind) && !d.reason) warn('reason', 'reason_recommended')

  if (!d.lines.length) err('lines', 'lines_required')
  d.lines.forEach((l, i) => {
    if (!l.name?.trim()) err(`lines.${i}.name`, 'required')
    if (dec(l.qty).eq(0)) err(`lines.${i}.qty`, 'qty_zero')
    if (l.optional && d.kind !== 'quote') err(`lines.${i}.name`, 'optional_quote_only')
    if (dec(l.discountPct).lt(0) || dec(l.discountPct).gt(100)) err(`lines.${i}.discountPct`, 'percent_range')
    if (!l.deductionOf && (dec(l.labor).lt(0) || dec(l.labor).gt(100))) err(`lines.${i}.labor`, 'percent_range')
  })
  const cases = new Set(d.lines.map((l) => l.taxCase))
  if (priced && d.lines.length && d.lines.every((l) => l.optional)) err('lines', 'all_optional')
  if (priced && [...cases].some(needsPartnerVatId) && !p.vatId && !(cases.has('RC13B') && p.registerId)) err('partner.vatId', 'vat_required_case')
  if (priced && [...cases].some((x) => ['RC13B', 'RC_EU', 'IC', 'EX', 'TRIANGLE'].includes(x)) && !(selfBilling ? p.vatId : c.vatId)) err('company.vatId', 'own_vat_required')
  if (priced && cases.has('IC') && p.country === 'DE') err('partner.country', 'ic_country')
  if (priced && cases.has('EX') && p.country === 'DE') warn('partner.country', 'export_country')
  if (priced && cases.has('O') && cases.size > 1) err('lines', 'o_mixed')
  // Ein Fernverkauf geht in genau ein Land. Deutsche Steuer oder ein zweites Land gehören auf eine eigene Rechnung.
  const oss = [...cases].map(ossOf), far = oss.find((x) => x)?.land
  if (priced && far && [...cases].some((x, i) => (oss[i] ? oss[i].land !== far : taxOf(x).category === 'S'))) err('lines', 'oss_mixed')
  if (priced && far && (d.deliverTo?.city ? d.deliverTo : p).country !== far) err('partner.country', 'oss_country')
  if (priced && c.smallBusiness && !selfBilling && [...cases].some((x) => taxOf(x).category === 'S')) err('lines', 'small_business_tax')
  if (priced && !c.smallBusiness && !selfBilling && cases.has('KU')) err('lines', 'not_small_business')

  const totals = computeTotals(d)
  if (simple && dec(totals.gross).abs().gt(LEGAL.smallInvoiceLimit)) err('lines', 'small_limit')
  if (simple && (far || [...cases].some((x) => ['RC13B', 'IC', 'RC_EU'].includes(x)))) err('kind', 'small_excluded')
  if (d.kind === 'final' && dec(totals.gross).lt(0)) warn('lines', 'final_negative')
  if (d.kind === 'credit_note' && dec(totals.gross).lt(0)) err('lines', 'credit_negative')
  if (d.kind === 'cancellation' && dec(totals.gross).gt(0)) err('lines', 'cancel_positive')

  if (type.isInvoice && !selfBilling) {
    if (d.payment === 'transfer' && !isIban(c.iban)) err('company.iban', 'iban_invalid')
    if (c.bic && !isBic(c.bic)) warn('company.bic', 'bic_invalid')
    if (!c.vatId && !c.taxNumber) err('company.taxNumber', 'own_tax_required')
    if (xr) {
      if (!c.contactName) err('company.contactName', 'required')
      if (!c.phone) err('company.phone', 'required')
      if (!isEmail(c.email)) err('company.email', 'required')
    }
  }
  if (type.isInvoice && d.payment === 'direct_debit') {
    if (!d.mandateRef) err('mandateRef', 'required')
    if (!c.creditorId) err('company.creditorId', 'required')
    if (!isIban(p.iban)) err('partner.iban', 'iban_invalid')
  }
  if (d.skonto && d.skonto.days > 0 && (dec(d.skonto.percent).lte(0) || dec(d.skonto.percent).gte(100))) err('skonto', 'percent_range')
  return out
}

/** Inhaltsprüfung empfangener Rechnungen nach § 14 Abs. 4 UStG. Rein formal, keine Steuerberatung. */
export function checkContent(p: ParsedInvoice): RuleMessage[] {
  const out: RuleMessage[] = []
  const add = (rule: string, text: string, severity: RuleMessage['severity'] = 'error') => out.push({ rule, text, severity, layer: 'content' })
  const small = dec(p.gross).abs().lte(LEGAL.smallInvoiceLimit)
  if (!p.seller.name) add('UStG-14-4-1a', 'Name des leistenden Unternehmers fehlt')
  if (!p.seller.city || !p.seller.zip) add('UStG-14-4-1b', 'Anschrift des leistenden Unternehmers ist unvollständig')
  if (!small && !p.buyer.name) add('UStG-14-4-1c', 'Name des Leistungsempfängers fehlt')
  if (!small && !p.buyer.city) add('UStG-14-4-1d', 'Anschrift des Leistungsempfängers ist unvollständig')
  if (!small && !p.seller.vatId && !p.seller.taxNumber) add('UStG-14-4-2', 'Steuernummer oder USt-IdNr. des leistenden Unternehmers fehlt')
  if (!p.date) add('UStG-14-4-3', 'Ausstellungsdatum fehlt')
  if (!p.number) add('UStG-14-4-4', 'Rechnungsnummer fehlt')
  if (!p.lines.length || p.lines.some((l) => !l.name)) add('UStG-14-4-5', 'Leistungsbeschreibung fehlt')
  if (!small && !p.serviceDate && !p.periodStart) add('UStG-14-4-6', 'Zeitpunkt oder Zeitraum der Leistung fehlt im strukturierten Teil', 'warning')
  const taxSum = p.groups.reduce((s, g) => s.plus(dec(g.tax)), dec('0'))
  if (p.groups.length && !taxSum.eq(dec(p.tax))) add('UStG-14-4-8a', 'Summe der Steuerbeträge passt nicht zum Gesamtsteuerbetrag')
  for (const g of p.groups) {
    if (g.rate && dec(g.basis).times(dec(g.rate)).div(100).minus(dec(g.tax)).abs().gt('1')) add('UStG-14-4-8b', `Steuerbetrag ${g.tax} passt nicht zu ${g.rate} % von ${g.basis}`)
    if (['E', 'AE', 'K', 'G'].includes(g.category) && !g.reason) add('UStG-14-4-8c', `Hinweis auf Steuerbefreiung oder Steuerschuldnerschaft fehlt (Kategorie ${g.category})`)
  }
  if (!dec(p.net).plus(dec(p.tax)).minus(dec(p.gross)).abs().lte('0.01')) add('UStG-14-4-7', 'Netto plus Steuer ergibt nicht den Bruttobetrag')
  return out
}
