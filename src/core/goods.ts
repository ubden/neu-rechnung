import type Big from 'big.js'
import type { TaxCase } from './types.ts'
import { codeKey, ownCode } from './barcode.ts'
import { dec, m2, plain, r2 } from './calc.ts'
import { taxOf } from './tax.ts'

/** Was an einem Artikel für Regal, Etikett und Verkauf zählt */
export interface Goods {
  name: string; unit: string; price: string; taxCase: TaxCase; articleNo?: string
  /** Endpreis mit Steuer, wenn er so festgelegt wurde. Sonst ergibt er sich aus dem Nettopreis. */
  gross?: string
  gtin?: string
  /** Anteil der Arbeitskosten in Prozent (§ 35a EStG) */
  labor?: string
  content?: { qty: string; unit: ContentUnit }
  /** Pfand mit Steuer, steht nach § 7 PAngV neben dem Preis und nie darin */
  deposit?: string
}
const factor = (t: TaxCase) => dec(taxOf(t).rate).plus(100).div(100)
export const grossOf = (net: string | Big, t: TaxCase): string => m2(r2(dec(String(net)).times(factor(t))))
/** Vier Nachkommastellen reichen, damit der Endpreis beim Zurückrechnen wieder herauskommt. */
export const netOf = (gross: string | Big, t: TaxCase): string => plain(dec(String(gross)).div(factor(t)).round(4))
export const shelf = (p: Pick<Goods, 'gross' | 'price' | 'taxCase'>): string => (p.gross ? m2(dec(p.gross)) : grossOf(p.price, p.taxCase))

/** Einheiten für den Inhalt einer Packung, jeweils mit der Bezugsgröße aus § 5 Abs. 1 PAngV */
export const CONTENT = {
  GRM: { base: 'KGM', f: '0.001' }, KGM: { base: 'KGM', f: '1' }, MLT: { base: 'LTR', f: '0.001' }, LTR: { base: 'LTR', f: '1' },
  CMT: { base: 'MTR', f: '0.01' }, MTR: { base: 'MTR', f: '1' }, MTK: { base: 'MTK', f: '1' }, MTQ: { base: 'MTQ', f: '1' },
} as const satisfies Record<string, { base: string; f: string }>
export type ContentUnit = keyof typeof CONTENT
export const isContentUnit = (u?: string): u is ContentUnit => !!u && Object.hasOwn(CONTENT, u)

/** Grundpreis nach § 4 PAngV. Entfällt, wenn er dem Endpreis entspricht oder die Packung unter 10 g oder 10 ml enthält. */
export function basePrice(p: Pick<Goods, 'gross' | 'price' | 'taxCase' | 'content'>): { price: string; unit: string } | null {
  const c = p.content
  if (!c || !isContentUnit(c.unit) || dec(c.qty).lte(0)) return null
  const { base, f } = CONTENT[c.unit], qty = dec(c.qty).times(f)
  if (qty.eq(1) || ((base === 'KGM' || base === 'LTR') && qty.lt('0.01'))) return null
  const price = m2(r2(dec(shelf(p)).div(qty)))
  return dec(price).lte(0) ? null : { price, unit: base }
}
/** So viele Etiketten wie Stück auf Lager, bei loser Ware eins */
export const copiesFor = (p: Pick<Goods, 'unit'>, onHand?: string): number => (p.unit === 'C62' && onHand && dec(onHand).gt(0) ? Math.min(Number(plain(dec(onHand).round(0))), 500) : 1)
/** Rechnet Mengen um, wenn Beleg und Artikel verschiedene Einheiten derselben Größe nutzen. */
const SIZE: Record<string, [string, string]> = { GRM: ['kg', '0.001'], KGM: ['kg', '1'], TNE: ['kg', '1000'], MLT: ['l', '0.001'], LTR: ['l', '1'], CMT: ['m', '0.01'], MTR: ['m', '1'], KMT: ['m', '1000'] }
export function toUnit(qty: Big, from: string, to: string): Big {
  const a = SIZE[from], b = SIZE[to]
  return from !== to && a && b && a[0] === b[0] ? qty.times(a[1]).div(b[1]) : qty
}
/** Findet den Artikel zu einem gescannten Code: zuerst die GTIN, dann die Artikelnummer, dann die hauseigene Nummer vom Etikett. */
export function byCode<T extends { id?: number; gtin?: string; articleNo?: string }>(list: readonly T[], code: string): T | undefined {
  const k = codeKey(code)
  return k ? list.find((p) => p.gtin && codeKey(p.gtin) === k) ?? list.find((p) => p.articleNo && codeKey(p.articleNo) === k) ?? list.find((p) => p.id !== undefined && ownCode(p.id) === k) : undefined
}
