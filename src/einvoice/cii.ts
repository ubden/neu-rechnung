import type { SemInvoice, SemParty } from './model.ts'
import { PROCESS_ID } from './model.ts'
import { dec } from '../core/calc.ts'
import { el, tx } from './xml.ts'

const NS = 'xmlns:rsm="urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100" xmlns:ram="urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100" xmlns:qdt="urn:un:unece:uncefact:data:standard:QualifiedDataType:100" xmlns:udt="urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100"'
const d102 = (iso: string) => iso.replace(/-/g, '')
const date = (name: string, iso?: string) => iso ? el(name, tx('udt:DateTimeString', d102(iso), { format: '102' })) : ''

const address = (p: SemParty) => el('ram:PostalTradeAddress',
  tx('ram:PostcodeCode', p.zip), tx('ram:LineOne', p.street), tx('ram:LineTwo', p.street2), tx('ram:CityName', p.city), tx('ram:CountryID', p.country))

const party = (name: string, p: SemParty) => el(name,
  tx('ram:ID', p.id), tx('ram:Name', p.name),
  el('ram:SpecifiedLegalOrganization', tx('ram:ID', p.legalId)),
  p.contact && el('ram:DefinedTradeContact',
    tx('ram:PersonName', p.contact.name),
    el('ram:TelephoneUniversalCommunication', tx('ram:CompleteNumber', p.contact.phone)),
    el('ram:EmailURIUniversalCommunication', tx('ram:URIID', p.contact.email))),
  address(p),
  el('ram:URIUniversalCommunication', tx('ram:URIID', p.endpoint, { schemeID: 'EM' })),
  el('ram:SpecifiedTaxRegistration', tx('ram:ID', p.taxNumber, { schemeID: 'FC' })),
  el('ram:SpecifiedTaxRegistration', tx('ram:ID', p.vatId, { schemeID: 'VA' })))

const rate = (category: string, r: string) => (category === 'O' ? '' : tx('ram:RateApplicablePercent', r))
const period = (s?: string, e?: string) => el('ram:BillingSpecifiedPeriod', date('ram:StartDateTime', s), date('ram:EndDateTime', e))

