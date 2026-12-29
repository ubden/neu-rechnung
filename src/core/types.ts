/** Zentrale Datentypen. Beträge und Mengen sind Dezimal-Strings ("1234.50"), niemals Fließkommazahlen. */

export type DocKind =
  | 'invoice' | 'recurring_invoice' | 'collective' | 'small'
  | 'cancellation' | 'correction' | 'credit_note' | 'self_billing'
  | 'partial' | 'prepayment' | 'part_invoice' | 'partial_final' | 'final'
  | 'proforma' | 'quote' | 'order' | 'delivery'

export type EFormat = 'zugferd' | 'xrechnung-cii' | 'xrechnung-ubl' | 'pdf'

export type HomeTaxCase =
  | 'S19' | 'S7' | 'Z0' | 'KU' | 'RC13B' | 'RC_EU' | 'IC' | 'EX' | 'E4'
  | 'MARGIN_USED' | 'MARGIN_ART' | 'MARGIN_ANTIQUE' | 'TRAVEL' | 'TRIANGLE' | 'O'
/** Versand an Privatkunden in einem anderen EU-Land mit dessen Steuersatz, gemeldet über das One-Stop-Shop-Verfahren, z. B. "OSS:FR:20" */
export type OssCase = `OSS:${string}:${string}`
export type TaxCase = HomeTaxCase | OssCase

export interface Party {
  name: string
  contactName?: string
  street?: string
  street2?: string
  zip?: string
  city?: string
  country: string
  vatId?: string
  taxNumber?: string
  email?: string
  phone?: string
  registerId?: string
  customerNo?: string
  /** Leitweg-ID für öffentliche Auftraggeber (BT-10) */
  leitwegId?: string
  iban?: string
  bic?: string
  /** Privatperson: keine E-Rechnungspflicht, anderer Verzugszins */
  isPrivate?: boolean
}

/** Ein kurzer Text in den drei Sprachen der Oberfläche */
export interface Lang3 { de: string; en: string; tr: string }

/** Die Bankverbindung ist die des Standardkontos. Alle Konten stehen in service/accounts.ts. */
export interface Company extends Party {
  legalForm?: string
  registerCourt?: string
  managers?: string
  website?: string
  bankName?: string
  accountHolder?: string
  /** SEPA-Gläubiger-ID für Lastschriften */
  creditorId?: string
  smallBusiness: boolean
  /** Vorjahresumsatz über 800.000 EUR (steuert nur Hinweise) */
  turnoverAbove800k: boolean
  logo?: string
}

export interface DocLine {
  id: string
  name: string
  description?: string
  articleNo?: string
  qty: string
  unit: string
  unitPrice: string
  /** Einzelpreis mit Steuer. Zählt nur, wenn der Beleg mit Endpreisen rechnet. */
  gross?: string
  /** Rückgabe: Position der ursprünglichen Rechnung */
  returns?: string
  /** Artikel aus dem eigenen Bestand */
  productId?: number
  discountPct?: string
  taxCase: TaxCase
  periodStart?: string
  periodEnd?: string
  deliveryNote?: string
  /** Abzugszeile einer Abschlagsrechnung in der Schlussrechnung */
  deductionOf?: string
  /** Nur im Angebot: steht mit Preis da, zählt aber nicht zur Summe */
  optional?: 'optional' | 'alternative'
  /** Anteil der Arbeitskosten in Prozent (§ 35a EStG). Stunden zählen ohne Angabe voll. */
  labor?: string
  /** Menge aus einem Aufmaß. Sie ersetzt die beauftragte Menge, der Posten gilt damit als vollständig berechnet. */
  measured?: boolean
  /** Kennungen der Zeilen, aus denen diese entstand. Daraus ergibt sich, was schon geliefert und berechnet ist. */
  trace?: string[]
}

export interface DocRef { id?: number; number: string; date: string }

export interface Skonto { days: number; percent: string }

