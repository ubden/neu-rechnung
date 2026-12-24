import type { XmlDocument, XmlElement } from 'libxml2-wasm'
import type { DocRef, ParsedInvoice, Party } from '../core/types.ts'
import { dec } from '../core/calc.ts'

const NS = {
  rsm: 'urn:un:unece:uncefact:data:standard:CrossIndustryInvoice:100',
  ram: 'urn:un:unece:uncefact:data:standard:ReusableAggregateBusinessInformationEntity:100',
  udt: 'urn:un:unece:uncefact:data:standard:UnqualifiedDataType:100',
  qdt: 'urn:un:unece:uncefact:data:standard:QualifiedDataType:100',
  cac: 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2',
  cbc: 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2',
}
type Ctx = XmlDocument | XmlElement
const s = (c: Ctx, xp: string): string => (c.get(xp, NS)?.content ?? '').trim()
const o = (c: Ctx, xp: string): string | undefined => s(c, xp) || undefined
const all = (c: Ctx, xp: string): XmlElement[] => c.find(xp, NS) as XmlElement[]
const iso = (v: string): string => (/^\d{8}$/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}` : v.slice(0, 10))
const od = (c: Ctx, xp: string) => { const v = s(c, xp); return v ? iso(v) : undefined }
const size = (b64: string) => Math.floor((b64.replace(/\s/g, '').length * 3) / 4)

export function readCii(d: XmlDocument): ParsedInvoice {
  const T = '/rsm:CrossIndustryInvoice/rsm:SupplyChainTradeTransaction'
  const A = `${T}/ram:ApplicableHeaderTradeAgreement`, S = `${T}/ram:ApplicableHeaderTradeSettlement`, D = `${T}/ram:ApplicableHeaderTradeDelivery`
  const M = `${S}/ram:SpecifiedTradeSettlementHeaderMonetarySummation`
  const party = (p: string): Party => ({
    name: s(d, `${p}/ram:Name`), contactName: o(d, `${p}/ram:DefinedTradeContact/ram:PersonName`),
    phone: o(d, `${p}/ram:DefinedTradeContact/ram:TelephoneUniversalCommunication/ram:CompleteNumber`),
    email: o(d, `${p}/ram:DefinedTradeContact/ram:EmailURIUniversalCommunication/ram:URIID`) ?? o(d, `${p}/ram:URIUniversalCommunication/ram:URIID[@schemeID="EM"]`),
    street: o(d, `${p}/ram:PostalTradeAddress/ram:LineOne`), street2: o(d, `${p}/ram:PostalTradeAddress/ram:LineTwo`),
    zip: o(d, `${p}/ram:PostalTradeAddress/ram:PostcodeCode`), city: o(d, `${p}/ram:PostalTradeAddress/ram:CityName`), country: s(d, `${p}/ram:PostalTradeAddress/ram:CountryID`),
    vatId: o(d, `${p}/ram:SpecifiedTaxRegistration/ram:ID[@schemeID="VA"]`), taxNumber: o(d, `${p}/ram:SpecifiedTaxRegistration/ram:ID[@schemeID="FC"]`),
    registerId: o(d, `${p}/ram:SpecifiedLegalOrganization/ram:ID`),
  })
  return {
    syntax: 'CII', profileId: s(d, '/rsm:CrossIndustryInvoice/rsm:ExchangedDocumentContext/ram:GuidelineSpecifiedDocumentContextParameter/ram:ID'),
    number: s(d, '/rsm:CrossIndustryInvoice/rsm:ExchangedDocument/ram:ID'), typeCode: s(d, '/rsm:CrossIndustryInvoice/rsm:ExchangedDocument/ram:TypeCode'),
    date: od(d, '/rsm:CrossIndustryInvoice/rsm:ExchangedDocument/ram:IssueDateTime/udt:DateTimeString') ?? '',
    dueDate: od(d, `${S}/ram:SpecifiedTradePaymentTerms/ram:DueDateDateTime/udt:DateTimeString`),
    serviceDate: od(d, `${D}/ram:ActualDeliverySupplyChainEvent/ram:OccurrenceDateTime/udt:DateTimeString`),
    periodStart: od(d, `${S}/ram:BillingSpecifiedPeriod/ram:StartDateTime/udt:DateTimeString`) ?? od(d, `${T}/ram:IncludedSupplyChainTradeLineItem//ram:BillingSpecifiedPeriod/ram:StartDateTime/udt:DateTimeString`),
    periodEnd: od(d, `${S}/ram:BillingSpecifiedPeriod/ram:EndDateTime/udt:DateTimeString`),
    currency: s(d, `${S}/ram:InvoiceCurrencyCode`) || 'EUR', buyerReference: o(d, `${A}/ram:BuyerReference`), orderRef: o(d, `${A}/ram:BuyerOrderReferencedDocument/ram:IssuerAssignedID`),
    preceding: all(d, `${S}/ram:InvoiceReferencedDocument`).map((r): DocRef => ({ number: s(r, 'ram:IssuerAssignedID'), date: od(r, 'ram:FormattedIssueDateTime/qdt:DateTimeString') ?? '' })),
    seller: party(`${A}/ram:SellerTradeParty`), buyer: party(`${A}/ram:BuyerTradeParty`),
    notes: all(d, '/rsm:CrossIndustryInvoice/rsm:ExchangedDocument/ram:IncludedNote/ram:Content').map((n) => n.content.trim()),
    paymentTerms: o(d, `${S}/ram:SpecifiedTradePaymentTerms/ram:Description`), paymentMeans: o(d, `${S}/ram:SpecifiedTradeSettlementPaymentMeans/ram:TypeCode`),
    iban: o(d, `${S}/ram:SpecifiedTradeSettlementPaymentMeans/ram:PayeePartyCreditorFinancialAccount/ram:IBANID`), bic: o(d, `${S}/ram:SpecifiedTradeSettlementPaymentMeans/ram:PayeeSpecifiedCreditorFinancialInstitution/ram:BICID`),
    lines: all(d, `${T}/ram:IncludedSupplyChainTradeLineItem`).map((l) => ({
      id: s(l, 'ram:AssociatedDocumentLineDocument/ram:LineID'), name: s(l, 'ram:SpecifiedTradeProduct/ram:Name'), description: o(l, 'ram:SpecifiedTradeProduct/ram:Description'), articleNo: o(l, 'ram:SpecifiedTradeProduct/ram:SellerAssignedID'), gtin: o(l, "ram:SpecifiedTradeProduct/ram:GlobalID[@schemeID='0160']"),
      qty: s(l, 'ram:SpecifiedLineTradeDelivery/ram:BilledQuantity'), unit: s(l, 'ram:SpecifiedLineTradeDelivery/ram:BilledQuantity/@unitCode'),
      price: s(l, 'ram:SpecifiedLineTradeAgreement/ram:NetPriceProductTradePrice/ram:ChargeAmount'),
      net: s(l, 'ram:SpecifiedLineTradeSettlement/ram:SpecifiedTradeSettlementLineMonetarySummation/ram:LineTotalAmount'),
      category: s(l, 'ram:SpecifiedLineTradeSettlement/ram:ApplicableTradeTax/ram:CategoryCode'), rate: o(l, 'ram:SpecifiedLineTradeSettlement/ram:ApplicableTradeTax/ram:RateApplicablePercent'),
    })),
    charges: all(d, `${S}/ram:SpecifiedTradeAllowanceCharge`).map((a) => ({ amount: s(a, 'ram:ActualAmount'), reason: o(a, 'ram:Reason'), isCharge: s(a, 'ram:ChargeIndicator/udt:Indicator') === 'true' })),
    groups: all(d, `${S}/ram:ApplicableTradeTax`).map((g) => ({ category: s(g, 'ram:CategoryCode'), rate: o(g, 'ram:RateApplicablePercent'), basis: s(g, 'ram:BasisAmount'), tax: s(g, 'ram:CalculatedAmount'), reason: o(g, 'ram:ExemptionReason') ?? o(g, 'ram:ExemptionReasonCode') })),
    lineNet: s(d, `${M}/ram:LineTotalAmount`), net: s(d, `${M}/ram:TaxBasisTotalAmount`), tax: s(d, `${M}/ram:TaxTotalAmount`) || '0', gross: s(d, `${M}/ram:GrandTotalAmount`),
    prepaid: s(d, `${M}/ram:TotalPrepaidAmount`) || '0', payable: s(d, `${M}/ram:DuePayableAmount`),
    attachments: all(d, `${A}/ram:AdditionalReferencedDocument/ram:AttachmentBinaryObject`).map((b) => ({ name: b.attr('filename')?.value ?? 'Anhang', mime: b.attr('mimeCode')?.value ?? 'application/octet-stream', size: size(b.content), base64: b.content.replace(/\s/g, '') })),
  }
}

