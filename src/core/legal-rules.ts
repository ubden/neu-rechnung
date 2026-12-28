/**
 * Datierte Rechtsregeln an einer einzigen Stelle. Stand: 24.12.2026.
 * Keine Steuerberatung. Vor jeder Änderung Primärquelle prüfen.
 */
export const LEGAL = {
  asOf: '2026-12-24',
  /** § 27 Abs. 38 Nr. 1 UStG: sonstige Rechnungen für Umsätze 2025/2026 */
  statutoryOtherInvoiceUntil: '2026-12-31',
  /** Antwort des BMF an den DStV vom 03.12.2026: Nichtbeanstandung, kein allgemeines Anwendungsschreiben */
  bmfToleranceUntil: '2027-06-30',
  /** § 27 Abs. 38 Nr. 2 UStG: Vorjahresumsatz nicht mehr als 800.000 EUR */
  smallTurnoverUntil: '2027-12-31',
  turnoverLimit: 800_000,
  /** § 14b Abs. 1 UStG */
  retentionYears: 8,
  /** § 147 Abs. 3 AO: Bücher, Aufzeichnungen, Inventare, Jahresabschlüsse und Verfahrensdokumentation */
  bookYears: 10,
  /** § 147 Abs. 3 AO: Handels- und Geschäftsbriefe */
  letterYears: 6,
  /** § 33 UStDV */
  smallInvoiceLimit: 250,
} as const

/** Kapitalgesellschaften kennen keine Privatentnahme und schreiben eine Bilanz statt der EÜR. */
export const corporate = (c?: { legalForm?: string; name?: string } | null): boolean => /\b(gmbh|ug|ag|se|kgaa|haftungsbeschränkt)\b/i.test(`${c?.legalForm ?? ''} ${c?.name ?? ''}`)

export type Obligation = 'mandatory' | 'other_allowed_statute' | 'other_tolerated_bmf' | 'exempt_small_amount' | 'exempt_small_business' | 'not_b2b_domestic'

export interface ObligationInput {
  supplyDate: string
  issueDate: string
  gross: number
  sellerCountry: string
  buyerCountry: string
  buyerIsBusiness: boolean
  smallBusiness: boolean
  turnoverAbove800k: boolean
  /** §§ 3c, 6a, 13b: Kleinbetragsregel gilt nicht */
  smallAmountExcluded?: boolean
}

/** Muss dieser Beleg eine E-Rechnung sein? */
export function obligation(i: ObligationInput): Obligation {
  if (!i.buyerIsBusiness || i.sellerCountry !== 'DE' || i.buyerCountry !== 'DE') return 'not_b2b_domestic'
  if (i.smallBusiness) return 'exempt_small_business'
  if (i.gross <= LEGAL.smallInvoiceLimit && !i.smallAmountExcluded) return 'exempt_small_amount'
  if (i.supplyDate <= '2026-12-31') {
    if (i.issueDate <= LEGAL.statutoryOtherInvoiceUntil) return 'other_allowed_statute'
    if (i.issueDate <= LEGAL.bmfToleranceUntil) return 'other_tolerated_bmf'
    return 'mandatory'
  }
  if (i.supplyDate <= '2027-12-31' && i.issueDate <= LEGAL.smallTurnoverUntil && !i.turnoverAbove800k) return 'other_allowed_statute'
  return 'mandatory'
}
