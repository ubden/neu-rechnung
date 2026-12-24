import type { DocKind } from './types.ts'

export interface DocTypeDef {
  kind: DocKind
  /** BT-3 nach UNTDID 1001, zulässig nach BR-DE-17 */
  code: string | null
  constructionCode?: string
  series: 'invoice' | 'self_billing' | 'quote' | 'order' | 'delivery' | 'proforma'
  needsPreceding: boolean
  titleDe: string
  titleTr: string
  isInvoice: boolean
}

const def = (
  kind: DocKind, code: string | null, titleDe: string, titleTr: string,
  extra: Partial<DocTypeDef> = {},
): DocTypeDef => ({ kind, code, titleDe, titleTr, series: 'invoice', needsPreceding: false, isInvoice: code !== null, ...extra })

export const DOC_TYPES: Record<DocKind, DocTypeDef> = {
  invoice: def('invoice', '380', 'Rechnung', 'Fatura'),
  recurring_invoice: def('recurring_invoice', '380', 'Dauerrechnung', 'Sürekli fatura'),
  collective: def('collective', '380', 'Sammelrechnung', 'Toplu fatura'),
  small: def('small', '380', 'Rechnung', 'Küçük tutarlı fatura'),
  cancellation: def('cancellation', '384', 'Stornorechnung', 'İptal faturası', { needsPreceding: true }),
  correction: def('correction', '384', 'Rechnungskorrektur', 'Düzeltme faturası', { needsPreceding: true }),
  // Seit 2013 ist "Gutschrift" der Abrechnung durch den Leistungsempfänger vorbehalten, daher hier ein anderer Titel.
  credit_note: def('credit_note', '381', 'Rechnungskorrektur (Erstattung)', 'Ticari alacak dekontu'),
  self_billing: def('self_billing', '389', 'Gutschrift', 'Gutschrift (§ 14 Abs. 2 UStG)', { series: 'self_billing' }),
  partial: def('partial', '326', 'Abschlagsrechnung', 'Ara hakediş faturası', { constructionCode: '875' }),
  prepayment: def('prepayment', '326', 'Anzahlungsrechnung', 'Ön ödeme faturası', { constructionCode: '875' }),
  part_invoice: def('part_invoice', '326', 'Teilrechnung', 'Kısmi fatura', { constructionCode: '875' }),
  partial_final: def('partial_final', '876', 'Teilschlussrechnung', 'Kısmi kesin hesap faturası', { constructionCode: '876' }),
  final: def('final', '380', 'Schlussrechnung', 'Kesin hesap faturası', { constructionCode: '877', needsPreceding: true }),
  proforma: def('proforma', null, 'Proforma-Rechnung', 'Proforma fatura', { series: 'proforma' }),
  quote: def('quote', null, 'Angebot', 'Teklif', { series: 'quote' }),
  order: def('order', null, 'Auftragsbestätigung', 'Sipariş onayı', { series: 'order' }),
  delivery: def('delivery', null, 'Lieferschein', 'İrsaliye', { series: 'delivery' }),
}


export function typeCode(kind: DocKind, construction?: boolean): string | null {
  const t = DOC_TYPES[kind]
  return construction && t.constructionCode ? t.constructionCode : t.code
}
