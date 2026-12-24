import type { SemInvoice, SemParty } from './model.ts'
import { PROCESS_ID } from './model.ts'
import { dec } from '../core/calc.ts'
import { el, tx } from './xml.ts'

const scheme = (id = 'VAT') => el('cac:TaxScheme', tx('cbc:ID', id))
const country = (c: string) => el('cac:Country', tx('cbc:IdentificationCode', c))
const address = (name: string, p: SemParty) => el(name,
  tx('cbc:StreetName', p.street), tx('cbc:AdditionalStreetName', p.street2), tx('cbc:CityName', p.city), tx('cbc:PostalZone', p.zip), country(p.country))

const party = (p: SemParty, sepaId?: string) => el('cac:Party',
  tx('cbc:EndpointID', p.endpoint, { schemeID: 'EM' }),
  el('cac:PartyIdentification', tx('cbc:ID', p.id)),
  el('cac:PartyIdentification', tx('cbc:ID', sepaId, { schemeID: 'SEPA' })),
  address('cac:PostalAddress', p),
  p.vatId && el('cac:PartyTaxScheme', tx('cbc:CompanyID', p.vatId), scheme()),
  p.taxNumber && el('cac:PartyTaxScheme', tx('cbc:CompanyID', p.taxNumber), scheme('FC')),
  el('cac:PartyLegalEntity', tx('cbc:RegistrationName', p.name), tx('cbc:CompanyID', p.legalId)),
  p.contact && el('cac:Contact', tx('cbc:Name', p.contact.name), tx('cbc:Telephone', p.contact.phone), tx('cbc:ElectronicMail', p.contact.email)))