export interface DocData {
  kind: DocKind
  /** Bauleistung: steuert die Codes 875/876/877 */
  construction?: boolean
  date: string
  serviceDate?: string
  periodStart?: string
  periodEnd?: string
  dueDate?: string
  skonto?: Skonto
  contactId?: number
  /** Geschäftspartner: Empfänger, bei Gutschrift nach § 14 Abs. 2 der leistende Unternehmer */
  partner: Party
  deliverTo?: Party
  lines: DocLine[]
  /** Preise mit Steuer: Der Endpreis steht fest, Netto und Steuer werden herausgerechnet. */
  prices?: 'gross'
  docDiscountPct?: string
  shipping?: string
  shippingTaxCase?: TaxCase
  buyerReference?: string
  orderRef?: string
  contractRef?: string
  projectRef?: string
  preceding?: DocRef[]
  /** Herkunft ohne rechtlichen Bezug, z. B. das Angebot hinter einer Rechnung */
  sourceIds?: number[]
  /** Vorgänger in der Belegkette für den Ausdruck, z. B. Auftrag und Lieferschein */
  refs?: { kind: DocKind; number: string; date: string }[]
  reason?: string
  intro?: string
  closing?: string
  /** `cash` steht nur noch auf Belegen der früheren Kasse. Neue schreibt das Programm nicht: Wer Barverkäufe erfasst, braucht eine TSE (§ 146a AO, AEAO zu § 146a Nr. 1.2). */
  payment: 'transfer' | 'direct_debit' | 'card' | 'cash'
  /** Eigenes Konto, auf das der Kunde zahlen soll. Ohne Angabe das Standardkonto. */
  accountId?: string
  mandateRef?: string
  exemptionText?: string
  /** Hinweis auf zweijährige Aufbewahrungspflicht privater Bauherren */
  retentionNotice?: boolean
  /** Arbeitskosten für § 35a EStG nennen. Ohne Angabe nur bei Privatpersonen. */
  laborNote?: boolean
  /** Stundennachweis oder Aufmaß beilegen. Ohne Angabe ja, sobald Zeilen daraus stammen. */
  sheet?: boolean
  validUntil?: string
  eformat: EFormat
  templateId: string
  language: 'de' | 'de-tr'
  /** Bezieht sich auf eine Kleinbetragsrechnung und kommt wie diese ohne Kundenanschrift aus (§ 33 UStDV) */
  small?: boolean
  /** Aus dem Schnellverkauf */
  sale?: boolean
  /** Tag, an dem der Betrag schon bezahlt war, etwa mit Karte am Tresen */
  paidOn?: string
  /** Womit bezahlt wurde, wenn es keine Karte am Tresen war, z. B. "PayPal" */
  paidBy?: string
  /** Bon auf der Rolle statt A4, Breite in Millimetern */
  paper?: 80 | 58
  /** Rechnungskorrektur: Die Ware kommt zurück ins Lager. Ohne Angabe ja. */
  restock?: boolean
  /** Die Ware lag in einem fremden Lager, etwa bei Amazon. Der eigene Bestand bleibt, wie er ist. */
  noStock?: boolean
  till?: TillMark
  /** Bestätigung des angeschlossenen Kartengeräts */
  card?: CardNote
}

export interface SlipLine { text: string; center?: true }
/** Kartenzahlung, wie das Gerät sie gemeldet hat. Die Kartennummer kommt schon verkürzt von dort. */
export interface CardNote { brand?: string; kind?: 'giro' | 'credit' | 'other'; pan?: string; tid?: string; trace?: string; receipt?: string; at?: string; auth?: string; /** Auftrag ans Gerät, zu dem die Zahlung gehört */ op?: number; /** Kundenbeleg, wenn das Gerät keinen Drucker hat */ slip?: SlipLine[] }

/** Angaben der Kasse auf einem Beleg. Sie entstehen beim Festschreiben und nur an der eingerichteten Kasse. */
export interface TillMark {
  /** Laufende Nummer des Kassenbelegs */ nr: number; register: string; start: string; end: string
  tx?: number; counter?: number; signature?: string; /** Seriennummer der TSE */ tse?: string; qr?: string; /** Grund, warum die Signatur fehlt */ outage?: string; /** Testzugang der TSE */ test?: boolean
  /** Was wie bezahlt wurde, Erstattungen negativ */ pays: { name: string; amount: string }[]; /** Bar gegeben und Rückgeld */ given?: string; change?: string
}

export interface TaxGroup { taxCase: TaxCase; category: string; rate: string; basis: string; tax: string }

export interface LineTotal { id: string; net: string; discount: string; /** Nur bei Preisen mit Steuer */ gross?: string }

export interface Totals {
  lines: LineTotal[]
  lineNet: string
  docDiscount: string
  shipping: string
  allowances: { taxCase: TaxCase; amount: string }[]
  net: string
  tax: string
  gross: string
  payable: string
  groups: TaxGroup[]
  /** Zwischensumme, Rabatt und Versand mit Steuer, nur bei Preisen mit Steuer */
  shown?: { lines: string; docDiscount: string; shipping: string }
}

export interface FieldIssue { field: string; code: string; severity: 'error' | 'warning'; params?: Record<string, string> }

export type Severity = 'fatal' | 'error' | 'warning' | 'information'

export interface RuleMessage { rule: string; severity: Severity; text: string; location?: string; layer: 'format' | 'rule' | 'content' }

export interface ValidationReport {
  fileName?: string
  sha256: string
  checkedAt: string
  syntax: 'CII' | 'UBL' | 'unknown'
  profile: string
  profileId: string
  rulesVersion: string
  /** true = E-Rechnung im Sinne § 14 Abs. 1 UStG (Format strukturell lesbar, Profil zulässig) */
  isEInvoice: boolean
  formatOk: boolean
  rulesOk: boolean
  contentOk: boolean
  verdict: 'valid' | 'warnings' | 'content' | 'rules' | 'format' | 'not_einvoice'
  messages: RuleMessage[]
  durationMs: number
}

export interface ParsedInvoice {
  syntax: 'CII' | 'UBL'
  profileId: string
  number: string
  typeCode: string
  date: string
  dueDate?: string
  serviceDate?: string
  periodStart?: string
  periodEnd?: string
  currency: string
  buyerReference?: string
  orderRef?: string
  preceding: DocRef[]
  seller: Party
  buyer: Party
  notes: string[]
  paymentTerms?: string
  paymentMeans?: string
  iban?: string
  bic?: string
  lines: { id: string; name: string; description?: string; /** Nummer beim Verkäufer (BT-155) */ articleNo?: string; /** GTIN (BT-157) */ gtin?: string; qty: string; unit: string; price: string; net: string; category: string; rate?: string }[]
  charges: { amount: string; reason?: string; isCharge: boolean }[]
  groups: { category: string; rate?: string; basis: string; tax: string; reason?: string }[]
  lineNet: string
  net: string
  tax: string
  gross: string
  prepaid: string
  payable: string
  attachments: { name: string; mime: string; size: number; base64: string }[]
}