export function readUbl(d: XmlDocument): ParsedInvoice {
  const credit = d.root.name === 'CreditNote'
  const R = '/*'
  const party = (p: string): Party => ({
    name: s(d, `${p}/cac:PartyLegalEntity/cbc:RegistrationName`) || s(d, `${p}/cac:PartyName/cbc:Name`), contactName: o(d, `${p}/cac:Contact/cbc:Name`), phone: o(d, `${p}/cac:Contact/cbc:Telephone`),
    email: o(d, `${p}/cac:Contact/cbc:ElectronicMail`) ?? o(d, `${p}/cbc:EndpointID[@schemeID="EM"]`),
    street: o(d, `${p}/cac:PostalAddress/cbc:StreetName`), street2: o(d, `${p}/cac:PostalAddress/cbc:AdditionalStreetName`), zip: o(d, `${p}/cac:PostalAddress/cbc:PostalZone`), city: o(d, `${p}/cac:PostalAddress/cbc:CityName`), country: s(d, `${p}/cac:PostalAddress/cac:Country/cbc:IdentificationCode`),
    vatId: o(d, `${p}/cac:PartyTaxScheme[cac:TaxScheme/cbc:ID="VAT"]/cbc:CompanyID`), taxNumber: o(d, `${p}/cac:PartyTaxScheme[cac:TaxScheme/cbc:ID!="VAT"]/cbc:CompanyID`), registerId: o(d, `${p}/cac:PartyLegalEntity/cbc:CompanyID`),
  })
  return {
    syntax: 'UBL', profileId: s(d, `${R}/cbc:CustomizationID`), number: s(d, `${R}/cbc:ID`), typeCode: s(d, `${R}/cbc:InvoiceTypeCode`) || s(d, `${R}/cbc:CreditNoteTypeCode`),
    date: od(d, `${R}/cbc:IssueDate`) ?? '', dueDate: od(d, `${R}/cbc:DueDate`) ?? od(d, `${R}/cac:PaymentMeans/cbc:PaymentDueDate`), serviceDate: od(d, `${R}/cac:Delivery/cbc:ActualDeliveryDate`),
    periodStart: od(d, `${R}/cac:InvoicePeriod/cbc:StartDate`) ?? od(d, `${R}/*/cac:InvoicePeriod/cbc:StartDate`), periodEnd: od(d, `${R}/cac:InvoicePeriod/cbc:EndDate`),
    currency: s(d, `${R}/cbc:DocumentCurrencyCode`) || 'EUR', buyerReference: o(d, `${R}/cbc:BuyerReference`), orderRef: o(d, `${R}/cac:OrderReference/cbc:ID`),
    preceding: all(d, `${R}/cac:BillingReference/cac:InvoiceDocumentReference`).map((r) => ({ number: s(r, 'cbc:ID'), date: od(r, 'cbc:IssueDate') ?? '' })),
    seller: party(`${R}/cac:AccountingSupplierParty/cac:Party`), buyer: party(`${R}/cac:AccountingCustomerParty/cac:Party`),
    notes: all(d, `${R}/cbc:Note`).map((n) => n.content.trim().replace(/^#[A-Z]{3}#/, '')), paymentTerms: o(d, `${R}/cac:PaymentTerms/cbc:Note`),
    paymentMeans: o(d, `${R}/cac:PaymentMeans/cbc:PaymentMeansCode`), iban: o(d, `${R}/cac:PaymentMeans/cac:PayeeFinancialAccount/cbc:ID`), bic: o(d, `${R}/cac:PaymentMeans/cac:PayeeFinancialAccount/cac:FinancialInstitutionBranch/cbc:ID`),
    lines: all(d, `${R}/${credit ? 'cac:CreditNoteLine' : 'cac:InvoiceLine'}`).map((l) => {
      const q = credit ? 'cbc:CreditedQuantity' : 'cbc:InvoicedQuantity'
      return {
        id: s(l, 'cbc:ID'), name: s(l, 'cac:Item/cbc:Name'), description: o(l, 'cac:Item/cbc:Description'), articleNo: o(l, 'cac:Item/cac:SellersItemIdentification/cbc:ID'), gtin: o(l, "cac:Item/cac:StandardItemIdentification/cbc:ID[@schemeID='0160']"), qty: s(l, q), unit: s(l, `${q}/@unitCode`), price: s(l, 'cac:Price/cbc:PriceAmount'), net: s(l, 'cbc:LineExtensionAmount'),
        category: s(l, 'cac:Item/cac:ClassifiedTaxCategory/cbc:ID'), rate: o(l, 'cac:Item/cac:ClassifiedTaxCategory/cbc:Percent'),
      }
    }),
    charges: all(d, `${R}/cac:AllowanceCharge`).map((a) => ({ amount: s(a, 'cbc:Amount'), reason: o(a, 'cbc:AllowanceChargeReason'), isCharge: s(a, 'cbc:ChargeIndicator') === 'true' })),
    groups: all(d, `${R}/cac:TaxTotal/cac:TaxSubtotal`).map((g) => ({ category: s(g, 'cac:TaxCategory/cbc:ID'), rate: o(g, 'cac:TaxCategory/cbc:Percent'), basis: s(g, 'cbc:TaxableAmount'), tax: s(g, 'cbc:TaxAmount'), reason: o(g, 'cac:TaxCategory/cbc:TaxExemptionReason') ?? o(g, 'cac:TaxCategory/cbc:TaxExemptionReasonCode') })),
    lineNet: s(d, `${R}/cac:LegalMonetaryTotal/cbc:LineExtensionAmount`), net: s(d, `${R}/cac:LegalMonetaryTotal/cbc:TaxExclusiveAmount`), tax: s(d, `${R}/cac:TaxTotal/cbc:TaxAmount`) || '0', gross: s(d, `${R}/cac:LegalMonetaryTotal/cbc:TaxInclusiveAmount`),
    prepaid: s(d, `${R}/cac:LegalMonetaryTotal/cbc:PrepaidAmount`) || '0', payable: s(d, `${R}/cac:LegalMonetaryTotal/cbc:PayableAmount`),
    attachments: all(d, `${R}/cac:AdditionalDocumentReference/cac:Attachment/cbc:EmbeddedDocumentBinaryObject`).map((b) => ({ name: b.attr('filename')?.value ?? 'Anhang', mime: b.attr('mimeCode')?.value ?? 'application/octet-stream', size: size(b.content), base64: b.content.replace(/\s/g, '') })),
  }
}

export const sameAmount = (a: string, b: string): boolean => dec(a).eq(dec(b))