export function writeCii(i: SemInvoice): string {
  const cur = i.currency
  const charges = i.allowances.filter((a) => a.isCharge).reduce((s, a) => s.plus(a.amount), dec('0'))
  const allow = i.allowances.filter((a) => !a.isCharge).reduce((s, a) => s.plus(a.amount), dec('0'))

  const lines = i.lines.map((l) => el('ram:IncludedSupplyChainTradeLineItem',
    el('ram:AssociatedDocumentLineDocument', tx('ram:LineID', l.id), el('ram:IncludedNote', tx('ram:Content', l.note))),
    el('ram:SpecifiedTradeProduct', tx('ram:SellerAssignedID', l.articleNo), tx('ram:Name', l.name), tx('ram:Description', l.description)),
    el('ram:SpecifiedLineTradeAgreement', el('ram:NetPriceProductTradePrice', tx('ram:ChargeAmount', l.price))),
    el('ram:SpecifiedLineTradeDelivery', tx('ram:BilledQuantity', l.qty, { unitCode: l.unit })),
    el('ram:SpecifiedLineTradeSettlement',
      el('ram:ApplicableTradeTax', tx('ram:TypeCode', 'VAT'), tx('ram:CategoryCode', l.category), rate(l.category, l.rate)),
      period(l.periodStart, l.periodEnd),
      l.allowance && el('ram:SpecifiedTradeAllowanceCharge',
        el('ram:ChargeIndicator', tx('udt:Indicator', 'false')), tx('ram:CalculationPercent', l.allowance.pct),
        tx('ram:BasisAmount', l.allowance.basis), tx('ram:ActualAmount', l.allowance.amount), tx('ram:ReasonCode', '95'), tx('ram:Reason', 'Rabatt')),
      el('ram:SpecifiedTradeSettlementLineMonetarySummation', tx('ram:LineTotalAmount', l.net)))))

  const p = i.payment
  const body = el('rsm:SupplyChainTradeTransaction', lines,
    el('ram:ApplicableHeaderTradeAgreement',
      tx('ram:BuyerReference', i.buyerReference), party('ram:SellerTradeParty', i.seller), party('ram:BuyerTradeParty', i.buyer),
      el('ram:SellerOrderReferencedDocument', tx('ram:IssuerAssignedID', i.salesOrderRef)),
      el('ram:BuyerOrderReferencedDocument', tx('ram:IssuerAssignedID', i.orderRef)),
      el('ram:ContractReferencedDocument', tx('ram:IssuerAssignedID', i.contractRef)),
      (i.attachments ?? []).map((a) => el('ram:AdditionalReferencedDocument', tx('ram:IssuerAssignedID', a.id), tx('ram:TypeCode', '916'), tx('ram:Name', a.description), tx('ram:AttachmentBinaryObject', Buffer.from(a.bytes).toString('base64'), { mimeCode: a.mime, filename: a.name }))),
      i.projectRef && el('ram:SpecifiedProcuringProject', tx('ram:ID', i.projectRef), tx('ram:Name', 'Projekt'))),
    el('ram:ApplicableHeaderTradeDelivery',
      i.deliverTo && el('ram:ShipToTradeParty', tx('ram:Name', i.deliverTo.name), address(i.deliverTo)),
      el('ram:ActualDeliverySupplyChainEvent', date('ram:OccurrenceDateTime', i.deliveryDate)),
      el('ram:DespatchAdviceReferencedDocument', tx('ram:IssuerAssignedID', i.despatchRef))) || '<ram:ApplicableHeaderTradeDelivery/>',
    el('ram:ApplicableHeaderTradeSettlement',
      tx('ram:CreditorReferenceID', p.creditorId), tx('ram:PaymentReference', p.reference), tx('ram:InvoiceCurrencyCode', cur),
      el('ram:SpecifiedTradeSettlementPaymentMeans', tx('ram:TypeCode', p.code),
        el('ram:PayerPartyDebtorFinancialAccount', tx('ram:IBANID', p.debitedIban)),
        el('ram:PayeePartyCreditorFinancialAccount', tx('ram:IBANID', p.iban), tx('ram:AccountName', p.accountName)),
        el('ram:PayeeSpecifiedCreditorFinancialInstitution', tx('ram:BICID', p.bic))),
      i.groups.map((g) => el('ram:ApplicableTradeTax',
        tx('ram:CalculatedAmount', g.tax), tx('ram:TypeCode', 'VAT'), tx('ram:ExemptionReason', g.reason), tx('ram:BasisAmount', g.basis),
        tx('ram:CategoryCode', g.category), tx('ram:ExemptionReasonCode', g.vatex), tx('ram:RateApplicablePercent', g.rate))), // BR-DE-14: Satz auch bei Kategorie O
      period(i.periodStart, i.periodEnd),
      i.allowances.map((a) => el('ram:SpecifiedTradeAllowanceCharge',
        el('ram:ChargeIndicator', tx('udt:Indicator', String(a.isCharge))), tx('ram:CalculationPercent', a.pct), tx('ram:BasisAmount', a.basis),
        tx('ram:ActualAmount', a.amount), tx('ram:Reason', a.reason),
        el('ram:CategoryTradeTax', tx('ram:TypeCode', 'VAT'), tx('ram:CategoryCode', a.category), rate(a.category, a.rate)))),
      el('ram:SpecifiedTradePaymentTerms', tx('ram:Description', i.terms), date('ram:DueDateDateTime', i.dueDate), tx('ram:DirectDebitMandateID', p.mandate)),
      el('ram:SpecifiedTradeSettlementHeaderMonetarySummation',
        tx('ram:LineTotalAmount', i.totals.lineNet), !charges.eq(0) && tx('ram:ChargeTotalAmount', charges.toFixed(2)), !allow.eq(0) && tx('ram:AllowanceTotalAmount', allow.toFixed(2)),
        tx('ram:TaxBasisTotalAmount', i.totals.net), tx('ram:TaxTotalAmount', i.totals.tax, { currencyID: cur }), tx('ram:GrandTotalAmount', i.totals.gross), tx('ram:DuePayableAmount', i.totals.payable)),
      // Das CII-Schema erlaubt nur einen Bezug. Weitere stehen als Text in BT-22 (siehe model.ts).
      i.preceding.slice(-1).map((r) => el('ram:InvoiceReferencedDocument', tx('ram:IssuerAssignedID', r.number),
        r.date && el('ram:FormattedIssueDateTime', tx('qdt:DateTimeString', d102(r.date), { format: '102' }))))))

  return `<?xml version="1.0" encoding="UTF-8"?>\n<rsm:CrossIndustryInvoice ${NS}>` +
    el('rsm:ExchangedDocumentContext',
      el('ram:BusinessProcessSpecifiedDocumentContextParameter', tx('ram:ID', PROCESS_ID)),
      el('ram:GuidelineSpecifiedDocumentContextParameter', tx('ram:ID', i.profileId))) +
    el('rsm:ExchangedDocument', tx('ram:ID', i.number), tx('ram:TypeCode', i.typeCode), date('ram:IssueDateTime', i.issueDate),
      i.notes.map((n) => el('ram:IncludedNote', tx('ram:Content', n.text), tx('ram:SubjectCode', n.code)))) +
    body + '</rsm:CrossIndustryInvoice>\n'
}
