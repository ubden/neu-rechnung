/** Berichte aus Seller Central, für alle ohne freigegebenen API-Zugang: der Bestellbericht und der USt-Rechnungsdatenbericht (VIDR). */
import { dec, m2 } from '../core/calc.ts'
import { decodeText, parseCsv } from '../core/csv.ts'
import { AppError } from '../core/errors.ts'
import { MARKETS, nearestRate } from './amazon.ts'
import { settle, type ShopLine, type ShopOrder, type ShopParty, type ShopRefund } from './order.ts'

type Row = Record<string, string>
const MON = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** Amazon schreibt Tage als 2026-12-10T09:15:00+00:00, 10/12/2026 oder 10-Dec-2026 UTC. */
export function amazonDay(s = ''): string | undefined {
  const v = s.trim()
  if (/^\d{4}-\d\d-\d\d/.test(v)) return v.slice(0, 10)
  const a = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})/.exec(v), b = /^(\d{1,2})[- ]([A-Za-z]{3})[a-z]*[- ](\d{4})/.exec(v), m = b ? MON.indexOf(b[2].toLowerCase()) + 1 : 0
  if (a) return `${a[3]}-${a[2].padStart(2, '0')}-${a[1].padStart(2, '0')}`
  return m ? `${b![3]}-${String(m).padStart(2, '0')}-${b![1].padStart(2, '0')}` : undefined
}
/** Das letzte Zeichen von Punkt und Komma trennt die Nachkommastellen. */
const num = (s = '') => { const v = s.trim().replace(/[^\d.,-]/g, ''), de = v.lastIndexOf(',') > v.lastIndexOf('.'); return dec(!v ? '0' : de ? v.replaceAll('.', '').replace(',', '.') : v.replaceAll(',', '')) }
const yes = (s = '') => /^(true|yes|ja|y|1)$/i.test(s.trim())
const t = (r: Row, k: string) => r[k]?.trim() || undefined
const site = (s = '') => /^amazon\.([a-z.]+)$/i.exec(s.trim())?.[1].toLowerCase()
const SITES: Record<string, string> = { de: 'DE', fr: 'FR', it: 'IT', es: 'ES', nl: 'NL', se: 'SE', pl: 'PL', 'com.be': 'BE', ie: 'IE' }
const address = (r: Row, p: 'ship' | 'bill', o: ShopParty): ShopParty | undefined => t(r, `${p}-address-1`) || t(r, `${p}-postal-code`) ? { ...o, street: t(r, `${p}-address-1`), street2: [t(r, `${p}-address-2`), t(r, `${p}-address-3`)].filter(Boolean).join(', ') || undefined, zip: t(r, `${p}-postal-code`), city: t(r, `${p}-city`), country: t(r, `${p}-country`)?.toUpperCase() } : undefined