export function writeUbl(i: SemInvoice): string {
  const credit = i.typeCode === '381'
  const root = credit ? 'CreditNote' : 'Invoice'
  const cur = { currencyID: i.currency }
  const cat = (name: string, c: string, r: string) =>
    el(name, tx('cbc:ID', c), c !== 'O' && tx('cbc:Percent', r), scheme())
  const period = (s?: string, e?: string) => el('cac:InvoicePeriod', tx('cbc:StartDate', s), tx('cbc:EndDate', e))
  const charges = i.allowances.filter((a) => a.isCharge).reduce((s, a) => s.plus(a.amount), dec('0'))
  const allow = i.allowances.filter((a) => !a.isCharge).reduce((s, a) => s.plus(a.amount), dec('0'))
  const p = i.payment
  const note = i.notes.map((n) => tx('cbc:Note', n.code ? `#${n.code}#${n.text}` : n.text))

  return `<?xml version="1.0" encoding="UTF-8"?>\n<${root} xmlns="urn:oasis:names:specification:ubl:schema:xsd:${root}-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">` + [
    tx('cbc:CustomizationID', i.profileId), tx('cbc:ProfileID', PROCESS_ID), tx('cbc:ID', i.number), tx('cbc:IssueDate', i.issueDate),
    credit ? '' : tx('cbc:DueDate', i.dueDate), tx(credit ? 'cbc:CreditNoteTypeCode' : 'cbc:InvoiceTypeCode', i.typeCode), ...note,
    tx('cbc:DocumentCurrencyCode', i.currency), tx('cbc:BuyerReference', i.buyerReference), period(i.periodStart, i.periodEnd),
    // UBL verlangt zur Auftragsnummer des Verkäufers immer auch die Bestellnummer des Käufers.
    el('cac:OrderReference', tx('cbc:ID', i.orderRef), i.orderRef && tx('cbc:SalesOrderID', i.salesOrderRef)),
    ...i.preceding.map((r) => el('cac:BillingReference', el('cac:InvoiceDocumentReference', tx('cbc:ID', r.number), tx('cbc:IssueDate', r.date)))),
    el('cac:DespatchDocumentReference', tx('cbc:ID', i.despatchRef)),
    el('cac:ContractDocumentReference', tx('cbc:ID', i.contractRef)),
    ...(i.attachments ?? []).map((a) => el('cac:AdditionalDocumentReference', tx('cbc:ID', a.id), tx('cbc:DocumentDescription', a.description),
      el('cac:Attachment', tx('cbc:EmbeddedDocumentBinaryObject', Buffer.from(a.bytes).toString('base64'), { mimeCode: a.mime, filename: a.name })))),
    credit
      ? i.projectRef ? el('cac:AdditionalDocumentReference', tx('cbc:ID', i.projectRef), tx('cbc:DocumentTypeCode', '50')) : ''
      : el('cac:ProjectReference', tx('cbc:ID', i.projectRef)),
    el('cac:AccountingSupplierParty', party(i.seller, p.creditorId)), el('cac:AccountingCustomerParty', party(i.buyer)),
    el('cac:Delivery', tx('cbc:ActualDeliveryDate', i.deliveryDate),
      i.deliverTo && el('cac:DeliveryLocation', address('cac:Address', i.deliverTo)),
      i.deliverTo && el('cac:DeliveryParty', el('cac:PartyName', tx('cbc:Name', i.deliverTo.name)))),
    el('cac:PaymentMeans', tx('cbc:PaymentMeansCode', p.code), credit ? tx('cbc:PaymentDueDate', i.dueDate) : '', tx('cbc:PaymentID', p.reference),
      el('cac:PayeeFinancialAccount', tx('cbc:ID', p.iban), p.iban && tx('cbc:Name', p.accountName), el('cac:FinancialInstitutionBranch', tx('cbc:ID', p.bic))),
      el('cac:PaymentMandate', tx('cbc:ID', p.mandate), el('cac:PayerFinancialAccount', tx('cbc:ID', p.debitedIban)))),
    el('cac:PaymentTerms', tx('cbc:Note', i.terms)),
    ...i.allowances.map((a) => el('cac:AllowanceCharge', tx('cbc:ChargeIndicator', String(a.isCharge)), tx('cbc:AllowanceChargeReason', a.reason),
      tx('cbc:MultiplierFactorNumeric', a.pct), tx('cbc:Amount', a.amount, cur), tx('cbc:BaseAmount', a.basis, cur), cat('cac:TaxCategory', a.category, a.rate))),
    el('cac:TaxTotal', tx('cbc:TaxAmount', i.totals.tax, cur), i.groups.map((g) => el('cac:TaxSubtotal', tx('cbc:TaxableAmount', g.basis, cur), tx('cbc:TaxAmount', g.tax, cur),
      el('cac:TaxCategory', tx('cbc:ID', g.category), tx('cbc:Percent', g.rate), tx('cbc:TaxExemptionReasonCode', g.vatex), tx('cbc:TaxExemptionReason', g.reason), scheme())))),
    el('cac:LegalMonetaryTotal', tx('cbc:LineExtensionAmount', i.totals.lineNet, cur), tx('cbc:TaxExclusiveAmount', i.totals.net, cur), tx('cbc:TaxInclusiveAmount', i.totals.gross, cur),
      !allow.eq(0) && tx('cbc:AllowanceTotalAmount', allow.toFixed(2), cur), !charges.eq(0) && tx('cbc:ChargeTotalAmount', charges.toFixed(2), cur), tx('cbc:PayableAmount', i.totals.payable, cur)),
    ...i.lines.map((l) => el(credit ? 'cac:CreditNoteLine' : 'cac:InvoiceLine', tx('cbc:ID', l.id), tx('cbc:Note', l.note),
      tx(credit ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity', l.qty, { unitCode: l.unit }), tx('cbc:LineExtensionAmount', l.net, cur), period(l.periodStart, l.periodEnd),
      l.allowance && el('cac:AllowanceCharge', tx('cbc:ChargeIndicator', 'false'), tx('cbc:AllowanceChargeReasonCode', '95'), tx('cbc:AllowanceChargeReason', 'Rabatt'), tx('cbc:MultiplierFactorNumeric', l.allowance.pct),
        tx('cbc:Amount', l.allowance.amount, cur), tx('cbc:BaseAmount', l.allowance.basis, cur)),
      el('cac:Item', tx('cbc:Description', l.description), tx('cbc:Name', l.name), el('cac:SellersItemIdentification', tx('cbc:ID', l.articleNo)), cat('cac:ClassifiedTaxCategory', l.category, l.rate)),
      el('cac:Price', tx('cbc:PriceAmount', l.price, cur)))),
  ].join('') + `</${root}>\n`
}