export function readAmazonFile(bytes: Uint8Array, today: string): { orders: ShopOrder[]; kind: 'orders' | 'vat' } {
  const { head, rows } = parseCsv(decodeText(bytes)), keys = head.map((h) => h.trim().toLowerCase().replace(/[\s_]+/g, '-')), kind = keys.includes('item-vat-incl-amount') ? 'vat' as const : keys.includes('item-price') && keys.includes('order-item-id') ? 'orders' as const : undefined
  if (!kind || !keys.includes('order-id')) throw new AppError('shop_file')
  const by = new Map<string, Row[]>()
  for (const x of rows) { const r = Object.fromEntries(keys.map((k, i) => [k, x[i]])), id = r['order-id']?.trim(); if (id) by.set(id, [...(by.get(id) ?? []), r]) }
  const orders = [...by].flatMap(([id, list]): ShopOrder[] => {
    const back = list.filter((r) => /^(return|refund)$/i.test(r['transaction-type'] ?? '')), sold = list.filter((r) => !back.includes(r) && !/cancel/i.test(r['shipment-status'] ?? r['order-status'] ?? '')), r = sold[0] ?? list[0], ship = address(r, 'ship', { name: t(r, 'recipient-name'), company: t(r, 'recipient-company-name') }), firm = t(r, 'buyer-company-name') ?? t(r, 'billing-company-name'), who = { name: t(r, 'billing-name') ?? t(r, 'buyer-name'), company: firm }
    const market = t(r, 'marketplace-id') ?? Object.keys(MARKETS).find((k) => MARKETS[k] === SITES[site(r['sales-channel']) ?? '']), land = ship?.country ?? MARKETS[market ?? ''] ?? 'DE', from = t(r, 'ship-from-country')?.toUpperCase()
    if (r['sales-channel'] && !SITES[site(r['sales-channel']) ?? '']) return []
    if (yes(r['is-replacement-order'])) return []
    const lines = new Map<string, ShopLine>(), put = (l: ShopLine) => { const was = lines.get(l.ref); if (!was) lines.set(l.ref, l); else { was.gross = m2(dec(was.gross).plus(l.gross)); if (l.kind === 'item') was.qty = dec(was.qty).plus(l.qty).toString(); if (l.off) was.off = m2(dec(was.off ?? '0').plus(l.off)) } }
    for (const x of sold) {
      const qty = num(x['quantity-purchased'] || '1'), amounts = (k: { gross: string; off: string; tax: string; net: string; rate?: string }) => {
        const off = num(x[k.off]).abs(), gross = num(x[k.gross]).minus(off), pct = num(k.rate ? x[k.rate] : ''), tax = num(x[k.tax]), full = num(x[k.gross])
        // Der VIDR nennt den Satz als 0.20, der Bestellbericht nur die Steuer im Preis.
        const rate = k.rate && x[k.rate]?.trim() ? pct.lte(1) ? pct.times(100).toString() : pct.toString() : tax.gt(0) && full.gt(0) ? nearestRate((num(x[k.net]).gt(0) ? num(x[k.net]) : full.minus(tax)).toString(), tax.toString(), land, qty.toNumber()) : undefined
        return { gross: m2(gross), rate, off: m2(off) }
      }
      const vat = kind === 'vat', it = amounts(vat ? { gross: 'item-vat-incl-amount', off: 'item-promo-vat-incl-amount', tax: 'item-vat-amount', net: 'item-vat-excl-amount', rate: 'item-vat-rate' } : { gross: 'item-price', off: 'item-promotion-discount', tax: 'item-tax', net: 'vat-exclusive-item-price' }), q = qty.gt(0) ? qty.toString() : '1'
      put({ ref: x['order-item-id'].trim(), kind: 'item', name: t(x, 'product-name') ?? t(x, 'sku') ?? 'Artikel', ...(t(x, 'sku') ? { sku: t(x, 'sku') } : {}), qty: q, gross: it.gross, ...(it.rate !== undefined ? { rate: it.rate } : {}), ...(Number(it.off) ? { off: it.off } : {}) })
      const s = amounts(vat ? { gross: 'shipping-vat-incl-amount', off: 'shipping-promo-vat-incl-amount', tax: 'shipping-vat-amount', net: 'shipping-vat-excl-amount', rate: 'shipping-vat-rate' } : { gross: 'shipping-price', off: 'ship-promotion-discount', tax: 'shipping-tax', net: 'vat-exclusive-shipping-price' }), g = amounts(vat ? { gross: 'gift-wrap-vat-incl-amount', off: 'gift-promo-vat-incl-amount', tax: 'gift-wrap-vat-amount', net: 'gift-wrap-vat-excl-amount', rate: 'gift-wrap-vat-rate' } : { gross: 'gift-wrap-price', off: 'gift-promotion-discount', tax: 'gift-wrap-tax', net: 'vat-exclusive-giftwrap-price' })
      for (const [e, k, name] of [[s, 'SHIPPING', 'Versand'], [g, 'GIFT_WRAP', 'Geschenkverpackung']] as const) if (Number(e.gross) > 0) put({ ref: `${id}-${k}-${e.rate ?? ''}`, kind: k === 'SHIPPING' ? 'ship' : 'gift', name, qty: '1', gross: e.gross, ...(e.rate !== undefined ? { rate: e.rate } : {}) })
    }
    const all = [...lines.values()].sort((a, b) => Number(a.kind !== 'item') - Number(b.kind !== 'item')), gross = m2(all.reduce((s, l) => s.plus(l.gross), dec(0))), date = amazonDay(r['purchase-date'] ?? r['order-date']) ?? today, sentDay = sold.map((x) => amazonDay(x['shipment-date'])).filter(Boolean).sort().pop(), late = amazonDay(r['latest-ship-date']), unsent = /^(unshipped|pending)$/i.test(r['shipment-status'] ?? r['order-status'] ?? '')
    const refunds = [...back.reduce((m, x) => { const k = t(x, 'transaction-id') ?? `${id}-${amazonDay(x['shipment-date']) ?? date}`; m.set(k, [...(m.get(k) ?? []), x]); return m }, new Map<string, Row[]>())].map(([ref, xs]): ShopRefund => ({ ref, at: amazonDay(xs[0]['shipment-date']) ?? today, lines: xs.filter((x) => num(x['quantity-purchased']).abs().gt(0)).map((x) => ({ ref: x['order-item-id'].trim(), qty: num(x['quantity-purchased']).abs().toString() })), gross: m2(xs.reduce((s, x) => s.plus(num(x['item-vat-incl-amount']).abs()).plus(num(x['shipping-vat-incl-amount']).abs()).plus(num(x['gift-wrap-vat-incl-amount']).abs()).minus(num(x['item-promo-vat-incl-amount']).abs()).minus(num(x['shipping-promo-vat-incl-amount']).abs()).minus(num(x['gift-promo-vat-incl-amount']).abs()), dec(0))) }))
    return [{
      shop: 'amazon', ref: id, number: id, date, currency: t(r, 'currency')?.toUpperCase() ?? 'EUR', gross, lines: settle(all, gross), ...((b) => (b ? { bill: b } : {}))(address(r, 'bill', who) ?? (who.name || firm ? { ...ship, ...who } : undefined)), ...(ship ? { ship } : {}), ...((v) => (v ? { vatId: v } : {}))(t(r, 'buyer-vat-number') ?? (/vat/i.test(r['buyer-tax-registration-type'] ?? '') ? t(r, 'buyer-tax-registration-id') : undefined)), ...(t(r, 'purchase-order-number') ? { po: t(r, 'purchase-order-number') } : {}),
      // Der Bestellbericht nennt keinen Versandtag. Der späteste zugesagte Tag, höchstens heute, kommt ihm am nächsten.
      ...(unsent || !sold.length ? {} : sentDay ? { sent: sentDay } : { sent: late && late < today ? late : today, guessed: true }), ...(sold.length || back.length ? {} : { cancelled: true }), paid: { on: amazonDay(r['payments-date']) ?? sentDay ?? date, by: 'Amazon' }, ...(list.some((x) => yes(x['is-amazon-invoiced'])) ? { billed: true } : {}), ...(/marketplacefacilitator|marketplace_facilitator/i.test(r['tax-collection-model'] ?? '') ? { collected: true } : {}), ...(from && from !== 'DE' ? { from } : {}), ...(/^(afn|amazon)/i.test(r['fulfilled-by'] ?? '') ? { away: true } : {}), ...(market ? { market } : {}), refunds,
    }]
  })
  return { orders, kind }
}
